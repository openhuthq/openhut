---
status: superseded
---
# Passkeys don't go through Electron's WebAuthn

Superseded by web-only (2026-11-25): the desktop app, the phone app and end-to-end encryption are removed; restore from the tag `archive/desktop-and-e2e-2026-11-25` (`web-only.md`).

## Decision
2026-11-24 (UX1 spike, Lane C). OpenHut never uses Electron's own WebAuthn (`navigator.credentials` in the renderer) for
the passkey that unlocks your keys. On the Mac the passkey stays with the native helper (`OpenHut Passkey.app`,
AuthenticationServices, iCloud Keychain, PRF). The passkey default ("Touch ID first, the kit recommended") ships per OS
only where a passkey path is proven; everywhere else the recovery kit stays the default.

| OS | Electron 45.2.1 WebAuthn | Passkey default |
|---|---|---|
| macOS 26 (arm64, this Mac) | Not usable: no platform authenticator. Checked locally | Yes, through the native helper (already shipped) |
| Windows | Not checked here (no Windows machine in this lane). Chromium hands WebAuthn to Windows Hello (`webauthn.dll`), so it is expected to work; PRF depends on the Windows version | Not until a Shell run proves create + PRF on Windows |
| Linux | Not checked here. Chromium has no Linux platform authenticator, only USB keys and a phone over hybrid | No: the kit stays the default |

## Context
UX1 makes a passkey (Touch ID) the default way back in, so the spike had to answer first: does Electron's built-in
WebAuthn work on Mac, Windows and Linux? The check (Electron 45.2.1, Chrome 156, `http://localhost` origin, RP id
`localhost`) printed:

- `PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()` → `false`
- `getClientCapabilities()` → `userVerifyingPlatformAuthenticator: false`, `passkeyPlatformAuthenticator: true`, `extension:prf: true`, `hybridTransport: true`
- `navigator.credentials.create({ authenticatorAttachment: 'platform', userVerification: 'required', extensions: { prf: {} } })` → no Touch ID sheet, no error: it hangs until the timeout. The log says `Cannot use Bluetooth because the responsible app ... does not have Bluetooth metadata in its Info.plist`.

Screenshot: `plan/progress/c/r2-passkey-spike-mac.jpg`. Chromium's Touch ID authenticator needs a keychain access group
that Electron doesn't configure, and an iCloud Keychain passkey needs the associated-domain entitlement on the app that
asks, which is why the helper exists (`openhut-gotchas.md`, "passkey helper").

## Why
- A default that hangs on the main OS is worse than the kit. The native helper already does Touch ID + PRF on the Mac.
- Windows looks likely but unproven; shipping a default on a guess breaks the "spike first" rule in the UX1 scope.
- Linux has no platform passkey to default to.

## Consequences
- Windows needs one Shell run (`gh workflow run shell.yml`) with a create + get + PRF check before its passkey default;
  until then Windows shows the kit first, like Linux.
- If Electron ever ships a working macOS platform authenticator, re-run the spike before dropping the helper:
  `SHOT=out.jpg LOG=out.txt npx electron packages/desktop/scripts/passkey-spike.cjs` (the same script answers Windows and Linux).

## User presence on approvals (SEC3, same round)
The runtime asks for presence itself before it lets a device in (`runtime/src/server/cloud/user-presence.ts`): Touch ID
through the shell on a Mac, Windows Hello through `powershell.exe` (`UserConsentVerifier`, the reason passed in an
env var, never in the script) on Windows, and polkit's `pkcheck --allow-user-interaction` for
`org.freedesktop.policykit.exec` on Linux (the login password of an admin user). As on a Mac without Touch ID, a PC
with no Windows Hello set up (`NotConfiguredForUser`, `DeviceNotPresent`) or a Linux box without polkit lets the
approval through: those can't be faked by App code calling `/api`, which is the threat this check is for. Tests:
`runtime/test/server/cloud/user-presence.test.ts` (OS calls mocked; CI is Linux only).
