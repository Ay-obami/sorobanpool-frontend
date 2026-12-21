# PWA caching strategy

The service worker is generated from [`public/sw.template.js`](../public/sw.template.js) into [`public/sw.js`](../public/sw.js). The rules and their reasons are in [ADR 0002](decisions/0002-pwa-and-performance-budget.md). If you change `sw.template.js`, update the table and the diagram in the same PR.

Line numbers below refer to `public/sw.js` (generated with identical line numbers from `public/sw.template.js`).

## Route table

| Request | Strategy | Cache & Limits | Code | Cleared when |
|---|---|---|---|---|
| Any non-GET request (POST, PUT, ...) | Not handled by the worker; goes straight to the network (idempotent non-money mutations use the offline queue) | none | lines 317-318 | never cached |
| Same-origin `/_next/static/*` and `/icons/*` | Cache first with LRU touch on hit. On a miss, fetch and store if OK | `static-${BUILD_ID}` (max 80 entries, 25 MiB, LRU) | lines 321-334 | LRU eviction or `BUILD_ID` bump on `activate` (lines 205-216) |
| Excluded page navigations (`/admin`, `/arbiter`, `/settings`, `/onboarding`, `/history`, `/organize`, `/disputes`) | Not handled by the worker; goes to the network | none | lines 340-341 | never cached |
| Pool page navigations (`/pools/*`, `/p/*`) | Network first. On success: cached with LRU eviction. On failure: cached pool page, then `/offline` | `pool-pages-${BUILD_ID}` (max 10 entries, 5 MiB, LRU) | lines 345-347 | LRU eviction, `CLEAR_API` on sign-out, or `BUILD_ID` bump |
| Other page navigations | Network first. On failure: cached page, then `/offline` | `pages-${BUILD_ID}` (max 30 entries, 10 MiB, LRU; `/offline` precached and protected) | lines 351-352 | LRU eviction or `BUILD_ID` bump |
| GET `/v1/pools...`, `/v1/p...`, `/v1/offers...` (regex), except paths containing `/sharecard` | Network first. On failure: last cached response | `api-${BUILD_ID}` (max 50 entries, 2 MiB, LRU) | lines 356-357 | LRU eviction, `CLEAR_API` on sign-out, or `BUILD_ID` bump |
| Background Sync (`sync` event with tag `sorobanpool-offline-queue`) | Notifies open window clients to replay queued non-money actions via `REPLAY_OFFLINE_QUEUE` | IndexedDB `sorobanpool-offline` (handled in client) | lines 240-244 | items deleted on replay or after 7 days / 5 attempts |
| Everything else: `/v1/tx`, `/v1/auth`, `/v1/me`, wallets, uploads, evidence | Not handled by the worker; goes to the network | none | excluded | never cached |

Network-first responses are stored only when `res.ok` is true and `res.status === 200`, and when the individual response size fits within the cache's byte budget. The fallback order on a network failure is: the cached copy of this request, then (for navigations only) `/offline`, then a network error.

## Cache size caps and LRU eviction

Each service worker cache enforces both an entry-count limit (`maxEntries`) and a byte-size limit (`maxBytes`) in `CACHE_LIMITS`:

- `static-${BUILD_ID}`: 80 entries / 25 MiB
- `pages-${BUILD_ID}`: 30 entries / 10 MiB (`/offline` is protected from eviction when other entries can be dropped)
- `api-${BUILD_ID}`: 50 entries / 2 MiB
- `pool-pages-${BUILD_ID}`: 10 entries / 5 MiB

Cache hits and writes update an in-memory access sequence (`touchCacheEntry`), and `enforceCacheLimits` evicts the least-recently-used non-protected entries until both `maxEntries` and `maxBytes` are satisfied. Responses larger than a cache's `maxBytes` budget are skipped rather than evicting valid entries. Clients can query live counts and byte totals via the `GET_CACHE_STATS` message over a `MessageChannel`.

## Background Sync for queued non-money actions

