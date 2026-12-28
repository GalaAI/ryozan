"""Which artist a client's waiver belongs to, so that artist can see it and sign their part.

The public waiver (/waiver/submit) stores the chosen artist as data_json["artist_id"]. The waiver link
the shop sends (/documents/form/{token}) stored only the artist the client picked, as a slug or a name in
data_json["artist_name"], so the chosen artist was told to countersign but could neither list the waiver
nor sign it. New link waivers now store artist_id too; waiver_assigned_to also matches the slug, so
waivers filed before that change reach their artist without a data migration. A display name is never
enough, since two people can share one.
"""

from __future__ import annotations

import json
from typing import TYPE_CHECKING, Any

from sqlalchemy import func, or_

from app.models.document import DocumentInstance

if TYPE_CHECKING:
    from sqlalchemy.sql.elements import ColumnElement

# Keys a waiver uses to name its artist, in the order they are trusted.
ARTIST_NAME_KEYS = ("artist_slug", "artist_name")


def _norm(value: Any) -> str:
    return str(value or "").strip().lower()


def waiver_data(instance: DocumentInstance) -> dict[str, Any]:
    try:
        data = json.loads(instance.data_json) if instance.data_json else {}
    except (TypeError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def waiver_assigned_to(data: dict[str, Any], user: Any) -> bool:
    """True when this waiver names `user` as its artist, by id or (for older link waivers) slug."""
    user_id = str(getattr(user, "id", "") or "")
    artist_id = str(data.get("artist_id") or "")
    if artist_id:
        return artist_id == user_id
    # Slugs are unique; display names are not, so a name alone never grants access.
    slug = _norm(getattr(user, "slug", None))
    return bool(slug) and any(_norm(data.get(key)) == slug for key in ARTIST_NAME_KEYS)


def assigned_artist_clause(user: Any) -> ColumnElement[bool]:
    """SQL prefilter for the waivers that may name `user` as their artist.

    Matches the id anywhere in data_json (as before) or the slug as the stored artist value. The slug
    match ignores case, like waiver_assigned_to, so a waiver filed as "Kelton-Cox" still lists for
    kelton-cox. Callers that act on a single waiver still confirm with waiver_assigned_to.
    """
    clauses = [DocumentInstance.data_json.contains(str(user.id))]
    slug = _norm(getattr(user, "slug", None))
    if slug:
        lowered = func.lower(DocumentInstance.data_json)
        for key in ARTIST_NAME_KEYS:
            clauses.append(lowered.contains(json.dumps({key: slug})[1:-1]))
    return or_(*clauses)
