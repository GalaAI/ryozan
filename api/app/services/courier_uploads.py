"""
Photos and videos people send from inside a Courier conversation.

They end up in the message metadata as ``attachments``, the shape the Courier feeds render.

These are clients' own photos, so they are private. An object lives at
``courier/threads/<conversation id>/<uploader id>/<random>.<ext>`` and the message stores that key, never a
link. Every read of the message by someone in the conversation turns the key into a signed link that stops
working within two hours. Ownership is carried by the key itself: only the uploader may attach a file, only to
the conversation it was uploaded for, and a key outside the message's own conversation is never signed.
"""

from __future__ import annotations

import io
import json
import re
import uuid
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any

from PIL import Image, UnidentifiedImageError

from app.services.image_processing import MAX_UPLOAD_BYTES as MAX_PHOTO_BYTES
from app.services.image_processing import ImageValidationError, validate_and_normalize_image
from app.services.storage import (
    COURIER_PRIVATE_ROOT,
    is_private_id_key,
    presign_get_url,
    storage_key,
)

if TYPE_CHECKING:
    from app.models.message import Message

try:  # iPhone photos can arrive as HEIC, which browsers other than Safari can't show.
    import pillow_heif

    pillow_heif.register_heif_opener()
except Exception:  # noqa: BLE001 - without the plugin a HEIC photo is refused with a clear message
    pillow_heif = None

MAX_VIDEO_BYTES = 50 * 1024 * 1024
MAX_FILES_PER_MESSAGE = 10
# A link stays the same for an hour, so a thread that refreshes every few seconds does not reload its photos.
_LINK_SECONDS = 2 * 3600

_TYPE_BY_EXT = {
    "jpg": "image/jpeg",
    "png": "image/png",
    "webp": "image/webp",
    "mp4": "video/mp4",
    "mov": "video/quicktime",
    "webm": "video/webm",
}
# Kept as they arrived: texts store these too, and a phone can open them.
_SAVE_TYPE_BY_EXT = {
    **_TYPE_BY_EXT,
    "gif": "image/gif",
    "heic": "image/heic",
    "heif": "image/heif",
    "3gp": "video/3gpp",
}
_HEIF_BRANDS = {b"heic", b"heix", b"hevc", b"hevx", b"heim", b"heis", b"mif1", b"msf1", b"avif", b"avis"}
_KEY_RE = re.compile(
    rf"^{re.escape(COURIER_PRIVATE_ROOT)}(?P<conversation>[0-9a-f-]{{36}})/(?P<uploader>[0-9a-f-]{{36}})"
    rf"/[0-9a-f]{{32}}\.(?P<ext>{'|'.join(_TYPE_BY_EXT)})$"
)


class CourierUploadError(ValueError):
    """The file or attachment can't be used. The message is safe to show to the person sending it."""

    def __init__(self, message: str, status_code: int = 422):
        super().__init__(message)
        self.status_code = status_code


def _video_extension(data: bytes) -> str | None:
    """The kind of video these bytes are, by signature. The browser's own type is never trusted."""
    if data[:4] == b"\x1a\x45\xdf\xa3":
        return "webm"
    if data[4:8] == b"ftyp" and data[8:12] not in _HEIF_BRANDS:
        return "mov" if data[8:12] == b"qt  " else "mp4"
    return None


def _heif_to_jpeg(data: bytes) -> bytes:
    try:
        out = io.BytesIO()
        with Image.open(io.BytesIO(data)) as image:
            image.convert("RGB").save(out, format="JPEG", quality=92)
        return out.getvalue()
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError, SyntaxError) as exc:
        raise CourierUploadError("That photo could not be read. Try a different one.") from exc


def prepare_upload(data: bytes, filename: str | None = None) -> tuple[bytes, str, str]:
    """
    ``(bytes, mime type, extension)`` ready to store, or CourierUploadError.

    A photo is decoded and written fresh: that proves it is an image, turns it upright, makes HEIC viewable
    everywhere and drops the location the camera saved in it. A video is stored as sent.
    """
    if not data:
        raise CourierUploadError("That file is empty. Try a different one.")
    video = _video_extension(data)
    if video:
        if len(data) > MAX_VIDEO_BYTES:
            raise CourierUploadError("That video is too big. Videos can be up to 50 MB.", 413)
        return data, _TYPE_BY_EXT[video], video
    if len(data) > MAX_PHOTO_BYTES:
        raise CourierUploadError("That photo is too big. Photos can be up to 20 MB.", 413)
    if data[4:8] == b"ftyp":
        data = _heif_to_jpeg(data)
    try:
        image = validate_and_normalize_image(data, filename)
    except ImageValidationError as exc:
        if exc.code == "FLASH_IMAGE_TOO_LARGE":
            raise CourierUploadError("That photo is too big. Try a smaller one.", 413) from exc
        raise CourierUploadError("That file can't be sent here. Send a photo or a video.") from exc
    return image.data, image.mime_type, image.extension


def upload_folder(conversation_id: uuid.UUID, uploader_id: uuid.UUID) -> str:
    return f"{COURIER_PRIVATE_ROOT}{conversation_id}/{uploader_id}"


def new_filename(extension: str) -> str:
    return f"{uuid.uuid4().hex}.{extension}"


