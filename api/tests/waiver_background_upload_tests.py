"""The background signature upload must wait for the filed waiver, not overwrite it."""

import json
import os
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

os.environ.setdefault("APP_ENV", "test")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy.dialects import postgresql  # noqa: E402

from app.api.v1.endpoints import documents, waiver  # noqa: E402

PNG = "data:image/png;base64,aGk="


class WaiverBackgroundUploadTests(unittest.IsolatedAsyncioTestCase):
    async def _run(self, module, upload_name, call):
        filed = SimpleNamespace(data_json=json.dumps({"allergies": "Latex", "signature_data": PNG}), file_url=None)
        db = MagicMock(commit=AsyncMock())
        db.execute = AsyncMock(return_value=MagicMock(scalar_one_or_none=MagicMock(return_value=filed)))
        session = MagicMock()
        session.return_value.__aenter__ = AsyncMock(return_value=db)
        session.return_value.__aexit__ = AsyncMock(return_value=False)
        with (
            patch.object(module, upload_name, AsyncMock(return_value="https://files.example.com/s.png")),
            patch("app.core.database.async_session", session),
        ):
            await call()
        sql = str(db.execute.await_args.args[0].compile(dialect=postgresql.dialect()))
        # Without the lock this read ran before the request committed and wrote the old, empty form back.
        self.assertIn("FOR UPDATE", sql)
        saved = json.loads(filed.data_json)
        self.assertEqual(saved, {"allergies": "Latex", "signature_url": "https://files.example.com/s.png"})

    async def test_emailed_or_kiosk_waiver(self):
        await self._run(
            documents,
            "upload_to_blob",
            lambda: documents._upload_magic_link_files(uuid4(), "WVR-1", "Dana Cole", PNG),
        )

    async def test_walk_in_waiver(self):
        await self._run(
            waiver, "upload_to_drive", lambda: waiver._upload_waiver_files(uuid4(), "WVR-1", "Dana Cole", PNG, None)
        )


if __name__ == "__main__":
    unittest.main()
