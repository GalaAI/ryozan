# Onboarding a shop to Ryozan

Status: runbook. The intake form and emails are built in Ark
(`apps/arkomnitek-site/site/onboard.html`,
`apps/api/src/public-intake-routes.ts`). Each install step below uses
settings that exist in `api/.env.example` today.

Every shop gets its own install: its own API, web app, database, email sender
and Stripe account. Nothing is shared between shops.

## 1. Intake (day 0)

1. The shop owner fills in https://arkomnitek.com/onboard and accepts the
   shop terms (https://arkomnitek.com/shop-terms, version 2026-12-05).
2. Ark stores the answers in Nexus intake as `Ryozan shop onboarding: <shop>`,
   emails the founder a full summary, and emails the owner a confirmation
   with the four next steps.
3. Reply to the owner within one business day. The founder alert's Reply-To
   is the owner's address, so replying from that email goes straight to them.

## 2. Setup call (day 1 to 3, about 15 minutes)

Confirm from the form, and fill any blanks:

- Artists, specialties and who takes which booking types.
- Hours, walk-in days, deposit amount and refund rule.
- Logo, colours and photos for the site (ask them to send files).
- Domain: theirs, or one to buy. Who controls the DNS.
- Stripe: the shop's own account becomes the platform account. If they have
  none, they create one (it must be in their name, not Ark's).
- The sending address for client email, for example `bookings@theirshop.com`.
- Monthly price and the go-live date. Send the price in writing (quote or
  invoice); the terms point to it.

## 3. Build the install (day 3 to 7)

1. New Railway project from this repo's Dockerfile, plus a Postgres database.
2. Set the required variables (names from `api/.env.example`):
   - `DATABASE_URL`, `SECRET_KEY` (fresh, never reused across shops)
   - `FRONTEND_URL`, `API_PUBLIC_BASE_URL` (the shop's domain)
   - `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `RESEND_FROM_NAME`, after the
     shop's sending domain is verified in Resend. Without these no booking
     confirmation, invite or password reset is sent.
   - `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` from the shop's own Stripe
     account (see `docs/integrations/stripe-connect.md`).
   - Leave `DEMO_SHOP_ENABLED=false` on a real shop.
3. Point the shop's domain at the install.
4. Read the setup code from the API logs ("New install"), open `/setup`, and
   create the studio with the shop's name and time zone. Create the owner
   account with the owner's email.
5. In Studio settings fill in contact details, booking hours, deposit policy
   and artists, and add the branding.

## 4. Prove it works before the owner sees it

Run each of these on the shop's install and note the result:

1. Public booking: submit a request on `/book` with your own email. The
   request appears in the portal and the confirmation email arrives.
2. Deposit: pay a test deposit with a Stripe test card in test mode, or a
   real $1 deposit you refund. The payment shows in the portal and in Stripe.
3. Waiver and check-in: sign a waiver on `/checkin`, and find it on the
   client record.
4. Owner login and password reset email both work.
5. Delete the test booking and client.

## 5. Review and go live

1. Send the owner the private link and a walkthrough (a call or a screen
   recording).
2. When they approve it in writing, start billing (terms: billing starts on
   approval) and switch the shop's Instagram bio and Google listing to the
   new booking link.
3. Invite the artists from the portal.

## 6. After launch

- Check in after the first week and the first month for feedback.
- Ask for written permission before using the shop's name, logo or reviews in
  marketing (terms section 7).
- Cancellation: export the shop's data on request within 30 days, then delete
  the Railway project and its database.
