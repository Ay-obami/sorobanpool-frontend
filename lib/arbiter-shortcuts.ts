/** Returns true when keyboard events target a text/form field where single-key shortcuts must stay inactive. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as HTMLElement;
  if (el.isContentEditable) return true;
  const contentEditable = typeof el.getAttribute === 'function' ? el.getAttribute('contenteditable') : null;
  if (contentEditable === '' || contentEditable === 'true' || contentEditable === 'plaintext-only') {
    return true;
  }
  if (typeof el.closest === 'function' && el.closest('[contenteditable="true"], [contenteditable=""]')) {
    return true;
  }
  const tag = el.tagName?.toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type?.toLowerCase();
    return type !== 'radio' && type !== 'checkbox' && type !== 'button' && type !== 'submit' && type !== 'reset';
  }
  return false;
}
