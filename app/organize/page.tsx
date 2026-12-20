'use client';
import { EmptyState } from '@/components/ui/EmptyState';
import { UserText } from '@/components/ui/UserText';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { ErrorExplainer } from '@/components/feedback/ErrorExplainer';
import { useConfirm } from '@/components/ConfirmDialog';
import { PlusIcon } from '@/components/brand/icons';
import { ApiError, api } from '@/lib/api';
import { runAction, type Prepared } from '@/lib/tx';
import { useRequireAuth } from '@/lib/auth';
import { useSession } from '@/lib/store';
import type { PoolCard } from '@/lib/types';
import { organizerNextAction } from '@/lib/timeline';
import { formatDateTime } from '@/lib/format';
import { PoolQr } from '@/components/pool/PoolQr';

/** One-time on-chain activation of the organizer role, after support has approved the account. */
function ActivateOrganizer() {
  const t = useTranslations('organize');
  const { ask, dialog } = useConfirm();
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [error, setError] = useState<unknown>(null);
  async function activate() {
    setState('busy');
    setError(null);
    try {
      await runAction(() => api<Prepared>('/registry/register/prepare', { body: { role: 'Organizer' } }), ask);
      setState('done');
    } catch (e) {
      // The contract says AlreadyRegistered (200): that is the outcome we wanted.
      if (e instanceof ApiError && e.contractCode === 200) setState('done');
      else {
        setError(e);
        setState('idle');
      }
    }
  }
  return (
    <section className="space-y-2 rounded-xl border border-neutral-200 bg-white p-4">
      <p className="text-sm text-neutral-700">{t('activateHelp')}</p>
      <button type="button" disabled={state !== 'idle'} onClick={() => void activate()} className="min-h-12 w-full rounded-xl border-2 border-emerald-800 font-bold text-emerald-900 disabled:opacity-60">{state === 'busy' ? t('activating') : t('activate')}</button>
      {state === 'done' && <p role="status" className="font-semibold text-emerald-900">{t('activated')}</p>}
      {error !== null && <ErrorExplainer error={error} />}
      {dialog}
    </section>
  );
}

