"""Photos and videos sent from a Courier conversation: what is accepted, and who can open it. No network or database."""

import io
import json
import unittest
import uuid
from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import httpx
from PIL import Image

from app.services import courier_mms_media, storage
from app.services import courier_uploads as uploads

THREAD = uuid.UUID("11111111-1111-4111-8111-111111111111")
OTHER_THREAD = uuid.UUID("22222222-2222-4222-8222-222222222222")
CLIENT = uuid.UUID("33333333-3333-4333-8333-333333333333")
STRANGER = uuid.UUID("44444444-4444-4444-8444-444444444444")
R2 = SimpleNamespace(
    R2_ACCOUNT_ID="acct",
    R2_ACCESS_KEY_ID="id",
    R2_SECRET_ACCESS_KEY="secret",
    R2_BUCKET_NAME="ryozan-assets",
    R2_PUBLIC_DOMAIN="assets.example.test",
)


def photo(fmt="JPEG", size=(60, 40), **save):
    out = io.BytesIO()
    Image.new("RGB", size, (120, 40, 90)).save(out, format=fmt, **save)
    return out.getvalue()


def key(thread=THREAD, uploader=CLIENT, ext="jpg"):
    return f"{uploads.upload_folder(thread, uploader)}/{uploads.new_filename(ext)}"


def message(attachments, *, thread=THREAD, message_type="image"):
    return SimpleNamespace(
        conversation_id=thread,
        message_type=message_type,
        metadata_json=json.dumps({"attachments": attachments}),
    )


class PrepareUploadTests(unittest.TestCase):
    def test_photo_is_turned_upright_and_loses_its_location(self):
        exif = Image.Exif()
        exif[0x0112] = 6  # taken with the phone on its side
        exif.get_ifd(0x8825)[1] = "N"
        data, mime_type, ext = uploads.prepare_upload(photo(exif=exif), "IMG_1.JPG")
        self.assertEqual((mime_type, ext), ("image/jpeg", "jpg"))
        with Image.open(io.BytesIO(data)) as stored:
            self.assertEqual(stored.size, (40, 60))
            self.assertFalse(dict(stored.getexif()))

    def test_iphone_heic_becomes_jpeg(self):
        if uploads.pillow_heif is None:
            self.skipTest("pillow_heif is not installed")
        data, mime_type, ext = uploads.prepare_upload(photo("HEIF"), "IMG_2.HEIC")
        self.assertEqual((mime_type, ext), ("image/jpeg", "jpg"))
        self.assertTrue(data.startswith(b"\xff\xd8"))

    def test_videos_are_known_by_their_bytes_not_their_name(self):
        for data, expected in (
            (b"\x00\x00\x00\x14ftypqt  " + b"\0" * 20, ("video/quicktime", "mov")),
            (b"\x00\x00\x00\x18ftypmp42" + b"\0" * 20, ("video/mp4", "mp4")),
            (b"\x1a\x45\xdf\xa3" + b"\0" * 20, ("video/webm", "webm")),
        ):
            with self.subTest(expected=expected):
                stored, mime_type, ext = uploads.prepare_upload(data, "photo.jpg")
                self.assertEqual((stored, mime_type, ext), (data, *expected))

    def test_anything_else_is_refused(self):
        for data in (
            b"",
            b"<html><script>alert(1)</script>",
            b"<svg xmlns='http://www.w3.org/2000/svg'/>",
            b"%PDF-1.7",
        ):
            with self.subTest(data=data), self.assertRaises(uploads.CourierUploadError):
                uploads.prepare_upload(data, "photo.jpg")
        with self.assertRaises(uploads.CourierUploadError):
            uploads.prepare_upload(b"\x00\x00\x00\x18ftypheic" + b"\0" * 40, "broken.heic")

    def test_size_limits(self):
        with (
            patch.object(uploads, "MAX_VIDEO_BYTES", 10),
            self.assertRaises(uploads.CourierUploadError) as video,
        ):
            uploads.prepare_upload(b"\x00\x00\x00\x18ftypmp42" + b"\0" * 20)
        with patch.object(uploads, "MAX_PHOTO_BYTES", 10), self.assertRaises(uploads.CourierUploadError) as image:
            uploads.prepare_upload(photo())
        self.assertEqual((video.exception.status_code, image.exception.status_code), (413, 413))


