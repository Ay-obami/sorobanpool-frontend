'use client';
import { PoolSummarySkeleton } from '@/components/ui/Skeleton';
import { usePoolStream } from '@/lib/pool-stream';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useEffect } from 'react';
import { ErrorExplainer } from '@/components/feedback/ErrorExplainer';
import { useConfirm } from '@/components/ConfirmDialog';
import { JoinPanel } from '@/components/pool/JoinPanel';
import { PoolSummary } from '@/components/pool/PoolSummary';
import { ReportProblem } from '@/components/dispute/ReportProblem';
import { PoolTimeline } from '@/components/pool/PoolTimeline';
import { ShareButton } from '@/components/pool/ShareButton';
import { PickupCard } from '@/components/pool/PickupCard';
import { RefundBreakdown } from '@/components/pool/RefundBreakdown';
import { api, ApiError } from '@/lib/api';
import { useRequireAuth } from '@/lib/auth';
import { useOnlineStatus } from '@/lib/network';
import { runAction, type Prepared } from '@/lib/tx';
import type { PoolView } from '@/lib/types';
import { useNow } from '@/lib/useNow';
import { countdown } from '@/lib/format';
import { APP_NAME } from '@/lib/config';

const FINAL = ['Expired', 'Failed', 'Cancelled', 'Settled'];

