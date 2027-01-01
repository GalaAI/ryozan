"""Small, dependency-free word matching shared by memory, knowledge and tool choice."""

from __future__ import annotations

import re
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from collections.abc import Iterable

_WORD = re.compile(r"[a-z0-9]+")
_STOP = frozenset(
    [
        "a",
        "about",
        "after",
        "all",
        "also",
        "am",
        "an",
        "and",
        "any",
        "are",
        "as",
        "at",
        "be",
        "been",
        "before",
        "but",
        "by",
        "can",
        "could",
        "did",
        "do",
        "does",
        "for",
        "from",
        "get",
        "got",
        "had",
        "has",
        "have",
        "he",
        "her",
        "here",
        "him",
        "his",
        "how",
        "i",
        "if",
        "in",
        "into",
        "is",
        "it",
        "its",
        "just",
        "know",
        "let",
        "like",
        "me",
        "my",
        "need",
        "no",
        "not",
        "now",
        "of",
        "on",
        "or",
        "our",
        "out",
        "please",
        "she",
        "should",
        "show",
        "so",
        "some",
        "tell",
        "than",
        "that",
        "the",
        "their",
        "them",
        "then",
        "there",
        "these",
        "they",
        "this",
        "to",
        "up",
        "us",
        "want",
        "was",
        "we",
        "were",
        "what",
        "when",
        "where",
        "which",
        "who",
        "why",
        "will",
        "with",
        "would",
        "you",
        "your",
    ]
)
_SUFFIXES = ("ations", "ation", "ings", "ing", "ies", "ed", "es", "s")


def stem(word: str) -> str:
    """Fold plain English endings together so booking, booked and books match."""
    for suffix in _SUFFIXES:
        if word.endswith(suffix) and len(word) - len(suffix) >= 3:
            root = word[: -len(suffix)]
            return f"{root}y" if suffix == "ies" else root
    return word


def terms(text: str, *, limit: int = 40) -> list[str]:
    """Meaningful words of a text, stemmed, in order, without repeats."""
    found: dict[str, None] = {}
    for word in _WORD.findall((text or "").lower()):
        if len(word) < 2 or word in _STOP:
            continue
        found.setdefault(stem(word), None)
        if len(found) >= limit:
            break
    return list(found)


def overlap(query_terms: Iterable[str], text: str) -> float:
    """Share of the query's words that the text contains, from 0 to 1."""
    wanted = set(query_terms)
    if not wanted:
        return 0.0
    present = {stem(word) for word in _WORD.findall((text or "").lower())}
    return len(wanted & present) / len(wanted)
