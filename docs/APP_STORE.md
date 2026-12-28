# Putting Ryozan on the App Store

Private testers first through Apple's TestFlight, then the public store.

## What the account owner does

These need the owner's own Apple sign-in. Nobody else can do them.

1. In App Store Connect, open Apps and add a new app: iPhone, name "Ryozan"
   (or the closest free name), bundle ID `app.ryozan.studio`.
2. Under Users and Access, Integrations, make an App Store Connect API key with
   the App Manager role. Put its three values in this repository's Actions
   secrets: `APPSTORE_KEY_ID`, `APPSTORE_ISSUER_ID`, `APPSTORE_KEY_P8`. Add
   `APPLE_TEAM_ID` as well. Never paste them into a chat, an issue or a file.
3. Accept any agreement App Store Connect shows.
4. Answer the privacy, age rating and EU trader questions. The answers below are
   a starting point; they are the owner's statements to make.
5. Press Submit for Review when the test round is done.

## Private test

1. Run the "iPhone app to TestFlight" workflow by hand. It builds, signs and
   uploads. It stops at TestFlight and never submits to the store.
2. In TestFlight, make an outside group and add the tester by email. Apple
   reviews the first outside build before the tester gets the invite.
3. The tester installs Apple's TestFlight app, opens the invite, and types the
   shop code. A build stops working 90 days after upload.

## Before review

- A demo studio Apple can sign in to, with a client and an owner login, kept
  online for the whole review. Give both in App Review Information.
- `https://ryozan.app/privacy` and a support page answering in public.
- Real screenshots. The `iphone-walkthrough` pictures are of a test studio.

## Store listing draft

**Name:** Ryozan
**Subtitle:** Your tattoo studio, in hand
**Category:** Business. Second: Lifestyle.

**Description**

Ryozan is the app your tattoo studio runs on.

Clients book a session, send photos of their idea, pay a deposit, sign forms and
message the studio in one place. Artists see what's waiting, approve bookings
and answer clients between tattoos.

Type the shop code your studio gave you to get started. You need a studio that
uses Ryozan.

**Keywords:** tattoo,studio,booking,artist,appointment,deposit,waiver,flash

**Review notes**

One app serves every studio that runs Ryozan (guideline 4.2.6). Shop code for
the demo studio: `demo`. Deposits pay for a tattoo done in person (3.1.3(e)), so
they use the studio's card processor. Accounts are deleted under Account, App
and privacy, Delete my account. AI helpers stay off until the person allows
them. Reports go to the studio's owner.

## Privacy answers to check

Linked to the person, used only to run the app, never for tracking: name, email,
phone, health answers on consent forms, photos, messages and other content,
bookings and payments history, user ID and device push token. Card numbers go
straight to the payment processor.
