"""Self-service account deletion.

Apple's App Review Guideline 5.1.1(v) and ordinary privacy law ask for the same
thing: a person who can create an account can delete it themselves. A studio also
has records it must keep (signed consent forms, payments and the appointments
they belong to), so the row is not dropped. It is emptied: every personal field,
credential, connection and device is removed, private messages the client wrote
are blanked, and every session ends. What is left cannot sign in, cannot be
contacted and has no name.

What stays, and why, is told to the person before they confirm:
KEPT_RECORDS is the one list both the API and the app read.
"""

from __future__ import annotations

import json
import secrets
from typing import TYPE_CHECKING

from fastapi import HTTPException, status
from sqlalchemy import delete, select, update

from app.constants.status import BookingStatus
from app.core.security import hash_password, verify_password
from app.models.ai_memory import AIMemory
from app.models.booking import Booking
from app.models.club import ClubPost, ClubPostLike
from app.models.mcp_oauth import McpOAuthAuthorizationCode, McpOAuthRefreshToken
from app.models.message import Message
from app.models.notification import Notification
from app.models.notification_preferences import NotificationPreferences
from app.models.push_subscription import PushSubscription
from app.models.user import User, UserIdentityAlias
from app.services.account_status import password_status
from app.services.demo_account import refuse_if_demo_account
from app.services.storage import COURIER_PRIVATE_ROOT, client_reference_key

if TYPE_CHECKING:
    from sqlalchemy.ext.asyncio import AsyncSession

DELETED_NAME = "Deleted account"
UNBOOKED_STATUSES = (BookingStatus.PENDING, BookingStatus.QUOTED, BookingStatus.CANCELLED, BookingStatus.EXPIRED)
DELETED_MESSAGE = "[Message removed: account deleted]"

KEPT_RECORDS = (
    "Signed consent forms and the appointments they belong to",
    "Payment, deposit and gift card records",
)

# Columns that go back to empty. Listed by name so a new personal field on User
# fails account_deletion_tests until someone decides whether it is erased.
CLEARED_FIELDS = (
    "avatar_url",
    "reasons",
    "title",
    "specialty",
    "bio",
    "booking_mode",
    "booking_url",
    "instagram_url",
    "facebook_url",
    "tiktok_url",
    "website_url",
    "portfolio_images",
    "portfolio_thumbs",
    "portfolio_focus",
    "slug",
    "phone",
    "plaid_access_token",
    "google_refresh_token",
    "google_calendar_id",
    "google_id",
    "pinterest_refresh_token",
    "pinterest_access_token",
    "pinterest_username",
    "gala_auto_reply",
    "nexus_profile",
    "saved_signature_url",
    "proxy_for",
    "last_login_method",
)


async def deletion_blocker(db: AsyncSession, user: User) -> str | None:
    """Why this account cannot delete itself right now, in words the app can show."""
    if user.role != "founder":
        return None
    other_owner = await db.scalar(select(User.id).where(User.role == "founder", User.id != user.id).limit(1))
    if other_owner is not None:
        return None
    return (
        "You are the only owner of this studio. Make someone else an owner under Team first, "
        "or contact support to close the whole studio."
    )


def needs_password(user: User) -> bool:
    """Only ask for a password the person chose; Google and invited accounts may never have set one."""
    return password_status(user) == "user_set"


def _keys_in(raw: str | None) -> set[str]:
    """Every file on this studio's own storage named anywhere in a stored JSON value."""
    try:
        pending = [json.loads(raw)] if raw else []
    except ValueError:
        return set()
    keys = set()
    while pending:
        item = pending.pop()
        if isinstance(item, dict):
            pending.extend(item.values())
        elif isinstance(item, list):
            pending.extend(item)
        elif key := client_reference_key(item):
            keys.add(key)
    return keys


