/** A parameter the contract manages. `min` and `max` are the hard caps: the app never lets an edit go past them. */
export interface ParamSpec {
  key: string;
  label: string;
  value: number;
  min: number;
  max: number;
  unit: string;
}

export type ParamError = 'NOT_A_NUMBER' | 'BELOW_CAP' | 'ABOVE_CAP';
export type ParamCheck = { ok: true; value: number } | { ok: false; error: ParamError };

/** Checks a typed value against its hard caps. Empty or non-numeric input is rejected. */
export function checkParam(spec: ParamSpec, raw: string): ParamCheck {
  const text = raw.trim();
  const value = text === '' ? Number.NaN : Number(text);
  if (!Number.isFinite(value)) return { ok: false, error: 'NOT_A_NUMBER' };
  if (value < spec.min) return { ok: false, error: 'BELOW_CAP' };
  if (value > spec.max) return { ok: false, error: 'ABOVE_CAP' };
  return { ok: true, value };
}

export interface ParamChange {
  key: string;
  label: string;
  unit: string;
  from: number;
  to: number;
}

/** Every parameter whose valid typed value differs from the current one. Invalid or unchanged fields are left out. */
export function paramChanges(specs: ParamSpec[], draft: Record<string, string>): ParamChange[] {
  return specs.flatMap((spec) => {
    const raw = draft[spec.key];
    if (raw === undefined) return [];
    const check = checkParam(spec, raw);
    if (!check.ok || check.value === spec.value) return [];
    return [{ key: spec.key, label: spec.label, unit: spec.unit, from: spec.value, to: check.value }];
  });
}

/** True when every edited field passes its cap check. */
export function draftIsValid(specs: ParamSpec[], draft: Record<string, string>): boolean {
  return specs.every((spec) => {
    const raw = draft[spec.key];
    return raw === undefined || checkParam(spec, raw).ok;
  });
}

export interface ParamHistoryDiff {
  key: string;
  label?: string;
  unit?: string;
  from: number;
  to: number;
}

export interface ParamHistoryEntry {
  id: string;
  proposalId: string;
  proposalUrl?: string;
  status: string;
  actor?: string;
  changedAt: string;
  changes: ParamHistoryDiff[];
}

/** Normalizes `/admin/params/history` responses (array or `{ history }`), returning `[]` for unknown payloads. */
export function normalizeParamHistory(raw: unknown): ParamHistoryEntry[] {
  if (Array.isArray(raw)) return raw as ParamHistoryEntry[];
  if (raw && typeof raw === 'object' && Array.isArray((raw as { history?: unknown }).history)) {
    return (raw as { history: ParamHistoryEntry[] }).history;
  }
  return [];
}

/** Returns parameter history ordered newest first without mutating the input array. */
export function sortParamHistory(entries: readonly ParamHistoryEntry[]): ParamHistoryEntry[] {
  return [...entries].sort((a, b) => Date.parse(b.changedAt) - Date.parse(a.changedAt) || a.id.localeCompare(b.id));
}

/** Enriches a history diff with human label/unit from `specs` and computes the numeric delta. */
export function formatParamDiff(
  diff: ParamHistoryDiff,
  specs: readonly ParamSpec[] = [],
): { label: string; unit: string; from: number; to: number; delta: number } {
  const spec = specs.find((s) => s.key === diff.key);
  return {
    label: diff.label ?? spec?.label ?? diff.key,
    unit: diff.unit ?? spec?.unit ?? '',
    from: diff.from,
    to: diff.to,
    delta: diff.to - diff.from,
  };
}

/** Resolves a safe href to the governance proposal for a parameter change entry. */
export function proposalHref(entry: Pick<ParamHistoryEntry, 'proposalId' | 'proposalUrl'>): string {
  if (entry.proposalUrl && (/^\/(?!\/)/.test(entry.proposalUrl) || /^https?:\/\//i.test(entry.proposalUrl))) {
    return entry.proposalUrl;
  }
  return `/admin/params/proposals/${encodeURIComponent(entry.proposalId)}`;
}
