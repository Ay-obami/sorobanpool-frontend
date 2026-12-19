# Debugging passkey issues on Android and iOS

Passkey failures are almost always platform-specific — the same call that works
on Chrome for Android can fail on Safari for iOS for a completely different
reason. This guide walks through the most common errors, the checks to run per
platform, and how to verify RP ID configuration.

---

## 1. Common errors and what they mean

| Error name | Typical cause | Fix |
|---|---|---|
| `NotAllowedError` | User cancelled the system prompt, or the prompt was not triggered by a user gesture | Ensure `startRegistration` / `startAuthentication` is called inside a click/tap handler. The app treats this as a benign cancel — see `passkeyCancelled` in `lib/passkey.ts`. |
| `AbortError` | A previous WebAuthn operation was not cleanly cancelled before a new one started | Ensure only one WebAuthn call is in-flight at a time. |
| `NotSupportedError` | The browser or OS does not support WebAuthn | `passkeysSupported()` should return `false`; hide the passkey option in the UI. |
| `SecurityError` | RP ID does not match the page origin, or the page is served over HTTP | See §3 RP ID checks below. |
| `InvalidStateError` | The authenticator already has a credential for this RP ID | On **register**, duplicate-credential exclusion was not sent in `options`. On **authenticate**, no matching credential exists on this device. |
| `UnknownError` | Low-level platform error (timeout, locked screen, etc.) | Retry once; if persistent, check platform-specific steps in §2. |
| `ConstraintError` | The options asked for a capability the device does not have (e.g. `userVerification: "required"` on a device with no biometrics) | Lower `userVerification` to `"preferred"` for the failing device class. |
| Network / `api()` failures | Challenge expired, duplicate challenge replay, or the backend is unreachable | Check DevTools → Network for the `/auth/passkey/*` responses. Each challenge is single-use and 60-second TTL. |

---

## 2. Platform-specific checks

### Android (Chrome 108+, Credential Manager)

1. **Google account required** — Android syncs passkeys through the Google
   Password Manager.  Confirm the device has a Google account signed in
   (Settings → Accounts).

2. **Screen lock** — Passkeys require a device PIN, pattern, or biometric.
   Settings → Security.  `ConstraintError` or a silent failure often means
   no screen lock is set.

3. **Chrome version** — WebAuthn with `residentKey: "required"` needs Chrome
   108 or later.  Open `chrome://version` and update if necessary.

4. **Credential Manager vs. FIDO2 fallback** — On Android 13 and earlier,
   Chrome uses the FIDO2 stack directly; on Android 14+ it routes through
   Credential Manager. If you see `UnknownError` on Android 13 but not 14,
   try enabling the "FIDO2 API" flag at `chrome://flags`.

5. **Bluetooth / USB security keys** — If the user dismissed the "Use a
   different device" sheet and has no platform authenticator, the call fails
   with `NotAllowedError`.  This is the expected UX; no code change needed.

6. **DevTools repro** — Pair Chrome on Android via USB and use
   `chrome://inspect` → Remote Devices.  Open DevTools on the phone tab,
   go to Application → WebAuthn and tick "Enable virtual authenticator
   environment" to simulate passkey creation without a real prompt.

### iOS / iPadOS (Safari 16+, iCloud Keychain)

1. **iCloud Keychain must be on** — Settings → Apple ID → iCloud → Passwords &
   Keychain.  Without it, passkeys cannot be created or synced, and Safari
   returns `NotAllowedError` with no visible explanation.

2. **Safari, not a web-view** — WKWebView (used by in-app browsers) does not
   support WebAuthn.  Users who open the link inside a Twitter or Instagram
   in-app browser will always fail.  Add a "Open in Safari" banner if
   `navigator.userAgent` contains `'WebKit'` but not `'Safari'`.

3. **iOS 16.0 / 16.1 bugs** — Apple shipped passkey support in iOS 16.0 but
   several regressions were fixed in 16.4.  If you see `UnknownError` on iOS
   16.x, ask the user to update to 16.4+.

