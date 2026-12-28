"""
The studio website the owner builds in the app: pages, their parts, and the look.

One JSON document per copy, in the same key/value table as the other studio settings: the draft the owner is
working on and the version visitors see. Publishing copies one onto the other. The document is checked here on
every save, so the public page can draw it without trusting it: known parts and looks only, plain text only,
and pictures only from https or this install's own files. Nothing in it is ever run as code.
"""

import re
from typing import Annotated, Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.studio_setting import StudioSetting
from app.services import studio_files

DRAFT_KEY = "_site_draft"
LIVE_KEY = "_site_live"

MAX_PAGES = 8
MAX_PARTS = 20

PartKind = Literal[
    "hero", "story", "words", "artists", "gallery", "photo", "flash", "booking", "reviews", "faq", "visit"
]
Short = Annotated[str, StringConstraints(strip_whitespace=True, max_length=160)]
Long = Annotated[str, StringConstraints(strip_whitespace=True, max_length=4000)]
_PART_ID = re.compile(r"^[a-z0-9-]{1,40}$")
_SLUG = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$")
_URL_FORBIDDEN = re.compile(r"[\s\"'()<>\\`]")


def _picture(url: str) -> str:
    text = (url or "").strip()
    if not text:
        return ""
    if len(text) > 1000 or _URL_FORBIDDEN.search(text):
        raise ValueError("That picture address can't be used.")
    if studio_files.key_from_url(get_settings(), text):
        return text
    parsed = urlsplit(text)
    if parsed.scheme != "https" or not parsed.hostname:
        raise ValueError("Pictures need an address that starts with https.")
    return text


class SiteItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Short = ""
    words: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1200)] = ""


class SitePart(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    kind: PartKind
    title: Short = ""
    words: Long = ""
    button: Annotated[str, StringConstraints(strip_whitespace=True, max_length=40)] = ""
    photo: str = ""
    photos: list[str] = Field(default_factory=list, max_length=24)
    items: list[SiteItem] = Field(default_factory=list, max_length=12)

    @field_validator("id")
    @classmethod
    def _id(cls, value: str) -> str:
        if not _PART_ID.match(value):
            raise ValueError("A part has a bad id.")
        return value

    @field_validator("photo")
    @classmethod
    def _photo(cls, value: str) -> str:
        return _picture(value)

    @field_validator("photos")
    @classmethod
    def _photos(cls, value: list[str]) -> list[str]:
        return [url for url in map(_picture, value) if url]


class SitePageDoc(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Blank for the home page. Every other page answers at /p/<slug>.
    slug: str = ""
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
    parts: list[SitePart] = Field(default_factory=list, max_length=MAX_PARTS)

    @field_validator("slug")
    @classmethod
    def _slug(cls, value: str) -> str:
        if value and not _SLUG.match(value):
            raise ValueError("A page address can use small letters, numbers and hyphens.")
        return value


class SiteLook(BaseModel):
    model_config = ConfigDict(extra="forbid")

    theme: Literal["ink", "sage", "plaster"] = "ink"
    accent: Literal["vermilion", "gold", "reed", "sky", "oxblood"] = "vermilion"
    letters: Literal["grotesk", "tallboy", "oswald", "poppins"] = "grotesk"
    corners: Literal["square", "soft", "round"] = "soft"


class SiteDoc(BaseModel):
    model_config = ConfigDict(extra="forbid")

    version: Literal[1] = 1
    look: SiteLook = Field(default_factory=SiteLook)
    pages: list[SitePageDoc] = Field(min_length=1, max_length=MAX_PAGES)

    @model_validator(mode="after")
    def _whole(self):
        slugs = [page.slug for page in self.pages]
        if slugs[0] != "":
            raise ValueError("The first page is the home page.")
        if len(set(slugs)) != len(slugs):
            raise ValueError("Two pages have the same address.")
        ids = [part.id for page in self.pages for part in page.parts]
        if len(set(ids)) != len(ids):
            raise ValueError("Two parts have the same id.")
        return self


async def read_site(db: AsyncSession, key: str) -> SiteDoc | None:
    """The saved document, or None when there is none or it no longer passes the checks."""
    row = await db.get(StudioSetting, key)
    if row is None or not row.value:
        return None
    try:
        return SiteDoc.model_validate_json(row.value)
    except ValueError as exc:
        print(f"[Ryozan] Saved website ignored ({key}): {type(exc).__name__}", flush=True)
        return None


async def stage_site(db: AsyncSession, key: str, doc: SiteDoc) -> None:
    row = await db.get(StudioSetting, key)
    if row is None:
        db.add(StudioSetting(key=key, value=doc.model_dump_json()))
    else:
        row.value = doc.model_dump_json()
