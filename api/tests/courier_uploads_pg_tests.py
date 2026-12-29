"""A client sends photos from the app chat; the people in that chat, and nobody else, can open them (Postgres, real routes).

Runs when RYOZAN_TEST_DATABASE_URL points at a disposable database that DATABASE_URL also targets (the CI
Schema boot job sets both). Storage is a dictionary here; nothing outside the app is called.
"""

import io
import json
import os
import unittest
from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from PIL import Image

TEST_DATABASE_URL = os.environ.get("RYOZAN_TEST_DATABASE_URL", "")


def photo(fmt="JPEG"):
    out = io.BytesIO()
    Image.new("RGB", (80, 60), (90, 20, 120)).save(out, format=fmt)
    return out.getvalue()


@unittest.skipUnless(TEST_DATABASE_URL, "set RYOZAN_TEST_DATABASE_URL for the Courier upload proof")
class CourierUploadsEndToEnd(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        import httpx

        from app.api.v1.endpoints import conversations
        from app.core.database import engine
        from app.services import storage
        from main import _run_startup_migrations, app

        self.addAsyncCleanup(engine.dispose)
        await engine.dispose()
        await _run_startup_migrations()
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")
        self.addAsyncCleanup(self.client.aclose)

        self.stored = {}

        async def fake_r2(data, filename, mime_type, folder):
            self.stored[f"{folder}/{filename}"] = (data, mime_type)
            return storage._stored_reference(f"{folder}/{filename}")

        r2 = SimpleNamespace(
            R2_ACCOUNT_ID="acct",
            R2_ACCESS_KEY_ID="id",
            R2_SECRET_ACCESS_KEY="secret",
            R2_BUCKET_NAME="ryozan-assets",
            R2_PUBLIC_DOMAIN="assets.example.test",
        )
        for patcher in (
            patch.object(storage, "_upload_r2", fake_r2),
            patch.object(conversations, "stream_object", self._stream),
            patch.object(storage, "get_settings", return_value=r2),
            patch.object(conversations, "send_push_notification", AsyncMock()),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)
        await self._seed()

    async def _stream(self, key):
        async def pieces():
            yield self.stored[key][0]

        return pieces() if key in self.stored else None

    async def _save(self, who, message_id, index=0, *, thread=None):
        return await self.client.get(
            f"/api/v1/conversations/{thread or self.thread}/messages/{message_id}/files/{index}",
            headers=self.auth[who],
        )

    async def _seed(self):
        from app.core.database import async_session
        from app.core.security import create_user_access_token
        from app.models.message import Conversation, ConversationParticipant
        from app.models.user import User

        self.ids = {"client": uuid4(), "artist": uuid4(), "stranger": uuid4()}
        self.thread, self.other_thread = uuid4(), uuid4()
        self.auth = {}
        async with async_session() as db:
            for name, uid in self.ids.items():
                user = User(
                    id=uid,
                    email=f"{name}-{uid}@example.test",
                    password_hash="disabled",
                    name=f"Test {name.title()}",
                    role="artist" if name == "artist" else "collector",
                    email_verified_at=datetime.now(UTC),
                )
                db.add(user)
                self.auth[name] = {"Authorization": f"Bearer {create_user_access_token(user)}"}
            await db.flush()
            for thread, people in ((self.thread, ("client", "artist")), (self.other_thread, ("client", "stranger"))):
                db.add(Conversation(id=thread, name="Test thread", is_group=False, created_by=self.ids["client"]))
                await db.flush()
                for name in people:
                    db.add(ConversationParticipant(conversation_id=thread, user_id=self.ids[name], role="member"))
            await db.commit()
        self.addAsyncCleanup(self._cleanup)

    async def _cleanup(self):
        from sqlalchemy import delete

        from app.core.database import async_session
        from app.models.message import Conversation, ConversationParticipant, Message
        from app.models.notification import Notification
        from app.models.user import User

        threads, people = [self.thread, self.other_thread], list(self.ids.values())
        async with async_session() as db:
            await db.execute(delete(Notification).where(Notification.user_id.in_(people)))
            await db.execute(delete(Message).where(Message.conversation_id.in_(threads)))
            await db.execute(
                delete(ConversationParticipant).where(ConversationParticipant.conversation_id.in_(threads))
            )
            await db.execute(delete(Conversation).where(Conversation.id.in_(threads)))
            await db.execute(delete(User).where(User.id.in_(people)))
            await db.commit()

    async def _upload(self, who, data, *, thread=None, name="IMG_1.jpg"):
        return await self.client.post(
            f"/api/v1/conversations/{thread or self.thread}/attachments",
            files={"file": (name, data, "application/octet-stream")},
            headers=self.auth[who],
        )

    async def _send(self, who, attachments, *, thread=None, content="[Image: 2 photos]", message_type="image"):
        return await self.client.post(
            f"/api/v1/conversations/{thread or self.thread}/messages",
            json={
                "content": content,
                "message_type": message_type,
                "metadata_json": json.dumps({"attachments": attachments}),
            },
            headers=self.auth[who],
        )

    async def test_client_sends_photos_and_the_artist_can_open_them(self):
        first = await self._upload("client", photo())
        second = await self._upload("client", photo("HEIF"), name="IMG_2.HEIC")
        self.assertEqual((first.status_code, second.status_code), (201, 201), first.text + second.text)
        keys = [first.json()["key"], second.json()["key"]]
        self.assertEqual({self.stored[k][1] for k in keys}, {"image/jpeg"})

        sent = await self._send("client", [{"key": k} for k in keys])
        self.assertEqual(sent.status_code, 201, sent.text)

        for who in ("client", "artist"):
            with self.subTest(who=who):
                thread = await self.client.get(f"/api/v1/conversations/{self.thread}/messages", headers=self.auth[who])
                files = json.loads(thread.json()["messages"][0]["metadata_json"])["attachments"]
                self.assertEqual([f["name"] for f in files], ["Photo 1", "Photo 2"])
                for stored_key, file in zip(keys, files, strict=True):
                    self.assertIn(stored_key, file["url"])
                    self.assertIn("X-Amz-Signature=", file["url"])

        inbox = await self.client.get("/api/v1/notifications/", headers=self.auth["artist"])
        self.assertIn("Sent 2 photos", inbox.text)

    async def test_someone_outside_the_chat_gets_nothing(self):
        self.assertEqual((await self._upload("stranger", photo())).status_code, 403)
        self.assertEqual(self.stored, {})
        thread = await self.client.get(f"/api/v1/conversations/{self.thread}/messages", headers=self.auth["stranger"])
        self.assertEqual(thread.status_code, 403)
        no_login = await self.client.post(
            f"/api/v1/conversations/{self.thread}/attachments", files={"file": ("a.jpg", photo(), "image/jpeg")}
        )
        self.assertIn(no_login.status_code, (401, 403))

    async def test_a_file_cannot_be_moved_to_another_chat_or_person(self):
        key = (await self._upload("client", photo())).json()["key"]
        moved = await self._send("client", [{"key": key}], thread=self.other_thread)
        borrowed = await self._send("artist", [{"key": key}])
        self.assertEqual((moved.status_code, borrowed.status_code), (422, 422))

    async def test_people_in_the_chat_can_save_a_photo_and_nobody_else_can(self):
        key = (await self._upload("client", photo())).json()["key"]
        sent = (await self._send("client", [{"key": key}])).json()
        for who in ("client", "artist"):
            saved = await self._save(who, sent["id"])
            self.assertEqual((saved.status_code, saved.content), (200, self.stored[key][0]))
            self.assertEqual(saved.headers["content-type"], "image/jpeg")
            self.assertRegex(
                saved.headers["content-disposition"], r'^attachment; filename="blind-tiger-photo-.+\.jpg"$'
            )
        self.assertEqual((await self._save("stranger", sent["id"])).status_code, 403)
        # In a chat the stranger does belong to, a message from another chat is not found.
        self.assertEqual((await self._save("stranger", sent["id"], thread=self.other_thread)).status_code, 404)
        self.assertEqual((await self._save("client", sent["id"], 1)).status_code, 404)

        await self.client.delete(
            f"/api/v1/conversations/{self.thread}/messages/{sent['id']}", headers=self.auth["client"]
        )
        self.assertEqual((await self._save("artist", sent["id"])).status_code, 404)

    async def test_removing_the_message_takes_the_photo_away(self):
        key = (await self._upload("client", photo())).json()["key"]
        sent = (await self._send("client", [{"key": key}], content="My idea", message_type="text")).json()
        gone = await self.client.delete(
            f"/api/v1/conversations/{self.thread}/messages/{sent['id']}", headers=self.auth["client"]
        )
        self.assertEqual(gone.status_code, 204, gone.text)
        thread = await self.client.get(f"/api/v1/conversations/{self.thread}/messages", headers=self.auth["artist"])
        self.assertNotIn("X-Amz-Signature", thread.text)

    async def test_a_bad_file_is_refused_in_plain_words(self):
        refused = await self._upload("client", b"%PDF-1.7 not a photo", name="photo.jpg")
        self.assertEqual(refused.status_code, 422)
        self.assertEqual(refused.json()["detail"], "That file can't be sent here. Send a photo or a video.")
        self.assertEqual(self.stored, {})