async def _own_files(db: AsyncSession, user: User) -> list[str]:
    """
    The photos to delete with the account: the profile picture, files sent in chat, and pictures on ideas nobody
    booked. Only files the person uploaded count, because stored data can name someone else's. Signatures stay:
    signed forms use them.
    """
    keys = {client_reference_key(user.avatar_url) or ""}
    if user.role == "collector":
        for raw in await db.scalars(select(Message.metadata_json).where(Message.sender_id == user.id)):
            keys |= _keys_in(raw)
        kept: set[str] = set()
        rows = await db.execute(
            select(Booking.reference_urls, Booking.deposit_paid, Booking.status).where(Booking.client_id == user.id)
        )
        for raw, deposit_paid, booking_status in rows:
            if deposit_paid or booking_status not in UNBOOKED_STATUSES:
                kept |= _keys_in(raw)
            else:
                keys |= _keys_in(raw)
        keys -= kept

    def uploaded_by_them(key: str) -> bool:
        parts = key.split("/")
        if key.startswith(COURIER_PRIVATE_ROOT):
            return parts[-2] == str(user.id)
        return key.startswith((f"avatars/{user.id}/", f"references/{user.id}/", "bookings/uploads/"))

    return sorted(key for key in keys if uploaded_by_them(key))


async def delete_account(db: AsyncSession, user: User, password: str | None) -> list[str]:
    """Erase the signed-in person's account. The caller commits, then deletes the files whose keys come back."""
    refuse_if_demo_account(user)
    blocker = await deletion_blocker(db, user)
    if blocker:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=blocker)
    if needs_password(user) and not (password and verify_password(password, user.password_hash)):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="That password is not right.")

    was_client = user.role == "collector"
    files = await _own_files(db, user)
    display_name = user.name
    email = user.email

    for model, column in (
        (PushSubscription, PushSubscription.user_id),
        (NotificationPreferences, NotificationPreferences.user_id),
        (Notification, Notification.user_id),
        (AIMemory, AIMemory.user_id),
        (ClubPostLike, ClubPostLike.user_id),
        (ClubPost, ClubPost.author_id),
        (McpOAuthAuthorizationCode, McpOAuthAuthorizationCode.user_id),
        (McpOAuthRefreshToken, McpOAuthRefreshToken.user_id),
        (UserIdentityAlias, UserIdentityAlias.user_id),
    ):
        await db.execute(delete(model).where(column == user.id))

    if was_client:
        # A client's own words are theirs. Staff messages were sent for the studio and stay.
        await db.execute(
            update(Message)
            .where(Message.sender_id == user.id)
            .values(content=DELETED_MESSAGE, metadata_json=None, artifact_payload=None, artifact_state=None)
        )
        # An idea nobody booked or paid for is not a record the studio has to keep.
        await db.execute(
            update(Booking)
            .where(
                Booking.client_id == user.id,
                Booking.deposit_paid.is_(False),
                Booking.status.in_(UNBOOKED_STATUSES),
            )
            .values(
                # Nobody is left to answer an open request, so it closes.
                status=BookingStatus.CANCELLED,
                description=DELETED_NAME,
                guest_name=None,
                guest_email=None,
                guest_phone=None,
                placement=None,
                reference_urls=None,
                client_notes=None,
                sms_opt_in=False,
            )
        )

    user.email = f"deleted-{user.id}@deleted.invalid"
    user.name = DELETED_NAME
    for field in CLEARED_FIELDS:
        setattr(user, field, None)
    user.role = "collector"
    user.password_hash = hash_password(secrets.token_urlsafe(48))
    user.password_state = "setup_required"
    user.email_verified_at = None
    user.marketing_opt_in = False
    user.sms_opt_in = False
    user.connected_apps_unlocked = False
    user.product_entitlements = {}
    user.availability_source = "none"
    user.stripe_onboarding_complete = False
    # Every token issued before now stops working, on every device.
    user.token_version = int(user.token_version or 0) + 1

    owners = (await db.execute(select(User.id).where(User.role == "founder"))).scalars().all()
    for owner_id in owners:
        db.add(
            Notification(
                user_id=owner_id,
                title="An account was deleted",
                body=(
                    f"{display_name} ({email}) deleted their account. Signed forms, payments and "
                    "booked appointments are kept. Check any upcoming appointment with them."
                ),
                notification_type="system",
            )
        )
    return files
