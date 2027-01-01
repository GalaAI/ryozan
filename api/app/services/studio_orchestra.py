"""This studio's side of the Orchestra: what it knows and who a reply may not promise for.

The shared machinery is in app.services.orchestra and names no studio. Everything here
comes from settings or from the studio's own records, so an install needs no code change.
"""

from __future__ import annotations

import logging
import re
from typing import TYPE_CHECKING, Any

from sqlalchemy import or_, select

from app.core.config import get_settings
from app.models.document import DocumentInstance
from app.models.response_template import ResponseTemplate
from app.services.ai_routing import STAFF_ROLES
from app.services.orchestra import knowledge
from app.services.orchestra.claims import ClaimPolicy
from app.services.scroll_archive import OWNER_ARCHIVE_CATEGORY

if TYPE_CHECKING:
    from sqlalchemy.ext.asyncio import AsyncSession

    from app.models.user import User

logger = logging.getLogger("ryozan.orchestra")

CLAIM_REPLACEMENT = (
    "I have not executed or confirmed that action because this turn produced no matching tool "
    "receipt. I can help with the next verified step, but I will not claim it is complete."
)
_PROMISED_BY = ("the owner", "the shop owner", "the shop", "the studio", "the team", "staff", "the manager")
_ATTACHED = re.compile(r"\n\n(?:Conversation evidence follows|Attached upload references:|\[User has selected )")
_TOPIC = re.compile(r"^#+\s*(?P<title>.+?)\s*$", re.MULTILINE)


def claim_policy(owner_name: str) -> ClaimPolicy:
    owner = owner_name.strip()
    return ClaimPolicy(promised_by=(*_PROMISED_BY, *((owner,) if owner else ())))


def person_words(message: str) -> str:
    """What the person typed, without the client messages or file names a portal page adds after it."""
    return _ATTACHED.split(message, maxsplit=1)[0]


def studio_details() -> str:
    """Where the studio is and when it opens, from the public site settings that are filled in."""
    settings = get_settings()
    known = (
        ("Address", settings.STUDIO_ADDRESS),
        ("Phone", settings.STUDIO_PHONE),
        ("Hours", settings.STUDIO_HOURS),
    )
    lines = [f"- {label}: {'; '.join(value.split(chr(10)))}" for label, value in known if value.strip()]
    return "\n".join(["Studio details:", *lines]) if lines else ""


def _studio_passages() -> list[knowledge.Passage]:
    settings = get_settings()
    found = knowledge.split_passages("About the studio", settings.STUDIO_STORY.replace("\\n", "\n"), "Studio website")
    text = settings.STUDIO_KNOWLEDGE.replace("\\n", "\n")
    # "## Aftercare" starts a topic. Text before the first heading is kept too.
    parts = _TOPIC.split(text)
    found.extend(knowledge.split_passages("Studio notes", parts[0], "Studio knowledge"))
    for title, body in zip(parts[1::2], parts[2::2], strict=True):
        found.extend(knowledge.split_passages(title, body, "Studio knowledge"))
    return found


async def _staff_passages(user: User, query: str, db: AsyncSession) -> list[knowledge.Passage]:
    """Scrolls this person may open, and the studio's saved replies."""
    match = knowledge.any_word_match(query, DocumentInstance.title, DocumentInstance.data_json, DocumentInstance.notes)
    if match is None:
        return []
    found: list[knowledge.Passage] = []
    scrolls = select(DocumentInstance.title, DocumentInstance.data_json, DocumentInstance.notes).where(
        or_(DocumentInstance.category == "scroll", DocumentInstance.category.like("scroll\\_%")), match[0]
    )
    # The same rule as the Scrolls page: owners see all, staff see their own, and
    # the owner archive is the founder's alone.
    if user.role not in {"founder", "admin"}:
        scrolls = scrolls.where(DocumentInstance.user_id == user.id)
    if user.role != "founder":
        scrolls = scrolls.where(DocumentInstance.category != OWNER_ARCHIVE_CATEGORY)
    for title, data_json, notes in (await db.execute(scrolls.order_by(match[1].desc()).limit(12))).all():
        text = "\n".join(part for part in (knowledge.plain_text(data_json), notes or "") if part)
        found.extend(knowledge.split_passages(title, text, "Scroll"))

    match = knowledge.any_word_match(query, ResponseTemplate.title, ResponseTemplate.body)
    replies = select(ResponseTemplate.title, ResponseTemplate.body).where(match[0]).order_by(match[1].desc()).limit(8)
    for title, body in (await db.execute(replies)).all():
        found.extend(knowledge.split_passages(title, body, "Saved reply"))
    return found


async def search_knowledge(user: User, query: str, db: Any, *, limit: int = 5) -> list[knowledge.Passage]:
    """The passages this person may read that best answer the question."""
    passages = _studio_passages()
    if user.role in STAFF_ROLES:
        try:
            # A savepoint, so a failed search can never spoil the reply's own transaction.
            async with db.begin_nested():
                passages.extend(await _staff_passages(user, query, db))
        except Exception as exc:
            logger.warning("Staff knowledge search failed: %s", type(exc).__name__)
    return knowledge.rank_passages(passages, query, limit=limit)
