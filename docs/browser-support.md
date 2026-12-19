# Browser support policy

SorobanPool targets market traders in Nigeria who typically use a mid-range Android phone on 3G. Every supported environment must meet three requirements:

1. **Service Worker + Cache API** — required for the offline shell and pool-page caching.
2. **WebAuthn / Passkeys** — required for the passkey smart wallet. Where absent, the testnet-only device-key fallback is used instead ([ADR 0001](decisions/0001-device-wallet-and-signing-guard.md)).
3. **ES2020** — the Next.js build targets `es2020`; no polyfills are shipped for older engines.

---

## Supported browsers

| Browser | Minimum version | Notes |
|---|---|---|
| Chrome / Chromium (Android & desktop) | 108 | Primary target. Passkeys supported. |
| Samsung Internet | 20 | Dominant on Samsung mid-range devices sold in Nigeria. Passkeys supported since v20. |
| Safari on iOS | 17 | Passkeys supported since iOS 17. iOS 16 falls back to device key. |
| Firefox (desktop) | 119 | Passkeys supported since 119. Desktop only — Firefox on Android lacks persistent service-worker support. |
| Edge (desktop) | 109 | Chromium-based; same support profile as Chrome. |
| Chrome on iOS | 108 | Uses the WebKit engine on iOS; passkey support follows the iOS version, not the Chrome version. |

Browsers not in this table receive a "your browser may not be fully supported" banner. No features are gated server-side.

---

## Android WebView

Android WebView (used by in-app browsers inside WhatsApp, Facebook, Instagram, and similar) has restricted service-worker and passkey support.

| Feature | WebView behaviour |
|---|---|
| Service Worker registration | Blocked in most in-app browsers. The app falls back to full network requests; the offline shell is not available. |
| Cache API | Blocked in the same environments where the service worker is blocked. |
| WebAuthn / Passkeys | Available on Chrome Custom Tabs and in WebView on Android 14+ (API level 34+). Earlier versions fall back to the device-key wallet. |
| `navigator.onLine` / offline detection | Unreliable in WebView; the app uses a network probe as a secondary check. |

**Recommended guidance for users sharing pool links via WhatsApp:** open the link in Chrome (tap ⋮ → "Open in Chrome") to get the full PWA experience, including the offline shell and passkey sign-in. The app detects a restricted environment and shows this prompt.

---

## PWA install

| Platform | Install method | Notes |
|---|---|---|
| Android (Chrome / Samsung Internet) | "Add to home screen" prompt, or ⋮ → Install app | Full standalone mode; splash screen shown. |
| iOS (Safari) | Share sheet → Add to Home Screen | Standalone mode; push notifications not available on iOS <16.4. |
| Desktop (Chrome / Edge) | Address-bar install icon | Full standalone mode. |
| Firefox | Not installable | Firefox does not support the `beforeinstallprompt` event. The app still works as a website. |

---

## Testing matrix

The table below is the minimum set of environments verified before each release.

| # | Device / OS | Browser | Key checks |
|---|---|---|---|
| 1 | Android 11, mid-range (e.g. Tecno Spark 10) | Chrome 108+ | Passkey sign-in, offline shell, pool page cached |
| 2 | Android 11 | Samsung Internet 20+ | Passkey sign-in, install prompt |
| 3 | Android 11 | WhatsApp in-app browser | "Open in Chrome" prompt shown; device-key fallback active |
| 4 | iOS 17, iPhone | Safari 17 | Passkey sign-in, Add to Home Screen |
| 5 | iOS 16, iPhone | Safari 16 | Device-key fallback, offline shell |
| 6 | Windows 11 | Chrome (latest) | Desktop passkey, install prompt |
| 7 | Windows 11 | Edge (latest) | Desktop passkey |
| 8 | macOS | Firefox (latest) | Device-key fallback (passkeys behind a flag), service worker |

Automated Playwright tests run on Chromium and WebKit in CI ([`playwright.config.ts`](../playwright.config.ts)). Firefox is included in the local matrix but not in CI because Playwright's Firefox build does not expose a WebAuthn virtual authenticator.

---

## Detecting unsupported features at runtime

The app checks feature availability in `lib/feature-detect.ts` and surfaces a non-blocking banner for degraded environments. The logic:

```
serviceWorker in navigator  → offline shell available
PublicKeyCredential          → passkeys available; else device-key fallback
navigator.standalone || matchMedia('(display-mode: standalone)') → installed as PWA
```

No features are hard-disabled solely based on user-agent string; capability detection is used instead.

---

## Related documents

- [PWA caching strategy](pwa.md)
- [ADR 0001 — device wallet and signing guard](decisions/0001-device-wallet-and-signing-guard.md)
- [ADR 0002 — PWA and performance budget](decisions/0002-pwa-and-performance-budget.md)
