"""
The website builder's agent: the owner says what they want and Gala changes the page.

The model never writes the page itself. It asks for small edits (`change_website`), and this module makes them on
a copy of the owner's document, one at a time, through the same checks as every save (studio_site.SiteDoc). An edit
that fails is told to the model, which may try once more. Nothing here saves or publishes: the builder shows the
result, the owner keeps or undoes it, and only the owner's own press puts a website live.

Facts stay the owner's. A price, a time of day, a percentage or a review that the owner has not said and the site
does not already hold is refused, whatever the model writes.
"""

import json
import re
from collections.abc import Awaitable, Callable
from typing import Any, get_args

from pydantic import BaseModel, ValidationError

from app.services.studio_site import PartKind, SiteDoc, SiteLook

MAX_ROUNDS = 3
MAX_EDITS = 24

# What each part is for, so the model picks well. The builder's own list is SITE_PARTS in packages/ui/src/site/model.ts.
PART_GUIDE: dict[str, str] = {
    "hero": "the opening: headline (blank shows the shop name), one line of words, a booking button, one photo",
    "story": "who the shop is: title, words, one photo",
    "words": "a headline and text about anything",
    "artists": "everyone who tattoos there; names and photos come from their profiles, so only the title is yours",
    "gallery": "a wall of photos: title and photos",
    "photo": "one full width photo with a line under it",
    "flash": "the newest published flash, filled in by the app: title and words",
    "booking": "asks people to book: title, words, button",
    "reviews": "what clients said: title and items (title is who said it, words is what they said)",
    "faq": "questions and answers: title and items (title is the question, words is the answer)",
    "visit": "address, phone and hours, filled in from Studio settings: title and words",
}
# A new part starts with the same headline and button as one added by hand.
PART_START: dict[str, dict[str, str]] = {
    "hero": {"button": "Book a session"},
    "story": {"title": "Our story"},
    "words": {"title": "Good to know"},
    "artists": {"title": "The artists"},
    "gallery": {"title": "Recent work"},
    "photo": {},
    "flash": {"title": "Flash you can claim"},
    "booking": {
        "title": "Book a session",
        "words": "Choose an artist, send your idea and pick a time.",
        "button": "Start a booking",
    },
    "reviews": {"title": "What clients say"},
    "faq": {"title": "Before you come in"},
    "visit": {"title": "Visit"},
}
WITH_PHOTO = {"hero", "story", "photo"}
WITH_ITEMS = {"reviews", "faq"}

_FACT = re.compile(
    r"\$\s?\d[\d,.]*|\b\d[\d,.]*\s?(?:dollars|bucks|%|percent)|\b\d{1,2}(?::\d{2})?\s?[ap]\.?m\b\.?", re.I
)


class SiteAgentTurn(BaseModel):
    role: str
    text: str


class SiteAgentResult(BaseModel):
    say: str
    site: SiteDoc | None = None
    changes: list[str] = []
    input_tokens: int = 0
    output_tokens: int = 0


class EditRefusedError(ValueError):
    """An edit that can't be made. The message goes to the model, which tells the owner or tries again."""


