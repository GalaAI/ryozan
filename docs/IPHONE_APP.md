# Ryozan on iPhone

The iPhone app is the same portal as the web, built from the same code and
carried inside the app. One app serves every studio.

## How it works

- `npm run build:native` in `app/` writes `dist-native/`, the pages the app
  carries. It starts at `src/native/main.tsx`, which settles the studio first
  and then loads the ordinary app.
- The person types a shop code (`moth` means `moth.ryozan.app`) or their
  studio's full web address, or opens an invite link. The app asks that address
  for its name, shows it, and remembers it.
- `src/lib/app-origin.ts` is the one place that knows whether a page runs in the
  app. Use `publicOrigin()` for any link or QR code another person will open.
- `src/native/bridge.ts` lists what the phone does: the Face ID lock, Apple push,
  the saved studio and links that open the app.
- Nothing is sent to an AI model until the person allows it
  (`src/native/ai-consent.ts`).
- App and privacy (`/dashboard/app-settings`, web and iPhone) holds the lock,
  notifications, AI permission, reporting, and account deletion.

## The iPhone shell

`mobile/` holds the Xcode project (`mobile/ios/App`), made with Capacitor.
`npm run build --prefix mobile` rebuilds the pages and copies them in.
`RyozanShellPlugin.swift` answers `src/native/bridge.ts`; `AppLock.swift` is the
Face ID cover. The app is iPhone only and portrait only.

`.github/workflows/ios.yml` builds it on GitHub's Macs, then walks through it on
a simulated iPhone against a throwaway studio on the same machine, and keeps the
pictures as the `iphone-walkthrough` artifact.

## A brand's own app

Set `VITE_NATIVE_STUDIO_URL=https://studio.example.com` when building. The app
opens that studio directly and never shows the picker.

## Server settings

Each studio's server needs the values under "iPhone app" in `api/.env.example`
for notifications and invite links. Without them the app still works, with no
push. `capacitor://localhost` is always allowed to call the API: it is the
address the app's own pages have on the phone.

## Not done yet

- Signing and sending builds to Apple. That waits for the owner's App Store Connect key.
- Email Foundry's editor loads its files from the server by relative path, so it
  opens on the web only.
- Sign-in lasts as long as `ACCESS_TOKEN_EXPIRE_MINUTES` (24 hours by default),
  so app users sign in daily unless a studio raises it.
