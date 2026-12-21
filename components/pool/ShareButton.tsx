'use client';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useToast } from '@/components/ui/Toast';
import { copyText } from '@/lib/clipboard';

/** WhatsApp first: one tap, with the message already written. Falls back to the OS share sheet or a copied link. */
export function ShareButton({ slug, product, price }: { slug: string; product: string; price: string }) {
  const t = useTranslations('pool');
  const { showToast } = useToast();
  const [isSharing, setIsSharing] = useState(false);
  // Shown when no copy method worked, so the link can still be copied by hand.
  const [manualLink, setManualLink] = useState<string | null>(null);
  
  const link = typeof window === 'undefined' ? `/p/${slug}` : `${window.location.origin}/p/${slug}`;
  const text = t('shareText', { product, price, link });

  const handleShare = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    setIsSharing(true);

    try {
      // Native share sheet first. Cancelling it is not an error; any other
      // failure (not allowed, unsupported data) falls through to copying.
      if (typeof navigator.share === 'function') {
        try {
          await navigator.share({ title: product, text: `${product} - ${price}`, url: link });
          return;
        } catch (error) {
          // DOMException is not an Error instance in every engine: check the name.
          if ((error as { name?: unknown } | null)?.name === 'AbortError') return;
        }
      }

      const result = await copyText(link);
      if (result === 'failed') {
        setManualLink(link);
        showToast(t('copyFailed'), 'error');
      } else {
        setManualLink(null);
        showToast(t('linkCopied'), 'success');
      }
    } finally {
      setIsSharing(false);
    }
  };

  const whatsappLink = `https://wa.me/?text=${encodeURIComponent(text)}`;

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
      <a
        href={whatsappLink}
        target="_blank"
        rel="noopener noreferrer"
        className="flex min-h-12 flex-1 items-center justify-center rounded-xl bg-green-700 px-4 font-semibold text-white hover:bg-green-800"
      >
        {t('share')}
      </a>
      <button
        onClick={handleShare}
        disabled={isSharing}
        className="flex min-h-12 items-center justify-center rounded-xl border-2 border-emerald-800 px-4 font-semibold text-emerald-900 hover:bg-emerald-50 disabled:opacity-60 sm:w-auto"
        aria-label={t('copyLink')}
      >
        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
        </svg>
        <span className="ml-2">{t('copyLink')}</span>
      </button>
      {manualLink && (
        <label className="flex w-full flex-col gap-1 text-sm text-neutral-800 sm:basis-full">
          {t('copyManually')}
          <input
            readOnly
            value={manualLink}
            autoFocus
            onFocus={(event) => event.currentTarget.select()}
            className="min-h-12 rounded-xl border border-neutral-400 px-3 font-mono text-sm"
          />
        </label>
      )}
    </div>
  );
}