export default function PoolPage() {
  const { id } = useParams<{ id: string }>();
  const t = useTranslations('pool');
  const common = useTranslations('common');
  const { ready } = useRequireAuth();
  const qc = useQueryClient();
  const { ask, dialog } = useConfirm();
  const online = useOnlineStatus();
  // The stream refreshes this the moment the indexer applies an event; slow polling covers a dropped stream.
  const q = useQuery({ queryKey: ['pool', id], queryFn: () => api<PoolView>(`/pools/${id}`), enabled: ready, refetchInterval: 15_000 });
  usePoolStream(id, ready);
  const [busy, setBusy] = useState<'pickup' | 'refund' | null>(null);
  const [done, setDone] = useState<'pickup' | 'refund' | null>(null);
  const [error, setError] = useState<unknown>(null);
  const now = useNow(60_000);
  const deadline = q.data?.fillDeadline;
  useEffect(() => {
    if (!deadline) return;
    const remaining = countdown(deadline, now);
    const short = remaining.done ? 'ended' : remaining.days > 0 ? `${remaining.days}d ${remaining.hours}h` : remaining.hours > 0 ? `${remaining.hours}h ${remaining.minutes}m` : `${remaining.minutes}m`;
    document.title = `${remaining.done ? 'Ended' : short} · ${q.data?.offer?.title ?? 'Pool'} · ${APP_NAME}`;
    return () => { document.title = APP_NAME; };
  }, [deadline, now, q.data?.offer?.title]);

  if (q.error) return <ErrorExplainer error={q.error} onRetry={() => void q.refetch()} />;
  
  if (!ready || q.isLoading) {
    return (
      <div className="space-y-5">
        <PoolSummarySkeleton />
      </div>
    );
  }
  const pool = q.data!;
  const mine = pool.myCommitment;
  const member = (mine?.units ?? 0) > 0;

  async function act(kind: 'pickup' | 'refund') {
    if (!online) return;
    setBusy(kind);
    setError(null);
    try {
      await runAction(() => api<Prepared>(`/pools/${id}/${kind}/prepare`, { body: {} }), ask);
      setDone(kind);
      await qc.invalidateQueries({ queryKey: ['pool', id] });
    } catch (e) {
      // NothingToClaim (339) on a refund means the keeper already paid it out automatically: that is the good outcome.
      if (kind === 'refund' && e instanceof ApiError && e.contractCode === 339) {
        setDone('refund');
        await qc.invalidateQueries({ queryKey: ['pool', id] });
      } else setError(e);
    } finally {
      setBusy(null);
    }
  }

  const canCollect = member && (pool.state === 'Delivered' || pool.state === 'Settled') && !mine?.pickedUp;
  const canRefund = member && FINAL.includes(pool.state);
  const showPickupCard = member && pool.state === 'Delivered' && !!pool.hub?.address;
  
  return (
    <div className="space-y-5">
      <PoolSummary pool={pool} />
      {member && (
        <section aria-labelledby="share-h" className="rounded-xl border border-neutral-200 bg-white p-4">
          <h2 id="share-h" className="mb-2 font-semibold">{t('yourShare')}</h2>
          <p>{common('unitsCount', { count: mine!.units })}</p>
          <div className="mt-3"><PoolTimeline state={pool.state} iCollected={!!mine?.pickedUp} /></div>
        </section>
      )}
      {showPickupCard && (
        <PickupCard
          hubAddress={pool.hub.address}
          hubContact={pool.hub.contact}
          pickupWindowStart={pool.pickupWindow?.from ?? ''}
          pickupWindowEnd={pool.pickupWindow?.to ?? ''}
          allocatedUnits={pool.receivedUnits !== null ? Math.min(mine!.units, pool.receivedUnits) : mine!.units}
          onConfirm={async () => act('pickup')}
          confirmed={!!mine?.pickedUp}
        />
      )}
      <JoinPanel pool={pool} />
      {canCollect && (
        <div className="space-y-2">
          <p className="rounded-xl bg-emerald-50 p-3 font-semibold text-emerald-900">
            {pool.receivedUnits !== null && pool.receivedUnits === pool.totalUnits ? t('pickupReady', { count: mine!.units }) : t('pickupReadyShort')}
          </p>
          <button
            type="button"
            disabled={busy !== null || !online}
            aria-disabled={!online}
            aria-describedby={!online ? 'offline-pickup-explainer' : undefined}
            onClick={() => void act('pickup')}
            className="min-h-12 w-full rounded-xl bg-emerald-800 text-lg font-bold text-white disabled:opacity-60"
          >
            {t('pickup')}
          </button>
          {!online && (
            <p id="offline-pickup-explainer" className="text-xs font-medium text-amber-800">
              You are offline. Pickup actions are disabled until your connection is restored.
            </p>
          )}
        </div>
      )}
      {done === 'pickup' && <p role="status" className="rounded-lg bg-emerald-50 p-3 font-semibold text-emerald-900">{t('pickupDone')}</p>}
      {canRefund && (
        <div className="space-y-2">
          <p className="text-sm font-medium">{t('refundDue')}</p>
          <button
            type="button"
            disabled={busy !== null || !online}
            aria-disabled={!online}
            aria-describedby={!online ? 'offline-refund-explainer' : undefined}
            onClick={() => void act('refund')}
            className="min-h-12 w-full rounded-xl border-2 border-emerald-800 text-lg font-bold text-emerald-900 disabled:opacity-60"
          >
            {t('refund')}
          </button>
          {!online && (
            <p id="offline-refund-explainer" className="text-xs font-medium text-amber-800">
              You are offline. Refund claims are disabled until your connection is restored.
            </p>
          )}
        </div>
      )}
      {done === 'refund' && <p role="status" className="rounded-lg bg-emerald-50 p-3 font-semibold text-emerald-900">{t('refundDone')}</p>}
      {member && pool.state === 'Settled' && (
        <RefundBreakdown
          tierDifferenceRefund={pool.tierDifferenceRefund}
          shortfallRefund={pool.shortfallRefund}
          disputeRefund={pool.disputeRefund}
        />
      )}
      {member && pool.state === 'Delivered' && <ReportProblem poolId={id} maxUnits={mine!.units} />}
      {error !== null && <ErrorExplainer error={error} />}
      {pool.state === 'Open' && <ShareButton slug={pool.shareSlug} product={pool.offer?.title ?? ''} price={pool.currentUnitPriceNaira ? `₦${pool.currentUnitPriceNaira}` : ''} />}
      {dialog}
    </div>
  );
}
