'use client';
import { UserText } from '@/components/ui/UserText';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { ActivateRole } from '@/components/ActivateRole';
import { NotificationsInbox } from '@/components/supplier/NotificationsInbox';
import { OnboardingWizard } from '@/components/supplier/OnboardingWizard';
import { ErrorExplainer } from '@/components/feedback/ErrorExplainer';
import { useConfirm } from '@/components/ConfirmDialog';
import { Countdown } from '@/components/pool/Countdown';
import {
  api,
  getSupplierDisputes,
  getSupplierPerformance,
  type OfferPerformanceRange,
  type OfferPerformanceSummary,
} from '@/lib/api';
import { disputeSlaStatus, openDisputeReminders, type DisputeSlaState } from '@/lib/disputes';
import { useRequireAuth } from '@/lib/auth';
import { formatDate, formatNaira, formatUsdc, stroopsToNairaCeil } from '@/lib/format';
import { useSession } from '@/lib/store';
import { useNow } from '@/lib/useNow';
import { runAction, type Prepared } from '@/lib/tx';
import { uploadEvidence } from '@/lib/upload';
import type { PoolCard, PoolView, SupplierProfile } from '@/lib/types';

/** A group buy waiting on this supplier: accept or decline within the window, then mark dispatched. */
export function PoolRow({ card }: { card: PoolCard }) {
  const t = useTranslations('supplier');
  const locale = useLocale();
  const qc = useQueryClient();
  const { ask, dialog } = useConfirm();
  const now = useNow(30_000);
  const view = useQuery({ queryKey: ['pool', card.id], queryFn: () => api<PoolView>(`/pools/${card.id}`), refetchInterval: 8_000 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // Waybill capture state (#127)
  const [showWaybill, setShowWaybill] = useState(false);
  const [waybillFile, setWaybillFile] = useState<File | null>(null);
  const [waybillPreview, setWaybillPreview] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const p = view.data;

  async function act(action: 'accept' | 'reject') {
    setBusy(true);
    setError(null);
    try {
      await runAction(() => api<Prepared>(`/pools/${card.id}/${action}/prepare`, { body: {} }), ask);
      await qc.invalidateQueries({ queryKey: ['pool', card.id] });
      await qc.invalidateQueries({ queryKey: ['pools', 'mine'] });
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  /** Dispatch needs a photo of the waybill as proof. */
  async function dispatchPool() {
    setBusy(true);
    setError(null);
    try {
      if (!waybillFile) return;
      const { sha256: waybillHash } = await uploadEvidence('WAYBILL', card.id, waybillFile);
      await runAction(() => api<Prepared>(`/pools/${card.id}/dispatch/prepare`, { body: { waybillHash } }), ask);
      await qc.invalidateQueries({ queryKey: ['pool', card.id] });
      await qc.invalidateQueries({ queryKey: ['pools', 'mine'] });
      setShowWaybill(false);
      setWaybillFile(null);
      setWaybillPreview(null);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  function onFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setWaybillFile(file);
    const reader = new FileReader();
    reader.onload = (ev) => setWaybillPreview(ev.target?.result as string);
    reader.readAsDataURL(file);
  }

  // finalUnitPriceUsdc is whole stroops. After the 1.5% platform fee the supplier gets about 98.5% of units x price.
  const payout = p?.finalUnitPriceUsdc && p.ngnPerUsd ? formatNaira(stroopsToNairaCeil((BigInt(p.totalUnits) * BigInt(p.finalUnitPriceUsdc) * 985n) / 1000n, p.ngnPerUsd), locale) : null;
  const btn = 'min-h-12 flex-1 rounded-xl font-bold disabled:opacity-60';
  // Accept window: use API-supplied value or fall back to 24 h (#128)
  const acceptWindowHours = p?.acceptWindowHours ?? 24;
  const acceptDeadline = p?.filledAt ? new Date(p.filledAt).getTime() + acceptWindowHours * 3_600_000 : null;
  const acceptClosed = acceptDeadline !== null && now >= acceptDeadline;

  return (
    <li className="space-y-2 rounded-xl border border-neutral-200 bg-white p-4" data-testid="supplier-pool">
      <UserText as="p" className="font-semibold" value={card.title} />
      <p className="text-sm text-neutral-700">{card.state} · {card.totalUnits} units</p>
      {card.state === 'Filled' && p && (
        <>
          {p.filledAt && (
            <p className="text-sm">
              <span>{t('acceptBy')}: </span>
              <Countdown
                deadline={new Date(new Date(p.filledAt).getTime() + acceptWindowHours * 3_600_000).toISOString()}
                warnHours={6}
                criticalHours={1}
                showExplainer
              />
            </p>
          )}
          {payout && <p className="text-sm font-medium">{t('payout', { amount: payout })}</p>}
          {acceptClosed && <p role="status" className="rounded-lg bg-amber-50 p-2 text-sm">{t('acceptWindowClosed')}</p>}
          <div className="flex gap-2">
            <button disabled={busy || acceptClosed} onClick={() => void act('accept')} className={`${btn} bg-emerald-800 text-white`}>{t('accept')}</button>
            <button disabled={busy || acceptClosed} onClick={() => void act('reject')} className={`${btn} border border-neutral-500`}>{t('reject')}</button>
          </div>
        </>
      )}
      {card.state === 'Accepted' && !showWaybill && (
        <button disabled={busy} onClick={() => setShowWaybill(true)} className={`${btn} w-full bg-emerald-800 text-white`}>{t('dispatch')}</button>
      )}
      {card.state === 'Accepted' && showWaybill && (
        <div className="space-y-3 rounded-xl border border-neutral-200 bg-neutral-50 p-3" data-testid="waybill-capture">
          <p className="text-sm font-medium">{t('waybillTitle')}</p>
          <p className="text-xs text-neutral-600">{t('waybillNote')}</p>
          {waybillPreview && (
            <img src={waybillPreview} alt={t('waybillPreviewAlt')} className="max-h-48 w-full rounded-lg object-contain border border-neutral-200" data-testid="waybill-preview" />
          )}
          <input ref={fileInputRef} type="file" accept="image/*" capture="environment" className="sr-only" onChange={onFileChange} aria-label={t('waybillCapture')} data-testid="waybill-input" />
          <button type="button" onClick={() => fileInputRef.current?.click()} className="min-h-12 w-full rounded-lg border-2 border-emerald-800 text-sm font-semibold text-emerald-900">
            {waybillFile ? t('waybillRetake') : t('waybillCapture')}
          </button>
          {!waybillFile && <p className="text-xs text-neutral-700" data-testid="waybill-required">{t('waybillRequired')}</p>}
          <div className="flex gap-2">
            <button
              disabled={busy || !waybillFile}
              onClick={() => void dispatchPool()}
              className={`${btn} w-full bg-emerald-800 text-white`}
              data-testid="dispatch-with-waybill"
            >
              {t('dispatchWithWaybill')}
            </button>
          </div>
          <button type="button" onClick={() => { setShowWaybill(false); setWaybillFile(null); setWaybillPreview(null); }} className="min-h-12 w-full text-sm text-neutral-600 hover:text-neutral-700">
            {t('cancel')}
          </button>
        </div>
      )}
      {error !== null && <ErrorExplainer error={error} />}
      {dialog}
    </li>
  );
}

const PERFORMANCE_RANGES: OfferPerformanceRange[] = ['7d', '30d', '90d', 'all'];

/** Summary of pools created from this supplier's offers, filled, and failed across a chosen time range. */
export function OfferPerformanceCard() {
  const t = useTranslations('supplier.performance');
  const [range, setRange] = useState<OfferPerformanceRange>('30d');
  const q = useQuery({
    queryKey: ['supplier', 'performance', range],
    queryFn: () => getSupplierPerformance(range),
  });

  const data: OfferPerformanceSummary | undefined = q.data ?? undefined;
  const empty = data !== undefined && data.created === 0;

  return (
    <section aria-labelledby="perf-h" className="space-y-3 rounded-xl border border-neutral-200 bg-white p-4" data-testid="offer-performance">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="perf-h" className="font-semibold">{t('title')}</h2>
        <div role="group" aria-label={t('rangeLabel')} className="flex flex-wrap gap-1.5">
          {PERFORMANCE_RANGES.map((opt) => (
            <button
              key={opt}
              type="button"
              aria-pressed={range === opt}
              onClick={() => setRange(opt)}
              className={`min-h-9 rounded-lg border px-2.5 text-xs font-medium ${range === opt ? 'border-emerald-800 bg-emerald-800 text-white' : 'border-neutral-300 bg-white text-neutral-800 hover:bg-neutral-50'}`}
            >
              {t(`ranges.${opt}`)}
            </button>
          ))}
        </div>
      </div>

      {q.isLoading && <p className="text-sm text-neutral-600">…</p>}
      {q.error && <ErrorExplainer error={q.error} onRetry={() => void q.refetch()} />}

      {empty && (
        <div className="space-y-2 rounded-lg bg-neutral-50 p-4 text-center" data-testid="offer-performance-empty">
          <p className="text-sm text-neutral-700">{t('empty')}</p>
          <Link href="/supplier/offers/new" className="inline-flex min-h-10 items-center justify-center rounded-lg bg-emerald-800 px-3 text-sm font-semibold text-white">
            {t('emptyCta')}
          </Link>
        </div>
      )}

      {data && !empty && (
        <dl className="grid grid-cols-3 gap-3 text-center">
          <div className="rounded-lg bg-neutral-50 p-3">
            <dt className="text-xs text-neutral-600">{t('created')}</dt>
            <dd className="mt-1 text-xl font-bold tabular-nums text-neutral-900" data-testid="perf-created">{data.created}</dd>
          </div>
          <div className="rounded-lg bg-emerald-50 p-3">
            <dt className="text-xs text-emerald-900">{t('filled')}</dt>
            <dd className="mt-1 text-xl font-bold tabular-nums text-emerald-900" data-testid="perf-filled">{data.filled}</dd>
          </div>
          <div className="rounded-lg bg-red-50 p-3">
            <dt className="text-xs text-red-900">{t('failed')}</dt>
            <dd className="mt-1 text-xl font-bold tabular-nums text-red-900" data-testid="perf-failed">{data.failed}</dd>
          </div>
        </dl>
      )}
    </section>
  );
}

function BondPanel() {
  const t = useTranslations('supplier');
  const bond = useQuery({ queryKey: ['bond'], queryFn: () => api<{ total: string; reserved: string }>('/bonds/me') });
  const freeUsdc = bond.data ? String(BigInt(bond.data.total) - BigInt(bond.data.reserved)) : null;
  return (
    <section aria-labelledby="bond-h" className="space-y-2 rounded-xl border border-neutral-200 bg-white p-4">
      <h2 id="bond-h" className="font-semibold">{t('bond')}</h2>
      <p className="text-sm">{t('bondTotal', { total: `${bond.data?.total ?? '0'} USD` })}</p>
      {freeUsdc !== null && (
        <p className="text-sm text-emerald-800">{t('bondFree', { free: `${freeUsdc} USD` })}</p>
      )}
      <Link href="/supplier/bond" className="flex min-h-12 items-center justify-center rounded-lg border border-neutral-500 text-sm font-semibold">
        {t('bondManage')}
      </Link>
    </section>
  );
}

const SUPPLIER_SLA_STYLES: Record<DisputeSlaState, string> = {
  on_time: 'border border-emerald-300 bg-emerald-100 text-emerald-900',
  due_soon: 'border border-amber-400 bg-amber-100 text-amber-900',
  overdue: 'border border-red-400 bg-red-100 text-red-800',
};

function DisputeSlaReminders({ walletAddress }: { walletAddress: string }) {
  const t = useTranslations('supplier.disputes');
  const locale = useLocale();
  const now = useNow(30_000);
  const disputes = useQuery({
    queryKey: ['supplier-disputes', walletAddress],
    queryFn: () => getSupplierDisputes(walletAddress),
    enabled: !!walletAddress,
  });

  const open = openDisputeReminders(disputes.data ?? [], now);
  if (open.length === 0) return null;

  return (
    <section
      aria-labelledby="supplier-dispute-sla-h"
      className="space-y-3 rounded-xl border border-amber-300 bg-amber-50/70 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="supplier-dispute-sla-h" className="font-semibold text-neutral-900">
          {t('slaRemindersTitle')} ({open.length})
        </h2>
        <Link href="/supplier/disputes" className="text-sm font-semibold text-emerald-900 underline">
          {t('manageDisputes')}
        </Link>
      </div>
      <ul className="space-y-2">
        {open.map((d) => {
          const sla = disputeSlaStatus({ slaDueAt: d.slaDueAt, msToSla: d.msToSla }, now);
          return (
            <li
              key={d.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-200 bg-white p-3"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-semibold text-neutral-900 truncate">{d.itemName ?? t('unknownItem')}</p>
                <p className="text-xs text-neutral-700">{t('slaDeadline', { deadline: formatDate(d.slaDueAt, locale) })}</p>
              </div>
              <div className="flex items-center gap-2">
                <span
                  data-sla-state={sla.state}
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${SUPPLIER_SLA_STYLES[sla.state]}`}
                >
                  {sla.state === 'overdue'
                    ? t('slaOverdue')
                    : sla.state === 'due_soon'
                      ? t('slaDueSoon', { hrs: sla.hoursRemaining })
                      : t('slaOnTime', { hrs: sla.hoursRemaining })}
                </span>
                <Link
                  href={`/disputes/${encodeURIComponent(d.id)}`}
                  className="inline-flex min-h-11 items-center rounded-lg border border-emerald-800 px-3 text-xs font-semibold text-emerald-900"
                >
                  {t('viewDispute')}
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function Supplier() {
  const t = useTranslations('supplier');
  const common = useTranslations('common');
  const { ready } = useRequireAuth();
  const me = useSession((s) => s.me);
  const qc = useQueryClient();
  const profile = useQuery({ queryKey: ['supplier'], queryFn: () => api<SupplierProfile | null>('/suppliers/me'), enabled: ready });
  const pools = useQuery({ queryKey: ['pools', 'mine'], queryFn: () => api<PoolCard[]>('/pools?mine=true'), enabled: ready && profile.data?.kybStatus === 'APPROVED', refetchInterval: 15_000 });
  if (!ready || profile.isLoading) return <p>{common('loading')}</p>;
  if (profile.error) return <ErrorExplainer error={profile.error} onRetry={() => void profile.refetch()} />;
  const status = profile.data?.kybStatus; // no status means no application yet
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">{t('title')}</h1>
      {!status && <OnboardingWizard onDone={() => void qc.invalidateQueries({ queryKey: ['supplier'] })} />}
      {/* Registering on-chain comes first: the attestor can only verify a supplier that exists in the registry. */}
      {(status === 'PENDING' || status === 'APPROVED') && <ActivateRole role="Supplier" ns="supplier" />}
      {status === 'PENDING' && <p role="status" className="rounded-xl bg-amber-50 p-4">{t('pending')} <Link href="/supplier/kyb" className="font-semibold underline">{t('viewStatus')}</Link></p>}
      {status === 'REJECTED' && <p role="status" className="rounded-xl bg-red-50 p-4">{t('rejected')} <Link href="/supplier/kyb" className="font-semibold underline">{t('viewStatus')}</Link></p>}
      {status && <NotificationsInbox enabled={ready && Boolean(status)} />}
      {status === 'APPROVED' && (
        <>
          {me?.walletAddress && <DisputeSlaReminders walletAddress={me.walletAddress} />}
          <div className="grid gap-3 sm:grid-cols-2"><Link href="/supplier/offers" className="flex min-h-12 items-center justify-center rounded-xl border border-emerald-800 px-4 font-bold text-emerald-900">Manage offers</Link><Link href="/supplier/offers/new" className="flex min-h-12 items-center justify-center rounded-xl bg-emerald-800 px-4 font-bold text-white">{t('newOffer')}</Link></div>
          <OfferPerformanceCard />
          <section aria-labelledby="sp-h" className="space-y-3">
            <h2 id="sp-h" className="font-semibold">{t('pools')}</h2>
            {pools.data?.filter((p) => p.supplier === me?.walletAddress).length === 0 && <p className="text-neutral-700">{t('noPools')}</p>}
            <ul className="space-y-3">{pools.data?.filter((p) => p.supplier === me?.walletAddress).map((p) => <PoolRow key={p.id} card={p} />)}</ul>
          </section>
          <Link href="/supplier/statement" className="flex min-h-12 items-center justify-center rounded-xl border border-neutral-500 px-4 font-semibold">{t('statementLink')}</Link>
          <BondPanel />
        </>
      )}
    </div>
  );
}
