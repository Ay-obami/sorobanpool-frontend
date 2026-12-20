/**
 * Rate-limited, PII-scrubbed client error reporter.
 */

export interface ClientErrorPayload {
  name: string;
  message: string;
  stack?: string;
  kind: 'error' | 'unhandledrejection' | 'manual';
  path: string;
  timestamp: string;
}

export interface ClientErrorReporterOptions {
  endpoint?: string;
  maxPerWindow?: number;
  windowMs?: number;
  sender?: (url: string, body: string) => Promise<void> | void;
}

const DEFAULT_ENDPOINT = '/api/client-errors';
const DEFAULT_MAX_PER_WINDOW = 10;
const DEFAULT_WINDOW_MS = 60_000;
const MAX_MESSAGE_LEN = 500;
const MAX_STACK_LEN = 2_000;

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const JWT_RE = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g;
const QUERY_SECRET_RE = /([?&](?:token|key|secret|password|passwd|api_key|apikey|auth|session)=)[^&\s]+/gi;
const STELLAR_SECRET_RE = /\bS[A-Z2-7]{55}\b/g;
const PHONE_RE = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?){2,3}\d{2,4}\b/g;
const SENSITIVE_KEY_RE = /(authorization|cookie|set-cookie|password|passwd|secret|token|ssn|email|phone|address|api[-_]?key)/i;

export function sanitizeText(input: string, maxLen: number): string {
  const scrubbed = input
    .replace(JWT_RE, '[REDACTED_JWT]')
    .replace(BEARER_RE, 'Bearer [REDACTED]')
    .replace(QUERY_SECRET_RE, '$1[REDACTED]')
    .replace(EMAIL_RE, '[REDACTED_EMAIL]')
    .replace(STELLAR_SECRET_RE, '[REDACTED_KEY]')
    .replace(PHONE_RE, '[REDACTED_PHONE]');

  return scrubbed.length > maxLen ? `${scrubbed.slice(0, maxLen)}…` : scrubbed;
}

export function sanitizePath(rawUrlOrPath: string): string {
  if (!rawUrlOrPath) return '/';
  try {
    const parsed = new URL(rawUrlOrPath, 'http://localhost');
    return sanitizeText(parsed.pathname, 200) || '/';
  } catch {
    const withoutQuery = rawUrlOrPath.split('?')[0]?.split('#')[0] ?? '/';
    return sanitizeText(withoutQuery, 200) || '/';
  }
}

export function normalizeError(
  err: unknown,
  kind: ClientErrorPayload['kind'],
  rawPath: string,
): ClientErrorPayload {
  let name = 'Error';
  let message = 'Unknown client error';
  let stack: string | undefined;

  if (err instanceof Error) {
    name = sanitizeText(err.name || 'Error', 100);
    message = sanitizeText(err.message || name, MAX_MESSAGE_LEN);
    if (err.stack) {
      stack = sanitizeText(err.stack, MAX_STACK_LEN);
    }
  } else if (typeof err === 'string') {
    message = sanitizeText(err, MAX_MESSAGE_LEN);
  } else if (err && typeof err === 'object') {
    const record = err as Record<string, unknown>;
    if (typeof record.name === 'string') {
      name = sanitizeText(record.name, 100);
    }
    const candidateMessage = record.message ?? record.error ?? record.reason;
    if (typeof candidateMessage === 'string') {
      message = sanitizeText(candidateMessage, MAX_MESSAGE_LEN);
    } else {
      try {
        const safeObj = scrubObject(record);
        message = sanitizeText(JSON.stringify(safeObj), MAX_MESSAGE_LEN);
      } catch {
        message = 'Non-serializable error object';
      }
    }
  }

  return {
    name,
    message,
    ...(stack ? { stack } : {}),
    kind,
    path: sanitizePath(rawPath),
    timestamp: new Date().toISOString(),
  };
}

function scrubObject(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (SENSITIVE_KEY_RE.test(key)) {
      out[key] = '[REDACTED]';
    } else if (typeof value === 'string') {
      out[key] = sanitizeText(value, 200);
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      out[key] = scrubObject(value as Record<string, unknown>);
    } else if (Array.isArray(value)) {
      out[key] = value.slice(0, 10).map((v) =>
        typeof v === 'string' ? sanitizeText(v, 200) : v,
      );
    } else {
      out[key] = value;
    }
  }
  return out;
}

export class ClientErrorRateLimiter {
  private readonly timestamps: number[] = [];
  private readonly maxPerWindow: number;
  private readonly windowMs: number;

  constructor(maxPerWindow = DEFAULT_MAX_PER_WINDOW, windowMs = DEFAULT_WINDOW_MS) {
    this.maxPerWindow = Math.max(1, maxPerWindow);
    this.windowMs = Math.max(1_000, windowMs);
  }

  allow(now = Date.now()): boolean {
    const cutoff = now - this.windowMs;
    while (this.timestamps.length > 0 && this.timestamps[0] <= cutoff) {
      this.timestamps.shift();
    }
    if (this.timestamps.length >= this.maxPerWindow) {
      return false;
    }
    this.timestamps.push(now);
    return true;
  }
}

async function defaultSend(url: string, body: string): Promise<void> {
  if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    const blob = new Blob([body], { type: 'application/json' });
    if (navigator.sendBeacon(url, blob)) {
      return;
    }
  }
  if (typeof fetch === 'function') {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    });
  }
}

export function createClientErrorReporter(options: ClientErrorReporterOptions = {}) {
  const endpoint = options.endpoint ?? DEFAULT_ENDPOINT;
  const limiter = new ClientErrorRateLimiter(
    options.maxPerWindow ?? DEFAULT_MAX_PER_WINDOW,
    options.windowMs ?? DEFAULT_WINDOW_MS,
  );
  const send = options.sender ?? defaultSend;

  function report(
    err: unknown,
    kind: ClientErrorPayload['kind'] = 'manual',
    rawPath?: string,
  ): boolean {
    if (!limiter.allow()) {
      return false;
    }
    const path =
      rawPath ??
      (typeof window !== 'undefined' && window.location
        ? `${window.location.pathname}${window.location.search}`
        : '/');
    const payload = normalizeError(err, kind, path);
    void Promise.resolve(send(endpoint, JSON.stringify(payload))).catch(() => {
      // Swallow transport failures so error reporting cannot cause loops.
    });
    return true;
  }

  return { report };
}

export function installGlobalErrorListeners(
  options: ClientErrorReporterOptions = {},
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  const reporter = createClientErrorReporter(options);

  const onError = (event: ErrorEvent) => {
    const target = event.error ?? event.message ?? 'Unhandled window error';
    const path = event.filename || window.location?.pathname || '/';
    reporter.report(target, 'error', path);
  };

  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    const path = window.location?.pathname || '/';
    reporter.report(event.reason ?? 'Unhandled promise rejection', 'unhandledrejection', path);
  };

  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onUnhandledRejection);

  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onUnhandledRejection);
  };
}
