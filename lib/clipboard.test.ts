import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyBySelection, copyText } from './clipboard';

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

function mockExecCommand(result: boolean | Error) {
  const exec = vi.fn(() => {
    if (result instanceof Error) throw result;
    return result;
  });
  Object.defineProperty(document, 'execCommand', { value: exec, configurable: true, writable: true });
  return exec;
}

describe('copyText', () => {
  it('uses the async Clipboard API when it works', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const exec = mockExecCommand(true);
    expect(await copyText('hello', { nav: { clipboard: { writeText } } as never, doc: document, secure: true })).toBe('clipboard');
    expect(writeText).toHaveBeenCalledWith('hello');
    expect(exec).not.toHaveBeenCalled();
  });

  it('falls back to selection copy when permission is denied', async () => {
    const writeText = vi.fn().mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    const exec = mockExecCommand(true);
    expect(await copyText('hello', { nav: { clipboard: { writeText } } as never, doc: document, secure: true })).toBe('selection');
    expect(exec).toHaveBeenCalledWith('copy');
  });

  it('skips the Clipboard API outside a secure context', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    mockExecCommand(true);
    expect(await copyText('hello', { nav: { clipboard: { writeText } } as never, doc: document, secure: false })).toBe('selection');
    expect(writeText).not.toHaveBeenCalled();
  });

  it('uses selection copy when there is no Clipboard API', async () => {
    mockExecCommand(true);
    expect(await copyText('hello', { nav: {} as never, doc: document, secure: true })).toBe('selection');
  });

  it('reports failure when execCommand returns false instead of claiming success', async () => {
    mockExecCommand(false);
    expect(await copyText('hello', { nav: {} as never, doc: document, secure: true })).toBe('failed');
  });

  it('reports failure when execCommand throws', async () => {
    mockExecCommand(new Error('not supported'));
    expect(await copyText('hello', { nav: {} as never, doc: document, secure: true })).toBe('failed');
  });

  it('reports failure without a document', async () => {
    expect(await copyText('hello', { nav: {} as never, doc: undefined, secure: true })).toBe('failed');
  });
});

describe('copyBySelection', () => {
  it('selects the whole text, removes the textarea and restores focus', () => {
    const button = document.createElement('button');
    document.body.appendChild(button);
    button.focus();
    let selected = '';
    mockExecCommand(true).mockImplementation(() => {
      const area = document.querySelector('textarea')!;
      selected = area.value.slice(area.selectionStart, area.selectionEnd);
      return true;
    });

    expect(copyBySelection('https://example.test/p/abc', document)).toBe(true);
    expect(selected).toBe('https://example.test/p/abc');
    expect(document.querySelector('textarea')).toBeNull();
    expect(document.activeElement).toBe(button);
  });
});
