'use client';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { ErrorExplainer } from '@/components/feedback/ErrorExplainer';
import { api } from '@/lib/api';
import { useRequireAuth } from '@/lib/auth';
import { formatDate, formatUsdc } from '@/lib/format';
import {
  buildStatementCsv,
  buildStatementFilename,
  buildStatementPdf,
  computeStatementTotals,
  filterStatementLines,
  sumFeesStroops,
} from '@/lib/supplier-statement';
import type { Statement } from '@/lib/types';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function StatementPage() {
  const locale = useLocale();
  const t = useTranslations('statement');
  const common = useTranslations('common');
  const { ready } = useRequireAuth();
  const q = useQuery({ queryKey: ['statement'], queryFn: () => api<Statement>('/suppliers/statement'), enabled: ready });

  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const invalidRange = Boolean(fromDate && toDate && fromDate > toDate);
  const lines = useMemo(
    () => (invalidRange ? [] : filterStatementLines(q.data?.lines ?? [], fromDate, toDate)),
    [q.data?.lines, fromDate, toDate, invalidRange],
  );
  const totals = useMemo(() => computeStatementTotals(lines), [lines]);

  if (!ready || q.isLoading) return <p>{common('loading')}</p>;
  if (q.error) return <ErrorExplainer error={q.error} onRetry={() => void q.refetch()} />;
  const s = q.data!;
  const hasDateFilter = Boolean(fromDate || toDate);
  const activeTotals = hasDateFilter || invalidRange ? totals : s.total;
  const usd = (x: string) => formatUsdc(x, locale);

  function downloadCsv() {
    const csvContent = buildStatementCsv(s, { fromDate, toDate, locale });
    triggerDownload(
      new Blob([csvContent], { type: 'text/csv;charset=utf-8' }),
      buildStatementFilename('csv', fromDate, toDate),
    );
  }

  function downloadPdf() {
    const pdfBytes = buildStatementPdf(s, { fromDate, toDate, locale });
    triggerDownload(
      new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
      buildStatementFilename('pdf', fromDate, toDate),
    );
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t('title')}</h1>
      <p className="text-sm text-neutral-700">{t('note')}</p>

      <form
        className="flex flex-wrap items-end gap-3 rounded-xl border border-neutral-200 bg-white p-4"
        onSubmit={(e) => e.preventDefault()}
      >
        <label className="text-sm">
          <span className="block font-medium">{t('fromDate')}</span>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="mt-1 min-h-10 rounded-lg border border-neutral-300 px-3"
          />
        </label>
        <label className="text-sm">
          <span className="block font-medium">{t('toDate')}</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="mt-1 min-h-10 rounded-lg border border-neutral-300 px-3"
          />
        </label>
        {hasDateFilter && (
          <button
            type="button"
            onClick={() => {
              setFromDate('');
              setToDate('');
            }}
            className="min-h-10 rounded-lg border border-neutral-300 px-3 text-sm font-medium hover:bg-neutral-50"
          >
            {t('clearDates')}
          </button>
        )}
      </form>

      {invalidRange && (
        <p role="alert" className="text-sm font-semibold text-red-800">
          {t('invalidDateRange')}
        </p>
      )}

      {s.lines.length === 0 ? (
        <p data-testid="statement-empty">{t('empty')}</p>
      ) : lines.length === 0 ? (
        <p data-testid="statement-empty-range">{t('emptyRange')}</p>
      ) : (
        <>
          {/* Responsive table: scroll horizontally on narrow screens */}
          <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-left">
                  <th className="px-4 py-3 font-semibold">{t('product')}</th>
                  <th className="px-4 py-3 text-right font-semibold">{t('gross')}</th>
                  <th className="px-4 py-3 text-right font-semibold">{t('fees')}</th>
                  <th className="px-4 py-3 text-right font-semibold">{t('net')}</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.poolId} data-testid="statement-line" className="border-b border-neutral-100 last:border-0">
                    <td className="px-4 py-3">
                      <p className="font-medium">{l.product}</p>
                      <p className="text-xs text-neutral-600">
                        {formatDate(l.settledAt, locale)} &middot; {l.unitsDelivered} {t('units')}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right">{usd(l.gross)}</td>
                    <td className="px-4 py-3 text-right text-neutral-600">
                      <p>{usd(sumFeesStroops(l.platformFee, l.organizerFee))}</p>
                      <p className="text-xs text-neutral-500">
                        {t('platformFee')}: {usd(l.platformFee)} &middot; {t('organizerFee')}: {usd(l.organizerFee)}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right font-bold">{usd(l.net)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr data-testid="statement-total" className="border-t-2 border-neutral-300 bg-neutral-50 font-bold">
                  <td className="px-4 py-3">{t('total')}</td>
                  <td className="px-4 py-3 text-right">{usd(activeTotals.gross)}</td>
                  <td className="px-4 py-3 text-right text-neutral-600">
                    <p>{usd(sumFeesStroops(activeTotals.platformFee, activeTotals.organizerFee))}</p>
                    <p className="text-xs font-normal text-neutral-500">
                      {t('platformFee')}: {usd(activeTotals.platformFee)} &middot; {t('organizerFee')}: {usd(activeTotals.organizerFee)}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-right">{usd(activeTotals.net)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}

      <div className="flex flex-col gap-3 sm:flex-row">
        <button
          type="button"
          onClick={downloadCsv}
          disabled={invalidRange}
          className="min-h-12 flex-1 rounded-xl border-2 border-emerald-800 font-bold text-emerald-900 disabled:opacity-50"
        >
          {t('csv')}
        </button>
        <button
          type="button"
          onClick={downloadPdf}
          disabled={invalidRange}
          className="min-h-12 flex-1 rounded-xl bg-emerald-800 font-bold text-white disabled:opacity-50"
        >
          {t('pdf')}
        </button>
      </div>
    </div>
  );
}
