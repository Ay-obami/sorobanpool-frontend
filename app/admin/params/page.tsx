'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { ErrorExplainer } from '@/components/feedback/ErrorExplainer';
import { api } from '@/lib/api';
import { formatDateTime, shortAddress } from '@/lib/format';
import { checkParam, draftIsValid, formatParamDiff, normalizeParamHistory, paramChanges, proposalHref, sortParamHistory, type ParamHistoryEntry, type ParamSpec } from '@/lib/params';

const XdrExport = dynamic(
  () => import('@/components/admin/XdrExport').then((m) => m.XdrExport),
  {
    loading: () => (
      <div
        role="status"
        aria-label="Loading export component"
        className="min-h-[5rem] rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-center text-sm text-neutral-600"
      >
        <span className="sr-only">Loading export component</span>
        <p>Loading export…</p>
      </div>
    ),
  },
);

interface Proposal {
  txXdr: string;
}

export default function AdminParams() {
  const q = useQuery({ queryKey: ['admin', 'params'], queryFn: () => api<{ params: ParamSpec[] }>('/admin/params') });
  const historyQ = useQuery({ queryKey: ['admin', 'params', 'history'], queryFn: () => api<unknown>('/admin/params/history') });
  if (q.error) return <ErrorExplainer error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return null;
  const history = sortParamHistory(normalizeParamHistory(historyQ.data));
  return (
    <div className="space-y-8">
      <ParamEditor key={q.dataUpdatedAt} specs={q.data.params} />
      <ParamHistoryTimeline entries={history} specs={q.data.params} error={historyQ.error} onRetry={() => void historyQ.refetch()} />
    </div>
  );
}

function ParamEditor({ specs }: { specs: ParamSpec[] }) {
  const t = useTranslations('admin.params');
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(specs.map((s) => [s.key, String(s.value)])));
  const changes = paramChanges(specs, draft);
  const valid = draftIsValid(specs, draft);
  const propose = useMutation({
    mutationFn: () => api<Proposal>('/admin/params/proposals', { body: { changes: Object.fromEntries(changes.map((c) => [c.key, c.to])) } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['admin', 'params', 'history'] }),
  });

  return (
    <div className="space-y-5">
      <p className="text-sm text-neutral-700">{t('help')}</p>
      <form
        className="space-y-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (changes.length > 0 && valid) propose.mutate();
        }}
      >
        {specs.map((spec) => {
          const id = `param-${spec.key}`;
          const hint = `${id}-hint`;
          const raw = draft[spec.key] ?? '';
          const check = checkParam(spec, raw);
          return (
            <div key={spec.key}>
              <label htmlFor={id} className="block font-semibold">{spec.label}</label>
              <p id={hint} className="text-xs text-neutral-700">{t('range', { min: spec.min, max: spec.max, unit: spec.unit })}</p>
              <input
                id={id}
                type="number"
                inputMode="decimal"
                value={raw}
                aria-describedby={hint}
                aria-invalid={!check.ok}
                onChange={(e) => {
                  const next = e.target.value;
                  setDraft((d) => ({ ...d, [spec.key]: next }));
                  propose.reset();
                }}
                className="mt-1 min-h-12 w-full rounded-lg border border-neutral-500 px-3"
              />
              {!check.ok && <p role="alert" className="mt-1 text-sm text-red-800">{t(`error.${check.error}`, { min: spec.min, max: spec.max, unit: spec.unit })}</p>}
            </div>
          );
        })}

        <section aria-labelledby="diff-h" className="space-y-2">
          <h2 id="diff-h" className="font-semibold">{t('diff')}</h2>
          {changes.length === 0 ? (
            <p className="text-neutral-700">{t('noChanges')}</p>
          ) : (
            <ul className="space-y-1">
              {changes.map((c) => (
                <li key={c.key} className="flex justify-between rounded-lg bg-white p-3 text-sm">
                  <span>{c.label}</span>
                  <span className="tabular-nums">{t('change', { from: c.from, to: c.to, unit: c.unit })}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <button
          type="submit"
          disabled={changes.length === 0 || !valid || propose.isPending}
          className="min-h-12 w-full rounded-xl bg-emerald-800 text-lg font-bold text-white disabled:opacity-60"
        >
          {propose.isPending ? t('preparing') : t('prepare')}
        </button>
      </form>

      {propose.error && <ErrorExplainer error={propose.error} onRetry={() => propose.mutate()} />}
      {propose.data && <XdrExport xdr={propose.data.txXdr} filename="sorobanpool-params-proposal.xdr" />}
    </div>
  );
}

function ParamHistoryTimeline({
  entries,
  specs,
  error,
  onRetry,
}: {
  entries: ParamHistoryEntry[];
  specs: ParamSpec[];
  error: unknown;
  onRetry: () => void;
}) {
  const t = useTranslations('admin.params');
  const th = useTranslations('admin.params.history');
  const locale = useLocale();

  return (
    <section aria-labelledby="param-history-h" className="space-y-3" data-testid="param-history">
      <h2 id="param-history-h" className="font-semibold">{th('title')}</h2>
      {error !== null && error !== undefined && <ErrorExplainer error={error} onRetry={onRetry} />}
      {entries.length === 0 ? (
        <p className="rounded-xl border border-neutral-200 bg-white p-4 text-sm text-neutral-700">{th('empty')}</p>
      ) : (
        <ol className="space-y-3 border-l-2 border-neutral-200 pl-4">
          {entries.map((entry) => (
            <li key={entry.id} data-testid="param-history-entry" className="space-y-2 rounded-xl border border-neutral-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-700">
                <div className="flex flex-wrap items-center gap-2">
                  <time dateTime={entry.changedAt} className="font-medium text-neutral-900">
                    {formatDateTime(entry.changedAt, locale)}
                  </time>
                  <span className="rounded-full bg-neutral-100 px-2 py-0.5 font-semibold text-neutral-800">{entry.status}</span>
                  {entry.actor && <span>{th('byActor', { actor: shortAddress(entry.actor) })}</span>}
                </div>
                <Link href={proposalHref(entry)} className="font-semibold text-emerald-900 underline">
                  {th('proposalLink', { id: entry.proposalId })}
                </Link>
              </div>
              <ul className="space-y-1">
                {entry.changes.map((c) => {
                  const d = formatParamDiff(c, specs);
                  const deltaLabel = `${d.delta > 0 ? '+' : ''}${d.delta}${d.unit ? ` ${d.unit}` : ''}`;
                  return (
                    <li key={`${entry.id}-${c.key}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-neutral-50 px-3 py-2 text-sm">
                      <span className="font-medium">{d.label}</span>
                      <span className="tabular-nums">
                        {t('change', { from: d.from, to: d.to, unit: d.unit })}{' '}
                        <span className="text-xs text-neutral-600">({deltaLabel})</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
