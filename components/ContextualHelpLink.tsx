'use client';
import { useTranslations } from 'next-intl';

export type HelpSection =
  | 'how-it-works'
  | 'payment'
  | 'refund'
  | 'disputes'
  | 'pickup'
  | 'passkey';

interface Props {
  section: HelpSection;
  className?: string;
}

/**
 * Localised inline link to a specific anchor on the help page.
 * The href is deterministic so tests can assert the exact target.
 */
export function ContextualHelpLink({ section, className }: Props) {
  const t = useTranslations('common');
  return (
    <a
      href={`/help#${section}`}
      data-help-section={section}
      className={
        className ??
        'text-xs font-medium text-emerald-700 underline underline-offset-2 hover:text-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800'
      }
    >
      {t('helpLink')}
    </a>
  );
}
