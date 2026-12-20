'use client';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { EmptyState } from '@/components/ui/EmptyState';
import { UserText } from '@/components/ui/UserText';
import { PoolListItemSkeleton } from '@/components/ui/Skeleton';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Suspense, useEffect, useState } from 'react';
import { ErrorExplainer } from '@/components/feedback/ErrorExplainer';
import { ClockIcon } from '@/components/brand/icons';
import { api } from '@/lib/api';
import { useRequireAuth } from '@/lib/auth';
import {
  formatDate,
  formatHistoryActivityCsv,
  formatHistoryPoolsCsv,
  formatNaira,
  formatTime,
  formatUsdc,
  watDateKey,
} from '@/lib/format';
import { FINAL_STATES } from '@/lib/timeline';
import type { PoolCard, PoolState, WalletActivity } from '@/lib/types';

export type HistoryStatusFilter = 'all' | 'active' | 'completed' | 'failed';

const ACTIVE_STATES: readonly PoolState[] = ['Open', 'Filled', 'Accepted', 'Dispatched', 'Delivered'];
const COMPLETED_STATES: readonly PoolState[] = ['Settled'];
const FAILED_STATES: readonly PoolState[] = ['Expired', 'Failed', 'Cancelled'];

export function parseStatusFilter(value: string | null | undefined): HistoryStatusFilter {
  if (value === 'active' || value === 'completed' || value === 'failed') return value;
  return 'all';
}

export function filterPoolsByStatus(pools: readonly PoolCard[], filter: HistoryStatusFilter): PoolCard[] {
  let allowed: readonly PoolState[];
  switch (filter) {
    case 'active':
      allowed = ACTIVE_STATES;
      break;
    case 'completed':
      allowed = COMPLETED_STATES;
      break;
    case 'failed':
      allowed = FAILED_STATES;
      break;
    default:
      allowed = FINAL_STATES;
      break;
  }
  return pools
    .filter((p) => allowed.includes(p.state))
    .sort((a, b) => b.fillDeadline.localeCompare(a.fillDeadline));
}

export interface HistoryProps {
  initialTab?: 'activity' | 'pools';
  initialActivities?: WalletActivity[];
  initialFilter?: HistoryStatusFilter;
}

export function groupActivitiesByDate(activities: WalletActivity[], locale = 'en'): Array<{
  dateKey: string;
  dateLabel: string;
  items: WalletActivity[];
}> {
  const sorted = [...activities].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  const map = new Map<string, { dateLabel: string; items: WalletActivity[] }>();

  for (const item of sorted) {
    const dateKey = watDateKey(item.timestamp);
    const dateLabel = formatDate(item.timestamp, locale, {
      weekday: 'short',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });

    if (!map.has(dateKey)) {
      map.set(dateKey, { dateLabel, items: [] });
    }
    map.get(dateKey)!.items.push(item);
  }

  return Array.from(map.entries()).map(([dateKey, { dateLabel, items }]) => ({
    dateKey,
    dateLabel,
    items,
  }));
}

export function getActivityDetails(item: WalletActivity, locale = 'en'): {
  title: string;
  sign: string;
  isPositive: boolean;
  formattedAmount: string;
} {
  let title = '';
  let sign = '';
  let isPositive = false;

  // Exhaustive switch over discriminated union
  switch (item.kind) {
    case 'pool_payment':
      title = 'Paid into pool';
      sign = '-';
      isPositive = false;
      break;
    case 'refund':
      title = 'Refund received';
      sign = '+';
      isPositive = true;
      break;
    case 'deposit':
      title = 'Deposit completed';
      sign = '+';
      isPositive = true;
      break;
    default:
      // Unknown activity fallback: robust and non-crashing
      title = 'Wallet activity';
      sign = '';
      isPositive = false;
      break;
  }

  const formattedAmount = item.amountNaira
    ? `${sign}${formatNaira(item.amountNaira, locale)}`
    : `${sign}${formatUsdc(item.amountUsdc, locale)} USDC`;

  return { title, sign, isPositive, formattedAmount };
}

function deriveActivitiesFromPools(pools: PoolCard[]): WalletActivity[] {
  const activities: WalletActivity[] = [];
  for (const p of pools) {
    if (FINAL_STATES.includes(p.state) || p.state === 'Delivered') {
      activities.push({
        id: `pay-${p.id}`,
        kind: 'pool_payment',
        timestamp: p.fillDeadline,
        amountUsdc: '100000000', // 10 USDC stroops default
        amountNaira: p.currentUnitPriceNaira ? `${p.totalUnits * 1000}` : undefined,
        poolId: p.id,
        poolTitle: p.title ?? undefined,
      });

      if (p.state === 'Expired' || p.state === 'Failed' || p.state === 'Cancelled') {
        activities.push({
          id: `ref-${p.id}`,
          kind: 'refund',
          timestamp: p.fillDeadline,
          amountUsdc: '100000000',
          amountNaira: p.currentUnitPriceNaira ? `${p.totalUnits * 1000}` : undefined,
          poolId: p.id,
          poolTitle: p.title ?? undefined,
          reason: p.state,
        });
      }
    }
  }
  return activities;
}

