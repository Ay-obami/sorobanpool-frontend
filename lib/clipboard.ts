/**
 * Copies text with the best method the browser allows, and says which one worked.
 *
 * Copy buttons used to fail silently: `navigator.clipboard.writeText` rejects
 * when clipboard permission is denied, the page is not a secure context, or the
 * document is not focused (embedded web views, some Android browsers), and the
 * old textarea fallback ignored `execCommand`'s result, so it reported success
 * even when nothing was copied. iOS Safari also needs a range selection, not
 * just `select()`.
 *
 * Order: async Clipboard API → selection copy (`execCommand('copy')`) →
 * `'failed'`, in which case the caller shows the text for the person to copy by hand.
 */
export type CopyResult = 'clipboard' | 'selection' | 'failed';

type ClipboardEnv = {
  nav?: Pick<Navigator, 'clipboard'> | undefined;
  doc?: Document | undefined;
  secure?: boolean;
};

function defaultEnv(): ClipboardEnv {
  return {
    nav: typeof navigator === 'undefined' ? undefined : navigator,
    doc: typeof document === 'undefined' ? undefined : document,
    secure: typeof window === 'undefined' ? false : window.isSecureContext !== false,
  };
}

/** Selection copy through a temporary off-screen textarea. True only when the browser says it copied. */
export function copyBySelection(text: string, doc: Document | undefined = defaultEnv().doc): boolean {
  if (!doc?.body || typeof doc.execCommand !== 'function') return false;
  const active = doc.activeElement as HTMLElement | null;
  const selection = doc.getSelection?.() ?? null;
  const previousRange = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;

  const textarea = doc.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.setAttribute('aria-hidden', 'true');
  // Off-screen, not `opacity: 0` over the page; 12pt stops iOS zooming on focus.
  textarea.style.position = 'fixed';
  textarea.style.top = '0';
  textarea.style.left = '-9999px';
  textarea.style.fontSize = '12pt';
  doc.body.appendChild(textarea);

  let copied = false;
  try {
    textarea.focus();
    textarea.select();
    // iOS Safari ignores select() on a readonly field without an explicit range.
    textarea.setSelectionRange(0, text.length);
    copied = doc.execCommand('copy') === true;
  } catch {
    copied = false;
  } finally {
    doc.body.removeChild(textarea);
    if (previousRange && selection) {
      selection.removeAllRanges();
      selection.addRange(previousRange);
    }
    active?.focus?.();
  }
  return copied;
}

export async function copyText(text: string, env: ClipboardEnv = defaultEnv()): Promise<CopyResult> {
  const writeText = env.nav?.clipboard?.writeText;
  if (env.secure !== false && typeof writeText === 'function') {
    try {
      await writeText.call(env.nav!.clipboard, text);
      return 'clipboard';
    } catch {
      // Permission denied, not focused, or blocked by policy: try selection copy.
    }
  }
  return copyBySelection(text, env.doc) ? 'selection' : 'failed';
}
