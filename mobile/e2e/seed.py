"""Made-up people for the iPhone test run. Refuses anything but a local test database."""

import asyncio
import os
import sys
from datetime import UTC, datetime
from pathlib import Path

if "127.0.0.1" not in os.environ.get("DATABASE_URL", ""):
    sys.exit("seed.py only runs against a database on 127.0.0.1")
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "api"))

from app.core.database import async_session  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.models.user import User  # noqa: E402

PEOPLE = (("founder", "Rae Moss"), ("artist", "Kit Lane"), ("collector", "Sam Field"))


async def main() -> None:
    now = datetime.now(UTC)
    async with async_session() as db:
        for role, name in PEOPLE:
            db.add(
                User(
                    email=f"{role}@example.com",
                    name=name,
                    role=role,
                    password_hash=hash_password("moth-test-9"),
                    password_state="user_set",
                    password_changed_at=now,
                    email_verified_at=now,
                )
            )
        await db.commit()


asyncio.run(main())