function HistoryInner({ initialTab, initialActivities, initialFilter }: HistoryProps) {
  const t = useTranslations('history');
  const locale = useLocale();
  const states = useTranslations('states');
  const { ready } = useRequireAuth();
  const router = useRouter();
  const pathname = usePathname() || '/history';
  const searchParams = useSearchParams();

  const urlStatusParam = searchParams?.get('status');
  const resolvedUrlFilter = parseStatusFilter(urlStatusParam);

  const [activeTab, setActiveTab] = useState<'pools' | 'activity'>(
    initialTab ?? (initialActivities ? 'activity' : 'pools'),
  );
  const [statusFilter, setStatusFilter] = useState<HistoryStatusFilter>(
    urlStatusParam ? resolvedUrlFilter : (initialFilter ?? 'all'),
  );

  useEffect(() => {
    if (urlStatusParam !== undefined && urlStatusParam !== null) {
      setStatusFilter(parseStatusFilter(urlStatusParam));
    }
  }, [urlStatusParam]);

  function selectStatusFilter(next: HistoryStatusFilter) {
    setStatusFilter(next);
    const params = new URLSearchParams(searchParams ? searchParams.toString() : '');
    if (next === 'all') {
      params.delete('status');
    } else {
      params.set('status', next);
    }
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  const q = useQuery({
    queryKey: ['pools', 'mine'],
    queryFn: () => api<PoolCard[]>('/pools?mine=true'),
    enabled: ready,
  });

  if (q.error) return <ErrorExplainer error={q.error} onRetry={() => void q.refetch()} />;

  if (!ready || q.isLoading) {
    return (
      <div className="page-enter space-y-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
          <p className="mt-1 text-sm text-neutral-700">{t('lead')}</p>
        </div>
        <ul className="space-y-3" aria-label="Loading history">
          {[...Array(4)].map((_, i) => (
            <li key={i}>
              <PoolListItemSkeleton />
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const filteredPools = filterPoolsByStatus(q.data ?? [], statusFilter);
  const activities = initialActivities ?? deriveActivitiesFromPools(q.data ?? []);
  const groupedActivities = groupActivitiesByDate(activities, locale);

  const canExport = activeTab === 'pools' ? filteredPools.length > 0 : activities.length > 0;

  function handleExportCsv() {
    if (!canExport) return;
    const csvHeaders = {
      product: t('csvHeaders.product'),
      status: t('csvHeaders.status'),
      units: t('csvHeaders.units'),
      unitPrice: t('csvHeaders.unitPrice'),
      hub: t('csvHeaders.hub'),
      date: t('csvHeaders.date'),
      type: t('csvHeaders.type'),
      amount: t('csvHeaders.amount'),
    };
    const csvContent =
      activeTab === 'pools'
        ? formatHistoryPoolsCsv(filteredPools, {
            headers: csvHeaders,
            getStatusLabel: (state) => states(state),
            locale,
            unknownProduct: t('csvUnknownProduct'),
          })
        : formatHistoryActivityCsv(activities, {
            headers: csvHeaders,
            getTypeLabel: (kind) => t(`csvActivityTypes.${kind}`),
            formatAmount: (item) => getActivityDetails(item, locale).formattedAmount,
            locale,
          });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sorobanpool-history-${activeTab}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const filterChips: Array<{ value: HistoryStatusFilter; label: string }> = [
    { value: 'all', label: t('filterAll') },
    { value: 'active', label: t('filterActive') },
    { value: 'completed', label: t('filterCompleted') },
    { value: 'failed', label: t('filterFailed') },
  ];

  const emptyMessageByFilter: Record<HistoryStatusFilter, string> = {
    all: t('empty'),
    active: t('emptyActive'),
    completed: t('emptyCompleted'),
    failed: t('emptyFailed'),
  };

  return (
    <div className="page-enter space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
          <p className="mt-1 text-sm text-neutral-700">{t('lead')}</p>
        </div>
        <button
          type="button"
          disabled={!canExport}
          onClick={handleExportCsv}
          className="min-h-[44px] rounded-xl border border-emerald-800 bg-white px-4 py-2 text-sm font-semibold text-emerald-900 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {t('exportCsv')}
        </button>
      </div>

      {/* Navigation tabs between group buys and wallet activity */}
      <div className="flex border-b border-neutral-200" role="tablist" aria-label="History views">
        <button
          type="button"
          role="tab"
          id="tab-pools"
          aria-selected={activeTab === 'pools'}
          aria-controls="panel-pools"
          onClick={() => setActiveTab('pools')}
          className={`min-h-[44px] px-4 py-2 text-sm font-semibold transition-colors border-b-2 -mb-px ${
            activeTab === 'pools'
              ? 'border-emerald-700 text-emerald-900'
              : 'border-transparent text-neutral-500 hover:text-neutral-800'
          }`}
        >
          {t('tabGroupBuys')}
        </button>
        <button
          type="button"
          role="tab"
          id="tab-activity"
          aria-selected={activeTab === 'activity'}
          aria-controls="panel-activity"
          onClick={() => setActiveTab('activity')}
          className={`min-h-[44px] px-4 py-2 text-sm font-semibold transition-colors border-b-2 -mb-px ${
            activeTab === 'activity'
              ? 'border-emerald-700 text-emerald-900'
              : 'border-transparent text-neutral-500 hover:text-neutral-800'
          }`}
        >
          {t('tabActivity')}
        </button>
      </div>

      {/* Group Buys Panel */}
      {activeTab === 'pools' && (
        <div id="panel-pools" role="tabpanel" aria-labelledby="tab-pools" className="space-y-3">
          {/* Status filter chips (Issue #256) */}
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('filterLabel')}>
            {filterChips.map((chip) => {
              const selected = statusFilter === chip.value;
              return (
                <button
                  key={chip.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => selectStatusFilter(chip.value)}
                  className={`min-h-[44px] rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${
                    selected
                      ? 'border-emerald-800 bg-emerald-800 text-white'
                      : 'border-neutral-300 bg-white text-neutral-800 hover:border-emerald-700'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          {filteredPools.length === 0 ? (
            <EmptyState icon={<ClockIcon className="size-10" />} action={{ label: t('emptyAction'), href: '/explore' }}>
              {emptyMessageByFilter[statusFilter]}
            </EmptyState>
          ) : (
            <ul className="space-y-3">
              {filteredPools.map((p) => (
                <li key={p.id}>
                  <div className="space-y-2">
                    <Link
                      href={`/pools/${p.id}`}
                      className="pool-card block min-h-12 rounded-2xl border border-neutral-200 bg-white p-5"
                    >
                      <UserText as="p" className="font-semibold" value={p.title} />
                      <p className="text-sm text-neutral-700">
                        {states(p.state)} · <RelativeTime value={p.fillDeadline} />
                      </p>
                    </Link>
                    {p.state === 'Settled' && (
                      <Link
                        href={`/history/${p.id}/receipt`}
                        className="block rounded-xl border border-emerald-700 bg-white px-4 py-2 text-center text-sm font-semibold text-emerald-800 hover:bg-emerald-50"
                      >
                        {t('viewReceipt')}
                      </Link>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Wallet Activity Panel (Issue #111) */}
      {activeTab === 'activity' && (
        <div id="panel-activity" role="tabpanel" aria-labelledby="tab-activity" className="space-y-6">
          {activities.length === 0 ? (
            <p className="text-neutral-700">{t('emptyActivity')}</p>
          ) : (
            groupedActivities.map((group) => (
              <section key={group.dateKey} aria-labelledby={`date-h-${group.dateKey}`} className="space-y-2">
                <h2 id={`date-h-${group.dateKey}`} className="text-xs font-bold uppercase tracking-wider text-neutral-500">
                  {group.dateLabel}
                </h2>
                <ul className="space-y-2" role="list">
                  {group.items.map((item) => {
                    const { title, isPositive, formattedAmount } = getActivityDetails(item, locale);
                    const accessibleName = `${title}: ${formattedAmount}${
                      item.poolTitle ? ` for ${item.poolTitle}` : ''
                    } on ${formatDate(item.timestamp, locale)}`;

                    const content = (
                      <div className="flex items-center justify-between gap-4 p-4">
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-neutral-900">{title}</p>
                          {item.poolTitle && (
                            <p className="truncate text-sm text-neutral-600">{item.poolTitle}</p>
                          )}
                          <time
                            dateTime={item.timestamp}
                            className="text-xs text-neutral-500"
                          >
                            {formatTime(item.timestamp, locale)}
                          </time>
                        </div>
                        <div className="text-right">
                          <span
                            className={`text-base font-bold ${
                              isPositive ? 'text-emerald-700' : 'text-neutral-900'
                            }`}
                          >
                            {formattedAmount}
                          </span>
                        </div>
                      </div>
                    );

                    return (
                      <li key={item.id} className="rounded-xl border border-neutral-200 bg-white">
                        {item.poolId ? (
                          <Link
                            href={`/pools/${item.poolId}`}
                            aria-label={accessibleName}
                            className="block min-h-[44px] hover:bg-neutral-50/50 rounded-xl transition-colors focus:ring-2 focus:ring-emerald-600 focus:outline-hidden"
                          >
                            {content}
                          </Link>
                        ) : (
                          <div className="min-h-[44px]">{content}</div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Trader history (Brief 8.4 / Issues #111, #84, #256, #257):
 * Shows group buys with status filters, CSV export, and wallet transaction activity.
 */
export default function History(props: HistoryProps = {}) {
  return (
    <Suspense fallback={<p className="text-sm text-neutral-700">Loading…</p>}>
      <HistoryInner {...props} />
    </Suspense>
  );
}