class ClaimAttachmentsTests(unittest.TestCase):
    def claim(self, attachments, **extra):
        return uploads.claim_attachments(json.dumps({"attachments": attachments, **extra}), THREAD, CLIENT)

    def test_own_files_are_kept_with_server_written_details(self):
        first, second = key(), key(ext="mp4")
        stored = json.loads(
            self.claim([{"key": first, "type": "text/html", "name": "<b>", "url": "https://x.test"}, {"key": second}])
        )
        self.assertEqual(
            stored["attachments"],
            [
                {"key": first, "name": "Photo 1", "type": "image/jpeg"},
                {"key": second, "name": "Video 2", "type": "video/mp4"},
            ],
        )

    def test_someone_elses_file_is_refused(self):
        for bad in (
            key(uploader=STRANGER),
            key(thread=OTHER_THREAD),
            f"courier/threads/{THREAD}/{CLIENT}/../{STRANGER}/a.jpg",
            "waivers/pending-ids/a.jpg",
            None,
            {"nested": True},
        ):
            with self.subTest(bad=bad), self.assertRaises(uploads.CourierUploadError):
                self.claim([{"key": key()}, {"key": bad}])

    def test_too_many_files(self):
        with self.assertRaises(uploads.CourierUploadError):
            self.claim([{"key": key()} for _ in range(uploads.MAX_FILES_PER_MESSAGE + 1)])

    def test_other_metadata_is_untouched(self):
        for raw in (None, "", "not json", "[1]", '{"url": "https://assets.example.test/a.jpg"}', '{"attachments": 3}'):
            with self.subTest(raw=raw):
                self.assertEqual(uploads.claim_attachments(raw, THREAD, CLIENT), raw)


class SignedAttachmentsTests(unittest.TestCase):
    def setUp(self):
        patcher = patch.object(storage, "get_settings", return_value=R2)
        patcher.start()
        self.addCleanup(patcher.stop)

    def read(self, msg):
        return json.loads(uploads.with_signed_attachments(msg, msg.metadata_json))

    def test_reader_gets_a_short_lived_link_and_never_the_key_field(self):
        stored = key()
        meta = self.read(message([{"key": stored, "name": "Photo 1", "type": "image/jpeg"}]))
        link = meta["attachments"][0]
        self.assertNotIn("key", link)
        self.assertEqual((meta["url"], meta["type"]), (link["url"], "image/jpeg"))
        parts = urlsplit(link["url"])
        self.assertTrue(parts.path.endswith(stored))
        self.assertEqual(parts.hostname, "acct.r2.cloudflarestorage.com")
        self.assertEqual(parse_qs(parts.query)["X-Amz-Expires"], ["7200"])

    def test_link_is_steady_within_the_hour(self):
        stored = key()
        links = [
            uploads.signed_link(stored, now=datetime(2026, 12, 28, h, m, tzinfo=UTC))
            for h, m in ((9, 1), (9, 59), (10, 0))
        ]
        self.assertEqual(links[0], links[1])
        self.assertNotEqual(links[1], links[2])

    def test_removed_message_and_foreign_keys_give_no_link(self):
        mine = [{"key": key(), "name": "Photo 1", "type": "image/jpeg"}]
        self.assertEqual(self.read(message(mine, message_type="deleted"))["attachments"], [])
        self.assertEqual(self.read(message(mine, thread=OTHER_THREAD))["attachments"], [])
        planted = [{"key": f"{uploads.COURIER_PRIVATE_ROOT}../../waivers/pending-ids/id.jpg"}]
        self.assertEqual(self.read(message(planted))["attachments"], [])

    def test_texted_in_photos_are_unchanged(self):
        raw = json.dumps({"attachments": [{"url": "https://assets.example.test/courier/mms/a.jpg"}]})
        msg = SimpleNamespace(conversation_id=THREAD, message_type="sms", metadata_json=raw)
        self.assertEqual(uploads.with_signed_attachments(msg, raw), raw)

    def test_storage_never_gives_these_files_a_public_address(self):
        stored = key()
        self.assertTrue(storage.is_private_id_key(stored))
        self.assertEqual(storage._stored_reference(stored), stored)
        with self.assertRaises(ValueError):
            storage._r2_public_url(stored)
        with self.assertRaises(storage.ClientReferenceRefused):
            storage.authorize_client_reference(f"https://assets.example.test/{stored}")