4. **Face ID / Touch ID prompt** — Safari shows the system sheet only when
   the call is made inside a **user gesture** (tap, not a programmatic call
   after `await`).  Restructure the flow so `startRegistration` /
   `startAuthentication` is called synchronously inside the click handler:

   ```ts
   // ✅ correct — called synchronously inside the event handler
   button.addEventListener('click', () => {
     void signInWithPasskey();
   });

   // ❌ wrong — the user gesture is "consumed" before startAuthentication
   button.addEventListener('click', async () => {
     await checkSomethingFirst();      // loses the gesture
     await signInWithPasskey();        // Safari rejects with NotAllowedError
   });
   ```

5. **Cross-device flow** — On iOS, using a passkey from another device
   (scanning a QR code) requires Bluetooth to be on and the initiating
   device to be physically nearby.

6. **Safari WebAuthn panel** — Enable the Develop menu (Settings → Safari →
   Advanced → Web Inspector), then Develop → WebAuthn.  This lists all
   registered credentials and lets you delete them, which is helpful when
   reproducing `InvalidStateError`.

---

## 3. RP ID checks

The Relying Party ID (RP ID) must be **an exact match or a registrable suffix**
of the page's effective domain.

### What is the RP ID?

The backend sends `rpId` as part of the credential creation / authentication
options.  The browser verifies that `window.location.hostname` either equals
`rpId` or is a subdomain of it.  A mismatch produces `SecurityError`.

### Quick check

Open DevTools → Network, trigger a passkey action, and inspect the
`/auth/passkey/register/options` or `/auth/passkey/login/options` response.
Confirm:

```json
{
  "rp": { "id": "sorobanpool.app", "name": "SorobanPool" },
  ...
}
```

The `rp.id` value must match the production domain.  On localhost the browser
treats `localhost` as a valid RP ID automatically — no config needed.

### Localhost vs. staging vs. production

| Environment | Expected `rpId` | Notes |
|---|---|---|
| `http://localhost:3000` | `localhost` | WebAuthn works over HTTP for `localhost` only |
| `https://staging.sorobanpool.app` | `sorobanpool.app` or `staging.sorobanpool.app` | HTTPS required |
| `https://sorobanpool.app` | `sorobanpool.app` | HTTPS required |

If a passkey was **registered** against `staging.sorobanpool.app` and you then
try to **authenticate** at `sorobanpool.app` with `rpId: "sorobanpool.app"`, it
will fail with `InvalidStateError` or `NotAllowedError` — the credential does
not exist for that RP ID.  Credentials are always scoped to the RP ID they were
registered with.

### `.well-known/webauthn` (optional, for cross-domain passkeys)

If you ever want passkeys registered at `sorobanpool.app` to work at an
alternative domain, serve a JSON file at
`https://your-domain.com/.well-known/webauthn` listing `sorobanpool.app` as an
origin.  This is not required for the current single-domain setup.

---

## 4. End-to-end walkthrough for a new bug report

1. Confirm the **exact error name** (`e.name`) — see §1.
2. Note the **platform**: Android version + Chrome version, or iOS version +
   Safari version.
3. Open DevTools (or Safari Web Inspector) and check:
   - Network tab: did the `/options` request succeed? What `rpId` was returned?
   - Console: any additional WebAuthn errors?
4. Run through the **platform checklist** in §2.
5. Verify the **RP ID** matches the page origin (§3).
6. If the error is `NotAllowedError` and the user insists they did not cancel,
   check that the button's click handler calls `startRegistration` /
   `startAuthentication` **synchronously** without any intervening `await`.

---

## 5. Related files

| File | Purpose |
|---|---|
| `lib/passkey.ts` | `registerPasskey`, `signInWithPasskey`, `passkeyCancelled`, `usePasskeySupport` |
| `lib/api.ts` | Shared fetch wrapper used by all passkey API calls |
| `app/onboarding/` | UI that calls `createPasskeyWallet` / `signInWithPasskey` |
| `docs/architecture.md` | Smart-wallet and passkey architecture overview |
