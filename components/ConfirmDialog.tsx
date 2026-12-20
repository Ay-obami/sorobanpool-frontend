'use client';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';

export interface ConfirmDetail {
  label: string;
  value: string;
}

export interface ConfirmOptions {
  title?: string;
  body?: string;
  details?: ConfirmDetail[];
  consequences?: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'default' | 'danger';
}

export interface ConfirmDialogProps extends ConfirmOptions {
  open?: boolean;
  onAnswer: (v: boolean) => void;
}

/** Promise-based confirm used when the device has no fingerprint/face gate: `ask()` resolves true on Confirm. */
export function useConfirm() {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((v: boolean) => void) | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const ask = useCallback(
    (opts: ConfirmOptions = {}) =>
      new Promise<boolean>((resolve) => {
        triggerRef.current = document.activeElement as HTMLElement;
        resolver.current = resolve;
        setOptions(opts);
      }),
    [],
  );
  const answer = (v: boolean) => {
    setOptions(null);
    resolver.current?.(v);
    resolver.current = null;
    // Restore focus to the triggering element
    setTimeout(() => triggerRef.current?.focus(), 0);
  };
  return { ask, dialog: options !== null ? <ConfirmDialog {...options} onAnswer={answer} /> : null };
}

export function ConfirmDialog({
  open = true,
  onAnswer,
  title,
  body,
  details,
  consequences,
  confirmLabel,
  cancelLabel,
  variant = 'default',
}: ConfirmDialogProps) {
  const t = useTranslations();
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const confirmBtnRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  // Focus trap: cycle focus between buttons on Tab
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onAnswer(false);
      return;
    }

    if (e.key === 'Tab') {
      const activeBtn = document.activeElement;
      if (activeBtn === confirmBtnRef.current) {
        e.preventDefault();
        cancelBtnRef.current?.focus();
      } else if (activeBtn === cancelBtnRef.current) {
        e.preventDefault();
        confirmBtnRef.current?.focus();
      }
    }
  };

  // Auto-focus cancel button for destructive confirmations, confirm button otherwise
  useEffect(() => {
    if (!open) return;
    if (variant === 'danger') {
      cancelBtnRef.current?.focus();
    } else {
      confirmBtnRef.current?.focus();
    }
  }, [open, variant]);

  if (!open) return null;

  const resolvedTitle = title ?? t('pool.confirmTitle');
  const resolvedBody = body ?? t('pool.confirmBody');
  const resolvedCancel = cancelLabel ?? t('common.cancel');
  const resolvedConfirm = confirmLabel ?? t('common.confirm');
  const confirmCls =
    variant === 'danger'
      ? 'min-h-12 flex-1 rounded-xl bg-red-700 px-3 font-semibold text-white hover:bg-red-800'
      : 'min-h-12 flex-1 rounded-xl bg-emerald-800 px-3 font-semibold text-white';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-h"
      className="fixed inset-0 z-20 grid place-items-end bg-black/50 sm:place-items-center"
      onKeyDown={handleKeyDown}
      ref={dialogRef}
    >
      <div className="w-full max-w-md rounded-t-2xl bg-white p-5 sm:rounded-2xl">
        <h2 id="confirm-h" className="text-lg font-bold text-neutral-900">
          {resolvedTitle}
        </h2>
        <p className="mt-2 text-sm text-neutral-700">{resolvedBody}</p>

        {details && details.length > 0 && (
          <dl className="mt-3 divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-1 text-sm">
            {details.map((item) => (
              <div key={item.label} className="flex items-center justify-between gap-3 py-2">
                <dt className="text-neutral-600">{item.label}</dt>
                <dd className="font-semibold text-neutral-900">{item.value}</dd>
              </div>
            ))}
          </dl>
        )}

        {consequences && consequences.length > 0 && (
          <ul
            className={`mt-3 list-disc space-y-1.5 rounded-xl border p-3 pl-7 text-sm ${
              variant === 'danger'
                ? 'border-red-200 bg-red-50 text-red-900'
                : 'border-amber-200 bg-amber-50 text-amber-950'
            }`}
          >
            {consequences.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        )}

        <div className="mt-4 flex gap-3">
          <button
            type="button"
            ref={cancelBtnRef}
            onClick={() => onAnswer(false)}
            className="min-h-12 flex-1 rounded-xl border border-neutral-400 px-3 font-semibold text-neutral-900"
          >
            {resolvedCancel}
          </button>
          <button type="button" ref={confirmBtnRef} onClick={() => onAnswer(true)} className={confirmCls}>
            {resolvedConfirm}
          </button>
        </div>
      </div>
    </div>
  );
}
