"""The booking and reply cards an agent can show: who may ask, and that neither one acts."""

import os
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

os.environ.setdefault("APP_ENV", "test")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.api.v1.endpoints import gala_chat  # noqa: E402
from app.services import agent_cards  # noqa: E402


def _staff(role="artist"):
    return SimpleNamespace(id=uuid4(), role=role, proxy_for=None)


def _booking(status="pending"):
    return SimpleNamespace(
        id=uuid4(), guest_name="Dana Cole", description="Fern", status=status,
        preferred_date=None, preferred_time=None, reference_code="BKG-1",
    )  # fmt: skip


def _db(*results):
    db = MagicMock()
    db.execute = AsyncMock(side_effect=results)
    return db


def _scalars(rows):
    return MagicMock(scalars=MagicMock(return_value=MagicMock(all=MagicMock(return_value=rows))))


def _rows(rows):
    return MagicMock(all=MagicMock(return_value=rows))


class AgentCardTests(unittest.IsolatedAsyncioTestCase):
    def test_every_staff_agent_has_the_cards_and_clients_never_do(self):
        for name in agent_cards.CARD_HANDLERS:
            for agent, profile in gala_chat.AGENT_PROFILES.items():
                for role in profile["allowed_roles"]:
                    self.assertEqual(
                        gala_chat.tool_allowed_for_role(agent, name, role), role != "collector", (agent, role)
                    )
            self.assertIn(name, gala_chat.TOOL_SCOPES)

    async def test_an_artist_sees_only_their_own_requests(self):
        db, artist = _db(_scalars([_booking()])), _staff()
        text, cards = await agent_cards.show_booking({}, artist, db)
        query = str(db.execute.await_args.args[0])
        self.assertIn("artist_id =", query)
        self.assertEqual([card["type"] for card in cards], ["booking-card"])
        self.assertIn("nothing is approved yet", text)

    async def test_a_named_client_with_a_request_waiting_gets_only_that_card(self):
        waiting = _booking()
        db = _db(_scalars([waiting, _booking("completed")]))
        _, cards = await agent_cards.show_booking({"client": "Dana"}, _staff("founder"), db)
        self.assertEqual([card["data"]["booking_id"] for card in cards], [str(waiting.id)])

    async def test_a_reply_goes_on_a_card_and_is_not_sent(self):
        conversation = SimpleNamespace(id=uuid4(), name=None)
        client = SimpleNamespace(id=uuid4(), name="Dana Cole", email="dana@example.com")
        db = _db(_rows([(conversation, client)]))
        text, cards = await agent_cards.draft_reply({"client": "Dana", "text": "See you Friday."}, _staff(), db)
        self.assertIn("NOT sent", text)
        self.assertEqual([card["type"] for card in cards], ["reply-card"])
        data = cards[0]["data"]
        # The id lets a card that was already pressed stay "sent" when the chat is opened again.
        self.assertTrue(data.pop("id"))
        self.assertEqual(
            data, {"conversation_id": str(conversation.id), "name": "Dana Cole", "draft": "See you Friday."}
        )
        db.add.assert_not_called()
        db.commit.assert_not_called()

    async def test_two_clients_with_one_name_are_told_apart(self):
        people = [SimpleNamespace(id=uuid4(), name="Dana Cole", email=f"dana{n}@example.com") for n in (1, 2)]
        db = _db(_rows([(SimpleNamespace(id=uuid4(), name=None), person) for person in people]))
        text, cards = await agent_cards.draft_reply({"client": "Dana", "text": "Hi"}, _staff(), db)
        self.assertEqual(cards, [])
        self.assertIn("dana1@example.com", text)
        self.assertIn("dana2@example.com", text)

    def test_a_typed_wildcard_is_a_literal(self):
        self.assertEqual(agent_cards._like("50%_"), "%50\\%\\_%")


if __name__ == "__main__":
    unittest.main()
