"""Apple Push Notification service, for the iPhone app.

The browser and the iPhone app share one table: an iPhone is a PushSubscription
whose endpoint is "apns:<device token>". app.services.push splits the two, so
every caller that already sends a push reaches phones without a change.

Off until APNS_KEY_ID, APNS_TEAM_ID, APNS_PRIVATE_KEY and APNS_TOPIC are set.
"""

from __future__ import annotations

import logging
import re
import time
from typing import TYPE_CHECKING

import httpx
from jose import jwt

if TYPE_CHECKING:
    from app.core.config import Settings

logger = logging.getLogger(__name__)

APNS_PREFIX = "apns:"
_DEVICE_TOKEN = re.compile(r"[0-9a-f]{64,200}")
# Apple rejects a provider token older than an hour and throttles one renewed too often.
_TOKEN_LIFETIME_SECONDS = 45 * 60
# Reasons that mean this device will never accept another push for this app.
_DEAD_DEVICE_REASONS = {"BadDeviceToken", "Unregistered", "DeviceTokenNotForTopic", "ExpiredToken"}

_provider_token: tuple[str, str, float] | None = None


def apns_endpoint(device_token: str) -> str | None:
    """The stored endpoint for a device token, or None when it is not one."""
    token = device_token.strip().lower()
    return f"{APNS_PREFIX}{token}" if _DEVICE_TOKEN.fullmatch(token) else None


def is_apns(endpoint: str) -> bool:
    return endpoint.startswith(APNS_PREFIX)


def _authorization(settings: Settings, now: float | None = None) -> str:
    """The ES256 provider token, reused until it is due for renewal."""
    global _provider_token
    issued = time.time() if now is None else now
    if _provider_token and _provider_token[1] == settings.APNS_KEY_ID:
        token, _, created = _provider_token
        if issued - created < _TOKEN_LIFETIME_SECONDS:
            return token
    # Hosting dashboards often store a key on one line with literal \n.
    key = settings.APNS_PRIVATE_KEY.replace("\\n", "\n")
    token = jwt.encode(
        {"iss": settings.APNS_TEAM_ID, "iat": int(issued)},
        key,
        algorithm="ES256",
        headers={"kid": settings.APNS_KEY_ID},
    )
    _provider_token = (token, settings.APNS_KEY_ID, issued)
    return token


async def send_apns(
    settings: Settings,
    endpoints: list[str],
    title: str,
    body: str,
    url: str | None,
    client: httpx.AsyncClient | None = None,
) -> tuple[int, set[str]]:
    """Send one alert to each device. Returns (delivered, endpoints that are gone)."""
    if not endpoints or not settings.apns_configured:
        return 0, set()
    host = "api.sandbox.push.apple.com" if settings.APNS_USE_SANDBOX else "api.push.apple.com"
    payload = {
        "aps": {"alert": {"title": title, "body": body}, "sound": "default"},
        "url": url or "/dashboard",
    }
    try:
        headers = {
            "authorization": f"bearer {_authorization(settings)}",
            "apns-topic": settings.APNS_TOPIC,
            "apns-push-type": "alert",
            "apns-priority": "10",
        }
    except Exception:
        # A malformed key must never break the booking or message that wanted to notify.
        logger.error("iPhone push skipped: APNS_PRIVATE_KEY is not a valid .p8 key")
        return 0, set()

    sent = 0
    gone: set[str] = set()
    owned = client is None
    client = client or httpx.AsyncClient(http2=True, timeout=10)
    try:
        for endpoint in endpoints:
            try:
                response = await client.post(
                    f"https://{host}/3/device/{endpoint.removeprefix(APNS_PREFIX)}", json=payload, headers=headers
                )
            except httpx.HTTPError as exc:
                logger.error("iPhone push failed: %s", type(exc).__name__)
                continue
            if response.status_code == 200:
                sent += 1
                continue
            try:
                reason = str(response.json().get("reason", ""))
            except ValueError:
                reason = ""
            if response.status_code == 410 or reason in _DEAD_DEVICE_REASONS:
                gone.add(endpoint)
            else:
                logger.error("iPhone push refused: %s %s", response.status_code, reason)
    finally:
        if owned:
            await client.aclose()
    return sent, gone