class SavedFileTests(unittest.TestCase):
    def saved(self, metadata, index=0, **kwargs):
        msg = SimpleNamespace(id=CLIENT, conversation_id=THREAD, message_type="image", **kwargs)
        return uploads.saved_file(msg, json.dumps(metadata), index)

    def test_app_texted_in_and_older_photos_can_be_saved(self):
        own = key(ext="mov")
        self.assertEqual(
            self.saved({"attachments": [{"key": key()}, {"key": own}]}, 1),
            (own, "video/quicktime", "blind-tiger-video-33333333-2.mov"),
        )
        for metadata in (
            {"attachments": [{"url": "https://assets.example.test/courier/mms/a.jpg"}]},
            {"url": "https://assets.example.test/courier/mms/a.jpg"},
        ):
            with self.subTest(metadata=metadata), patch.object(storage, "get_settings", return_value=R2):
                self.assertEqual(self.saved(metadata)[:2], ("courier/mms/a.jpg", "image/jpeg"))

    def test_every_photo_and_video_type_a_text_can_bring_can_be_saved(self):
        for mime_type, extension in courier_mms_media._EXT_BY_TYPE.items():
            if not mime_type.startswith(("image/", "video/")):
                continue
            url = f"https://assets.example.test/courier/mms/a.{extension}"
            with self.subTest(mime_type=mime_type), patch.object(storage, "get_settings", return_value=R2):
                self.assertIsNotNone(self.saved({"url": url}))

    def test_a_sender_cannot_point_it_at_anything_else(self):
        planted = [
            "https://assets.example.test/waivers/pending-ids/id.jpg",
            "waivers/pending-ids/id.jpg",
            "https://assets.example.test/stash-files/x/print.png",
            f"https://assets.example.test/{key(OTHER_THREAD)}",
            "https://example.com/a.jpg",
            "https://assets.example.test/scrolls-public/cert.pdf",
        ]
        with patch.object(storage, "get_settings", return_value=R2):
            for url in planted:
                with self.subTest(url=url):
                    self.assertIsNone(self.saved({"attachments": [{"url": url}]}))
                    self.assertIsNone(self.saved({"url": url}))
        self.assertIsNone(self.saved({"attachments": [{"key": key(OTHER_THREAD)}]}))
        self.assertIsNone(self.saved({"attachments": [{"key": key()}]}, -1))
        self.assertIsNone(self.saved({"attachments": "x"}))


class StreamObjectTests(unittest.IsolatedAsyncioTestCase):
    async def read(self, status):
        real = httpx.AsyncClient
        transport = httpx.MockTransport(lambda request: httpx.Response(status, content=b"x" * 600_000))
        with (
            patch.object(storage, "get_settings", return_value=R2),
            patch.object(storage.httpx, "AsyncClient", lambda **kwargs: real(transport=transport, **kwargs)),
        ):
            body = await storage.stream_object(key())
            return None if body is None else [len(piece) async for piece in body]

    async def test_a_file_arrives_in_pieces_and_a_missing_one_is_reported(self):
        self.assertEqual(await self.read(200), [262_144, 262_144, 75_712])
        self.assertIsNone(await self.read(404))


class DescribeMediaTests(unittest.TestCase):
    def test_plain_words(self):
        for content, words in {
            "[Image: Photo]": "Sent a photo",
            "[Image: 3 photos]": "Sent 3 photos",
            "[File: Video]": "Sent a video",
            "[File: 2 files]": "Sent 2 files",
            "[File: waiver.pdf]": "Sent a file",
            "Here is my idea": None,
            None: None,
        }.items():
            with self.subTest(content=content):
                self.assertEqual(uploads.describe_media(content), words)
