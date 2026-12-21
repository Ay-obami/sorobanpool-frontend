'use client';
import Link from 'next/link';
import { UserText } from '@/components/ui/UserText';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useMemo, useRef, useState } from 'react';
import { ErrorExplainer } from '@/components/feedback/ErrorExplainer';
import { api } from '@/lib/api';
import { SelectAllTh, SortableTh, useAdminSort } from '@/components/admin/SortableTh';

interface OfferFlag { kind: 'PRICE_OUTLIER' | 'KEYWORD'; detail: string }
interface OfferRow { id: string; title: string; category: string; status: string; flags?: OfferFlag[] }

interface BulkAuditSummary {
  succeededCount: number;
  failedCount: number;
  reasonCode: string;
  auditIds: string[];
}

const REASON_CODES = [
  { code: 'MISLEADING_PRICE', label: 'Misleading price' },
  { code: 'PROHIBITED_ITEM', label: 'Prohibited item' },
  { code: 'DUPLICATE_LISTING', label: 'Duplicate listing' },
  { code: 'OTHER', label: 'Other' },
] as const;

export default function AdminOffers() {
  const t = useTranslations('admin');
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'offers'], queryFn: () => api<OfferRow[]>('/admin/offers') });

  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [reasonCode, setReasonCode] = useState('');
  const [notifySupplier, setNotifySupplier] = useState(true);
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkReasonCode, setBulkReasonCode] = useState('');
  const [bulkNotifySupplier, setBulkNotifySupplier] = useState(true);
  const [bulkReasonError, setBulkReasonError] = useState<string | null>(null);
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkAudit, setBulkAudit] = useState<BulkAuditSummary | null>(null);
  const bulkTriggerRef = useRef<HTMLButtonElement | null>(null);

  const { currentSort, onSort } = useAdminSort();

  const offers = useMemo(() => {
    const all = q.data ?? [];
    const filtered = flaggedOnly ? all.filter((o) => (o.flags?.length ?? 0) > 0) : all;
    if (!currentSort.key || currentSort.direction === 'none') return filtered;
    const sorted = [...filtered];
    if (currentSort.key === 'title') {
      sorted.sort((a, b) =>
        currentSort.direction === 'ascending' ? a.title.localeCompare(b.title) : b.title.localeCompare(a.title),
      );
    } else if (currentSort.key === 'category') {
      sorted.sort((a, b) =>
        currentSort.direction === 'ascending' ? a.category.localeCompare(b.category) : b.category.localeCompare(a.category),
      );
    } else if (currentSort.key === 'status') {
      sorted.sort((a, b) =>
        currentSort.direction === 'ascending' ? a.status.localeCompare(b.status) : b.status.localeCompare(a.status),
      );
    }
    return sorted;
  }, [q.data, flaggedOnly, currentSort]);

  const selectableOffers = useMemo(
    () => offers.filter((o) => o.status !== 'TAKEN_DOWN'),
    [offers],
  );

  const selectedOffers = useMemo(
    () => (q.data ?? []).filter((o) => selectedIds.has(o.id) && o.status !== 'TAKEN_DOWN'),
    [q.data, selectedIds],
  );

  const selectedVisibleCount = useMemo(
    () => selectableOffers.filter((o) => selectedIds.has(o.id)).length,
    [selectableOffers, selectedIds],
  );

  const allVisibleSelected =
    selectableOffers.length > 0 && selectedVisibleCount === selectableOffers.length;
  const someVisibleSelected =
    selectedVisibleCount > 0 && selectedVisibleCount < selectableOffers.length;

  function toggleRow(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setBulkReasonError(null);
  }

  function toggleAllVisible(checked: boolean) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const offer of selectableOffers) {
        if (checked) next.add(offer.id);
        else next.delete(offer.id);
      }
      return next;
    });
    setBulkReasonError(null);
  }

  function clearSelection() {
    setSelectedIds(new Set());
    setBulkReasonError(null);
    setBulkConfirmOpen(false);
  }

  function openBulkConfirm() {
    if (!bulkReasonCode) {
      setBulkReasonError('Choose a reason code before taking selected offers down.');
      return;
    }
    setBulkReasonError(null);
    setSubmitError(null);
    setBulkConfirmOpen(true);
  }

  function closeBulkConfirm() {
    setBulkConfirmOpen(false);
    setTimeout(() => bulkTriggerRef.current?.focus(), 0);
  }

  async function executeBulkTakedown() {
    if (!bulkReasonCode || selectedOffers.length === 0) return;
    setBulkBusy(true);
    setSubmitError(null);

    const succeededIds: string[] = [];
    const failedIds: string[] = [];
    const auditIds: string[] = [];
    let firstError: unknown = null;

    for (const offer of selectedOffers) {
      try {
        const res = await api<{ auditId?: string } | undefined>(`/admin/offers/${offer.id}/takedown`, {
          body: { reasonCode: bulkReasonCode, notifySupplier: bulkNotifySupplier },
        });
        succeededIds.push(offer.id);
        if (res?.auditId) auditIds.push(res.auditId);
      } catch (err) {
        failedIds.push(offer.id);
        if (firstError === null) firstError = err;
      }
    }

    if (succeededIds.length > 0) {
      const succeededSet = new Set(succeededIds);
      qc.setQueryData<OfferRow[]>(['admin', 'offers'], (rows) =>
        rows?.map((r) => (succeededSet.has(r.id) ? { ...r, status: 'TAKEN_DOWN' } : r)),
      );
      await qc.invalidateQueries({ queryKey: ['admin', 'offers'] });
      await qc.invalidateQueries({ queryKey: ['admin', 'audit'] });
    }

    setSelectedIds(new Set(failedIds));
    setBulkConfirmOpen(false);
    setBulkBusy(false);
    setBulkAudit({
      succeededCount: succeededIds.length,
      failedCount: failedIds.length,
      reasonCode: bulkReasonCode,
      auditIds,
    });
    if (firstError !== null) setSubmitError(firstError);
    if (failedIds.length === 0) setBulkReasonCode('');
  }

  function openTakedown(id: string) {
    setOpenId(openId === id ? null : id);
    setReasonCode('');
    setNotifySupplier(true);
    setReasonError(null);
    setSubmitError(null);
  }

  async function takeDown(offer: OfferRow) {
    if (!reasonCode) {
      setReasonError('Choose a reason code before taking this offer down.');
      return;
    }
    setBusy(true);
    setReasonError(null);
    setSubmitError(null);
    try {
      await api(`/admin/offers/${offer.id}/takedown`, { body: { reasonCode, notifySupplier } });
      qc.setQueryData<OfferRow[]>(['admin', 'offers'], (rows) =>
        rows?.map((r) => (r.id === offer.id ? { ...r, status: 'TAKEN_DOWN' } : r)),
      );
      setSelectedIds((prev) => {
        if (!prev.has(offer.id)) return prev;
        const next = new Set(prev);
        next.delete(offer.id);
        return next;
      });
      setOpenId(null);
      await qc.invalidateQueries({ queryKey: ['admin', 'offers'] });
    } catch (e) {
      setSubmitError(e);
    } finally {
      setBusy(false);
    }
  }

  if (q.error) return <ErrorExplainer error={q.error} />;

  const selectedReasonLabel =
    REASON_CODES.find((r) => r.code === bulkReasonCode)?.label ?? bulkReasonCode;

  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" checked={flaggedOnly} onChange={(e) => setFlaggedOnly(e.target.checked)} />
        Show flagged offers only
      </label>

      {selectedOffers.length > 0 && (
        <section
          aria-label="Bulk actions"
          className="space-y-3 rounded-xl border border-emerald-800/30 bg-emerald-50/70 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-emerald-950">
              {selectedOffers.length} offer{selectedOffers.length === 1 ? '' : 's'} selected
            </p>
            <button
              type="button"
              onClick={clearSelection}
              className="min-h-9 rounded-lg border border-neutral-300 bg-white px-3 text-xs font-semibold text-neutral-800 hover:bg-neutral-50"
            >
              Clear selection
            </button>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm">
              <span className="block font-medium">Bulk takedown reason</span>
              <select
                value={bulkReasonCode}
                onChange={(e) => {
                  setBulkReasonCode(e.target.value);
                  setBulkReasonError(null);
                }}
                aria-invalid={bulkReasonError !== null}
                className="mt-1 min-h-10 rounded-lg border border-neutral-300 bg-white px-2"
              >
                <option value="">Select a reason</option>
                {REASON_CODES.map((r) => (
                  <option key={r.code} value={r.code}>{r.label}</option>
                ))}
              </select>
            </label>
            <label className="flex min-h-10 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={bulkNotifySupplier}
                onChange={(e) => setBulkNotifySupplier(e.target.checked)}
              />
              Notify suppliers
            </label>
            <button
              ref={bulkTriggerRef}
              type="button"
              disabled={bulkBusy}
              onClick={openBulkConfirm}
              className="min-h-10 rounded-lg bg-red-700 px-4 text-sm font-bold text-white hover:bg-red-800 disabled:opacity-60"
            >
              Bulk take down
            </button>
          </div>
          {bulkReasonError && (
            <p role="alert" className="text-sm font-semibold text-red-800">
              {bulkReasonError}
            </p>
          )}
        </section>
      )}

      {bulkAudit && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-sm"
        >
          <p className="font-medium text-neutral-900">
            {`Bulk takedown recorded in audit log: ${bulkAudit.succeededCount} taken down${
              bulkAudit.failedCount > 0 ? `, ${bulkAudit.failedCount} failed` : ''
            } (${bulkAudit.reasonCode}).${
              bulkAudit.auditIds.length > 0 ? ` Audit entries: ${bulkAudit.auditIds.join(', ')}` : ''
            }`}
          </p>
          <Link href="/admin/audit" className="font-semibold text-emerald-900 underline">
            View audit log
          </Link>
        </div>
      )}

      {q.data?.length === 0 && <p className="text-neutral-700">{t('empty')}</p>}
      {q.data && q.data.length > 0 && offers.length === 0 && <p className="text-neutral-700">No flagged offers.</p>}

      <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Offers moderation</caption>
          <thead className="border-b border-neutral-200 bg-neutral-50">
            <tr>
              <SelectAllTh
                checked={allVisibleSelected}
                indeterminate={someVisibleSelected}
                disabled={selectableOffers.length === 0}
                onChange={toggleAllVisible}
                label="Select all offers"
              />
              <SortableTh sortKey="title" currentSort={currentSort} onSort={onSort}>
                Offer
              </SortableTh>
              <SortableTh sortKey="category" currentSort={currentSort} onSort={onSort}>
                Category
              </SortableTh>
              <SortableTh sortKey="status" currentSort={currentSort} onSort={onSort}>
                Status
              </SortableTh>
              <th scope="col" className="py-3 px-3 font-semibold text-neutral-900">
                Flags
              </th>
              <th scope="col" className="py-3 px-3 font-semibold text-neutral-900">
                Action
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200">
            {q.isLoading && (
              <tr>
                <td colSpan={6} className="py-4 text-center text-neutral-700">Loading…</td>
              </tr>
            )}
            {!q.isLoading && offers.length === 0 && (
              <tr>
                <td colSpan={6} className="py-4 text-center text-neutral-700">No offers found.</td>
              </tr>
            )}
            {offers.map((o) => {
              const isOpen = openId === o.id;
              const takenDown = o.status === 'TAKEN_DOWN';
              return (
                <tr key={o.id} className="hover:bg-neutral-50/50" data-testid="offer-row">
                  <td className="py-3 px-3 align-top">
                    <input
                      type="checkbox"
                      aria-label={`Select ${o.title}`}
                      checked={selectedIds.has(o.id)}
                      disabled={takenDown}
                      onChange={() => toggleRow(o.id)}
                      className="mt-1 h-4 w-4 rounded border-neutral-400 accent-emerald-800"
                    />
                  </td>
                  <th scope="row" className="py-3 px-3 font-semibold text-neutral-900 align-top">
                    <UserText as="span" value={o.title} />
                  </th>
                  <td className="py-3 px-3 text-neutral-700 align-top">{o.category}</td>
                  <td className="py-3 px-3 text-neutral-700 align-top">
                    {takenDown ? t('offers.takenDown') : o.status}
                  </td>
                  <td className="py-3 px-3 align-top">
                    {o.flags && o.flags.length > 0 ? (
                      <ul className="flex flex-wrap gap-2 text-xs" aria-label={`Flags for ${o.title}`}>
                        {o.flags.map((f, i) => (
                          <li key={`${f.kind}-${i}`} className="rounded-full bg-amber-100 px-2 py-1 text-amber-900">
                            {f.kind === 'PRICE_OUTLIER' ? 'Price outlier' : 'Keyword'}: {f.detail}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span className="text-neutral-400">—</span>
                    )}
                  </td>
                  <td className="py-3 px-3 align-top">
                    {!takenDown && (
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        className="min-h-12 rounded-lg border border-red-500 px-3 font-semibold text-red-800 hover:bg-red-50"
                        onClick={() => openTakedown(o.id)}
                      >
                        {t('offers.takedown')}
                      </button>
                    )}
                    {isOpen && (
                      <form className="mt-2 space-y-2 rounded-lg bg-neutral-50 p-3" onSubmit={(e) => e.preventDefault()} aria-label={`Takedown ${o.title}`}>
                        <label className="block text-sm">
                          <span className="block font-medium">Reason code (required)</span>
                          <select
                            value={reasonCode}
                            onChange={(e) => setReasonCode(e.target.value)}
                            aria-invalid={reasonError !== null}
                            className="mt-1 min-h-10 w-full rounded-lg border border-neutral-300 px-2"
                          >
                            <option value="">Select a reason</option>
                            {REASON_CODES.map((r) => (
                              <option key={r.code} value={r.code}>{r.label}</option>
                            ))}
                          </select>
                        </label>
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" checked={notifySupplier} onChange={(e) => setNotifySupplier(e.target.checked)} />
                          Notify supplier
                        </label>
                        {reasonError && <p role="alert" className="text-sm font-semibold text-red-800">{reasonError}</p>}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void takeDown(o)}
                          className="min-h-12 w-full rounded-lg bg-red-700 font-bold text-white disabled:opacity-60"
                        >
                          Confirm takedown
                        </button>
                      </form>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {bulkConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-takedown-title"
          className="fixed inset-0 z-30 grid place-items-end bg-black/50 sm:place-items-center"
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !bulkBusy) {
              e.preventDefault();
              closeBulkConfirm();
            }
          }}
        >
          <div className="w-full max-w-md space-y-3 rounded-t-2xl bg-white p-5 sm:rounded-2xl">
            <h2 id="bulk-takedown-title" className="text-lg font-bold text-neutral-900">
              Confirm bulk takedown
            </h2>
            <p className="text-sm text-neutral-700">
              Take down {selectedOffers.length} selected offer{selectedOffers.length === 1 ? '' : 's'} for reason{' '}
              <strong>{selectedReasonLabel}</strong>? This action is recorded in the audit log.
            </p>
            <ul className="max-h-36 list-disc space-y-1 overflow-y-auto pl-5 text-sm text-neutral-800">
              {selectedOffers.map((offer) => (
                <li key={offer.id}>{offer.title}</li>
              ))}
            </ul>
            <p className="text-xs text-neutral-600">
              {bulkNotifySupplier ? 'Suppliers will be notified.' : 'Suppliers will not be notified.'}
            </p>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                disabled={bulkBusy}
                onClick={closeBulkConfirm}
                className="min-h-12 flex-1 rounded-xl border border-neutral-400 font-semibold text-neutral-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void executeBulkTakedown()}
                className="min-h-12 flex-1 rounded-xl bg-red-700 font-bold text-white disabled:opacity-60"
              >
                {bulkBusy ? 'Taking down…' : 'Confirm bulk takedown'}
              </button>
            </div>
          </div>
        </div>
      )}

      {submitError !== null && <ErrorExplainer error={submitError} />}
    </div>
  );
}
