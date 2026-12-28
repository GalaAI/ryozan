"""The website builder's agent: which edits it can make, and which facts it may not."""

import asyncio
import json
import re
import unittest
from pathlib import Path
from typing import get_args

from app.services import site_agent
from app.services.site_agent import SiteAgentTurn, ask_site_agent
from app.services.studio_site import PartKind, SiteDoc

MODEL = (Path(__file__).resolve().parents[2] / "packages/ui/src/site/model.ts").read_text(encoding="utf-8")


def _site():
    return SiteDoc.model_validate(
        {
            "version": 1,
            "pages": [
                {
                    "slug": "",
                    "name": "Home",
                    "parts": [
                        {"id": "hero-1", "kind": "hero", "words": "Walk ins on Friday"},
                        {"id": "booking-1", "kind": "booking", "title": "Book a session"},
                    ],
                }
            ],
        }
    )


def _calls(*edits):
    return {
        "choices": [
            {
                "message": {
                    "content": "",
                    "tool_calls": [
                        {
                            "id": "c1",
                            "function": {"name": "change_website", "arguments": json.dumps({"edits": list(edits)})},
                        }
                    ],
                }
            }
        ],
        "usage": {"prompt_tokens": 10, "completion_tokens": 5},
    }


def _says(text):
    return {
        "choices": [{"message": {"content": text}}],
        "usage": {"prompt_tokens": 10, "completion_tokens": 5},
    }


def _ask(*answers, message="Change it", **over):
    seen = []
    queue = list(answers)

    async def complete(system, messages, tools):
        seen.append((system, list(messages), tools))
        return queue.pop(0)

    result = asyncio.run(
        ask_site_agent(
            complete=complete,
            site=over.pop("site", _site()),
            facts={"name": "Copper Heron"},
            message=message,
            history=over.pop("history", []),
            page="Home",
            part=over.pop("part", None),
            photos=over.pop("photos", []),
        )
    )
    return result, seen


class SiteAgentTests(unittest.TestCase):
    def test_edits_change_a_copy_and_are_listed(self):
        site = _site()
        result, _ = _ask(
            _calls(
                {"do": "look", "theme": "plaster"},
                {"do": "add_page", "name": "After care"},
                {"do": "add_part", "page": "After care", "kind": "faq", "items": [{"title": "Sun?", "words": "No."}]},
                {"do": "add_part", "page": "Home", "kind": "words", "title": "Hello", "after": "hero-1"},
                {"do": "move_part", "part": "booking-1", "after": "top"},
            ),
            _says("Done."),
            site=site,
        )
        self.assertEqual([part.id for part in result.site.pages[0].parts], ["booking-1", "hero-1", "words-1"])
        self.assertEqual(result.site.pages[1].slug, "after-care")
        self.assertEqual(result.site.look.theme, "plaster")
        self.assertEqual(len(result.changes), 5)
        self.assertEqual(site, _site())
        self.assertEqual((result.input_tokens, result.output_tokens), (20, 10))

    def test_a_price_or_hour_nobody_gave_is_refused(self):
        for words in ("Sleeves from $1,200", "Open until 9pm", "20% off", "150 dollars an hour"):
            result, seen = _ask(
                _calls({"do": "change_part", "part": "hero-1", "words": words}),
                _says("What do you charge?"),
            )
            self.assertIsNone(result.site, words)
            self.assertIn("Not done", seen[1][1][-1]["content"])

    def test_a_price_the_owner_gave_is_used(self):
        result, _ = _ask(
            _calls({"do": "change_part", "part": "hero-1", "words": "$150 an hour, open until 9 PM"}),
            _says("Done."),
            message="yes put that up",
            history=[SiteAgentTurn(role="user", text="We charge 150 dollars an hour and close at 9pm")],
        )
        self.assertEqual(result.site.pages[0].parts[0].words, "$150 an hour, open until 9 PM")

    def test_the_agents_own_words_do_not_become_facts(self):
        result, _ = _ask(
            _calls({"do": "change_part", "part": "hero-1", "words": "From $80"}),
            _says("What is your minimum?"),
            history=[SiteAgentTurn(role="assistant", text="Shall I say $80?")],
        )
        self.assertIsNone(result.site)

    def test_reviews_are_only_what_the_owner_pasted(self):
        review = {"title": "Dana", "words": "Best line work in town."}
        edit = {"do": "add_part", "page": "Home", "kind": "reviews", "items": [review]}
        made_up, _ = _ask(_calls(edit), _says("Paste a real one."))
        self.assertIsNone(made_up.site)
        pasted, _ = _ask(_calls(edit), _says("Done."), message='Dana said "best line work in town"')
        self.assertEqual(pasted.site.pages[0].parts[-1].items[0].title, "Dana")

    def test_photos_come_only_from_what_the_owner_attached(self):
        url = "https://cdn.example.test/a.jpg"
        used, _ = _ask(
            _calls({"do": "change_part", "part": "hero-1", "photos": ["photo-1"]}), _says("Done."), photos=[url]
        )
        self.assertEqual(used.site.pages[0].parts[0].photo, url)
        for photos, name in (([], "photo-1"), ([url], "https://evil.test/x.jpg"), (["javascript:alert(1)"], "photo-1")):
            result, _ = _ask(
                _calls({"do": "change_part", "part": "hero-1", "photos": [name]}), _says("No."), photos=photos
            )
            self.assertIsNone(result.site)

    def test_a_bad_edit_leaves_the_good_ones(self):
        result, _ = _ask(
            _calls(
                {"do": "remove_page", "page": "Home"},
                {"do": "remove_part", "part": "nope"},
                {"do": "publish"},
                {"do": "add_part", "page": "Home", "kind": "script"},
                "not an edit",
                {"do": "change_part", "part": "hero-1", "title": "x" * 500},
                {"do": "change_part", "part": "hero-1", "title": "Copper Heron"},
            ),
            _says("Done."),
        )
        self.assertEqual(result.changes, ["Changed hero on Home"])
        self.assertEqual(result.site.pages[0].parts[0].title, "Copper Heron")

    def test_a_question_changes_nothing_and_a_loop_ends(self):
        result, _ = _ask(_says("What are your hours?"))
        self.assertEqual((result.site, result.changes, result.say), (None, [], "What are your hours?"))
        again = _calls({"do": "look", "theme": "ink"})
        looped, seen = _ask(again, again, again)
        self.assertEqual(len(seen), site_agent.MAX_ROUNDS)
        self.assertIsNone(looped.site)
        self.assertTrue(looped.say)

    def test_the_part_they_pressed_reaches_the_model(self):
        _, seen = _ask(_says("Ok."), part="hero-1")
        self.assertIn("They pressed the part hero-1", seen[0][0])

    def test_the_part_lists_match_the_builder(self):
        self.assertEqual(set(site_agent.PART_GUIDE), set(get_args(PartKind)))
        for kind, start in site_agent.PART_START.items():
            block = re.search(rf"\n  {kind}: \{{(.*?)\n  \}}|\n  {kind}: \{{(.*?)\}},\n", MODEL, re.S)
            self.assertIsNotNone(block, kind)
            text = block.group(1) or block.group(2)
            for value in start.values():
                self.assertIn(value, text)


if __name__ == "__main__":
    unittest.main()
