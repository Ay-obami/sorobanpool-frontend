import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateSwSource } from './sw-build';

class MockCache {
  readonly store = new Map<string, { req: Request; res: Response }>();

  async put(req: Request | string, res: Response): Promise<void> {
    const key = typeof req === 'string' ? req : req.url;
    const requestObj = typeof req === 'string' ? new Request(`https://app.test${req}`) : req;
    this.store.set(key, { req: requestObj, res });
  }

  async add(url: string): Promise<void> {
    const fullUrl = url.startsWith('http') ? url : `https://app.test${url}`;
    await this.put(new Request(fullUrl), new Response(`cached:${url}`, { status: 200 }));
  }

  async match(req: Request | string): Promise<Response | undefined> {
    const key = typeof req === 'string' ? req : req.url;
    const entry = this.store.get(key) ?? this.store.get(`https://app.test${key}`);
    return entry?.res.clone();
  }

  async delete(req: Request | string): Promise<boolean> {
    const key = typeof req === 'string' ? req : req.url;
    return this.store.delete(key);
  }

  async keys(): Promise<Request[]> {
    return Array.from(this.store.values(), (entry) => entry.req);
  }
}

class MockCacheStorage {
  readonly caches = new Map<string, MockCache>();

  async open(name: string): Promise<MockCache> {
    let cache = this.caches.get(name);
    if (!cache) {
      cache = new MockCache();
      this.caches.set(name, cache);
    }
    return cache;
  }

  async delete(name: string): Promise<boolean> {
    return this.caches.delete(name);
  }

  async keys(): Promise<string[]> {
    return Array.from(this.caches.keys());
  }
}

interface SwHarness {
  mockCaches: MockCacheStorage;
  mockClients: {
    claim: ReturnType<typeof vi.fn>;
    matchAll: ReturnType<typeof vi.fn>;
  };
  triggerFetch(req: Request): Promise<Response>;
  triggerMessage(data: unknown): Promise<unknown>;
  triggerSync(tag: string): Promise<void>;
  triggerInstall(): Promise<void>;
}

function createSwHarness(fetchImpl: (req: Request) => Promise<Response>): SwHarness {
  const mockCaches = new MockCacheStorage();
  const listeners = new Map<string, ((event: unknown) => void)[]>();
  const mockClients = {
    claim: vi.fn().mockResolvedValue(undefined),
    matchAll: vi.fn().mockResolvedValue([]),
  };

  const mockSelf = {
    location: { origin: 'https://app.test' },
    clients: mockClients,
    skipWaiting: vi.fn(),
    addEventListener(type: string, cb: (event: unknown) => void) {
      const list = listeners.get(type) ?? [];
      list.push(cb);
      listeners.set(type, list);
    },
  };

  const source = generateSwSource('test-build');
  const boot = new Function('self', 'caches', 'fetch', source) as (
    selfObj: unknown,
    cachesObj: unknown,
    fetchFn: unknown,
  ) => void;
  boot(mockSelf, mockCaches, fetchImpl);

  async function dispatchWaitUntil(type: string, extra: Record<string, unknown>) {
    const promises: Promise<unknown>[] = [];
    const event = {
      ...extra,
      waitUntil: (p: Promise<unknown>) => {
        promises.push(Promise.resolve(p));
      },
    };
    for (const cb of listeners.get(type) ?? []) {
      cb(event);
    }
    await Promise.all(promises);
  }

  return {
    mockCaches,
    mockClients,
    async triggerInstall() {
      await dispatchWaitUntil('install', {});
    },
    async triggerFetch(req: Request) {
      let responsePromise: Promise<Response> | undefined;
      const event = {
        request: req,
        respondWith: (p: Promise<Response> | Response) => {
          responsePromise = Promise.resolve(p);
        },
      };
      for (const cb of listeners.get('fetch') ?? []) {
        cb(event);
      }
      if (!responsePromise) {
        throw new Error(`Fetch listener did not call respondWith for ${req.url}`);
      }
      return responsePromise;
    },
    async triggerMessage(data: unknown) {
      let reply: unknown;
      const port = {
        postMessage: (payload: unknown) => {
          reply = payload;
        },
      };
      await dispatchWaitUntil('message', { data, ports: [port] });
      return reply;
    },
    async triggerSync(tag: string) {
      await dispatchWaitUntil('sync', { tag });
    },
  };
}

