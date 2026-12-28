"""Uploads of an install with no object storage: same keys, same privacy rules, kept in the database.

No database: the store's three reads and writes are replaced with a dict. Synthetic values only.
"""

import unittest
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from urllib.parse import urlsplit

from app.services import storage, studio_files

NOW = datetime(2026, 12, 28, 12, 0, tzinfo=UTC)
ID_KEY = "waivers/pending-ids/20261228-abc.jpg"


def _settings(**over):
    values = {
        "DATABASE_FILE_STORAGE": True,
        "R2_ACCOUNT_ID": "0" * 32,
        "R2_ACCESS_KEY_ID": "",
        "R2_SECRET_ACCESS_KEY": "",
        "R2_BUCKET_NAME": "",
        "R2_PUBLIC_DOMAIN": "",
        "SECRET_KEY": "synthetic-secret",
        "API_PUBLIC_BASE_URL": "https://ink.example.test",
        "FRONTEND_URL": "https://ink.example.test",
    }
    return SimpleNamespace(**{**values, **over})


class StudioFilesTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.files: dict[str, tuple[bytes, str]] = {}

        async def put(key, content, mime_type):
            self.files[key] = (content, mime_type)
            return True

        async def get(key):
            return self.files.get(key)

        async def remove(key):
            return self.files.pop(key, None) is not None

        self.settings = _settings()
        for target, value in (("put", put), ("get", get), ("remove", remove)):
            patcher = patch.object(studio_files, target, AsyncMock(side_effect=value))
            patcher.start()
            self.addCleanup(patcher.stop)
        patcher = patch.object(storage, "get_settings", lambda: self.settings)
        patcher.start()
        self.addCleanup(patcher.stop)

    async def test_an_upload_is_stored_read_back_and_deleted(self):
        url = await storage.upload_file(b"pixels", "a b.jpg", "image/jpeg", "/avatars/u1/")
        self.assertEqual(url, "https://ink.example.test/files/avatars/u1/a%20b.jpg")
        self.assertEqual(storage.storage_key(url), "avatars/u1/a b.jpg")
        self.assertEqual(await storage.fetch_object("avatars/u1/a b.jpg"), b"pixels")
        answer = await storage.stored_response(url)
        self.assertEqual((answer.status_code, answer.content), (200, b"pixels"))
        self.assertFalse(await storage.delete_file(url, allowed_prefix="flash"))
        self.assertTrue(await storage.delete_file(url, allowed_prefix="avatars"))
        self.assertEqual(self.files, {})

    def test_private_records_get_a_link_that_expires_and_cannot_be_changed(self):
        stored = studio_files.public_url(self.settings, ID_KEY)
        self.assertEqual(storage.private_id_key(stored), ID_KEY)
        signed = studio_files.signed_url(self.settings, ID_KEY, 300, now=NOW)
        query = urlsplit(signed).query
        ttl = lambda key, text, when: studio_files.signature_ttl(self.settings, key, text, now=when)  # noqa: E731
        self.assertEqual(ttl(ID_KEY, query, NOW), 300)
        self.assertIsNone(ttl(ID_KEY, query, NOW + timedelta(seconds=300)))
        self.assertIsNone(ttl("waivers/pending-ids/other.jpg", query, NOW))
        self.assertIsNone(ttl(ID_KEY, query.replace("ttl=300", "ttl=9000"), NOW))
        self.assertIsNone(ttl(ID_KEY, "", NOW))
        self.settings.SECRET_KEY = "another-install"
        self.assertIsNone(ttl(ID_KEY, query, NOW))
        # The stored reference never carries the expiring link.
        self.assertEqual(storage.canonical_id_reference(signed), stored)

    def test_only_the_upload_link_proves_an_upload(self):
        proof = storage.presign_upload_proof_url(ID_KEY, now=NOW)
        self.assertEqual(storage.verified_upload_key(proof, now=NOW), ID_KEY)
        self.assertEqual(storage.uploaded_id_reference(proof, now=NOW), studio_files.public_url(self.settings, ID_KEY))
        self.assertIsNone(storage.verified_upload_key(proof, now=NOW + timedelta(hours=2)))
        self.assertIsNone(storage.verified_upload_key(storage.presign_get_url(ID_KEY, 300, now=NOW), now=NOW))
        self.assertIsNone(storage.verified_upload_key(studio_files.public_url(self.settings, ID_KEY), now=NOW))
        with self.assertRaises(ValueError):
            storage.presign_get_url(ID_KEY, storage.UPLOAD_PROOF_SECONDS)

    def test_a_client_cannot_name_someone_elses_file(self):
        with self.assertRaises(storage.UnauthorizedReferenceError):
            storage.authorize_client_references({"x": studio_files.public_url(self.settings, "waivers/w/id.jpg")})

    def test_foreign_hosts_and_odd_paths_are_not_ours(self):
        for url in (
            "https://evil.example/files/avatars/a.jpg",
            "https://ink.example.test/files/../main.py",
            "https://ink.example.test/files/",
            "https://ink.example.test/other/a.jpg",
            "ftp://ink.example.test/files/a.jpg",
        ):
            self.assertIsNone(studio_files.key_from_url(self.settings, url), url)

    def test_old_links_stay_good_after_the_studio_gets_its_own_address(self):
        with patch.dict("os.environ", {"RAILWAY_PUBLIC_DOMAIN": "ryozan-1.up.example.test"}):
            key = studio_files.key_from_url(self.settings, "https://ryozan-1.up.example.test/files/site/a.jpg")
        self.assertEqual(key, "site/a.jpg")

    def test_a_studio_with_a_bucket_never_uses_the_database(self):
        ready = {"R2_ACCESS_KEY_ID": "k", "R2_SECRET_ACCESS_KEY": "s", "R2_BUCKET_NAME": "b"}
        self.assertFalse(studio_files.in_use(_settings(**ready)))
        self.assertFalse(studio_files.in_use(_settings(DATABASE_FILE_STORAGE=False)))
        self.assertTrue(studio_files.in_use(_settings(**{**ready, "R2_BUCKET_NAME": " "})))


if __name__ == "__main__":
    unittest.main()
