'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { ErrorExplainer } from '@/components/feedback/ErrorExplainer';
import { OnboardingWizard } from '@/components/supplier/OnboardingWizard';
import { UserText } from '@/components/ui/UserText';
import { api } from '@/lib/api';
import { useRequireAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { kybStage, type KybStage } from '@/lib/supplier-kyb';
import type { SupplierProfile } from '@/lib/types';

/** Stages shown in the progress list, in order. The last one is the decision. */
const TRACK = ['submitted', 'under_review'] as const;

const TONE: Record<KybStage, string> = {
  none: 'bg-neutral-100 text-neutral-900',
  submitted: 'bg-blue-50 text-blue-900',
  under_review: 'bg-blue-50 text-blue-900',
  approved: 'bg-emerald-50 text-emerald-900',
  rejected: 'bg-red-50 text-red-900',
};

/** Verification status: submitted, under review, then approved or rejected. */
export default function KybStatusPage() {
  const t = useTranslations('supplier.kyb');
  const common = useTranslations('common');
  const locale = useLocale();
  const qc = useQueryClient();
  const { ready } = useRequireAuth();
  const [resubmitting, setResubmitting] = useState(false);
  const profile = useQuery({ queryKey: ['supplier'], queryFn: () => api<SupplierProfile | null>('/suppliers/me'), enabled: ready });

  if (!ready || profile.isLoading) return <p>{common('loading')}</p>;
  if (profile.error) return <ErrorExplainer error={profile.error} onRetry={() => void profile.refetch()} />;

  const p = profile.data;
  const stage = kybStage(p);
  const reached = (s: (typeof TRACK)[number]) => stage === 'approved' || stage === 'rejected' || (s === 'submitted' ? stage !== 'none' : stage === 'under_review');

  if (resubmitting) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">{t('resubmit')}</h1>
        <OnboardingWizard onDone={() => { setResubmitting(false); void qc.invalidateQueries({ queryKey: ['supplier'] }); }} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">{t('title')}</h1>
      <div role="status" className={`space-y-1 rounded-xl p-4 ${TONE[stage]}`} data-testid="kyb-stage" data-stage={stage}>
        <p className="text-lg font-bold">{t(`stages.${stage}`)}</p>
        <p>{t(`descriptions.${stage}`)}</p>
        {p?.businessName && <UserText as="p" value={p.businessName} className="text-sm font-medium" />}
        {p?.submittedAt && <p className="text-sm">{t('submittedAt', { date: formatDate(p.submittedAt, locale) })}</p>}
        {p?.reviewedAt && <p className="text-sm">{t('reviewedAt', { date: formatDate(p.reviewedAt, locale) })}</p>}
        {stage === 'rejected' && p?.rejectionReason && <p className="text-sm"><span className="font-semibold">{t('reason')}: </span><UserText value={p.rejectionReason} /></p>}
      </div>

      {stage !== 'none' && (
        <ol aria-label={t('timeline')} className="space-y-2">
          {TRACK.map((s) => (
            <li key={s} aria-current={stage === s ? 'step' : undefined} className={`flex items-center gap-3 rounded-lg border p-3 ${reached(s) ? 'border-emerald-300 bg-white' : 'border-neutral-200 text-neutral-600'}`}>
              <span aria-hidden="true">{reached(s) ? '✓' : '○'}</span>
              <span className="font-medium">{t(`stages.${s}`)}</span>
            </li>
          ))}
          <li aria-current={stage === 'approved' || stage === 'rejected' ? 'step' : undefined} className={`flex items-center gap-3 rounded-lg border p-3 ${stage === 'approved' || stage === 'rejected' ? 'border-emerald-300 bg-white' : 'border-neutral-200 text-neutral-600'}`}>
            <span aria-hidden="true">{stage === 'approved' ? '✓' : stage === 'rejected' ? '✕' : '○'}</span>
            <span className="font-medium">{stage === 'rejected' ? t('stages.rejected') : t('stages.approved')}</span>
          </li>
        </ol>
      )}

      {stage === 'none' && <Link href="/supplier" className="flex min-h-12 items-center justify-center rounded-xl bg-emerald-800 px-4 font-bold text-white">{t('startOnboarding')}</Link>}
      {stage === 'approved' && <Link href="/supplier/offers" className="flex min-h-12 items-center justify-center rounded-xl bg-emerald-800 px-4 font-bold text-white">{t('goOffers')}</Link>}
      {stage === 'rejected' && <button type="button" onClick={() => setResubmitting(true)} className="min-h-12 w-full rounded-xl bg-emerald-800 text-lg font-bold text-white">{t('resubmit')}</button>}
    </div>
  );
}