export default function Organize() {
  const locale = useLocale();
  const t = useTranslations('organize');
  const common = useTranslations('common');
  const { ready } = useRequireAuth();
  const me = useSession((s) => s.me);
  const isOrganizer = !!me?.roles.includes('ORGANIZER');
  const { ask, dialog } = useConfirm();
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [cancelError, setCancelError] = useState<unknown>(null);
  const [cancelledPool, setCancelledPool] = useState<PoolCard | null>(null);

  const q = useQuery({ queryKey: ['pools', 'mine'], queryFn: () => api<PoolCard[]>('/pools?mine=true'), enabled: ready && isOrganizer, refetchInterval: 15_000 });
  if (!ready) return <p>{common('loading')}</p>;
  if (!isOrganizer) return <p role="status" className="rounded-xl bg-amber-50 p-4">{t('notOrganizer')}</p>;

  async function cancelPool(pool: PoolCard) {
    setCancelError(null);
    const confirmed = await ask({
      title: t('cancelPool.confirmTitle'),
      body: t('cancelPool.confirmBody'),
      details: [
        { label: t('cancelPool.poolLabel'), value: pool.title ?? 'Group buy' },
        { label: t('cancelPool.unitsLabel'), value: `${pool.totalUnits}/${pool.moq ?? '—'}` },
      ],
      consequences: [
        t('cancelPool.consequenceRefunds'),
        t('cancelPool.consequenceReputation'),
        t('cancelPool.consequenceClose'),
      ],
      confirmLabel: t('cancelPool.confirmAction'),
      cancelLabel: t('cancelPool.keepOpen'),
      variant: 'danger',
    });
    if (!confirmed) return;

    setCancellingId(pool.id);
    try {
      await runAction(
        () => api<Prepared>(`/pools/${pool.id}/cancel/prepare`, { body: {} }),
        async () => true,
      );
      setCancelledPool(pool);
      void q.refetch();
    } catch (e) {
      setCancelError(e);
    } finally {
      setCancellingId(null);
    }
  }

  if (cancelledPool) {
    return (
      <div className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-6" role="status">
        <h1 className="text-2xl font-bold text-neutral-900">{t('cancelPool.resultTitle')}</h1>
        <p className="text-neutral-800">
          {t('cancelPool.resultBody', { title: cancelledPool.title ?? 'Group buy' })}
        </p>
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
          {t('cancelPool.resultReputationNote')}
        </p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => setCancelledPool(null)}
            className="min-h-12 flex-1 rounded-xl bg-emerald-800 px-4 font-bold text-white"
          >
            {t('cancelPool.backToPools')}
          </button>
          <Link
            href="/history"
            className="flex min-h-12 flex-1 items-center justify-center rounded-xl border border-neutral-400 px-4 font-semibold text-neutral-900"
          >
            {t('cancelPool.viewHistory')}
          </Link>
        </div>
      </div>
    );
  }

  const mine = (q.data ?? []).filter((p) => p.organizer === me?.walletAddress).sort((a, b) => Number(organizerNextAction(b.state).needsAction) - Number(organizerNextAction(a.state).needsAction));
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t('title')}</h1>
      <p className="text-neutral-700">{t('intro')}</p>
      <ActivateOrganizer />
      <Link href="/organize/new" className="flex min-h-12 items-center justify-center rounded-xl bg-emerald-800 px-4 font-bold text-white">{t('create')}</Link>
      <h2 className="font-semibold">{t('myPools')}</h2>
      {q.error && <ErrorExplainer error={q.error} onRetry={() => void q.refetch()} />}
      {cancelError !== null && <ErrorExplainer error={cancelError} />}
      {mine.length === 0 && (
        <EmptyState icon={<PlusIcon className="size-10" />} action={{ label: t('emptyAction'), href: '/organize/new' }}>
          {t('empty')}
        </EmptyState>
      )}
      <ul className="space-y-3">
        {mine.map((p) => {
          const canCancel = p.state === 'Open' || p.state === 'Filled';
          return (
            <li key={p.id} className="rounded-xl border border-neutral-200 bg-white p-4">
              <Link href={`/pools/${p.id}`} className="block min-h-12"><UserText as="span" className="font-semibold" value={p.title} /><span className="block text-sm text-neutral-700">{p.state} · {p.totalUnits}/{p.moq ?? '—'} units</span></Link>
              <progress className="mt-2 w-full accent-emerald-800" max={100} value={Math.max(0, Math.min(100, p.progressPct))} aria-label="Pool progress" />
              <p className="text-sm">{Math.round(p.progressPct)}% toward minimum · Closes {formatDateTime(p.fillDeadline, locale)}</p>
              <p className="mt-2 font-semibold" role="status">{organizerNextAction(p.state).needsAction ? 'Needs your action: ' : 'Next: '}{organizerNextAction(p.state).label}</p>
              <button type="button" className="mt-2 min-h-12 rounded-lg border border-emerald-800 px-3 font-semibold text-emerald-900" onClick={() => void navigator.clipboard.writeText(`Join our group buy: ${p.title ?? 'Group buy'}. ${window.location.origin}/p/${p.shareSlug}`)}>Copy share text</button>
              <div className="mt-3">
                <PoolQr slug={p.shareSlug} title={p.title ?? 'Group buy'} />
              </div>
              {(p.state === 'Accepted' || p.state === 'Dispatched') && (
                <Link href={`/organize/${p.id}/delivery`} className="mt-2 flex min-h-12 items-center justify-center rounded-lg border-2 border-emerald-800 font-semibold text-emerald-900">{t('delivery.title')}</Link>
              )}
              {canCancel && (
                <button
                  type="button"
                  disabled={cancellingId === p.id}
                  onClick={() => void cancelPool(p)}
                  className="mt-2 min-h-12 w-full rounded-lg border border-red-700 px-3 font-semibold text-red-800 hover:bg-red-50 disabled:opacity-50"
                >
                  {t('cancelPool.button')}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {dialog}
    </div>
  );
}
