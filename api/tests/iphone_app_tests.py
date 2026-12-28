"""
What the iPhone app needs from the API.

Pins: the app's origin may call the API and no website gains access with it; an
iPhone is a push subscription that belongs to one account at a time; a push that
Apple says is dead removes the phone; and the link file appears only when set.
"""

import json
import os
import unittest
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

os.environ["ENABLE_API_DOCS"] = "false"
os.environ["ENABLE_CONFIG_HEALTH"] = "false"

import httpx  # noqa: E402
from cryptography.hazmat.primitives import serialization  # noqa: E402
from cryptography.hazmat.primitives.asymmetric import ec  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from jose import jwt  # noqa: E402

import main  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services import apns, push  # noqa: E402
from app.services.account_deletion import CLEARED_FIELDS  # noqa: E402

PHONE = "ab" * 32
APP = "capacitor://localhost"


def _key() -> tuple[str, str]:
    key = ec.generate_private_key(ec.SECP256R1())
    private = key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    ).decode()
    public = (
        key.public_key()
        .public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
        .decode()
    )
    return private, public


def _settings(private: str, **overrides):
    values = {
        "APNS_KEY_ID": "KEY1234567",
        "APNS_TEAM_ID": "TEAM123456",
        "APNS_PRIVATE_KEY": private,
        "APNS_TOPIC": "app.ryozan.studio",
        "APNS_USE_SANDBOX": False,
        "apns_configured": True,
    }
    return SimpleNamespace(**{**values, **overrides})


class OriginTests(unittest.TestCase):
    def _preflight(self, origin: str):
        return TestClient(main.app).options(
            "/api/v1/auth/login",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization,content-type",
            },
        )

    def test_the_app_may_call_the_api(self):
        response = self._preflight(APP)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["access-control-allow-origin"], APP)

    def test_a_stranger_website_may_not(self):
        self.assertNotIn("access-control-allow-origin", self._preflight("https://evil.example").headers)


class LinkFileTests(unittest.TestCase):
    PATH = "/.well-known/apple-app-site-association"

    def test_off_until_the_app_id_is_set(self):
        with patch.object(main.settings, "APPLE_APP_ID", ""):
            self.assertEqual(TestClient(main.app).get(self.PATH).status_code, 404)

    def test_names_the_app_as_json(self):
        with patch.object(main.settings, "APPLE_APP_ID", "TEAM123456.app.ryozan.studio"):
            response = TestClient(main.app).get(self.PATH)
        self.assertEqual(response.headers["content-type"], "application/json")
        self.assertEqual(response.json()["applinks"]["details"][0]["appIDs"], ["TEAM123456.app.ryozan.studio"])
        self.assertEqual(response.json()["webcredentials"]["apps"], ["TEAM123456.app.ryozan.studio"])


class ApnsTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        apns._provider_token = None
        self.private, self.public = _key()
        self.requests: list[httpx.Request] = []

    def _client(self, *responses: httpx.Response) -> httpx.AsyncClient:
        queue = list(responses)

        def handle(request: httpx.Request) -> httpx.Response:
            self.requests.append(request)
            return queue.pop(0)

        return httpx.AsyncClient(transport=httpx.MockTransport(handle))

    def test_only_device_tokens_become_endpoints(self):
        self.assertEqual(apns.apns_endpoint(PHONE.upper()), f"apns:{PHONE}")
        for bad in ("", "short", "https://example.com/push", "zz" * 32, PHONE + "/../x"):
            self.assertIsNone(apns.apns_endpoint(bad), bad)

    async def test_sends_a_signed_alert_that_opens_the_right_screen(self):
        sent, gone = await apns.send_apns(
            _settings(self.private),
            [f"apns:{PHONE}"],
            "New booking",
            "Rae asked for Friday",
            "/dashboard/bookings",
            client=self._client(httpx.Response(200)),
        )
        self.assertEqual((sent, gone), (1, set()))
        request = self.requests[0]
        self.assertEqual(str(request.url), f"https://api.push.apple.com/3/device/{PHONE}")
        self.assertEqual(request.headers["apns-topic"], "app.ryozan.studio")
        payload = json.loads(request.content)
        self.assertEqual(payload["aps"]["alert"], {"title": "New booking", "body": "Rae asked for Friday"})
        self.assertEqual(payload["url"], "/dashboard/bookings")
        token = request.headers["authorization"].removeprefix("bearer ")
        self.assertEqual(jwt.get_unverified_header(token)["kid"], "KEY1234567")
        claims = jwt.decode(token, self.public, algorithms=["ES256"])
        self.assertEqual(claims["iss"], "TEAM123456")

    async def test_reports_dead_phones_and_keeps_live_ones(self):
        other = "cd" * 32
        third = "ef" * 32
        sent, gone = await apns.send_apns(
            _settings(self.private),
            [f"apns:{PHONE}", f"apns:{other}", f"apns:{third}"],
            "t",
            "b",
            None,
            client=self._client(
                httpx.Response(410, json={"reason": "Unregistered"}),
                httpx.Response(200),
                httpx.Response(429, json={"reason": "TooManyRequests"}),
            ),
        )
        self.assertEqual((sent, gone), (1, {f"apns:{PHONE}"}))

    async def test_a_broken_key_never_breaks_the_caller(self):
        result = await apns.send_apns(_settings("not a key"), [f"apns:{PHONE}"], "t", "b", None, client=self._client())
        self.assertEqual(result, (0, set()))

    def test_one_line_keys_work(self):
        self.assertTrue(apns._authorization(_settings(self.private.replace("\n", "\\n"))))

    async def test_phones_get_a_push_without_browser_keys(self):
        rows = MagicMock()
        rows.scalars.return_value.all.return_value = [SimpleNamespace(id=uuid.uuid4(), endpoint=f"apns:{PHONE}")]
        db = MagicMock()
        db.execute = AsyncMock(return_value=rows)
        with (
            patch.object(push.settings, "LOCAL_DEV_MODE", False),
            patch.object(push.settings, "VAPID_PRIVATE_KEY", ""),
            patch.object(push, "send_apns", new=AsyncMock(return_value=(1, set()))) as send,
        ):
            self.assertEqual(await push.send_push_notification(db, uuid.uuid4(), "t", "b", "/x"), 1)
        self.assertEqual(send.await_args.args[1], [f"apns:{PHONE}"])


class DeletionFieldTests(unittest.TestCase):
    # Every other column on User, and why deletion leaves it or sets it by hand.
    DECIDED = {
        # rewritten by delete_account
        "email", "name", "role", "password_hash", "password_state", "email_verified_at", "token_version",
        "marketing_opt_in", "sms_opt_in", "connected_apps_unlocked", "product_entitlements",
        "availability_source", "stripe_onboarding_complete",
        # no personal content
        "id", "created_at", "updated_at", "must_reset_password", "password_changed_at", "password_change_method",
        "last_login_at", "bttcoin_balance", "quest_points", "membership_tier", "membership_status",
        "ai_monthly_message_cap", "early_access_galax3", "gala_personality", "is_guest_artist",
        "booking_slot_interval_minutes", "booking_buffer_minutes", "booking_buffer_enabled",
        "booking_min_notice_hours", "booking_max_advance_days", "booking_allow_same_day", "booky_mode",
        "booky_opted_in_at", "flash_deposit_amount", "allow_prepay_full", "commission_rate",
        # consent evidence and payment records the studio keeps
        "sms_opt_in_at", "sms_opt_out_at", "stripe_customer_id", "stripe_account_id",
        "booth_rent_amount_cents", "booth_rent_interval", "booth_rent_payment_method", "booth_rent_status",
        "booth_rent_subscription_id", "booth_rent_checkout_session_id", "booth_rent_current_period_end",
        "booth_rent_next_due_date", "booth_rent_cancel_at_period_end",
    }  # fmt: skip

    def test_every_user_column_has_a_decision(self):
        columns = {column.key for column in User.__mapper__.column_attrs}
        self.assertEqual(columns - self.DECIDED - set(CLEARED_FIELDS), set())
        self.assertEqual(set(CLEARED_FIELDS) - columns, set())

    def test_cleared_columns_can_be_empty(self):
        for field in CLEARED_FIELDS:
            self.assertTrue(User.__table__.columns[field].nullable, field)


if __name__ == "__main__":
    unittest.main()
