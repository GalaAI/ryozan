"""
Uploads kept in the studio's own database, for an install with no object storage.

app.services.storage is the only caller for reads and writes; it picks this store when the R2 bucket or its
credentials are missing, and keeps every privacy rule it already has. Files are served by GET /files/{key}
(main.py). A private key (IDs, signatures, scrolls) opens only through a short-lived link signed here with a
key derived from SECRET_KEY; everything else is public by its unguessable name, exactly as on R2.

Nothing here raises to a caller of storage: a failure returns None or False and is logged without the key,
because a key can name a person's record.
"""

import hashlib
import hmac
import logging
import os
from datetime import UTC, datetime
from urllib.parse import parse_qs, quote, unquote, urlsplit

from sqlalchemy import delete
from sqlalchemy.dialects.postgresql import insert

from app.core.config import Settings
from app.core.database import async_session
from app.models.stored_file import StoredFile

logger = logging.getLogger("ryozan.storage")

ROUTE = "/files/"
# Tolerated clock drift for a link dated slightly ahead of this server's clock.
_SKEW = 300
_SIGNED_PARAMS = frozenset(("at", "ttl", "sig"))
# Shown in the page; anything else downloads, so an uploaded HTML or SVG file can never run on this site.
INLINE_TYPES = frozenset(
    (
        "image/jpeg", "image/png", "image/webp", "image/gif", "image/avif", "image/heic", "image/heif",
        "application/pdf", "video/mp4", "video/webm", "video/quicktime", "audio/mpeg", "audio/mp4", "audio/webm",
    )
)  # fmt: skip


def in_use(settings: Settings) -> bool:
    """True when uploads belong in the database: the store is on and R2 is not fully set up."""
    if not getattr(settings, "DATABASE_FILE_STORAGE", False):
        return False
    return not (settings.R2_ACCESS_KEY_ID and settings.R2_SECRET_ACCESS_KEY and (settings.R2_BUCKET_NAME or "").strip())


def safe_key(key: str) -> bool:
    return bool(key) and len(key) <= 512 and not key.startswith("/") and ".." not in key.split("/")


def public_url(settings: Settings, key: str) -> str:
    return f"{settings.API_PUBLIC_BASE_URL.rstrip('/')}{ROUTE}{quote(key, safe='/-_.~')}"


def _own_hosts(settings: Settings) -> set[str]:
    """Every host:port this install answers on, so links stay good after the studio gets its own address."""
    hosts = {urlsplit(url).netloc.lower() for url in (settings.API_PUBLIC_BASE_URL, settings.FRONTEND_URL) if url}
    platform_host = os.environ.get("RAILWAY_PUBLIC_DOMAIN", "").strip().lower()
    return (hosts | {platform_host}) - {""}


def key_from_url(settings: Settings, reference: str) -> str | None:
    """The key when `reference` is a file on this install, signed or not, else None. Never logs."""
    if not getattr(settings, "DATABASE_FILE_STORAGE", False):
        return None
    try:
        parsed = urlsplit(reference)
    except ValueError:
        return None
    if parsed.scheme not in ("http", "https") or parsed.netloc.lower() not in _own_hosts(settings):
        return None
    path = unquote(parsed.path)
    key = path[len(ROUTE) :] if path.startswith(ROUTE) else ""
    return key if safe_key(key) else None


def _signature(settings: Settings, key: str, signed_at: int, ttl: int) -> str:
    signing_key = hmac.new(settings.SECRET_KEY.encode(), b"ryozan-stored-files-v1", hashlib.sha256).digest()
    return hmac.new(signing_key, f"{ttl}\n{signed_at}\n{key}".encode(), hashlib.sha256).hexdigest()


def signed_url(settings: Settings, key: str, ttl: int, *, now: datetime | None = None) -> str | None:
    if not safe_key(key) or not settings.SECRET_KEY:
        return None
    signed_at = int((now or datetime.now(UTC)).timestamp())
    return f"{public_url(settings, key)}?at={signed_at}&ttl={ttl}&sig={_signature(settings, key, signed_at, ttl)}"


def signature_ttl(settings: Settings, key: str, query: str, *, now: datetime | None = None) -> int | None:
    """The lifetime a valid, unexpired signature for `key` was issued with, else None."""
    if not settings.SECRET_KEY:
        return None
    try:
        params = parse_qs(query, keep_blank_values=True, strict_parsing=True)
        if set(params) != _SIGNED_PARAMS or any(len(values) != 1 for values in params.values()):
            return None
        signed_at, ttl = int(params["at"][0]), int(params["ttl"][0])
    except ValueError:
        return None
    if not hmac.compare_digest(_signature(settings, key, signed_at, ttl).encode(), params["sig"][0].encode()):
        return None
    current = (now or datetime.now(UTC)).timestamp()
    return ttl if signed_at - _SKEW <= current < signed_at + ttl else None


async def put(key: str, content: bytes, mime_type: str) -> bool:
    if not safe_key(key):
        return False
    values = {"mime_type": (mime_type or "application/octet-stream")[:127], "content": content}
    values["size_bytes"] = len(content)
    try:
        async with async_session() as db:
            statement = insert(StoredFile).values(key=key, **values)
            await db.execute(statement.on_conflict_do_update(index_elements=[StoredFile.key], set_=values))
            await db.commit()
        return True
    except Exception as exc:  # noqa: BLE001 - never raises
        logger.error("Database file write failed: %s", type(exc).__name__)
        return False


async def get(key: str) -> tuple[bytes, str] | None:
    """The file's bytes and type, or None when it is missing or the read fails."""
    if not safe_key(key):
        return None
    try:
        async with async_session() as db:
            row = await db.get(StoredFile, key)
            return (row.content, row.mime_type) if row else None
    except Exception as exc:  # noqa: BLE001 - never raises
        logger.error("Database file read failed: %s", type(exc).__name__)
        return None


async def remove(key: str) -> bool:
    try:
        async with async_session() as db:
            await db.execute(delete(StoredFile).where(StoredFile.key == key))
            await db.commit()
        return True
    except Exception as exc:  # noqa: BLE001 - never raises
        logger.error("Database file delete failed: %s", type(exc).__name__)
        return False