def _plain(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def _fact_key(text: str) -> str:
    return re.sub(r"[\s,.]|dollars|bucks|percent|%|\$", "", text.lower())


class _Editor:
    """The edits, made on one copy of the document. `known` is everything the owner has said or already published."""

    def __init__(self, site: SiteDoc, photos: list[str], known: str):
        self.doc: dict[str, Any] = site.model_dump()
        self.photos = {f"photo-{n}": url for n, url in enumerate(photos, 1)}
        self.known = known
        self.facts = {_fact_key(match) for match in _FACT.findall(known)}
        self.changes: list[str] = []

    # ── finding things ──
    def _page(self, name: Any) -> dict:
        wanted = str(name if name is not None else "").strip().strip("/").removeprefix("p/").lower()
        for page in self.doc["pages"]:
            if wanted in {page["slug"], page["name"].lower()} or (wanted == "home" and page["slug"] == ""):
                return page
        raise EditRefusedError(f"There is no page called {name}.")

    def _part(self, part_id: Any) -> tuple[dict, dict]:
        for page in self.doc["pages"]:
            for part in page["parts"]:
                if part["id"] == part_id:
                    return page, part
        raise EditRefusedError(f"There is no part with the id {part_id}.")

    def _name(self, part: dict) -> str:
        return part["title"] or part["kind"]

    # ── keeping facts the owner's ──
    def _own_words(self, text: Any) -> str:
        words = str(text or "").strip()
        for fact in _FACT.findall(words):
            if _fact_key(fact) not in self.facts:
                raise EditRefusedError(
                    f"The owner never said {fact}. Ask them for it, and leave it out until they answer."
                )
        return words

    def _items(self, kind: str, items: Any) -> list[dict]:
        if kind not in WITH_ITEMS:
            raise EditRefusedError("Only reviews and faq have items.")
        made = []
        for item in items or []:
            entry = {"title": self._own_words(item.get("title")), "words": self._own_words(item.get("words"))}
            if kind == "reviews" and _plain(entry["words"]) not in _plain(self.known):
                raise EditRefusedError("Reviews must be a client's own words. Ask the owner to paste the real review.")
            made.append(entry)
        return made

    def _fill(self, part: dict, edit: dict) -> None:
        for field in ("title", "words", "button"):
            if field in edit and edit[field] is not None:
                part[field] = self._own_words(edit[field])
        if edit.get("items") is not None:
            part["items"] = self._items(part["kind"], edit["items"])
        if edit.get("photos"):
            self._place_photos(part, edit["photos"])

    def _place_photos(self, part: dict, names: Any) -> None:
        urls = []
        for name in names if isinstance(names, list) else [names]:
            if name not in self.photos:
                raise EditRefusedError(f"There is no photo called {name}. Ask the owner to add one.")
            urls.append(self.photos[name])
        if part["kind"] == "gallery":
            part["photos"] += [url for url in urls if url not in part["photos"]]
        elif part["kind"] in WITH_PHOTO:
            part["photo"] = urls[0]
        else:
            raise EditRefusedError(f"A {part['kind']} part has no photo. Use hero, story, photo or gallery.")

    def _new_part(self, kind: Any) -> dict:
        if kind not in get_args(PartKind):
            raise EditRefusedError(f"There is no {kind} part. Choose one of: {', '.join(PART_GUIDE)}.")
        used = {part["id"] for page in self.doc["pages"] for part in page["parts"]}
        number = next(n for n in range(1, len(used) + 2) if f"{kind}-{n}" not in used)
        blank = {"title": "", "words": "", "button": "", "photo": "", "photos": [], "items": []}
        return {**blank, **PART_START[kind], "id": f"{kind}-{number}", "kind": kind}

    def _put(self, page: dict, part: dict, after: Any) -> None:
        if after in (None, ""):
            page["parts"].append(part)
        elif after == "top":
            page["parts"].insert(0, part)
        else:
            index = next((i for i, other in enumerate(page["parts"]) if other["id"] == after), None)
            if index is None:
                raise EditRefusedError(f"There is no part with the id {after} on {page['name']}.")
            page["parts"].insert(index + 1, part)

    # ── the edits ──
    def change_part(self, edit: dict) -> str:
        page, part = self._part(edit.get("part"))
        before = json.dumps(part)
        name = self._name(part)
        self._fill(part, edit)
        if json.dumps(part) == before:
            raise EditRefusedError("That part already says exactly that.")
        return f"Changed {name} on {page['name']}"

    def add_part(self, edit: dict) -> str:
        page = self._page(edit.get("page"))
        part = self._new_part(edit.get("kind"))
        self._fill(part, edit)
        self._put(page, part, edit.get("after"))
        return f"Added {self._name(part)} to {page['name']}"

    def remove_part(self, edit: dict) -> str:
        page, part = self._part(edit.get("part"))
        page["parts"].remove(part)
        return f"Took {self._name(part)} off {page['name']}"

    def move_part(self, edit: dict) -> str:
        page, part = self._part(edit.get("part"))
        target = self._page(edit["page"]) if edit.get("page") is not None else page
        page["parts"].remove(part)
        self._put(target, part, edit.get("after"))
        return f"Moved {self._name(part)}" + ("" if target is page else f" to {target['name']}")

    def take_photos_off(self, edit: dict) -> str:
        _, part = self._part(edit.get("part"))
        if not part["photo"] and not part["photos"]:
            raise EditRefusedError("That part has no photo.")
        part["photo"], part["photos"] = "", []
        return f"Took the photos off {self._name(part)}"

    def look(self, edit: dict) -> str:
        wanted = {key: edit[key] for key in SiteLook.model_fields if edit.get(key)}
        try:
            look = SiteLook.model_validate({**self.doc["look"], **wanted}).model_dump()
        except ValidationError as exc:
            raise EditRefusedError("Pick each look from the list in the tool.") from exc
        if look == self.doc["look"]:
            raise EditRefusedError("The website already looks like that.")
        self.doc["look"] = look
        return "Changed the look"

    def add_page(self, edit: dict) -> str:
        name = self._own_words(edit.get("name"))[:40]
        if not name:
            raise EditRefusedError("A page needs a name.")
        base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:34].strip("-") or "page"
        taken = {page["slug"] for page in self.doc["pages"]}
        slug = next(s for s in (base, *(f"{base}-{n}" for n in range(2, 99))) if s not in taken)
        self.doc["pages"].append({"slug": slug, "name": name, "parts": []})
        return f"Added the {name} page"

    def rename_page(self, edit: dict) -> str:
        page = self._page(edit.get("page"))
        old, page["name"] = page["name"], self._own_words(edit.get("name"))[:40]
        return f"Renamed {old} to {page['name']}"

    def remove_page(self, edit: dict) -> str:
        page = self._page(edit.get("page"))
        if page["slug"] == "":
            raise EditRefusedError("The home page has to stay.")
        self.doc["pages"].remove(page)
        return f"Took the {page['name']} page off"

    def run(self, edit: Any) -> str:
        """Make one edit, or leave the document as it was and say why not."""
        action = EDITS.get(edit.get("do")) if isinstance(edit, dict) else None
        if action is None:
            raise EditRefusedError(f"Each edit needs do: one of {', '.join(EDITS)}.")
        kept = json.dumps(self.doc)
        try:
            said = action(self, edit)
            SiteDoc.model_validate(self.doc)
        except EditRefusedError:
            self.doc = json.loads(kept)
            raise
        except (ValidationError, AttributeError, KeyError, TypeError, ValueError) as exc:
            self.doc = json.loads(kept)
            detail = exc.errors()[0]["msg"] if isinstance(exc, ValidationError) else "Check the fields in the tool."
            raise EditRefusedError(f"That edit does not fit the website. {detail}") from exc
        self.changes.append(said)
        return said


