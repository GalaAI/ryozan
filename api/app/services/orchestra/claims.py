"""Catch replies that say an action happened when no tool receipt shows it."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from collections.abc import Iterable

_SUBJECT = r"\b(?:i|we)(?:(?:\s+have|['’]ve)\s+(?!not\b)(?:(?:already|just|now)\s+)?|\s+(?:(?:already|just|now)\s+)?)"
_COMPLETED = re.compile(
    _SUBJECT + r"(?P<action>routed|sent|forwarded|emailed|messaged|texted|notified|contacted|escalated|saved|booked|"
    r"scheduled|rescheduled|confirmed|reserved|cancelled|canceled|refunded|posted|published)\b",
    re.IGNORECASE,
)
_REFUND = re.compile(
    _SUBJECT + r"(?:approved|issued|processed|sent)\s+(?:a|the|your)?\s*refund\b",
    re.IGNORECASE,
)
_CONDITION = re.compile(r"\b(?:once|after|when|if|before|until|unless|whether)\b", re.IGNORECASE)
_SENTENCE = re.compile(r"(?<=[.!?])\s+|\n+")

# What each claim needs as proof: part of the name of a tool that ran. A claim that is
# not listed has no in-app tool behind it, so it is never accepted.
_MESSAGES = r"(?:send|reply|notif)"
_FAMILIES: dict[str, str] = {
    **dict.fromkeys(
        ("routed", "sent", "forwarded", "emailed", "messaged", "texted", "notified", "contacted", "escalated"),
        _MESSAGES,
    ),
    "saved": r"(?:save|update|create)",
}
# A draft or a card to look at never proves that something went out.
_NEVER_A_RECEIPT = re.compile(r"(?:draft|_card$|^list_|status$|history$)")


@dataclass(frozen=True)
class ClaimPolicy:
    """The people a reply may not promise for, named by the host."""

    promised_by: tuple[str, ...] = ("the shop", "the team", "staff", "the manager")

    def future_pattern(self) -> re.Pattern[str]:
        people = "|".join(re.escape(name) for name in ("he", "she", "they", "we", *self.promised_by))
        return re.compile(
            rf"\b(?:{people})\s*(?:\s+will|['’]ll)\s+(?:review|reach out|contact|confirm|send|schedule|book|refund)\b",
            re.IGNORECASE,
        )


def _receipted(family: str, succeeded: Iterable[str]) -> bool:
    pattern = re.compile(family)
    return any(pattern.search(tool) and not _NEVER_A_RECEIPT.search(tool) for tool in succeeded)


def unsupported_claim(reply: str, succeeded: Iterable[str], policy: ClaimPolicy) -> str | None:
    """Name the first action the reply claims without a matching succeeded tool, or None."""
    tools = set(succeeded)
    if _REFUND.search(reply):
        return "refund"
    future = policy.future_pattern()
    for sentence in _SENTENCE.split(reply):
        # "Once you send it, the shop will review it" explains a process. A bare
        # "they will contact you" promises work that no in-app tool can start for someone else.
        if future.search(sentence) and not _CONDITION.search(sentence):
            return "future_action"
        for claim in _COMPLETED.finditer(sentence):
            action = claim.group("action").lower()
            family = _FAMILIES.get(action)
            if family is None or not _receipted(family, tools):
                return action
    return None
