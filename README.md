# sorobanpool-frontend

**Buy together. Pay on delivery.** The SorobanPool app: a mobile-first PWA for market traders and organizers, plus the supplier portal and the arbiter and admin consoles. Built on Stellar.

[![ci](https://github.com/SorobanPool/sorobanpool-frontend/actions/workflows/ci.yml/badge.svg)](https://github.com/SorobanPool/sorobanpool-frontend/actions/workflows/ci.yml)
![next](https://img.shields.io/badge/Next.js-16-black)
![languages](https://img.shields.io/badge/languages-English%20%C2%B7%20Pidgin-orange)
![a11y](https://img.shields.io/badge/WCAG-2.1%20AA-blue)
![license](https://img.shields.io/badge/license-Apache--2.0-green)

> Testnet only: practice money, no real payments. Live demo: [sorobanpool-frontend.vercel.app](https://sorobanpool-frontend.vercel.app)

Repos: [contracts](https://github.com/SorobanPool/sorobanpool-contracts) · [backend](https://github.com/SorobanPool/sorobanpool-backend) · **frontend** (this one). The product and architecture brief: [docs/brief.md](https://github.com/SorobanPool/sorobanpool-contracts/blob/main/docs/brief.md).

<p align="center">
  <img src="docs/screenshots/home-desktop.png" alt="SorobanPool home page: 'Buy together. Pay on delivery.' with an example group buy whose price falls from ₦72,000 to ₦65,000 as more bags are joined" width="820" />
</p>

<p align="center">
  <img src="docs/screenshots/home-mobile.png" alt="Home page on a phone" width="260" />
  &nbsp;&nbsp;
  <img src="docs/screenshots/onboarding-mobile.png" alt="Onboarding on a phone: step 1 of 4, phone number, 'Sign in with a passkey'" width="260" />
</p>

---

## Who it is for

Iya Bisi runs a provisions stall. She has an Android phone, patchy 3G and no interest in crypto. SorobanPool lets her join other traders to buy rice at the wholesale price, and her money is held safely until the bags reach her market. Every design decision starts from that:

- **No crypto jargon.** "Pay", "money held safely until delivery", "refund", "confirm with your fingerprint". Dollar amounts appear only where the price is fixed.
- **No seed phrase, no gas.** Her wallet is a passkey on her phone, and SorobanPool pays every network fee.
- **Built for a cheap phone in sunlight:** 360 px layouts, 48 px tap targets, a light theme, at most 170 KB of JavaScript on trader pages, an offline shell, and English and Nigerian Pidgin.
- **The trust message on every money screen:** *"Your money is held safely. The supplier is paid only after the goods arrive. If the group doesn't fill, you get everything back automatically."*

## The journey

```mermaid
flowchart LR
    A["📲 WhatsApp link<br/>to a pool"] --> B["Public pool page<br/>price ladder · progress · deadline"]
    B --> C["Phone + 6-digit code"]
    C --> D["Create wallet<br/>👆 one passkey prompt"]
    D --> E["Choose bags<br/>see: pay now · expected refund"]
    E --> F["👆 Confirm<br/>money into escrow"]
    F --> G["Live progress<br/>share to fill faster"]
    G --> H["Goods arrive at hub<br/>'I've collected'"]
    H --> I["Supplier paid<br/>refund of the price difference"]
```

Every pool page shows where the group is on its timeline:

```mermaid
flowchart LR
    J(["Joining"]) --> F2(["Filled"]) --> S(["Supplier accepted"]) --> W(["On the way"]) --> R(["Arrived at hub"]) --> C2(["Collected"]) --> D2(["Done"])
    J -. "didn't fill" .-> X(["Money returned"])
    S -. "not delivered" .-> X
```

## Signing safely

The backend builds every transaction, so the app treats it as untrusted and checks what it is about to sign:

```mermaid
flowchart TB
    P["Backend sends tx + auth entry"] --> V{"lib/verify.ts<br/>root call = exactly the action the person tapped?<br/>only USDC transfers from them into SorobanPool contracts?<br/>no more than the amount on screen?"}
    V -- no --> STOP["Refuse to sign"]
    V -- yes --> PR["👆 Passkey prompt<br/>WebAuthn challenge = Soroban auth payload"]
    PR --> SIG["lib/passkey-signer.ts<br/>assertion → wallet Signature struct<br/>DER → r‖s, low-S"]
    SIG --> SUB["POST /tx/submit with an idempotency key"]
```

- A compromised backend therefore cannot redirect funds. The app also refuses to sign at all unless `NEXT_PUBLIC_DEPLOYMENTS` (the real contract IDs) was baked in at build time.
- Nothing secret is stored in the browser: a passkey wallet keeps only its address. A synced passkey signs in and pays from a new phone with nothing to restore ([contracts ADR 0006](https://github.com/SorobanPool/sorobanpool-contracts/blob/main/docs/decisions/0006-passkey-smart-wallet.md)).
- On browsers without passkeys, a testnet-only fallback keeps a device key ([ADR 0001](docs/decisions/0001-device-wallet-and-signing-guard.md)).

## What is in the app

| Area | Screens |
|---|---|
| **Trader** | Home, Explore, public pool page (`/p/[slug]`, server-rendered for link previews), join and pay (USDC or naira), pool timeline with pickup, refund and "report a problem", History, Settings (language, passkeys) |
| **Organizer** | Create-pool wizard (offer, deadline, hub, pickup window, fee, market-only), organized pools, delivery confirmation with photo capture |
| **Supplier** | Onboarding, offers with naira tiers and a live USDC preview, pools to accept and dispatch, payout statement |
| **Arbiter** | Dispute queue sorted by SLA, dispute workspace with evidence and an outcome picker |
| **Admin** | Risk overview, KYB review, offer moderation, users and roles, disputes, audit log |

## Quickstart

```bash
pnpm install
cp .env.example .env.local
pnpm dev                                  # http://localhost:3000
```

To use real money flows against testnet, run the backend dev server (`SPONSOR_SECRET=S... pnpm dev:server` in [sorobanpool-backend](https://github.com/SorobanPool/sorobanpool-backend), port 3100), then build with the deployed contract IDs:

```bash
export NEXT_PUBLIC_API_URL=http://localhost:3100
export NEXT_PUBLIC_DEPLOYMENTS="$(jq -c '{usdc, contracts: (.contracts|map_values(.id))}' ../sorobanpool-contracts/deployments/testnet.json)"
pnpm build && pnpm exec next start -p 3101   # http://localhost:3101
```

On localhost the 6-digit code fills in by itself (dev mode), and "Create my wallet" makes a real passkey with your fingerprint, face or PIN.

## Testing

```bash
pnpm lint && pnpm typecheck && pnpm test     # 89 tests
SPONSOR_SECRET=S... pnpm test:e2e            # Playwright against the backend dev server and testnet
```

| Layer | Covers |
|---|---|
| Unit and component (Vitest, Testing Library) | money formatting, tier ladder, refund estimate, timeline, signing guard, passkey signer (payload = SDK preimage for V2 and legacy credentials, struct layout, low-S), wallet kinds, pricing parity with the contracts' 600 vectors, EN/PCM key and placeholder parity, error-code coverage, axe |
| End to end (Playwright, Pixel 5 emulation, throttled 3G) | onboarding with a real virtual passkey, the full group-buy lifecycle, supplier and disputes, admin and naira deposit, passkey sign-in, offline, WCAG 2.1 AA scans in English, Pidgin and the admin console |
| CI | lint, types, tests, build, and a Lighthouse JS budget on public pages (`/` ≤ 170 KB) |

Measured on a mobile Lighthouse run: home 167 KB of JavaScript (budget 170), onboarding 313 KB (budget 400), offline page 163 KB.

## Bundle Analysis

To analyze the production bundle and inspect module breakdown:

```bash
pnpm analyze
# Or:
ANALYZE=true pnpm build
```

This runs `@next/bundle-analyzer` and outputs deterministic HTML reports to `.next/analyze/`:
- `client.html`: Client-side bundles downloaded and parsed by browser clients.
- `nodejs.html`: Server-side runtime chunks executed in Node.js.
- `edge.html`: Edge runtime chunks.

### Reading the report

- **Client vs Server bundles**: Focus primarily on `client.html`, as client chunks directly consume mobile user bandwidth and memory on lower-end devices. `nodejs.html` reflects server-only modules.
- **Parsed vs Gzip size**: Parsed size shows the uncompressed JavaScript size evaluated by the browser engine after minification. Gzip size shows the actual compressed transfer size over the network.
- **Finding largest modules per route**: Hover over chunks in the treemap or filter by route paths (e.g. `app/page`, `app/onboarding/page`, `app/offline/page`) to identify heavy libraries or unexpected transitive dependencies.
- **Relationship to Lighthouse budgets**: CI enforces performance budgets on public routes via Lighthouse mobile emulation:
  - `/` (Home): ≤ 170 KB JavaScript
  - `/onboarding`: ≤ 400 KB JavaScript
  - `/offline`: ≤ 170 KB JavaScript
  The bundle analyzer report reveals the individual module compositions that account for the bytes measured against these budgets. In CI, pull request builds automatically run with `ANALYZE=true` and upload `.next/analyze` as the `bundle-analysis` workflow artifact.

## Service Worker Lifecycle & Versioning

The app's offline shell and pool cache are managed by a service worker (`public/sw.js`) versioned by build ID:

1. **Build ID Injection**: `scripts/build-sw.mjs` generates `public/sw.js` at build time from `public/sw.template.js`, stamping `BUILD_ID` (derived from git commit hash or `BUILD_ID` environment variable). `next.config.ts` configures `generateBuildId` and serves `/sw.js` with `no-cache, no-store, must-revalidate` headers.
2. **Namespaced Caches**: Cache names are prefixed by app namespace and build ID (`sorobanpool-static-<buildId>`, `sorobanpool-pages-<buildId>`, `sorobanpool-api-<buildId>`). On activation, the worker deletes outdated `sorobanpool-*` caches while leaving caches of other apps on the origin untouched.
3. **Controlled Updates**: Unconditional `skipWaiting()` is disabled. On first install without an existing controller, the worker activates silently. When a new version is detected for an already-controlled client, the worker enters the `waiting` state and an accessible notification banner (`role="status"`) appears.
4. **Single-Reload Activation**: Tapping "Refresh to update" posts `SKIP_WAITING` to the waiting worker. Once the worker activates, `controllerchange` reloads the page exactly once in the accepting tab, guarded against reload loops. Other open tabs do not automatically reload, avoiding disruption of unsubmitted forms or in-progress transactions.

## Repository map

```text
app/            routes: home, explore, onboarding, p/[slug], pools/[id], organize, history, settings,
                supplier, arbiter, admin, offline
components/     brand (logo, icons), home, pool (TierLadder, ProgressToMoq, PoolTimeline, Countdown,
                JoinPanel, ShareButton), dispute, feedback (ErrorExplainer), Shell
lib/            api client, wallet and passkey signer, signing guard (verify), pricing, errors map,
                live pool stream (SSE), store, formatting
messages/       en.json, pcm.json, contract error texts (errors.*.json)
public/         manifest, icons, service worker
tests/e2e/      Playwright suites and helpers (virtual WebAuthn authenticator)
docs/           decisions (ADRs), screenshots, browser support policy
```

## Contributing

Great first contributions: Hausa, Yoruba and Igbo translations (add `messages/ha.json` and friends; CI checks parity), share-card designs, accessibility fixes, and empty and loading states. Anything in `lib/verify.ts`, `lib/passkey-signer.ts` or `lib/wallet.ts` needs two maintainer reviews. See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## Status

| | |
|---|---|
| ✅ Done | trader, organizer, supplier, arbiter and admin apps; passkey smart wallet; signing guard; live updates over SSE with polling fallback; PWA with offline shell; EN + Pidgin; WCAG 2.1 AA scans; JS budget in CI |
| ⏳ Left | wallet recovery when every passkey is lost, Pidgin review by native speakers, more languages, a real naira provider (the app talks to the backend's mock anchor), testing on real low-end devices |

Browser support policy (supported browsers, Android WebView notes, testing matrix): [docs/browser-support.md](docs/browser-support.md).

Licensed under Apache-2.0.
