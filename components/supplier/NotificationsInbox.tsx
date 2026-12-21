'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { ErrorExplainer } from '@/components/feedback/ErrorExplainer';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { UserText } from '@/components/ui/UserText';
import {
  getSupplierNotifications,
  markAllSupplierNotificationsRead,
  markSupplierNotificationRead,
} from '@/lib/api';
import type { SupplierNotification } from '@/lib/types';

function isSafeInternalHref(href: string | null | undefined): href is string {
  return typeof href === 'string' && href.startsWith('/') && !href.startsWith('//');
}

/**
 * In-app notifications inbox for suppliers (#261).
 * Surfaces pool fills, accept deadlines, dispute alerts, bond warnings, and KYB updates.
 */
export function NotificationsInbox({ enabled = true }: { enabled?: boolean }) {
  const t = useTranslations('supplier.notifications');
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ['supplier-notifications'],
    queryFn: getSupplierNotifications,
    enabled,
    refetchInterval: 30_000,
  });

  const markOne = useMutation({
    mutationFn: (id: string) => markSupplierNotificationRead(id),
    onSuccess: (_data, id) => {
      qc.setQueryData<SupplierNotification[]>(['supplier-notifications'], (old) =>
        (old ?? []).map((item) => (item.id === id ? { ...item, read: true } : item)),
      );
    },
  });

  const markAll = useMutation({
    mutationFn: () => markAllSupplierNotificationsRead(),
    onSuccess: () => {
      qc.setQueryData<SupplierNotification[]>(['supplier-notifications'], (old) =>
        (old ?? []).map((item) => ({ ...item, read: true })),
      );
    },
  });

  const items = [...(query.data ?? [])].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
  const unreadCount = items.filter((item) => !item.read).length;

  return (
    <section
      aria-labelledby="supplier-notifications-h"
      className="space-y-3 rounded-xl border border-neutral-200 bg-white p-4"
      data-testid="supplier-notifications-inbox"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 id="supplier-notifications-h" className="font-semibold">
            {t('title')}
          </h2>
          <span
            data-testid="notifications-unread-count"
            aria-live="polite"
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
              unreadCount > 0 ? 'bg-emerald-800 text-white' : 'bg-neutral-100 text-neutral-700'
            }`}
          >
            {t('unreadBadge', { count: unreadCount })}
          </span>
        </div>
        {unreadCount > 0 ? (
          <button
            type="button"
            disabled={markAll.isPending}
            onClick={() => markAll.mutate()}
            data-testid="mark-all-read"
            className="min-h-11 rounded-lg border border-neutral-400 px-3 text-xs font-semibold text-neutral-800 hover:bg-neutral-50 disabled:opacity-60"
          >
            {t('markAllRead')}
          </button>
        ) : (
          items.length > 0 && (
            <span className="text-xs text-neutral-600" data-testid="notifications-all-read">
              {t('allRead')}
            </span>
          )
        )}
      </div>

      {query.isLoading && (
        <p className="text-sm text-neutral-600" data-testid="notifications-loading">
          {t('loading')}
        </p>
      )}

      {query.isError && <ErrorExplainer error={query.error} onRetry={() => void query.refetch()} />}

      {!query.isLoading && !query.isError && items.length === 0 && (
        <p className="text-sm text-neutral-600" data-testid="notifications-empty">
          {t('empty')}
        </p>
      )}

      {items.length > 0 && (
        <ul className="space-y-2" data-testid="notifications-list">
          {items.map((item) => {
            const markingThis = markOne.isPending && markOne.variables === item.id;
            return (
              <li
                key={item.id}
                data-testid={`notification-${item.id}`}
                data-read={item.read ? 'true' : 'false'}
                className={`rounded-lg border p-3 transition-colors ${
                  item.read ? 'border-neutral-200 bg-white' : 'border-emerald-300 bg-emerald-50/50'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      {!item.read && (
                        <span
                          aria-label={t('unreadLabel')}
                          className="h-2 w-2 shrink-0 rounded-full bg-emerald-700"
                        />
                      )}
                      <UserText as="p" value={item.title} className="text-sm font-semibold text-neutral-900" />
                    </div>
                    <UserText as="p" value={item.body} className="text-sm text-neutral-700" />
                    <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-600">
                      <RelativeTime value={item.createdAt} />
                      {isSafeInternalHref(item.href) && (
                        <Link href={item.href} className="font-semibold text-emerald-900 underline">
                          {t('openAction')}
                        </Link>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0">
                    {item.read ? (
                      <span className="text-xs font-medium text-neutral-500" data-testid={`read-badge-${item.id}`}>
                        {t('readLabel')}
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={markingThis || markAll.isPending}
                        onClick={() => markOne.mutate(item.id)}
                        data-testid={`mark-read-${item.id}`}
                        className="min-h-11 rounded-lg border border-emerald-800 px-3 text-xs font-semibold text-emerald-900 hover:bg-emerald-50 disabled:opacity-60"
                      >
                        {markingThis ? t('markingRead') : t('markRead')}
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
