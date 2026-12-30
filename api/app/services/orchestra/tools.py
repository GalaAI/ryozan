"""Give the model a short, relevant tool list, and a way to load the rest."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from app.services.orchestra.text import overlap, terms

FIND_TOOLS = "find_tools"

FIND_TOOLS_SPEC: dict[str, Any] = {
    "type": "function",
    "function": {
        "name": FIND_TOOLS,
        "description": (
            "Load more of your own approved tools. Call this when the tools you can see do not cover the request, "
            "before you say that something cannot be done. The matching tools can be used straight after."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "need": {"type": "string", "description": "What you need to do, in a few plain words"},
            },
            "required": ["need"],
        },
    },
}


def _name(tool: dict[str, Any]) -> str:
    return str(tool["function"]["name"])


def _score(tool: dict[str, Any], query_terms: list[str]) -> float:
    name = _name(tool).replace("_", " ")
    return 3 * overlap(query_terms, name) + overlap(query_terms, str(tool["function"].get("description") or ""))


@dataclass
class ToolBelt:
    """Every tool this agent and account may use, and the ones the model sees now."""

    allowed: list[dict[str, Any]]
    active: list[dict[str, Any]] = field(default_factory=list)

    @classmethod
    def choose(
        cls,
        allowed: list[dict[str, Any]],
        query: str,
        *,
        pinned: set[str] | None = None,
        limit: int = 40,
    ) -> ToolBelt:
        if len(allowed) <= limit:
            return cls(allowed=allowed, active=list(allowed))
        keep = pinned or set()
        query_terms = terms(query)
        order = sorted(
            range(len(allowed)),
            key=lambda index: (_name(allowed[index]) not in keep, -_score(allowed[index], query_terms), index),
        )
        chosen = sorted(order[:limit])
        return cls(allowed=allowed, active=[allowed[index] for index in chosen])

    def for_model(self) -> list[dict[str, Any]]:
        if len(self.active) >= len(self.allowed):
            return list(self.active)
        return [*self.active, FIND_TOOLS_SPEC]

    def names(self) -> set[str]:
        return {_name(tool) for tool in self.allowed}

    def load(self, need: str, *, limit: int = 12) -> str:
        """Activate the best matches for a need and describe them to the model."""
        query_terms = terms(need)
        seen = {_name(tool) for tool in self.active}
        ranked = sorted(self.allowed, key=lambda tool: -_score(tool, query_terms))
        found = [tool for tool in ranked if _score(tool, query_terms) > 0][:limit]
        if not found:
            return "No approved tool matches that. Say plainly that this is outside what you can do here."
        self.active.extend(tool for tool in found if _name(tool) not in seen)
        lines = [f"- {_name(tool)}: {str(tool['function'].get('description') or '')[:160]}" for tool in found]
        return "These tools are ready to use now:\n" + "\n".join(lines)
