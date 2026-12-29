"""Made-up people for the iPhone test run. Refuses anything but a local test database."""

import asyncio
import os
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

if "127.0.0.1" not in os.environ.get("DATABASE_URL", ""):
    sys.exit("seed.py only runs against a database on 127.0.0.1")
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "api"))

from app.core.database import async_session  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.models.booking import Booking  # noqa: E402
from app.models.message import Conversation, ConversationParticipant, Message  # noqa: E402
from app.models.user import User  # noqa: E402

PEOPLE = (("founder", "Rae Moss"), ("artist", "Kit Lane"), ("collector", "Sam Field"))


async def main() -> None:
    now = datetime.now(UTC)
    async with async_session() as db:
        people = {}
        for role, name in PEOPLE:
            people[role] = User(
                email=f"{role}@example.com",
                name=name,
                role=role,
                password_hash=hash_password("moth-test-9"),
                password_state="user_set",
                password_changed_at=now,
                email_verified_at=now,
            )
        db.add_all(people.values())
        await db.flush()
        owner, artist, client = people["founder"], people["artist"], people["collector"]
        thread = Conversation(created_by=client.id)
        db.add(thread)
        await db.flush()
        soon = (now + timedelta(days=3)).date()
        db.add_all(
            [
                *(ConversationParticipant(conversation_id=thread.id, user_id=person.id) for person in (owner, client)),
                Message(conversation_id=thread.id, sender_id=client.id, content="Can we make the moth a bit bigger?"),
                Booking(
                    client_id=client.id,
                    artist_id=owner.id,
                    status="pending",
                    description="Luna moth in black and grey with a crescent moon above it",
                    placement="Upper arm",
                    size_estimate="5 inches",
                    preferred_date=soon,
                    preferred_time="13:00",
                ),
                Booking(
                    client_id=client.id,
                    artist_id=artist.id,
                    status="confirmed",
                    description="Peony with leaves",
                    placement="Forearm",
                    size_estimate="6 inches",
                    scheduled_date=soon,
                    scheduled_time="15:00",
                    duration_minutes=180,
                ),
            ]
        )
        await db.commit()


asyncio.run(main())
