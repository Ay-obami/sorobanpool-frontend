import type { WhitelistedActionType } from './offline-queue';

const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';
export const apiUrl = (path: string): string => `${BASE}/v1${path}`;
const REFRESH_KEY = 'sp.refresh';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly contractCode?: number,
    public readonly issues?: { path: string; message: string }[],
  ) {
    super(message);
  }
}

let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;

/**
 * Safe localStorage access that handles private mode, quota errors, and blocked storage.
 * Returns null if storage is unavailable, allowing the app to continue with in-memory fallback.
 */
const storage = (): Storage | null => {
  try {
    if (typeof localStorage === 'undefined') return null;
    // Test if we can actually write (some browsers allow access but throw on write in private mode)
    localStorage.setItem('sp.test', '1');
    localStorage.removeItem('sp.test');
    return localStorage;
  } catch {
    return null; // private mode or blocked storage: stay signed in for this tab only
  }
};

export const session = {
  set(tokens: { accessToken: string; refreshToken: string }): void {
    accessToken = tokens.accessToken;
    try {
      storage()?.setItem(REFRESH_KEY, tokens.refreshToken);
    } catch (e) {
      // QuotaExceededError or other storage failure: keep access token in memory for this session
      console.warn('Failed to store refresh token:', e);
    }
  },
  clear(): void {
    accessToken = null;
    try {
      storage()?.removeItem(REFRESH_KEY);
    } catch {
      // Storage unavailable, but we've cleared the in-memory token
    }
  },
  get hasRefresh(): boolean {
    try {
      return !!storage()?.getItem(REFRESH_KEY);
    } catch {
      return false;
    }
  },
  get access(): string | null {
    return accessToken;
  },
};

async function raw(path: string, init: RequestInit & { auth?: boolean }): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
  if (init.auth !== false && accessToken) headers.set('authorization', `Bearer ${accessToken}`);
  return fetch(`${BASE}/v1${path}`, { ...init, headers });
}

