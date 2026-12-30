"""One agent turn: ask the model, run its tools, check its claims, return the reply."""

from __future__ import annotations

import asyncio
import json
import logging
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any

from app.services.orchestra.tools import FIND_TOOLS, ToolBelt

if TYPE_CHECKING:
    from collections.abc import Awaitable, Callable

logger = logging.getLogger("app.orchestra")

MAX_ITERATIONS = 8
MAX_TOKENS = 2048
RESULT_CHARS = 12000


@dataclass
class ToolOutcome:
    """What one tool did. `receipts` are the actions it proves, its own name when left empty."""

    text: str
    components: list[dict[str, Any]] = field(default_factory=list)
    status: str = "succeeded"
    receipts: tuple[str, ...] | None = None


@dataclass
class TurnResult:
    text: str = ""
    finish: str = "answered"  # answered | empty | exhausted
    tool_calls: list[dict[str, Any]] = field(default_factory=list)
    components: list[dict[str, Any]] = field(default_factory=list)
    succeeded: set[str] = field(default_factory=set)
    input_tokens: int = 0
    output_tokens: int = 0
    iterations: int = 0
    replaced_claim: str | None = None


def _arguments(raw: Any) -> dict[str, Any] | None:
    if isinstance(raw, dict):
        return raw
    try:
        parsed = json.loads(raw or "{}")
    except (TypeError, ValueError):
        return None
    return parsed if isinstance(parsed, dict) else None


async def run_turn(
    *,
    call_model: Callable[[list[dict[str, Any]], list[dict[str, Any]]], Awaitable[Any]],
    execute: Callable[[str, dict[str, Any]], Awaitable[ToolOutcome]],
    messages: list[dict[str, Any]],
    belt: ToolBelt,
    find_claim: Callable[[str, set[str]], str | None],
    claim_replacement: str,
    can_run_together: Callable[[str], bool] = lambda _name: False,
    max_iterations: int = MAX_ITERATIONS,
) -> TurnResult:
    """Run the loop until the model answers. Errors from `call_model` go to the caller."""
    result = TurnResult()
    corrected = False

    async def run_one(name: str, raw_arguments: Any) -> tuple[dict[str, Any], ToolOutcome]:
        arguments = _arguments(raw_arguments)
        if arguments is None:
            return {}, ToolOutcome("Tool error: the arguments were not valid JSON. Send them again.", status="failed")
        if name == FIND_TOOLS:
            return arguments, ToolOutcome(belt.load(str(arguments.get("need") or "")), receipts=())
        try:
            return arguments, await execute(name, arguments)
        except Exception as exc:
            logger.warning("Tool failed tool=%s error=%s", name, type(exc).__name__)
            return arguments, ToolOutcome(f"Tool error: {str(exc)[:300]}", status="failed")

    for iteration in range(max_iterations):
        result.iterations = iteration + 1
        response = await call_model(messages, belt.for_model())
        payload = response if isinstance(response, dict) else {}
        usage = payload.get("usage") or {}
        result.input_tokens += int(usage.get("prompt_tokens") or 0)
        result.output_tokens += int(usage.get("completion_tokens") or 0)
        choices = payload.get("choices") or []
        first = choices[0] if choices and isinstance(choices[0], dict) else {}
        reply = first.get("message") if isinstance(first.get("message"), dict) else {}
        calls = reply.get("tool_calls") or []
        content = reply.get("content")
        text = content.strip() if isinstance(content, str) else ""

        if not calls:
            if not text or text.lower().startswith("loading"):
                result.finish = "empty"
                return result
            claim = find_claim(text, result.succeeded)
            if claim and not corrected and iteration + 1 < max_iterations:
                # One chance to do the work or to say plainly that it is not done.
                corrected = True
                messages.append({"role": "assistant", "content": text})
                messages.append(
                    {
                        "role": "user",
                        "content": (
                            f"[Automatic check, not the person] Your reply claims an action ({claim}) that no tool "
                            "receipt in this turn supports. If the person asked for it and you have the tool, run it now. "
                            "Otherwise rewrite the reply so it says what is and is not done, and do not mention this check."
                        ),
                    }
                )
                continue
            if claim:
                result.replaced_claim = claim
                text = claim_replacement
            result.text = text
            return result

        messages.append({"role": "assistant", "content": text, "tool_calls": calls})
        jobs = [
            (
                str((call.get("function") or {}).get("name") or "unknown_tool"),
                (call.get("function") or {}).get("arguments"),
            )
            for call in calls
        ]
        if len(jobs) > 1 and all(can_run_together(name) for name, _ in jobs):
            outcomes = list(await asyncio.gather(*(run_one(name, raw) for name, raw in jobs)))
        else:
            outcomes = [await run_one(name, raw) for name, raw in jobs]

        for call, (name, _raw), (arguments, outcome) in zip(calls, jobs, outcomes, strict=True):
            if outcome.status == "succeeded":
                result.succeeded.update((name,) if outcome.receipts is None else outcome.receipts)
            elif outcome.receipts:
                result.succeeded.update(outcome.receipts)
            result.components.extend(outcome.components)
            result.tool_calls.append(
                {"tool": name, "input": arguments, "status": outcome.status, "result": outcome.text[:200]}
            )
            body = outcome.text
            if len(body) > RESULT_CHARS:
                body = f"{body[:RESULT_CHARS]}\n[Cut here. Ask for a narrower result to see the rest.]"
            messages.append({"role": "tool", "tool_call_id": call.get("id"), "content": body})
        if iteration + 2 == max_iterations:
            messages[-1]["content"] += "\n[No more tool calls are available. Answer now with what you have.]"

    result.finish = "exhausted"
    return result
