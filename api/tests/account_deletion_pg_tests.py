"""
Account deletion against real Postgres, because foreign keys decide whether it works.

Pins: a client can delete themselves over HTTP even with bookings and messages on
record; nothing personal is left; the studio keeps the appointment; the old session
and password die; the email is free again; the last owner is stopped; a wrong
password deletes nothing.
"""

import json
import unittest
from datetime import UTC, datetime
from unittest import mock
from uuid import uuid4

import httpx
from fastapi import FastAPI
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api.v1.router import api_router
from app.constants.status import BookingStatus
from app.core import legacy_env
from app.core.database import Base, get_db
from app.core.rate_limit import limiter
from app.core.security import create_user_access_token, hash_password
from app.models.booking import Booking
from app.models.message import Conversation, Message
from app.models.notification import Notification
from app.models.push_subscription import PushSubscription
from app.models.user import User

TEST_DATABASE_URL = legacy_env.getenv("RYOZAN_TEST_DATABASE_URL", "")
if TEST_DATABASE_URL.startswith("postgresql://"):
    TEST_DATABASE_URL = TEST_DATABASE_URL.replace("postgresql://", "postgresql+asyncpg://", 1)

PASSWORD = "correct-horse-9"
URL = "/api/v1/users/me/deletion"


@unittest.skipUnless(TEST_DATABASE_URL, "set RYOZAN_TEST_DATABASE_URL to run account deletion on Postgres")
class AccountDeletionTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.schema = f"account_deletion_test_{uuid4().hex}"
        self.admin = create_async_engine(TEST_DATABASE_URL)
        async with self.admin.begin() as connection:
            await connection.execute(text(f'CREATE SCHEMA "{self.schema}"'))
        self.engine = create_async_engine(
            TEST_DATABASE_URL, connect_args={"server_settings": {"search_path": self.schema}}
        )
        self.sessions = async_sessionmaker(self.engine, expire_on_commit=False)
        self.addAsyncCleanup(self._drop)
        async with self.engine.begin() as connection:
            await connection.run_sync(Base.metadata.create_all)

        async def _db():
            async with self.sessions() as session:
                yield session

        app = FastAPI()
        app.state.limiter = limiter
        app.include_router(api_router, prefix="/api/v1")
        app.dependency_overrides[get_db] = _db
        limiter.reset()
        self.http = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")
        self.addAsyncCleanup(self.http.aclose)

        self.owner = self._user("founder", "Rae Owner")
        self.client = self._user("collector", "Sam Client")
        async with self.sessions() as db:
            db.add_all([self.owner, self.client])
            await db.commit()

    async def _drop(self):
        await self.engine.dispose()
        async with self.admin.begin() as connection:
            await connection.execute(text(f'DROP SCHEMA "{self.schema}" CASCADE'))
        await self.admin.dispose()

    @staticmethod
    def _user(role: str, name: str) -> User:
        return User(
            email=f"{role}-{uuid4().hex[:8]}@example.com",
            name=name,
            role=role,
            phone="555-0100",
            password_hash=hash_password(PASSWORD),
            password_state="user_set",
            password_changed_at=datetime.now(UTC),
            email_verified_at=datetime.now(UTC),
        )

    @staticmethod
    def _auth(user: User) -> dict[str, str]:
        return {"Authorization": f"Bearer {create_user_access_token(user)}"}

    async def _seed_history(self) -> tuple:
        async with self.sessions() as db:
            idea = Booking(
                client_id=self.client.id,
                artist_id=self.owner.id,
                status=BookingStatus.PENDING,
                description="Snake on my ribs",
                guest_phone="555-0100",
            )
            booked = Booking(
                client_id=self.client.id,
                artist_id=self.owner.id,
                status=BookingStatus.CONFIRMED,
                description="Rose on forearm",
                guest_name="Sam Client",
            )
            thread = Conversation(created_by=self.client.id)
            db.add_all([idea, booked, thread])
            await db.flush()
            theirs = Message(conversation_id=thread.id, sender_id=self.client.id, content="My address is 1 Elm St")
            studio = Message(conversation_id=thread.id, sender_id=self.owner.id, content="See you Friday")
            phone = PushSubscription(user_id=self.client.id, endpoint="apns:" + "ab" * 32, p256dh="", auth="")
            db.add_all([theirs, studio, phone])
            await db.commit()
            return idea.id, booked.id, theirs.id, studio.id

    async def test_a_client_with_history_is_erased(self):
        idea_id, booked_id, theirs_id, studio_id = await self._seed_history()
        headers = self._auth(self.client)
        old_email = self.client.email

        terms = (await self.http.get(URL, headers=headers)).json()
        self.assertTrue(terms["can_delete"])
        self.assertTrue(terms["needs_password"])
        self.assertTrue(terms["kept_records"])

        response = await self.http.post(URL, headers=headers, json={"confirm": True, "password": PASSWORD})
        self.assertEqual(response.status_code, 204, response.text)

        async with self.sessions() as db:
            gone = await db.get(User, self.client.id)
            self.assertEqual(gone.name, "Deleted account")
            self.assertTrue(gone.email.endswith("@deleted.invalid"))
            self.assertIsNone(gone.phone)
            self.assertEqual((await db.get(Message, theirs_id)).content, "[Message removed: account deleted]")
            self.assertEqual((await db.get(Message, studio_id)).content, "See you Friday")
            idea = await db.get(Booking, idea_id)
            self.assertNotIn("Snake", idea.description)
            self.assertEqual(idea.status, BookingStatus.CANCELLED)
            self.assertIsNone(idea.guest_phone)
            booked = await db.get(Booking, booked_id)
            self.assertEqual((booked.description, booked.guest_name), ("Rose on forearm", "Sam Client"))
            self.assertEqual((await db.execute(select(PushSubscription))).scalars().all(), [])
            notice = (await db.execute(select(Notification))).scalars().one()
            self.assertEqual(notice.user_id, self.owner.id)
            self.assertIn("Sam Client", notice.body)
            # The address is free for a new account.
            db.add(User(email=old_email, name="Sam again", role="collector", password_hash="x"))
            await db.commit()

        self.assertEqual((await self.http.get("/api/v1/auth/me", headers=headers)).status_code, 401)

    async def test_their_own_photos_go_and_nobody_elses(self):
        me, studio = self.client.id, self.owner.id
        thread = uuid4()
        chat = f"courier/threads/{thread}/{me}/{'a' * 32}.jpg"
        other_chat = f"courier/threads/{thread}/{studio}/{'b' * 32}.jpg"
        base = "https://assets.example.com/"
        both, idea_only = "bookings/uploads/both.jpg", "bookings/uploads/idea.jpg"
        flash = f"flash/{studio}/2026-12/dragon.jpg"
        async with self.sessions() as db:
            client = await db.get(User, me)
            client.avatar_url = f"{base}avatars/{me}/face.jpg"
            conversation = Conversation(id=thread, created_by=me)
            db.add_all(
                [
                    conversation,
                    Booking(
                        client_id=me,
                        artist_id=studio,
                        status=BookingStatus.PENDING,
                        description="Dragon",
                        reference_urls=json.dumps([base + both, base + idea_only, base + flash]),
                    ),
                    Booking(
                        client_id=me,
                        artist_id=studio,
                        status=BookingStatus.CONFIRMED,
                        description="Rose",
                        reference_urls=json.dumps([base + both]),
                    ),
                ]
            )
            await db.flush()
            db.add(
                Message(
                    conversation_id=thread,
                    sender_id=me,
                    content="",
                    metadata_json=json.dumps({"attachments": [{"key": chat}, {"key": other_chat}]}),
                )
            )
            await db.commit()
        deleted = mock.AsyncMock(return_value=True)
        with (
            mock.patch("app.api.v1.endpoints.users.delete_object", deleted),
            mock.patch("app.services.storage._r2_key_from_reference", lambda ref: ref.partition(base)[2] or None),
        ):
            response = await self.http.post(
                URL, headers=self._auth(self.client), json={"confirm": True, "password": PASSWORD}
            )
        self.assertEqual(response.status_code, 204, response.text)
        self.assertEqual(
            sorted(call.args[0] for call in deleted.await_args_list),
            sorted([f"avatars/{me}/face.jpg", idea_only, chat]),
        )

    async def test_a_wrong_password_deletes_nothing(self):
        for password in (None, "wrong"):
            response = await self.http.post(
                URL, headers=self._auth(self.client), json={"confirm": True, "password": password}
            )
            self.assertEqual(response.status_code, 403)
        async with self.sessions() as db:
            self.assertEqual((await db.get(User, self.client.id)).name, "Sam Client")

    async def test_the_last_owner_is_stopped_and_a_second_owner_is_not(self):
        headers = self._auth(self.owner)
        terms = (await self.http.get(URL, headers=headers)).json()
        self.assertFalse(terms["can_delete"])
        self.assertIn("only owner", terms["blocked_reason"])
        response = await self.http.post(URL, headers=headers, json={"confirm": True, "password": PASSWORD})
        self.assertEqual(response.status_code, 409)

        async with self.sessions() as db:
            db.add(self._user("founder", "Second Owner"))
            await db.commit()
        response = await self.http.post(URL, headers=headers, json={"confirm": True, "password": PASSWORD})
        self.assertEqual(response.status_code, 204, response.text)

    async def test_a_report_reaches_the_owner(self):
        response = await self.http.post(
            "/api/v1/users/me/report",
            headers=self._auth(self.client),
            json={"subject": "message", "details": "This was rude"},
        )
        self.assertEqual(response.status_code, 201, response.text)
        async with self.sessions() as db:
            notice = (await db.execute(select(Notification))).scalars().one()
            self.assertEqual((notice.user_id, notice.body), (self.owner.id, "This was rude"))


if __name__ == "__main__":
    unittest.main()
