'use client';
import { useLocale, useTranslations } from 'next-intl';
import { UserText } from '@/components/ui/UserText';
import { formatDateTime } from '@/lib/format';
import { caseTimeline, type CaseEvent, type CaseStatement, type CaseTerms } from '@/lib/disputes';

/**
 * The context an arbiter needs before deciding: the terms of the group buy, what happened and when, and what each
 * side said. Every string a user typed goes through UserText.
 */
export function CaseContext({ terms, events, statements, reasonCode }: { terms?: CaseTerms | null; events?: CaseEvent[]; statements?: CaseStatement[]; reasonCode?: string }) {
  const t = useTranslations('arbiter');
  const locale = useLocale();
  const timeline = caseTimeline(events ?? []);
  return (
    <>
      <section aria-labelledby="terms-h" className="space-y-2">
        <h2 id="terms-h" className="font-semibold">{t('terms')}</h2>
        {terms ? (
          <dl className="grid grid-cols-2 gap-2 rounded-xl bg-white p-3 text-sm">
            <dt className="text-neutral-700">{t('termsProduct')}</dt><dd><UserText value={terms.title} /></dd>
            {terms.supplier && <><dt className="text-neutral-700">{t('termsSupplier')}</dt><dd><UserText value={terms.supplier} /></dd></>}
            {terms.totalUnits !== undefined && <><dt className="text-neutral-700">{t('termsUnits')}</dt><dd>{terms.totalUnits}</dd></>}
            {terms.finalUnitPrice && <><dt className="text-neutral-700">{t('termsPrice')}</dt><dd>{terms.finalUnitPrice} USD</dd></>}
            {terms.deliveryTerms && <><dt className="text-neutral-700">{t('termsDelivery')}</dt><dd><UserText value={terms.deliveryTerms} /></dd></>}
            {reasonCode && <><dt className="text-neutral-700">{t('termsReason')}</dt><dd>{t(`reasons.${reasonCode}` as 'reasons.Other')}</dd></>}
          </dl>
        ) : (
          <p className="text-sm text-neutral-700">{t('noTerms')}</p>
        )}
      </section>
      <section aria-labelledby="case-timeline-h" className="space-y-2">
        <h2 id="case-timeline-h" className="font-semibold">{t('caseTimeline')}</h2>
        {timeline.length === 0 ? (
          <p className="text-sm text-neutral-700">{t('noTimeline')}</p>
        ) : (
          <ol className="space-y-1 border-l-2 border-neutral-300 pl-3">
            {timeline.map((e) => (
              <li key={e.id} className="text-sm">
                <time dateTime={e.at} className="block text-xs text-neutral-700">{formatDateTime(e.at, locale)}</time>
                <UserText value={e.label} />
              </li>
            ))}
          </ol>
        )}
      </section>
      <section aria-labelledby="statements-h" className="space-y-2">
        <h2 id="statements-h" className="font-semibold">{t('statements')}</h2>
        {(statements ?? []).length === 0 ? (
          <p className="text-sm text-neutral-700">{t('noStatements')}</p>
        ) : (
          <ul className="space-y-2">
            {(statements ?? []).map((s) => (
              <li key={s.id} className="rounded-xl border border-neutral-200 bg-white p-3">
                <p className="text-xs font-semibold text-neutral-700">{t(`parties.${s.party}`)} · {formatDateTime(s.at, locale)}</p>
                <UserText as="p" value={s.text} className="mt-1 whitespace-pre-line text-sm" />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