Non-money mutations whitelisted in `lib/offline-queue.ts` (such as saving language preference, updating display name, accepting terms, or marking notifications read) are stored in IndexedDB without any auth tokens or secrets:

1. When `enqueueAction` stores an item, it calls `registerBackgroundSync()`, which registers the `'sorobanpool-offline-queue'` sync tag with `registration.sync.register` when the Background Sync API is supported.
2. When connectivity returns, the service worker receives the `sync` event and posts `{ type: 'REPLAY_OFFLINE_QUEUE' }` to window clients, which run `replayOfflineQueue()` under a Web Lock using the active in-memory session token.
3. On browsers without Background Sync (or when registration fails), `lib/offline-queue.ts` falls back to the window `online` event listener and startup replay in `initOfflineQueue()`.

## Request flow

```mermaid
flowchart TD
    R["fetch event"] --> M{"GET request?"}
    M -- no --> N1["Network only, not stored"]
    M -- yes --> S{"Same origin and /_next/static or /icons/?"}
    S -- yes --> SC["static cache (max 80 / 25 MiB, LRU):<br/>cache first, touch on hit, store on miss if OK"]
    S -- no --> NV{"Navigation?"}
    NV -- yes --> EX{"Excluded path?<br/>(/admin, /arbiter, etc.)"}
    EX -- yes --> N2["Network only, not stored"]
    EX -- no --> PL{"Pool page?<br/>(/pools/* or /p/*)"}
    PL -- yes --> PP["pool-pages (max 10 / 5 MiB, LRU):<br/>network first, fallback cached pool or /offline"]
    PL -- no --> PG["pages (max 30 / 10 MiB, LRU):<br/>network first, fallback cached page or /offline"]
    NV -- no --> AP{"Matches CACHEABLE_API<br/>and not /sharecard?"}
    AP -- yes --> AC["api cache (max 50 / 2 MiB, LRU):<br/>network first, fallback last cached response"]
    AP -- no --> N3["Network only, not stored"]
```

## Sign-out and versions

- On sign-out the app posts the string `CLEAR_API` to the worker. The worker then deletes both `api-${BUILD_ID}` and `pool-pages-${BUILD_ID}` and clears their tracked size metadata, ensuring no cached pool views or documents carrying user commitments persist after sign-out.
- `BUILD_ID` is part of every cache name. Bumping it makes the next `activate` delete all old caches not in `CURRENT_CACHES`.

## Testing in Chrome DevTools

Use a production build (`pnpm build && pnpm start`). Register and check the worker from a clean profile.

1. **Application > Service Workers.** Confirm that `sw.js` is activated and running. Tick **Update on reload** while you work.
2. **Application > Cache Storage.** Visit a public pool page. Expect `sorobanpool-static-*` and `sorobanpool-pages-*` to exist, and `sorobanpool-api-*` to hold the `/v1/pools` or `/v1/p` response. Expect `sorobanpool-pages-*` to contain `/offline`.
3. **Offline shell.** Tick **Network > Offline** and reload the pool page. It should render from cache. Open a page you have never visited while offline. It should show `/offline`.
4. **Never cached.** Submit an action, then check Cache Storage. No `/v1/tx`, `/v1/auth`, `/v1/me`, upload or evidence response should appear in any cache. A `/sharecard` URL should not appear in `api-*`.
5. **Sign-out.** Sign out, then check that `api-*` and `pool-pages-*` are gone or empty.
6. **Version bump.** Change `BUILD_ID`, reload, and confirm that the old caches are removed after the new worker activates.

## Review checklist for changes to `sw.js`

- [ ] The table above matches the code, line numbers included
- [ ] The diagram matches the table
- [ ] Nothing that carries credentials or moves money is cached
- [ ] `CLEAR_API` still clears everything a signed-in user can see
- [ ] The Lighthouse JavaScript budget in [ADR 0002](decisions/0002-pwa-and-performance-budget.md) is not affected by the worker
