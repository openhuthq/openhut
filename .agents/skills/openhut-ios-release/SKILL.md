---
name: openhut-ios-release
description: Ship the OpenHut iPhone app (packages/phone) to TestFlight and the App Store. Use when the phone app's native side changes or for a store release.
---
Day-to-day app changes reach phones with the server's app pack. Only Capacitor plugin or native config changes need a store release.

**Secrets** are in the Drive folder "OpenHut iOS signing secrets" (README lists the IDs): App Store Connect API key "OpenHut CI" (Admin, key GSZJA4HNL9), Apple Distribution .p12 and its password, App Store profile. Team 59SL6MZZ8F. App Store Connect app id 6836418708, bundle dev.openhut.app.

**Build and upload** (bump the build number every time):
1. `npm ci && npm --prefix packages/app run build && (cd packages/phone && npx cap sync ios)`
2. `xcodebuild -project packages/phone/ios/App/App.xcodeproj -scheme App -configuration Release -destination 'generic/platform=iOS' -archivePath OpenHut.xcarchive -allowProvisioningUpdates DEVELOPMENT_TEAM=59SL6MZZ8F CURRENT_PROJECT_VERSION=<yyyymmddN> archive`
3. `xcodebuild -exportArchive -archivePath OpenHut.xcarchive -exportOptionsPlist export.plist -exportPath out -allowProvisioningUpdates -authenticationKeyPath AuthKey_GSZJA4HNL9.p8 -authenticationKeyID GSZJA4HNL9 -authenticationKeyIssuerID f4c378c7-87f3-4064-988c-ed252ab6920c` with `method app-store-connect`, `destination upload`, `teamID 59SL6MZZ8F`.

**Listing**: fill it with the App Store Connect API (a JWT signed by the key), not by clicking. App Privacy is web-only: "Data Not Collected" (the app only talks to the user's own server). China mainland is off: it needs an ICP filing.

**App Review sign-in**: phones only sign in by QR, so reviewers get a review code: an owner or admin on the demo hut calls `POST /api/phone-codes {"days": 30}`. That code is reusable until it expires or a new review code replaces it. Attach its QR image to the review notes and say: open it on your Mac, then tap Scan QR code.
The demo hut is org `openhut-demo` on cloud.openhut.dev. Admin "App Review" (appreview@openhut.dev) signs in by password; the password, code and QR are in `~/.openhut-ios-secrets/`. Hut there runs on `credits:anthropic/claude-sonnet-5.5` (the org's $5 welcome credits). The 1.0 code lasts 90 days (to 2027-03-09): make a new one before each later submission and replace the attachment. Submit via API: POST `reviewSubmissions`, POST `reviewSubmissionItems` with the appStoreVersion, then PATCH `submitted: true`. The version is set to release automatically after approval.

**Test before submitting** (the Simulator has no camera): build Release for `iphonesimulator`, then sign in like a reviewer by saving the review code as the hut: `xcrun simctl spawn <udid> defaults write dev.openhut.app CapacitorStorage.instance "<review code url>?scan="` and relaunch. Send Hut a message on the demo hut and wait for a real reply: in 1.0.1 the demo org had lost its credits link and Hut answered "model failed".

**A new version copies the review notes but not the QR attachment**, and its build needs `usesNonExemptEncryption: false` (PATCH the build) or submitting answers 409. Upload the QR with `appStoreReviewAttachments` (create, PUT each upload operation, PATCH `uploaded: true` with the md5).

## Android (Google Play)
- Project: `packages/phone/android` (Capacitor). Needs `JAVA_HOME=/opt/homebrew/opt/openjdk@21/...` and `ANDROID_HOME=/opt/homebrew/share/android-commandlinetools`.
- `npm run build:android` in `packages/phone`, bump `versionCode` in `android/app/build.gradle` each upload, then sign the AAB with the upload key: `jarsigner -keystore ~/.openhut-android-secrets/upload.jks -storepass:file ~/.openhut-android-secrets/upload-password.txt app-release.aab upload`. Google re-signs it (Play App Signing).
- Android serves the app from `https://localhost` (iOS: `capacitor://localhost`), and `MainActivity` injects Capacitor's bridge into every page, like iOS, so the hut's own pages reach the plugins. It reads Capacitor's private `getJSInjector`: recheck after upgrading `@capacitor/android`.
- `adjustNothing` keeps Android from resizing the WebView for the keyboard; the app's own `--kb` offset does that, as on iOS.
- Play Console account "OpenHut" (personal): internal testing first; production needs a 14-day closed test with 12 testers.
