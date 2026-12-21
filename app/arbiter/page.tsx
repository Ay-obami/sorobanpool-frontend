'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Suspense, useEffect, useState } from 'react';
import { ArbiterShortcutsHelp } from '@/components/arbiter/ArbiterShortcutsHelp';
import { ErrorExplainer } from '@/components/feedback/ErrorExplainer';
import { UserText } from '@/components/ui/UserText';
import { api } from '@/lib/api';
import { isEditableTarget } from '@/lib/arbiter-shortcuts';
import { DISPUTE_REASONS, slaBreached, sortAndFilterQueue, type QueueSort } from '@/lib/disputes';
import { formatDateTime } from '@/lib/format';
import type { DisputeView } from '@/lib/types';

/** Sort and reason live in the URL, so a filtered queue can be shared and reloaded. */
function ArbiterQueueList() {
  const t = useTranslations('arbiter');
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const sort: QueueSort = params.get('sort') === 'value' ? 'value' : 'sla';
  const reason = DISPUTE_REASONS.find((r) => r === params.get('reason')) ?? '';
  const q = useQuery({ queryKey: ['arbiter', 'queue'], queryFn: () => api<DisputeView[]>('/arbiter/queue'), refetchInterval: 15_000 });
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [helpOpen, setHelpOpen] = useState(false);

  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  const rows = q.data ? sortAndFilterQueue(q.data, { sort, reason }) : [];
  const activeIndex = rows.length === 0 ? -1 : Math.min(selectedIndex, rows.length - 1);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;

      if (e.key === '?') {
        e.preventDefault();
        setHelpOpen((prev) => !prev);
        return;
      }

      if (helpOpen) return;
      if (rows.length === 0) return;

      if (e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev < 0 ? 0 : Math.min(rows.length - 1, prev + 1)));
      } else if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev <= 0 ? 0 : prev - 1));
      } else if (e.key === 'o' || e.key === 'O') {
        if (activeIndex >= 0 && rows[activeIndex]) {
          e.preventDefault();
          router.push(`/arbiter/${rows[activeIndex].id}`);
        }
      } else if (e.key === 'Enter') {
        if (activeIndex >= 0 && rows[activeIndex] && !(e.target instanceof HTMLElement && e.target.closest('a, button, select'))) {
          e.preventDefault();
          router.push(`/arbiter/${rows[activeIndex].id}`);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, helpOpen, router, rows]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{t('title')}</h1>
        <button
          type="button"
          onClick={() => setHelpOpen(true)}
          aria-keyshortcuts="?"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-neutral-400 bg-white px-3 text-sm font-semibold text-neutral-900 hover:bg-neutral-50"
        >
          <kbd className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-xs">?</kbd>
          <span>{t('shortcuts.button')}</span>
        </button>
      </div>
      {q.error && <ErrorExplainer error={q.error} onRetry={() => void q.refetch()} />}
      <div className="flex flex-wrap gap-3">
        <label className="flex flex-col text-sm font-medium">
          {t('sortBy')}
          <select value={sort} onChange={(e) => setParam('sort', e.target.value)} className="min-h-12 rounded-lg border border-neutral-500 px-3">
            <option value="sla">{t('sortSla')}</option>
            <option value="value">{t('sortValue')}</option>
          </select>
        </label>
        <label className="flex flex-col text-sm font-medium">
          {t('reason')}
          <select value={reason} onChange={(e) => setParam('reason', e.target.value)} className="min-h-12 rounded-lg border border-neutral-500 px-3">
            <option value="">{t('reasonAll')}</option>
            {DISPUTE_REASONS.map((r) => <option key={r} value={r}>{t(`reasons.${r}`)}</option>)}
          </select>
        </label>
      </div>
      {q.data?.length === 0 && <p className="text-neutral-700">{t('empty')}</p>}
      {!!q.data?.length && rows.length === 0 && <p className="text-neutral-700">{t('noMatch')}</p>}
      <ul className="space-y-3">
        {rows.map((d, index) => {
          const breached = slaBreached(d);
          const selected = index === activeIndex;
          return (
            <li key={d.id}>
              <Link
                href={`/arbiter/${d.id}`}
                data-selected={selected ? 'true' : undefined}
                aria-current={selected ? 'true' : undefined}
                className={`block min-h-12 rounded-xl border p-4 ${selected ? 'border-emerald-800 bg-emerald-50/40 ring-2 ring-emerald-700' : 'border-neutral-200 bg-white'}`}
              >
                <p className="font-semibold">#{d.id} · {d.claimedAmount} USD</p>
                {d.poolTitle && <UserText as="p" value={d.poolTitle} className="text-sm" />}
                {breached && <span className="my-1 inline-block rounded-full bg-red-100 px-2 py-0.5 text-sm font-semibold text-red-900">{t('breachedBadge')}</span>}
                <p className="text-sm text-neutral-700">{breached ? t('slaPassed') : t('sla', { hours: Math.ceil((d.msToSla ?? 0) / 3_600_000) })}</p>
                {d.slaDueAt && <p className="text-xs text-neutral-700">{t('dueAt', { time: formatDateTime(d.slaDueAt, locale) })}</p>}
              </Link>
            </li>
          );
        })}
      </ul>
      <ArbiterShortcutsHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}

/** The arbiter layout checks the role before this renders. */
export default function ArbiterQueue() {
  return <Suspense fallback={null}><ArbiterQueueList /></Suspense>;
}