/** Exchanges the stored refresh token (rotating). One refresh at a time; concurrent callers share it. */
async function refresh(): Promise<boolean> {
  let token: string | null = null;
  try {
    token = storage()?.getItem(REFRESH_KEY) ?? null;
  } catch {
    return false; // Storage error, cannot retrieve refresh token
  }
  if (!token) return false;
  refreshing ??= (async () => {
    try {
      const res = await raw('/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken: token }), auth: false });
      if (!res.ok) {
        session.clear();
        return false;
      }
      session.set(await res.json());
      return true;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

/** Loaded on first use, to keep it out of the first page load. A restored session preloads it while online. */
const enqueue = async (type: WhitelistedActionType, body: unknown) => (await import('./offline-queue')).enqueueAction(type, body);

export async function api<T = unknown>(
  path: string,
  opts: { method?: string; body?: unknown; auth?: boolean; actionType?: WhitelistedActionType } = {},
): Promise<T> {
  // If whitelisted action and device is offline, enqueue immediately without throwing
  if (opts.actionType && typeof navigator !== 'undefined' && !navigator.onLine) {
    const queued = await enqueue(opts.actionType, opts.body);
    return queued as unknown as T;
  }

  const init = { method: opts.method ?? (opts.body ? 'POST' : 'GET'), body: opts.body === undefined ? undefined : JSON.stringify(opts.body), auth: opts.auth };

  let res: Response;
  try {
    res = await raw(path, init);
  } catch (err) {
    // If a whitelisted action fails due to a network error, queue it safely
    if (opts.actionType) {
      const queued = await enqueue(opts.actionType, opts.body);
      return queued as unknown as T;
    }
    throw err;
  }

  if (res.status === 401 && opts.auth !== false && (await refresh())) {
    try {
      res = await raw(path, init);
    } catch (err) {
      if (opts.actionType) {
        const queued = await enqueue(opts.actionType, opts.body);
        return queued as unknown as T;
      }
      throw err;
    }
  }

  if (res.status === 204) return undefined as T;
  const text = await res.text();
  // An empty 200 is how the API says "nothing" (e.g. no supplier profile yet): that is null, not an empty object.
  if (res.ok && !text) return null as T;
  const json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  if (!res.ok) {
    throw new ApiError(res.status, String(json.error ?? 'HTTP'), String(json.message ?? res.statusText), typeof json.contractCode === 'number' ? json.contractCode : undefined, json.issues as ApiError['issues']);
  }
  return json as T;
}

// Named exports for statement and bond (issues #125, #126)
export { type Statement, type BondInfo } from './types';
export const getStatement = () => api<import('./types').Statement>('/suppliers/statement');
export const getBond = () => api<import('./types').BondInfo>('/bonds/me');

export interface NewOfferForm {
  title: string;
  brand: string;
  unitLabel: string;
  category: string;
  description: string;
  maxUnits: number;
  maxPerMember: number;
  leadTimeHours: number;
  validDays: number;
  tiers: { minUnits: number; priceNaira: number }[];
  deliveryAreas: { state: string; lga?: string }[];
}

/** Saves a new offer as a draft (`POST /offers`). Publishing is a separate step that needs at least two photos. */
export function createOffer(form: NewOfferForm) {
  const tiersNgn = form.tiers.map((t) => ({ minUnits: t.minUnits, priceNgn: String(Math.round(t.priceNaira)) }));
  return api<{ id: string; status: string; flags: unknown[] }>('/offers', {
    body: {
      title: form.title.trim(),
      brand: form.brand.trim() || undefined,
      unitLabel: form.unitLabel.trim(),
      category: form.category.trim().toLowerCase(),
      description: form.description.trim(),
      images: [],
      tiersNgn,
      moq: tiersNgn[0]?.minUnits,
      maxUnits: form.maxUnits,
      maxPerMember: form.maxPerMember,
      leadTimeHours: form.leadTimeHours,
      deliveryAreas: form.deliveryAreas,
      validUntil: new Date(Date.now() + form.validDays * 86_400_000).toISOString(),
    },
  });
}

/** Autosaves an offer draft using a server revision to detect concurrent edits. */
export function saveOfferDraft(form: NewOfferForm, revision?: string) {
  return api<{ id: string; revision: string }>('/offers/drafts', {
    body: { ...form, revision },
  });
}
export const deleteOfferDraft = (id: string) => api<void>(`/offers/drafts/${encodeURIComponent(id)}`, { method: 'DELETE' });

// The backend does not serve the next three routes yet; until it does, these screens show their load error.
export interface SupplierDispute {
  id: string;
  poolId: string;
  opener: string;
  state: 'OPEN' | 'RESOLVED' | 'TIMED_OUT';
  claimedAmount: number;
  openedAt: string;
  slaDueAt: string;
  msToSla: number;
  itemName?: string;
}
export const getSupplierDisputes = (address: string) =>
  api<SupplierDispute[]>(`/suppliers/${encodeURIComponent(address)}/disputes`);
export const submitDisputeResponse = (
  disputeId: string,
  body: { resolution: 'REFUND' | 'REPLACE' | 'REJECT'; message: string; evidenceId?: string },
) => api<void>(`/disputes/${encodeURIComponent(disputeId)}/response`, { body });
export const getSupplierReputation = (address: string) =>
  api<import('./types').SupplierReputation>(`/suppliers/${encodeURIComponent(address)}/reputation`);
export type OfferPerformanceRange = '7d' | '30d' | '90d' | 'all';

export interface OfferPerformanceSummary {
  range: OfferPerformanceRange;
  created: number;
  filled: number;
  failed: number;
}

const FILLED_STATES = new Set(['Filled', 'Accepted', 'Dispatched', 'Delivered', 'Settled']);
const FAILED_STATES = new Set(['Failed', 'Expired', 'Cancelled']);
const RANGE_DAYS: Record<Exclude<OfferPerformanceRange, 'all'>, number> = { '7d': 7, '30d': 30, '90d': 90 };

/** Pure helper that summarizes offer pool outcomes within the selected time range. */
export function summarizeOfferPerformance(
  pools: readonly { state: string; createdAt?: string; fillDeadline?: string }[],
  range: OfferPerformanceRange,
  now: number = Date.now(),
): OfferPerformanceSummary {
  const cutoff = range === 'all' ? null : now - RANGE_DAYS[range] * 86_400_000;
  let created = 0;
  let filled = 0;
  let failed = 0;
  for (const pool of pools) {
    if (cutoff !== null) {
      const ts = pool.createdAt ?? pool.fillDeadline;
      if (ts) {
        const ms = Date.parse(ts);
        if (Number.isFinite(ms) && ms < cutoff) continue;
      }
    }
    created += 1;
    if (FILLED_STATES.has(pool.state)) filled += 1;
    else if (FAILED_STATES.has(pool.state)) failed += 1;
  }
  return { range, created, filled, failed };
}

/** Fetches the supplier offer performance summary for a given time range. */
export const getSupplierPerformance = (range: OfferPerformanceRange = '30d') =>
  api<OfferPerformanceSummary>(`/suppliers/performance?range=${encodeURIComponent(range)}`);

export const getSupplierNotifications = () =>
  api<import('./types').SupplierNotification[]>('/suppliers/me/notifications');

export const markSupplierNotificationRead = (id: string) =>
  api<void>(`/suppliers/me/notifications/${encodeURIComponent(id)}/read`, { method: 'POST', body: {} });

export const markAllSupplierNotificationsRead = () =>
  api<void>('/suppliers/me/notifications/read-all', { method: 'POST', body: {} });
