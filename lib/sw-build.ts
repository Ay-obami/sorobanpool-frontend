export const SW_TEMPLATE_BUILD_ID_PLACEHOLDER = '__SW_BUILD_ID__';

export const SW_TEMPLATE = `/* SorobanPool service worker: offline shell and last-known pool states.
 * Never caches anything that carries credentials or moves money: auth, wallets, tx, /me, uploads, evidence. */
const BUILD_ID = '__SW_BUILD_ID__';
const PREFIX = 'sorobanpool';
const STATIC = \`\${PREFIX}-static-\${BUILD_ID}\`;
const PAGES = \`\${PREFIX}-pages-\${BUILD_ID}\`;
const API = \`\${PREFIX}-api-\${BUILD_ID}\`;
const POOL_PAGES = \`\${PREFIX}-pool-pages-\${BUILD_ID}\`;
const CURRENT_CACHES = [STATIC, PAGES, API, POOL_PAGES];

// Bounded pool page document cache: stores at most the last 10 visited pools
const MAX_POOLS = 10;
const POOL_PAGE_PATTERN = /^\\/(pools|p)\\/[^/?#]+$/;
const EXCLUDED_PAGE_PREFIXES = ['/admin', '/arbiter', '/settings', '/onboarding', '/history', '/organize', '/disputes'];
const OFFLINE_SYNC_TAG = 'sorobanpool-offline-queue';

// Per-cache entry and byte budgets enforced via LRU eviction
const CACHE_LIMITS = {
  [STATIC]: { maxEntries: 80, maxBytes: 25 * 1024 * 1024 },
  [PAGES]: { maxEntries: 30, maxBytes: 10 * 1024 * 1024 },
  [API]: { maxEntries: 50, maxBytes: 2 * 1024 * 1024 },
  [POOL_PAGES]: { maxEntries: MAX_POOLS, maxBytes: 5 * 1024 * 1024 },
};
const PROTECTED_URLS = {
  [PAGES]: ['/offline'],
};

// In-memory LRU and byte tracker keyed by cacheName -> Map<url, { bytes, lastAccessed }>
const cacheMetadata = new Map();
let accessSeq = 0;

// Read-only data that is safe to show stale. Pool views include the signed-in user's own commitment, so this cache
// is wiped on sign-out along with POOL_PAGES (see CLEAR_API below).
const CACHEABLE_API = /^\\/v1\\/(pools|p|offers)(\\/|$|\\?)/;

function requestKey(req) {
  return typeof req === 'string' ? req : req.url;
}

function getCacheMeta(cacheName) {
  let meta = cacheMetadata.get(cacheName);
  if (!meta) {
    meta = new Map();
    cacheMetadata.set(cacheName, meta);
  }
  return meta;
}

async function estimateResponseBytes(res) {
  if (!res) return 0;
  try {
    if (typeof res.clone === 'function') {
      const clone = res.clone();
      if (typeof clone.arrayBuffer === 'function') {
        const buf = await clone.arrayBuffer();
        return buf.byteLength;
      }
      if (typeof clone.text === 'function') {
        const txt = await clone.text();
        return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(txt).byteLength : txt.length;
      }
    }
  } catch {
    // Fall back to Content-Length header when body cloning/reading fails
  }
  const headerLen = res.headers && typeof res.headers.get === 'function' ? Number(res.headers.get('content-length')) : NaN;
  return Number.isFinite(headerLen) && headerLen >= 0 ? headerLen : 0;
}

async function touchCacheEntry(cacheName, req, res) {
  const meta = getCacheMeta(cacheName);
  const key = requestKey(req);
  const existing = meta.get(key);
  if (existing) {
    existing.lastAccessed = ++accessSeq;
    return;
  }
  const bytes = await estimateResponseBytes(res);
  meta.set(key, { bytes, lastAccessed: ++accessSeq });
}

async function enforceCacheLimits(cacheName) {
  const limits = CACHE_LIMITS[cacheName];
  if (!limits) return;
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    const meta = getCacheMeta(cacheName);
    const protectedPaths = PROTECTED_URLS[cacheName] || [];

    const entries = [];
    const presentUrls = new Set();
    let totalBytes = 0;

    for (let i = 0; i < keys.length; i += 1) {
      const req = keys[i];
      const url = requestKey(req);
      presentUrls.add(url);
      let info = meta.get(url);
      if (!info) {
        const matched = await cache.match(req);
        const bytes = matched ? await estimateResponseBytes(matched) : 0;
        info = { bytes, lastAccessed: 0 };
        meta.set(url, info);
      }
      totalBytes += info.bytes;
      let pathname = '';
      try {
        const origin = self.location && self.location.origin ? self.location.origin : 'http://localhost';
        pathname = new URL(url, origin).pathname;
      } catch {
        pathname = url;
      }
      entries.push({
        req,
        url,
        bytes: info.bytes,
        lastAccessed: info.lastAccessed,
        order: i,
        isProtected: protectedPaths.includes(pathname),
      });
    }

    for (const existingUrl of meta.keys()) {
      if (!presentUrls.has(existingUrl)) {
        meta.delete(existingUrl);
      }
    }

    if (entries.length <= limits.maxEntries && totalBytes <= limits.maxBytes) {
      return;
    }

    // Evict least-recently-used non-protected entries first (lowest lastAccessed, then oldest insertion order)
    const evictOrder = entries.slice().sort((a, b) => {
      if (a.isProtected !== b.isProtected) return a.isProtected ? 1 : -1;
      if (a.lastAccessed !== b.lastAccessed) return a.lastAccessed - b.lastAccessed;
      return a.order - b.order;
    });

    let remainingCount = entries.length;
    for (const candidate of evictOrder) {
      if (remainingCount <= limits.maxEntries && totalBytes <= limits.maxBytes) break;
      if (candidate.isProtected && remainingCount > 1) continue;
      await cache.delete(candidate.req);
      meta.delete(candidate.url);
      remainingCount -= 1;
      totalBytes -= candidate.bytes;
    }
  } catch {
    // Silently ignore cache trim errors
  }
}

async function getCacheStats() {
  const stats = {};
  for (const cacheName of CURRENT_CACHES) {
    const limits = CACHE_LIMITS[cacheName] || { maxEntries: 0, maxBytes: 0 };
    try {
      const cache = await caches.open(cacheName);
      const keys = await cache.keys();
      const meta = getCacheMeta(cacheName);
      let bytes = 0;
      for (const req of keys) {
        const url = requestKey(req);
        let info = meta.get(url);
        if (!info) {
          const matched = await cache.match(req);
          const measured = matched ? await estimateResponseBytes(matched) : 0;
          info = { bytes: measured, lastAccessed: 0 };
          meta.set(url, info);
        }
        bytes += info.bytes;
      }
      stats[cacheName] = {
        entries: keys.length,
        bytes,
        maxEntries: limits.maxEntries,
        maxBytes: limits.maxBytes,
      };
    } catch {
      stats[cacheName] = { entries: 0, bytes: 0, maxEntries: limits.maxEntries, maxBytes: limits.maxBytes };
    }
  }
  return stats;
}

async function flushOfflineQueueFromSw() {
  if (!self.clients || typeof self.clients.matchAll !== 'function') return;
  try {
    const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windowClients) {
      client.postMessage({ type: 'REPLAY_OFFLINE_QUEUE' });
    }
  } catch {
    // Client will still replay on next online event or app open
  }
}

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(PAGES).then((c) => c.add('/offline')));
  // Do not skip waiting unconditionally; wait for user confirmation.
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    for (const k of keys) {
      if (k.startsWith(\`\${PREFIX}-\`) && !CURRENT_CACHES.includes(k)) {
        await caches.delete(k);
        cacheMetadata.delete(k);
      }
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => {
  if (e.data === 'SKIP_WAITING' || (e.data && e.data.type === 'SKIP_WAITING')) {
    self.skipWaiting();
  }
  if (e.data === 'CLEAR_API') {
    cacheMetadata.delete(API);
    cacheMetadata.delete(POOL_PAGES);
    e.waitUntil(Promise.all([
      caches.delete(API),
      caches.delete(POOL_PAGES),
    ]));
  }
  if (e.data === 'GET_CACHE_STATS' || (e.data && e.data.type === 'GET_CACHE_STATS')) {
    e.waitUntil((async () => {
      const stats = await getCacheStats();
      if (e.ports && e.ports[0]) {
        e.ports[0].postMessage(stats);
      }
    })());
  }
});

self.addEventListener('sync', (e) => {
  if (e.tag === OFFLINE_SYNC_TAG) {
    e.waitUntil(flushOfflineQueueFromSw());
  }
});

async function safeCachePut(cacheName, req, res) {
  try {
    const limits = CACHE_LIMITS[cacheName];
    const bytes = await estimateResponseBytes(res);
    if (limits && bytes > limits.maxBytes) {
      return false;
    }
    const cache = await caches.open(cacheName);
    await cache.put(req, res);
    const meta = getCacheMeta(cacheName);
    meta.set(requestKey(req), { bytes, lastAccessed: ++accessSeq });
    await enforceCacheLimits(cacheName);
    return true;
  } catch {
    // Gracefully handle QuotaExceededError or restricted storage environments
    return false;
  }
}

async function networkFirst(req, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req);
    if (res.ok && res.status === 200) {
      await safeCachePut(cacheName, req, res.clone());
    }
    return res;
  } catch {
    const cached = await cache.match(req);
    if (cached) {
      await touchCacheEntry(cacheName, req, cached);
      return cached;
    }
    if (fallbackUrl) {
      const pagesCache = await caches.open(PAGES);
      const fallback = await pagesCache.match(fallbackUrl);
      if (fallback) {
        await touchCacheEntry(PAGES, fallbackUrl, fallback);
        return fallback;
      }
    }
    return Response.error();
  }
}

async function poolPageNetworkFirst(req) {
  try {
    const res = await fetch(req);
    if (res.ok && res.status === 200) {
      await safeCachePut(POOL_PAGES, req, res.clone());
    }
    return res;
  } catch {
    const poolCache = await caches.open(POOL_PAGES);
    const cached = await poolCache.match(req);
    if (cached) {
      await touchCacheEntry(POOL_PAGES, req, cached);
      return cached;
    }
    const pagesCache = await caches.open(PAGES);
    const fallback = await pagesCache.match('/offline');
    if (fallback) {
      await touchCacheEntry(PAGES, '/offline', fallback);
      return fallback;
    }
    return Response.error();
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Static assets
  if (url.origin === self.location.origin && (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/'))) {
    e.respondWith(caches.open(STATIC).then(async (c) => {
      const cached = await c.match(req);
      if (cached) {
        await touchCacheEntry(STATIC, req, cached);
        return cached;
      }
      const r = await fetch(req);
      if (r.ok && r.status === 200) {
        await safeCachePut(STATIC, req, r.clone());
      }
      return r;
    }));
    return;
  }

  // Navigation requests
  if (req.mode === 'navigate') {
    // Never cache admin, arbiter, or personal authenticated pages
    if (EXCLUDED_PAGE_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
      return;
    }

    // Visited pool page documents (bounded cache of last N pools)
    if (url.origin === self.location.origin && POOL_PAGE_PATTERN.test(url.pathname)) {
      e.respondWith(poolPageNetworkFirst(req));
      return;
    }

    // General navigation fallback to /offline
    e.respondWith(networkFirst(req, PAGES, '/offline'));
    return;
  }

  // Read-only cacheable API requests
  if (CACHEABLE_API.test(url.pathname) && !url.pathname.includes('/sharecard')) {
    e.respondWith(networkFirst(req, API));
  }
});
`;

export function injectBuildId(template: string, buildId: string): string {
  if (!buildId) throw new Error('buildId must be a non-empty string');
  return template.replaceAll(SW_TEMPLATE_BUILD_ID_PLACEHOLDER, buildId);
}

export function generateSwSource(buildId: string): string {
  return injectBuildId(SW_TEMPLATE, buildId);
}
