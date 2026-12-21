/** USDC on Stellar has 7 decimals; the API and the chain use integer stroops. */
export const STROOPS_PER_USDC = 10_000_000n;

export function toStroops(usdc: string): bigint {
  const m = /^(\d+)(?:\.(\d{1,7}))?$/.exec(usdc);
  if (!m) throw new Error(`invalid USDC amount: ${usdc}`);
  return BigInt(m[1]!) * STROOPS_PER_USDC + BigInt((m[2] ?? '').padEnd(7, '0'));
}

/** "12.5" (no trailing zeros). Used in info sheets only: traders see naira, not dollars. */
export function formatUsdc(stroops: bigint | string, locale = 'en'): string {
  const v = BigInt(stroops);
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const whole = abs / STROOPS_PER_USDC;
  const frac = (abs % STROOPS_PER_USDC).toString().padStart(7, '0').replace(/0+$/, '');
  const resolved = displayLocale(locale);
  const integer = new Intl.NumberFormat(resolved, { useGrouping: false, maximumFractionDigits: 0 }).format(whole);
  const decimal = new Intl.NumberFormat(resolved).formatToParts(1.1).find((part) => part.type === 'decimal')?.value ?? '.';
  return `${neg ? '-' : ''}${integer}${frac ? `${decimal}${frac}` : ''}`;
}

/** USD money display from exact seven-decimal stroops. */
export function formatUsdStroops(stroops: bigint | string, locale = 'en'): string {
  const value = BigInt(stroops);
  return `${value < 0n ? '-' : ''}${formatUsdc(value < 0n ? -value : value, locale)}`;
}

/** The app has English and Nigerian Pidgin translations; money and dates use Nigerian conventions. */
export const WAT_TIME_ZONE = 'Africa/Lagos';

export function displayLocale(locale = 'en'): string {
  if (locale === 'en') return 'en-NG';
  if (locale === 'pcm') return 'pcm-NG';
  return locale;
}

/** Preserve integer precision all the way into Intl (never pass a BigInt through Number). */
function exactInteger(value: bigint | number | string): bigint {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) {
    throw new RangeError('amount must be a safe integer or an exact bigint/string');
  }
  if (typeof value === 'string' && value.trim() === '') {
    throw new RangeError('amount must not be empty'); // BigInt('') is 0n, which would print as a real amount
  }
  return BigInt(value);
}

/** Locale-aware digit grouping, including integer values beyond Number.MAX_SAFE_INTEGER. */
export function groupDigits(n: bigint | number | string, locale = 'en'): string {
  return new Intl.NumberFormat(displayLocale(locale), {
    useGrouping: true,
    maximumFractionDigits: 0,
  }).format(exactInteger(n));
}

