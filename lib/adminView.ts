// Pure helpers for the admin screens. Kept out of page files because Next.js
// only allows default and route-config exports from `page.tsx`.

export const MASK = '••••';

const SENSITIVE_KEY = /secret|token|password|passcode|bvn|\bnin\b|account|phone|email|address|signature|private/i;

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY.test(key);
}

/** `supplierAccountId` -> `supplier account id`. */
export function humanizeKey(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase();
}

export function formatDetailValue(key: string, value: unknown): string {
  if (isSensitiveKey(key)) return MASK;
  if (value === null || value === undefined) return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export interface DetailRow {
  key: string;
  label: string;
  value: string;
}

/** Key/value rows for an audit entry's data payload, sorted, with sensitive fields masked. */
export function readableDetails(data?: Record<string, unknown>): DetailRow[] {
  if (!data) return [];
  return Object.keys(data)
    .sort()
    .map((key) => ({ key, label: humanizeKey(key), value: formatDetailValue(key, data[key]) }));
}

export type DisputeState = 'OPEN' | 'RESOLVED' | 'TIMED_OUT';

export interface DisputeLike {
  id: string;
  poolId: string;
  state: DisputeState;
  openedAt: string;
  slaDueAt: string;
  resolvedAt?: string;
  arbiterId?: string;
}

export interface DisputeOverview {
  total: number;
  counts: Record<DisputeState, number>;
  breached: DisputeLike[];
  avgResolutionMs: number | null;
  workload: { arbiterId: string; open: number }[];
}

const DAY_MS = 86_400_000;

/**
 * Summarises disputes opened within the last `windowDays`.
 * An OPEN dispute is in SLA breach when its due time has passed.
 */
export function disputeOverview(
  disputes: DisputeLike[],
  windowDays: number,
  now: number = Date.now(),
): DisputeOverview {
  const since = now - windowDays * DAY_MS;
  const inWindow = disputes.filter((d) => Date.parse(d.openedAt) >= since);

  const counts: Record<DisputeState, number> = { OPEN: 0, RESOLVED: 0, TIMED_OUT: 0 };
  for (const d of inWindow) counts[d.state] += 1;

  const breached = inWindow
    .filter((d) => d.state === 'OPEN' && Date.parse(d.slaDueAt) < now)
    .sort((a, b) => Date.parse(a.slaDueAt) - Date.parse(b.slaDueAt));

  const resolved = inWindow.filter((d) => d.state === 'RESOLVED' && d.resolvedAt);
  const avgResolutionMs = resolved.length
    ? resolved.reduce((sum, d) => sum + (Date.parse(d.resolvedAt as string) - Date.parse(d.openedAt)), 0) /
      resolved.length
    : null;

  const byArbiter = new Map<string, number>();
  for (const d of inWindow) {
    if (d.state !== 'OPEN') continue;
    const key = d.arbiterId ?? 'Unassigned';
    byArbiter.set(key, (byArbiter.get(key) ?? 0) + 1);
  }
  const workload = [...byArbiter.entries()]
    .map(([arbiterId, open]) => ({ arbiterId, open }))
    // Ties: unassigned work first (nobody is looking at it yet), then by id so the order is stable.
    .sort((a, b) => b.open - a.open || Number(b.arbiterId === 'Unassigned') - Number(a.arbiterId === 'Unassigned') || a.arbiterId.localeCompare(b.arbiterId));

  return { total: inWindow.length, counts, breached, avgResolutionMs, workload };
}

/** Human-readable duration: `36h 5m`, `2d 4h`, or `—` when there is no data. */
export function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—';
  const totalMinutes = Math.round(ms / 60_000);
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  return `${hours}h ${minutes}m`;
}

export interface AuditEntry {
  id: string;
  actorId: string;
  action: string;
  target: string;
  at: string;
  data?: Record<string, unknown>;
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

function csvCell(value: string): string {
  const safe = FORMULA_PREFIX.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * Serializes filtered audit log entries to RFC 4180 CSV with sensitive detail fields masked
 * and spreadsheet formula prefixes neutralized.
 */
export function auditLogsToCsv(entries: readonly AuditEntry[]): string {
  const header = ['id', 'at', 'action', 'target', 'actorId', 'details'].join(',');
  const rows = entries.map((e) => {
    const details = readableDetails(e.data)
      .map((r) => `${r.label}: ${r.value}`)
      .join('; ');
    return [e.id, e.at, e.action, e.target, e.actorId, details].map(csvCell).join(',');
  });
  return [header, ...rows].join('\n');
}

export const AUDIT_EXPORT_LIMIT = 5;
export const AUDIT_EXPORT_WINDOW_MS = 60_000;

export interface ExportRateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
  recent: number[];
}

/** Sliding-window rate limit check for compliance audit exports. */
export function checkExportRateLimit(
  history: readonly number[],
  now: number = Date.now(),
  limit: number = AUDIT_EXPORT_LIMIT,
  windowMs: number = AUDIT_EXPORT_WINDOW_MS,
): ExportRateLimitResult {
  const recent = history.filter((ts) => Number.isFinite(ts) && ts > now - windowMs && ts <= now).sort((a, b) => a - b);
  if (recent.length >= limit) {
    const oldest = recent[0];
    return {
      allowed: false,
      remaining: 0,
      retryAfterMs: Math.max(1, oldest + windowMs - now),
      recent,
    };
  }
  return {
    allowed: true,
    remaining: limit - recent.length,
    retryAfterMs: 0,
    recent,
  };
}

/** Mask a phone number so support sees only the prefix and last four digits. */
export function maskPhone(phone?: string | null): string {
  if (!phone) return '—';
  const trimmed = phone.trim();
  if (!trimmed) return '—';
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length <= 4) return MASK;
  const last4 = digits.slice(-4);
  const prefixMatch = trimmed.match(/^\+\d{1,3}/);
  return prefixMatch ? `${prefixMatch[0]} ${MASK} ${last4}` : `${MASK} ${last4}`;
}

/** Mask an email address so support sees only the first character and domain. */
export function maskEmail(email?: string | null): string {
  if (!email) return '—';
  const trimmed = email.trim();
  const at = trimmed.indexOf('@');
  if (at <= 0 || at === trimmed.length - 1) return MASK;
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  return `${local[0]}${MASK}@${domain}`;
}

/** Shorten a Stellar/hex identifier for UI display without exposing the full string. */
export function shortenAddress(address?: string | null): string {
  if (!address) return '—';
  const trimmed = address.trim();
  if (trimmed.length <= 10) return trimmed;
  return `${trimmed.slice(0, 5)}…${trimmed.slice(-4)}`;
}

export type AdminUserStatus = 'ACTIVE' | 'SUSPENDED' | 'LOCKED';

export interface AdminUserRole {
  role: string;
  level: number;
  grantedAt?: string;
}

export interface AdminUserSession {
  id: string;
  device: string;
  ipMasked?: string;
  createdAt: string;
  lastActiveAt: string;
  expiresAt?: string;
  active: boolean;
}

export interface AdminUserDetail {
  id: string;
  phone: string;
  email?: string | null;
  displayName: string | null;
  status: AdminUserStatus;
  walletAddress: string | null;
  createdAt?: string;
  roles: AdminUserRole[];
  sessions: AdminUserSession[];
}

/** Sort active sessions first, then most recently active first. */
export function sortUserSessions(sessions: readonly AdminUserSession[]): AdminUserSession[] {
  return [...sessions].sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    return Date.parse(b.lastActiveAt) - Date.parse(a.lastActiveAt) || a.id.localeCompare(b.id);
  });
}