EDITS: dict[str, Callable[[_Editor, dict], str]] = {
    "change_part": _Editor.change_part,
    "add_part": _Editor.add_part,
    "remove_part": _Editor.remove_part,
    "move_part": _Editor.move_part,
    "take_photos_off": _Editor.take_photos_off,
    "look": _Editor.look,
    "add_page": _Editor.add_page,
    "rename_page": _Editor.rename_page,
    "remove_page": _Editor.remove_page,
}


def _choices(field: str) -> list[str]:
    return list(get_args(SiteLook.model_fields[field].annotation))


def site_tools() -> list[dict]:
    text = {"type": "string"}
    return [
        {
            "type": "function",
            "function": {
                "name": "change_website",
                "description": "Make edits to the website, in order. The owner sees them at once and can undo them.",
                "parameters": {
                    "type": "object",
                    "required": ["edits"],
                    "properties": {
                        "edits": {
                            "type": "array",
                            "maxItems": MAX_EDITS,
                            "items": {
                                "type": "object",
                                "required": ["do"],
                                "properties": {
                                    "do": {"type": "string", "enum": list(EDITS)},
                                    "part": {**text, "description": "id of the part to change, remove or move"},
                                    "page": {**text, "description": "page name; needed for add_part and page edits"},
                                    "kind": {"type": "string", "enum": list(PART_GUIDE)},
                                    "after": {**text, "description": "id of the part it goes after, or top"},
                                    "name": {**text, "description": "page name for add_page and rename_page"},
                                    "title": text,
                                    "words": {**text, "description": "plain text; a blank line starts a paragraph"},
                                    "button": text,
                                    "items": {
                                        "type": "array",
                                        "description": "the whole list for a reviews or faq part",
                                        "items": {"type": "object", "properties": {"title": text, "words": text}},
                                    },
                                    "photos": {"type": "array", "items": text, "description": "names like photo-1"},
                                    **{
                                        field: {"type": "string", "enum": _choices(field)}
                                        for field in SiteLook.model_fields
                                    },
                                },
                            },
                        }
                    },
                },
            },
        }
    ]