/** Whole-naira amounts, formatted using Intl without floating-point conversion. */
export function formatNaira(n: bigint | number | string, locale = 'en'): string {
  return new Intl.NumberFormat(displayLocale(locale), {
    style: 'currency',
    currency: 'NGN',
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(exactInteger(n));
}

/** An exchange-rate quote, unlike transferred funds, can include decimal naira. */
export function formatNairaRate(rate: number, locale = 'en'): string {
  if (!Number.isFinite(rate)) throw new RangeError('invalid exchange rate');
  return new Intl.NumberFormat(displayLocale(locale), {
    style: 'currency',
    currency: 'NGN',
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(rate);
}

/** Decimal USD amounts supplied by reporting APIs (not integer stroops). */
export function formatUsdNumber(value: number, locale = 'en'): string {
  if (!Number.isFinite(value)) throw new RangeError('invalid dollar amount');
  return new Intl.NumberFormat(displayLocale(locale), {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

/** Decimal counts and other non-integer reporting values (not money balances). */
export function formatNumber(value: number, locale = 'en'): string {
  if (!Number.isFinite(value)) throw new RangeError('invalid number');
  return new Intl.NumberFormat(displayLocale(locale), { maximumFractionDigits: 2 }).format(value);
}

/** Format an absolute date in WAT regardless of the user's device time zone. */
export function formatDate(
  value: Date | string | number,
  locale = 'en',
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' },
): string {
  return new Intl.DateTimeFormat(displayLocale(locale), {
    ...options,
    timeZone: WAT_TIME_ZONE,
  }).format(new Date(value));
}

/** Format pickup windows in the user's locale and Nigeria's time zone. */
export function formatDateTimeRange(start: Date | string | number, end: Date | string | number, locale = 'en'): string {
  const formatter = new Intl.DateTimeFormat(displayLocale(locale), { timeZone: WAT_TIME_ZONE, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return formatter.formatRange(new Date(start), new Date(end));
}

export const formatDateTime = (value: Date | string | number, locale = 'en'): string =>
  formatDate(value, locale, { dateStyle: 'medium', timeStyle: 'short' });

export const formatTime = (value: Date | string | number, locale = 'en'): string =>
  formatDate(value, locale, { hour: '2-digit', minute: '2-digit' });

/** Stable date-only grouping key calculated in WAT, not the browser's local zone. */
export function watDateKey(value: Date | string | number): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: WAT_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(value));
  const part = (name: string) => parts.find((p) => p.type === name)!.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** Text for date and time controls that represent a WAT wall-clock value. */
export function toWatDateTimeInput(value: Date | string | number): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: WAT_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(value));
  const part = (name: string) => parts.find((p) => p.type === name)!.value;
  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
}

/** Nigeria observes UTC+01:00 year-round (no daylight saving). */
export function fromWatDateTimeInput(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    throw new Error('invalid WAT date and time');
  }
  const date = new Date(`${value}:00+01:00`);
  if (Number.isNaN(date.getTime()) || toWatDateTimeInput(date) !== value) {
    throw new Error('invalid WAT date and time');
  }
  return date;
}

/** Convert a datetime-local control value using the browser's local time zone. */
export function fromLocalDateTimeInput(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new Error('invalid local date and time');
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || toLocalDateTimeInput(date) !== value) throw new Error('invalid local date and time');
  return date;
}

export function toLocalDateTimeInput(value: Date | string | number): string {
  const date = new Date(value);
  const part = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}T${part(date.getHours())}:${part(date.getMinutes())}`;
}

/** Naira estimate for a stroop amount at `ngnPerUsd`, rounded up (never understate what someone pays). */
export function stroopsToNairaCeil(stroops: bigint, ngnPerUsd: number): bigint {
  const scaled = BigInt(Math.round(ngnPerUsd * 1_000_000));
  const num = stroops * scaled;
  const den = STROOPS_PER_USDC * 1_000_000n;
  return (num + den - 1n) / den;
}

export interface Countdown {
  done: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

export function countdown(deadline: Date | string | number, now: number = Date.now()): Countdown {
  const ms = Math.max(0, new Date(deadline).getTime() - now);
  const s = Math.floor(ms / 1000);
  return { done: ms === 0, days: Math.floor(s / 86400), hours: Math.floor((s % 86400) / 3600), minutes: Math.floor((s % 3600) / 60), seconds: s % 60 };
}

/** 0.0321 -> "3.2%". */
export const percent = (ratio: number, digits = 1): string => `${(ratio * 100).toFixed(digits)}%`;

/** Buckets a signed second offset into the unit Intl.RelativeTimeFormat should use: seconds under a minute, then minutes, hours, days. */
export function relativeTimeParts(diffSeconds: number): { value: number; unit: Intl.RelativeTimeFormatUnit } {
  const abs = Math.abs(diffSeconds);
  if (abs < 60) return { value: Math.round(diffSeconds), unit: 'second' };
  if (abs < 3600) return { value: Math.round(diffSeconds / 60), unit: 'minute' };
  if (abs < 86400) return { value: Math.round(diffSeconds / 3600), unit: 'hour' };
  return { value: Math.round(diffSeconds / 86400), unit: 'day' };
}

/** Hours remaining below which the fill deadline should read as "closing soon" or "closing now". Shared with notification timing so a reminder fires at the same point the UI turns urgent. */
export const DEADLINE_WARN_HOURS = 24;
export const DEADLINE_CRITICAL_HOURS = 2;

/** Long addresses are unreadable on a phone: GABCD…WXYZ. */
export const shortAddress = (a: string): string => (a.length > 14 ? `${a.slice(0, 5)}…${a.slice(-4)}` : a);

/** Fully localized relative time, keeping the bucketing logic in one place. */
export function formatRelativeTime(diffSeconds: number, locale = 'en'): string {
  const { value, unit } = relativeTimeParts(diffSeconds);
  return new Intl.RelativeTimeFormat(displayLocale(locale), { numeric: 'auto' }).format(value, unit);
}

/** Neutralize CSV formula prefixes and apply RFC 4180 quoting. */
export function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value == null ? '' : String(value);
  const safe = /^[=+@\t\r]/.test(raw) || (/^-/.test(raw) && !/^-\d/.test(raw)) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/** Build an RFC 4180 CSV document from localized headers and rows. */
export function buildCsv(
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>,
): string {
  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}

export interface HistoryPoolsCsvOptions {
  headers: {
    product: string;
    status: string;
    units: string;
    unitPrice: string;
    hub: string;
    date: string;
  };
  getStatusLabel: (state: import('./types').PoolState) => string;
  locale?: string;
  unknownProduct?: string;
}

/** Format user pool history as CSV using only non-sensitive display fields (omits addresses and share slugs). */
export function formatHistoryPoolsCsv(
  pools: readonly import('./types').PoolCard[],
  opts: HistoryPoolsCsvOptions,
): string {
  const locale = opts.locale ?? 'en';
  const headers = [
    opts.headers.product,
    opts.headers.status,
    opts.headers.units,
    opts.headers.unitPrice,
    opts.headers.hub,
    opts.headers.date,
  ];
  const rows = pools.map((p) => [
    p.title ?? opts.unknownProduct ?? 'Group buy',
    opts.getStatusLabel(p.state),
    p.unitLabel ? `${p.totalUnits} ${p.unitLabel}` : String(p.totalUnits),
    p.currentUnitPriceNaira ? (p.currentUnitPriceNaira.startsWith('₦') ? p.currentUnitPriceNaira : `₦${p.currentUnitPriceNaira}`) : '—',
    p.hub,
    formatDateTime(p.fillDeadline, locale),
  ]);
  return buildCsv(headers, rows);
}

export interface HistoryActivityCsvOptions {
  headers: {
    date: string;
    type: string;
    product: string;
    amount: string;
  };
  getTypeLabel: (kind: import('./types').WalletActivity['kind']) => string;
  formatAmount: (item: import('./types').WalletActivity) => string;
  locale?: string;
}

/** Format wallet activity history as CSV using only non-sensitive display fields. */
export function formatHistoryActivityCsv(
  activities: readonly import('./types').WalletActivity[],
  opts: HistoryActivityCsvOptions,
): string {
  const locale = opts.locale ?? 'en';
  const headers = [opts.headers.date, opts.headers.type, opts.headers.product, opts.headers.amount];
  const rows = activities.map((item) => [
    formatDateTime(item.timestamp, locale),
    opts.getTypeLabel(item.kind),
    item.poolTitle ?? '',
    opts.formatAmount(item),
  ]);
  return buildCsv(headers, rows);
}

/** Mask a phone number to prevent shoulder surfing, leaving at most country prefix and last 4 digits. */
export function maskPhone(phone: string): string {
  const compact = phone.trim().replace(/[\s()-]/g, '');
  if (!compact) return '';
  if (compact.length <= 4) return '•'.repeat(compact.length);
  if (compact.length < 8) return `${'•'.repeat(compact.length - 2)}${compact.slice(-2)}`;
  if (compact.startsWith('+') && compact.length >= 10) {
    return `${compact.slice(0, 4)}${'•'.repeat(compact.length - 8)}${compact.slice(-4)}`;
  }
  return `${'•'.repeat(compact.length - 4)}${compact.slice(-4)}`;
}

/** Mask a bank account number or account ID, keeping only the trailing digits visible. */
export function maskAccountNumber(accountNumber: string): string {
  const compact = accountNumber.trim().replace(/[\s-]/g, '');
  if (!compact) return '';
  if (compact.length <= 4) return '•'.repeat(compact.length);
  if (compact.length <= 7) return `${'•'.repeat(compact.length - 2)}${compact.slice(-2)}`;
  const maskLen = Math.min(compact.length - 4, 8);
  return `${'•'.repeat(maskLen)}${compact.slice(-4)}`;
}

export const maskBankAccount = maskAccountNumber;
