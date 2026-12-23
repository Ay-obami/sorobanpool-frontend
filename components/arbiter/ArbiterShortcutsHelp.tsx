'use client';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef } from 'react';

interface ArbiterShortcutsHelpProps {
  open: boolean;
  onClose: () => void;
}

/** Accessible modal listing arbiter console keyboard shortcuts. */
export function ArbiterShortcutsHelp({ open, onClose }: ArbiterShortcutsHelpProps) {
  const t = useTranslations('arbiter');
  const titleId = useId();
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      previousFocusRef.current?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  const items = [
    { key: 'J', desc: t('shortcuts.nextDispute') },
    { key: 'K', desc: t('shortcuts.prevDispute') },
    { key: 'O / Enter', desc: t('shortcuts.openDispute') },
    { key: '?', desc: t('shortcuts.toggleHelp') },
    { key: 'Esc', desc: t('shortcuts.closeHelp') },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <h2 id={titleId} className="text-lg font-bold text-neutral-900">
            {t('shortcuts.title')}
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label={t('shortcuts.close')}
            className="min-h-10 rounded-lg border border-neutral-400 px-3 text-sm font-semibold text-neutral-900 hover:bg-neutral-50"
          >
            {t('shortcuts.close')}
          </button>
        </div>
        <dl className="mt-4 divide-y divide-neutral-200 text-sm">
          {items.map((item) => (
            <div key={item.key} className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-neutral-800">{item.desc}</dt>
              <dd>
                <kbd className="rounded border border-neutral-300 bg-neutral-100 px-2 py-0.5 font-mono text-xs font-semibold text-neutral-900">
                  {item.key}
                </kbd>
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs text-neutral-600">{t('shortcuts.textFieldNote')}</p>
      </div>
    </div>
  );
}