def _label(mime_type: str, index: int) -> str:
    return f"{'Video' if mime_type.startswith('video/') else 'Photo'} {index + 1}"


def _loads(metadata_json: str | None) -> dict[str, Any] | None:
    try:
        metadata = json.loads(metadata_json) if metadata_json else None
    except (TypeError, ValueError):
        return None
    return metadata if isinstance(metadata, dict) else None


def claim_attachments(metadata_json: str | None, conversation_id: uuid.UUID, uploader_id: uuid.UUID) -> str | None:
    """
    Message metadata as it may be stored, once every uploaded file in it is proved to be the sender's own.

    Metadata that names no uploaded file is returned untouched. Names and types are rebuilt here from the key,
    so the sender's version of them is never stored. Raises CourierUploadError for anyone else's file.
    """
    metadata = _loads(metadata_json)
    attachments = metadata.get("attachments") if metadata else None
    if not isinstance(attachments, list) or not any(isinstance(a, dict) and "key" in a for a in attachments):
        return metadata_json
    if len(attachments) > MAX_FILES_PER_MESSAGE:
        raise CourierUploadError(f"Send up to {MAX_FILES_PER_MESSAGE} photos or videos at a time.")
    stored = []
    for index, item in enumerate(attachments):
        match = _KEY_RE.match(str(item.get("key"))) if isinstance(item, dict) else None
        if not match or match["conversation"] != str(conversation_id) or match["uploader"] != str(uploader_id):
            raise CourierUploadError("That file could not be attached. Add it again.")
        mime_type = _TYPE_BY_EXT[match["ext"]]
        stored.append({"key": match[0], "name": _label(mime_type, index), "type": mime_type})
    return json.dumps({**metadata, "attachments": stored})


def signed_link(key: str, *, now: datetime | None = None) -> str | None:
    hour = (now or datetime.now(UTC)).replace(minute=0, second=0, microsecond=0)
    return presign_get_url(key, _LINK_SECONDS, now=hour)


def with_signed_attachments(message: Message, metadata_json: str | None) -> str | None:
    """
    Metadata for someone already allowed to read ``message``, with its uploaded files as signed links.

    The first file is mirrored to the top-level ``url``/``name``/``type`` keys, as for texted-in photos. A
    removed message, or a key from another conversation, gives no link.
    """
    if not metadata_json or COURIER_PRIVATE_ROOT not in metadata_json:
        return metadata_json
    metadata = _loads(metadata_json)
    attachments = metadata.get("attachments") if metadata else None
    if not isinstance(attachments, list):
        return metadata_json
    readable = []
    for item in attachments:
        if not isinstance(item, dict) or "key" not in item:
            readable.append(item)
            continue
        match = _KEY_RE.match(str(item["key"]))
        if message.message_type == "deleted" or not match or match["conversation"] != str(message.conversation_id):
            continue
        url = signed_link(match[0])
        if url:
            readable.append({"url": url, "name": item.get("name") or "File", "type": _TYPE_BY_EXT[match["ext"]]})
    metadata["attachments"] = readable
    if readable and isinstance(readable[0], dict):
        for field in ("url", "name", "type"):
            metadata.setdefault(field, readable[0].get(field))
    return json.dumps(metadata)


def saved_file(message: Message, metadata_json: str | None, index: int) -> tuple[str, str, str] | None:
    """
    ``(object key, mime type, file name)`` of file number ``index`` on a message the caller may read, else None.

    Counts files the way the app draws them. Besides this module's own private files it covers texted-in and
    older staff photos, which are public objects on our storage. A message's metadata is partly written by its
    sender, so it can never name another private object or another website.
    """
    metadata = _loads(metadata_json)
    if not metadata or message.message_type == "deleted" or metadata.get("deleted") or index < 0:
        return None
    attachments = metadata.get("attachments")
    listed = [
        item
        for item in (attachments if isinstance(attachments, list) else [])
        if isinstance(item, dict) and (item.get("key") or re.match(r"https?://|/", str(item.get("url") or "")))
    ]
    files = listed or ([metadata] if metadata.get("url") else [])
    if index >= len(files):
        return None
    item = files[index]
    if item.get("key"):
        match = _KEY_RE.match(str(item["key"]))
        if not match or match["conversation"] != str(message.conversation_id):
            return None
        key = match[0]
    else:
        key = storage_key(str(item["url"]))
        if not key or is_private_id_key(key):
            return None
    extension = key.rsplit(".", 1)[-1].lower().replace("jpeg", "jpg")
    mime_type = _SAVE_TYPE_BY_EXT.get(extension)
    if not mime_type:
        return None
    kind = "video" if mime_type.startswith("video/") else "photo"
    return key, mime_type, f"{kind}-{str(message.id)[:8]}-{index + 1}.{extension}"


def describe_media(content: str | None) -> str | None:
    """Plain words for a message that is only files ("[Image: 3 photos]" -> "Sent 3 photos"), else None."""
    match = re.fullmatch(r"\[(Image|File): ([^\]]*)\]", (content or "").strip())
    if not match:
        return None
    count = re.fullmatch(r"(\d+) (photos|videos|files)", match[2])
    if count:
        return f"Sent {count[0]}"
    if match[1] == "Image":
        return "Sent a photo"
    return "Sent a video" if match[2] == "Video" else "Sent a file"
