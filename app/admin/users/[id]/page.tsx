'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { ErrorExplainer } from '@/components/feedback/ErrorExplainer';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import {
  maskEmail,
  maskPhone,
  shortenAddress,
  sortUserSessions,
  type AdminUserDetail,
} from '@/lib/adminView';

type PendingAction =
  | { kind: 'status'; nextStatus: 'ACTIVE' | 'SUSPENDED'; label: string }
  | { kind: 'role-grant'; role: 'ORGANIZER' | 'ARBITER'; label: string }
  | { kind: 'role-revoke'; role: string; label: string }
  | { kind: 'session-revoke'; sessionId: string; label: string }
  | { kind: 'sessions-revoke-all'; label: string };

const STATUS_BADGE: Record<string, string> = {
  ACTIVE: 'bg-emerald-100 text-emerald-900',
  SUSPENDED: 'bg-red-100 text-red-800',
  LOCKED: 'bg-amber-100 text-amber-900',
};

export default function AdminUserDetailPage() {
  const t = useTranslations('admin.userDetail');
  const common = useTranslations('common');
  const locale = useLocale();
  const qc = useQueryClient();
  const { id } = useParams<{ id: string }>();
  const userId = String(id);

  const detail = useQuery({
    queryKey: ['admin', 'users', userId],
    queryFn: () => api<AdminUserDetail>(`/admin/users/${encodeURIComponent(userId)}`),
  });

  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [actionError, setActionError] = useState<unknown>(null);

  function openApproval(action: PendingAction) {
    setPendingAction(action);
    setReason('');
    setReasonError(null);
    setMsg('');
    setActionError(null);
  }

  async function confirmApproval() {
    if (!pendingAction) return;
    const trimmed = reason.trim();
    if (!trimmed) {
      setReasonError(t('approvalReasonRequired'));
      return;
    }

    setReasonError(null);
    setBusy(true);
    setActionError(null);
    try {
      const encodedId = encodeURIComponent(userId);
      if (pendingAction.kind === 'status') {
        await api(`/admin/users/${encodedId}/status`, {
          body: { status: pendingAction.nextStatus, reason: trimmed },
        });
      } else if (pendingAction.kind === 'role-grant') {
        await api(`/admin/users/${encodedId}/roles`, {
          body: { role: pendingAction.role, action: 'GRANT', reason: trimmed },
        });
      } else if (pendingAction.kind === 'role-revoke') {
        await api(`/admin/users/${encodedId}/roles`, {
          body: { role: pendingAction.role, action: 'REVOKE', reason: trimmed },
        });
      } else if (pendingAction.kind === 'session-revoke') {
        await api(`/admin/users/${encodedId}/sessions/${encodeURIComponent(pendingAction.sessionId)}/revoke`, {
          body: { reason: trimmed },
        });
      } else {
        await api(`/admin/users/${encodedId}/sessions/revoke-all`, {
          body: { reason: trimmed },
        });
      }
      setMsg(t('actionApproved'));
      setPendingAction(null);
      setReason('');
      await qc.invalidateQueries({ queryKey: ['admin', 'users', userId] });
      await qc.invalidateQueries({ queryKey: ['admin', 'users'] });
    } catch (e) {
      setActionError(e);
    } finally {
      setBusy(false);
    }
  }

  if (detail.error) {
    return <ErrorExplainer error={detail.error} onRetry={() => void detail.refetch()} />;
  }

  if (detail.isLoading || !detail.data) {
    return <p className="text-neutral-700">{common('loading')}</p>;
  }

  const user = detail.data;
  const sessions = sortUserSessions(user.sessions ?? []);
  const btn = 'min-h-12 rounded-lg border border-neutral-500 px-3 text-sm font-semibold hover:bg-neutral-50 disabled:opacity-60';

  return (
    <div className="space-y-4">
      <Link href="/admin/users" className="inline-flex min-h-11 items-center text-sm font-semibold text-emerald-900 underline">
        ← {t('backToUsers')}
      </Link>

      <section aria-labelledby="user-profile-heading" className="space-y-3 rounded-xl border border-neutral-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 id="user-profile-heading" className="text-lg font-bold text-neutral-900">
              {user.displayName ?? t('unnamedUser')}
            </h2>
            <p className="text-xs text-neutral-700">{t('userIdLabel', { id: user.id })}</p>
          </div>
          <span
            className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${STATUS_BADGE[user.status] ?? 'bg-neutral-100 text-neutral-900'}`}
          >
            {t(`status${user.status}`)}
          </span>
        </div>

        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs font-medium text-neutral-600">{t('maskedPhoneLabel')}</dt>
            <dd className="font-mono text-neutral-900" data-testid="masked-phone">{maskPhone(user.phone)}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-neutral-600">{t('maskedEmailLabel')}</dt>
            <dd className="font-mono text-neutral-900" data-testid="masked-email">{maskEmail(user.email)}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-neutral-600">{t('accountIdLabel')}</dt>
            <dd className="font-mono text-neutral-900">{shortenAddress(user.walletAddress)}</dd>
          </div>
        </dl>

        <div className="flex flex-wrap gap-2 pt-2">
          {user.status === 'ACTIVE' ? (
            <button
              type="button"
              className="min-h-12 rounded-lg border border-red-700 px-4 text-sm font-semibold text-red-800 hover:bg-red-50"
              onClick={() => openApproval({ kind: 'status', nextStatus: 'SUSPENDED', label: t('suspendUser') })}
            >
              {t('suspendUser')}
            </button>
          ) : (
            <button
              type="button"
              className="min-h-12 rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white hover:bg-emerald-900"
              onClick={() => openApproval({ kind: 'status', nextStatus: 'ACTIVE', label: t('reactivateUser') })}
            >
              {t('reactivateUser')}
            </button>
          )}
        </div>
      </section>

      <section aria-labelledby="user-roles-heading" className="space-y-3 rounded-xl border border-neutral-200 bg-white p-4">
        <h2 id="user-roles-heading" className="font-semibold text-neutral-900">{t('rolesTitle')}</h2>
        {user.roles.length === 0 ? (
          <p className="text-sm text-neutral-700">{t('noRoles')}</p>
        ) : (
          <ul className="space-y-2">
            {user.roles.map((r) => (
              <li key={r.role} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-200 px-3 py-2">
                <div className="text-sm">
                  <span className="font-semibold text-neutral-900">{r.role}</span>
                  {r.level ? <span className="ml-2 text-neutral-700">L{r.level}</span> : null}
                  {r.grantedAt && (
                    <span className="ml-2 text-xs text-neutral-600">{formatDate(r.grantedAt, locale)}</span>
                  )}
                </div>
                <button
                  type="button"
                  className={btn}
                  onClick={() => openApproval({ kind: 'role-revoke', role: r.role, label: t('revokeRole', { role: r.role }) })}
                >
                  {t('revokeRole', { role: r.role })}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          {(['ORGANIZER', 'ARBITER'] as const)
            .filter((role) => !user.roles.some((r) => r.role === role))
            .map((role) => (
              <button
                key={role}
                type="button"
                className={btn}
                onClick={() => openApproval({ kind: 'role-grant', role, label: t('grantRole', { role }) })}
              >
                {t('grantRole', { role })}
              </button>
            ))}
        </div>
      </section>

      <section aria-labelledby="user-sessions-heading" className="space-y-3 rounded-xl border border-neutral-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="user-sessions-heading" className="font-semibold text-neutral-900">
            {t('sessionsTitle')} ({sessions.length})
          </h2>
          {sessions.some((s) => s.active) && (
            <button
              type="button"
              className="min-h-12 rounded-lg border border-red-700 px-3 text-sm font-semibold text-red-800 hover:bg-red-50"
              onClick={() => openApproval({ kind: 'sessions-revoke-all', label: t('revokeAllSessions') })}
            >
              {t('revokeAllSessions')}
            </button>
          )}
        </div>

        {sessions.length === 0 ? (
          <p className="text-sm text-neutral-700">{t('noSessions')}</p>
        ) : (
          <ul className="space-y-2">
            {sessions.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-200 p-3">
                <div className="space-y-0.5 text-sm">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-neutral-900">{s.device}</span>
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${
                        s.active ? 'bg-emerald-100 text-emerald-900' : 'bg-neutral-100 text-neutral-700'
                      }`}
                    >
                      {s.active ? t('sessionActive') : t('sessionRevoked')}
                    </span>
                  </div>
                  <p className="text-xs text-neutral-700">
                    {t('sessionLastActive', { date: formatDate(s.lastActiveAt, locale) })}
                    {s.ipMasked ? ` · ${s.ipMasked}` : ''}
                  </p>
                </div>
                {s.active && (
                  <button
                    type="button"
                    className={btn}
                    onClick={() => openApproval({ kind: 'session-revoke', sessionId: s.id, label: t('revokeSession') })}
                  >
                    {t('revokeSession')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {pendingAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="approval-dialog-heading"
          className="rounded-xl border-2 border-amber-500 bg-amber-50 p-4 space-y-3"
        >
          <h3 id="approval-dialog-heading" className="font-bold text-neutral-900">
            {t('approvalTitle', { action: pendingAction.label })}
          </h3>
          <p className="text-sm text-neutral-700">{t('approvalNote')}</p>
          <label className="block text-sm">
            <span className="block font-medium text-neutral-900">{t('approvalReasonLabel')}</span>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              aria-invalid={reasonError !== null}
              aria-describedby={reasonError ? 'approval-reason-error' : undefined}
              className="mt-1 w-full rounded-lg border border-neutral-400 bg-white p-2 text-sm"
            />
          </label>
          {reasonError && (
            <p id="approval-reason-error" role="alert" className="text-sm font-semibold text-red-800">
              {reasonError}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void confirmApproval()}
              className="min-h-12 rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-60"
            >
              {busy ? t('approving') : t('confirmApproval')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setPendingAction(null)}
              className={btn}
            >
              {common('cancel')}
            </button>
          </div>
        </div>
      )}

      {msg && <p role="status" className="rounded-lg bg-emerald-50 p-3 font-semibold text-emerald-900">{msg}</p>}
      {actionError !== null && <ErrorExplainer error={actionError} />}
    </div>
  );
}
