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
import { countdown, formatUsdc } from '@/lib/format';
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
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editUnits, setEditUnits] = useState(0);
  const [editBusy, setEditBusy] = useState(false);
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

  const withdrawLocked = Boolean(
    mine && pool.state === 'Open' && pool.fillDeadline && Date.now() > new Date(pool.fillDeadline).getTime() - 2 * 3600_000,
  );

  async function handleWithdraw() {
    if (!online) return;
    const confirmed = await ask({
      title: t('withdrawConfirmTitle'),
      body: t('withdrawConfirmBody'),
      confirmLabel: t('common.confirm'),
      cancelLabel: t('common.cancel'),
      variant: 'danger',
    });
    if (!confirmed) return;
    setWithdrawBusy(true);
    setError(null);
    try {
      await runAction(() => api<Prepared>(`/pools/${id}/withdraw/prepare`, { body: {} }), ask);
      await qc.invalidateQueries({ queryKey: ['pool', id] });
    } catch (e) {
      setError(e);
    } finally {
      setWithdrawBusy(false);
    }
  }

  async function handleEdit() {
    if (!online) return;
    setEditBusy(true);
    setError(null);
    try {
      await runAction(() => api<Prepared>(`/pools/${id}/increase/prepare`, { body: { units: editUnits } }), ask);
      await qc.invalidateQueries({ queryKey: ['pool', id] });
      setEditOpen(false);
    } catch (e) {
      setError(e);
    } finally {
      setEditBusy(false);
    }
  }

  const canCollect = member && (pool.state === 'Delivered' || pool.state === 'Settled') && !mine?.pickedUp;
  const canRefund = member && FINAL.includes(pool.state);
  const showPickupCard = member && pool.state === 'Delivered' && !!pool.hub?.address;
  
  return (
    <div className="space-y-5">
      <PoolSummary pool={pool} />
      {member && mine && (
        <section aria-labelledby="own-commitment-h" className="rounded-xl border border-neutral-200 bg-white p-4">
          <h2 id="own-commitment-h" className="mb-2 font-semibold">{t('yourCommitment')}</h2>
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-neutral-700">{common('unitsCount', { count: mine.units })}</p>
                <p className="text-xs text-neutral-500">{t('paidLabel')} {formatUsdc(BigInt(mine.paid), locale)}</p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={editBusy || !online}
                  onClick={() => { setEditUnits(mine.units); setEditOpen(true); }}
                  className="min-h-10 rounded-lg border border-neutral-500 px-3 font-semibold text-neutral-900 disabled:opacity-50"
                >
                  {t('editCommitment')}
                </button>
                <button
                  type="button"
                  disabled={withdrawBusy || !online || withdrawLocked}
                  onClick={handleWithdraw}
                  className="min-h-10 rounded-lg border border-red-700 px-3 font-semibold text-red-800 disabled:opacity-50"
                >
                  {t('withdrawCommitment')}
                </button>
              </div>
            </div>
            {withdrawLocked && <p className="text-xs text-amber-800">{t('withdrawLock')}</p>}
            {editOpen && (
              <div className="mt-3 space-y-2">
                <label className="text-xs font-medium text-neutral-700 block">{t('newUnitsLabel')}</label>
                <input
                  type="number"
                  min={1}
                  value={editUnits}
                  onChange={(e) => setEditUnits(Math.max(1, Number(e.target.value || 1)))}
                  className="h-10 w-24 rounded-lg border border-neutral-500 px-2 text-sm"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setEditOpen(false)}
                    className="min-h-10 rounded-lg border border-neutral-400 px-3 font-semibold text-neutral-900"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="button"
                    disabled={editBusy}
                    onClick={handleEdit}
                    className="min-h-10 rounded-lg bg-emerald-800 px-3 font-semibold text-white disabled:opacity-60"
                  >
                    {t('common.confirm')}
                  </button>
                </div>
              </div>
            )}
          </div>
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