describe('Service Worker cache limits, LRU eviction, and sync (#275, #276)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('evicts least-recently-used pool pages when exceeding maxEntries (10)', async () => {
    const harness = createSwHarness(async (req) => {
      return new Response(`pool:${req.url}`, { status: 200 });
    });

    for (let i = 1; i <= 11; i += 1) {
      const req = new Request(`https://app.test/pools/pool-${i}`);
      Object.defineProperty(req, 'mode', { value: 'navigate' });
      await harness.triggerFetch(req);
    }

    const poolCache = await harness.mockCaches.open('sorobanpool-pool-pages-test-build');
    const keys = (await poolCache.keys()).map((k) => new URL(k.url).pathname);

    expect(keys).toHaveLength(10);
    expect(keys).not.toContain('/pools/pool-1');
    expect(keys).toContain('/pools/pool-2');
    expect(keys).toContain('/pools/pool-11');
  });

  it('promotes accessed static assets in LRU order before evicting on maxEntries (80)', async () => {
    let networkShouldFail = false;
    const harness = createSwHarness(async (req) => {
      if (networkShouldFail) throw new Error('offline');
      return new Response(`asset:${req.url}`, { status: 200 });
    });

    // Populate 80 static assets (maxEntries for STATIC is 80)
    for (let i = 1; i <= 80; i += 1) {
      await harness.triggerFetch(new Request(`https://app.test/_next/static/chunk-${i}.js`));
    }

    // Touch chunk-1 via cache hit so chunk-2 becomes least recently used
    networkShouldFail = true;
    const hitRes = await harness.triggerFetch(new Request('https://app.test/_next/static/chunk-1.js'));
    expect(await hitRes.text()).toContain('chunk-1.js');

    // Fetch chunk-81 online -> must evict chunk-2 (LRU), keeping chunk-1
    networkShouldFail = false;
    await harness.triggerFetch(new Request('https://app.test/_next/static/chunk-81.js'));

    const staticCache = await harness.mockCaches.open('sorobanpool-static-test-build');
    const cachedPaths = (await staticCache.keys()).map((k) => new URL(k.url).pathname);
    expect(cachedPaths).toHaveLength(80);
    expect(cachedPaths).toContain('/_next/static/chunk-1.js');
    expect(cachedPaths).not.toContain('/_next/static/chunk-2.js');
    expect(cachedPaths).toContain('/_next/static/chunk-81.js');
  });

  it('evicts LRU API entries when exceeding maxBytes (2 MiB) and skips oversized responses', async () => {
    const bigPayload = 'x'.repeat(800 * 1024); // 800 KiB per response
    const oversizedPayload = 'z'.repeat(3 * 1024 * 1024); // 3 MiB > 2 MiB budget

    const harness = createSwHarness(async (req) => {
      if (req.url.includes('oversized')) {
        return new Response(oversizedPayload, { status: 200 });
      }
      return new Response(bigPayload, { status: 200 });
    });

    await harness.triggerFetch(new Request('https://app.test/v1/pools/a'));
    await harness.triggerFetch(new Request('https://app.test/v1/pools/b'));
    // 2 * 800 KiB = 1.6 MiB <= 2 MiB; third 800 KiB pushes to 2.4 MiB -> evicts /v1/pools/a
    await harness.triggerFetch(new Request('https://app.test/v1/pools/c'));

    const apiCache = await harness.mockCaches.open('sorobanpool-api-test-build');
    const apiPaths = (await apiCache.keys()).map((k) => new URL(k.url).pathname);
    expect(apiPaths).toEqual(['/v1/pools/b', '/v1/pools/c']);

    const statsAfter = (await harness.triggerMessage('GET_CACHE_STATS')) as Record<
      string,
      { entries: number; bytes: number; maxBytes: number }
    >;
    expect(statsAfter['sorobanpool-api-test-build'].entries).toBe(2);
    expect(statsAfter['sorobanpool-api-test-build'].bytes).toBeLessThanOrEqual(
      statsAfter['sorobanpool-api-test-build'].maxBytes,
    );

    // Oversized response (> 2 MiB) is skipped without wiping valid entries
    await harness.triggerFetch(new Request('https://app.test/v1/pools/oversized'));
    const pathsAfterOversized = (await apiCache.keys()).map((k) => new URL(k.url).pathname);
    expect(pathsAfterOversized).toEqual(['/v1/pools/b', '/v1/pools/c']);
  });

  it('preserves /offline in PAGES cache when evicting older pages', async () => {
    const harness = createSwHarness(async (req) => {
      return new Response(`page:${req.url}`, { status: 200 });
    });

    await harness.triggerInstall();

    for (let i = 1; i <= 32; i += 1) {
      const req = new Request(`https://app.test/explore?page=${i}`);
      Object.defineProperty(req, 'mode', { value: 'navigate' });
      await harness.triggerFetch(req);
    }

    const pagesCache = await harness.mockCaches.open('sorobanpool-pages-test-build');
    const paths = (await pagesCache.keys()).map((k) => new URL(k.url).pathname + new URL(k.url).search);
    expect(paths.length).toBeLessThanOrEqual(30);
    expect(paths).toContain('/offline');
    expect(paths).not.toContain('/explore?page=1');
  });

  it('clears API and pool-pages caches and stats on CLEAR_API message', async () => {
    const harness = createSwHarness(async () => new Response('ok', { status: 200 }));
    await harness.triggerFetch(new Request('https://app.test/v1/offers/1'));
    const poolReq = new Request('https://app.test/pools/abc');
    Object.defineProperty(poolReq, 'mode', { value: 'navigate' });
    await harness.triggerFetch(poolReq);

    await harness.triggerMessage('CLEAR_API');
    const stats = (await harness.triggerMessage('GET_CACHE_STATS')) as Record<
      string,
      { entries: number; bytes: number }
    >;
    expect(stats['sorobanpool-api-test-build'].entries).toBe(0);
    expect(stats['sorobanpool-api-test-build'].bytes).toBe(0);
    expect(stats['sorobanpool-pool-pages-test-build'].entries).toBe(0);
    expect(stats['sorobanpool-pool-pages-test-build'].bytes).toBe(0);
  });

  it('notifies window clients on Background Sync event for offline queue tag', async () => {
    const clientPostMessage = vi.fn();
    const harness = createSwHarness(async () => new Response('ok', { status: 200 }));
    harness.mockClients.matchAll.mockResolvedValue([{ postMessage: clientPostMessage }]);

    await harness.triggerSync('unrelated-tag');
    expect(clientPostMessage).not.toHaveBeenCalled();

    await harness.triggerSync('sorobanpool-offline-queue');
    expect(harness.mockClients.matchAll).toHaveBeenCalledWith({
      type: 'window',
      includeUncontrolled: true,
    });
    expect(clientPostMessage).toHaveBeenCalledWith({ type: 'REPLAY_OFFLINE_QUEUE' });
  });
});