def _outline(site: SiteDoc) -> str:
    pages = []
    for page in site.pages:
        parts = []
        for part in page.parts:
            entry: dict[str, Any] = {"id": part.id, "kind": part.kind}
            entry |= {key: getattr(part, key) for key in ("title", "words", "button") if getattr(part, key)}
            if part.items:
                entry["items"] = [item.model_dump() for item in part.items]
            if part.photo or part.photos:
                entry["photos_on_it"] = len(part.photos) or 1
            parts.append(entry)
        pages.append({"page": page.name, "parts": parts})
    return json.dumps({"look": site.look.model_dump(), "pages": pages}, ensure_ascii=False)


def site_prompt(site: SiteDoc, facts: dict[str, Any], page: str, part: str | None, photos: list[str]) -> str:
    kinds = "\n".join(f"- {kind}: {about}" for kind, about in PART_GUIDE.items())
    focus = f"They pressed the part {part}, so they mean that part unless they say otherwise." if part else ""
    attached = f"They attached {', '.join(f'photo-{n}' for n in range(1, len(photos) + 1))}." if photos else ""
    return f"""You are Gala. You build a tattoo studio's website with its owner, who is not technical.
When they ask for a change, make it with change_website, then say in one or two short plain sentences what you did.
Do what they asked and nothing more. Do not describe a change you did not make.

Never make up a fact. Prices, hours, dates, reviews, awards, years in business, health claims and anything about a
real person come from the owner or from the facts below. When one is missing, ask for it in one short question.
You can word an introduction, a headline or common questions yourself, without facts you were not given.
Address, phone and hours live in Studio settings, and the visit part shows them. Say so if they ask to change those.
You cannot publish. The owner presses Publish when they like it.
If they want something the parts below cannot do, say so plainly and offer the closest thing you can do.
Write the website and your answers in the owner's language, in plain words, with no markdown and no dashes as
punctuation.

Parts:
{kinds}

The shop's facts: {json.dumps({key: value for key, value in facts.items() if value}, ensure_ascii=False)}
The website now, as data: {_outline(site)}
They are looking at the page {page}. {focus} {attached}""".strip()


async def ask_site_agent(
    *,
    complete: Callable[[str, list[dict], list[dict]], Awaitable[dict]],
    site: SiteDoc,
    facts: dict[str, Any],
    message: str,
    history: list[SiteAgentTurn],
    page: str,
    part: str | None,
    photos: list[str],
) -> SiteAgentResult:
    """One request from the owner. `complete(system, messages, tools)` is one model call."""
    said = [turn.text for turn in history if turn.role == "user"] + [message]
    # Only the owner's words count as known, never the agent's own earlier answers.
    known = "\n".join([*said, json.dumps(facts, ensure_ascii=False), _outline(site)])
    editor = _Editor(site, photos, known)
    messages: list[dict] = [{"role": turn.role, "content": turn.text} for turn in history]
    messages.append({"role": "user", "content": message})
    system = site_prompt(site, facts, page, part, photos)
    result = SiteAgentResult(say="")
    refused = ""

    for _ in range(MAX_ROUNDS):
        answer = await complete(system, messages, site_tools())
        usage = answer.get("usage") or {}
        result.input_tokens += int(usage.get("prompt_tokens") or 0)
        result.output_tokens += int(usage.get("completion_tokens") or 0)
        turn = ((answer.get("choices") or [{}])[0] or {}).get("message") or {}
        calls = turn.get("tool_calls") or []
        result.say = str(turn.get("content") or "").strip()
        if not calls:
            break
        messages.append({"role": "assistant", "content": result.say, "tool_calls": calls})
        for call in calls:
            try:
                edits = json.loads((call.get("function") or {}).get("arguments") or "{}").get("edits")
            except (AttributeError, ValueError):
                edits = None
            notes = []
            for edit in edits[:MAX_EDITS] if isinstance(edits, list) else [None]:
                try:
                    notes.append(f"Done: {editor.run(edit)}")
                except EditRefusedError as exc:
                    refused = str(exc)
                    notes.append(f"Not done: {exc}")
            messages.append({"role": "tool", "tool_call_id": call.get("id"), "content": "\n".join(notes)})

    if editor.changes:
        result.site = SiteDoc.model_validate(editor.doc)
        result.changes = editor.changes
        result.say = result.say or "Done. Have a look at the page."
    elif not result.say:
        result.say = "I could not make that change. Tell me a little more about what you want." if refused else ""
    return result
