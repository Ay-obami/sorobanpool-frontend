import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderIntl } from '@/tests/render';
import { TierLadder } from './pool/TierLadder';
import { ProgressToMoq } from './pool/ProgressToMoq';
import { PoolTimeline } from './pool/PoolTimeline';
import { Countdown } from './pool/Countdown';
import { ShareButton } from './pool/ShareButton';
import { ErrorExplainer, explain } from './feedback/ErrorExplainer';
import { useConfirm } from './ConfirmDialog';
import { AmountInput } from './money/AmountInput';
import { UnitsStepper } from './pool/UnitsStepper';
import { ToastProvider } from './ui/Toast';
import { ApiError } from '@/lib/api';
import { UserDeclined } from '@/lib/tx';
import { timelineStatus } from '@/lib/timeline';

const tiers = [
  { minUnits: 100, unitPrice: '10000000' },
  { minUnits: 200, unitPrice: '9000000' },
  { minUnits: 400, unitPrice: '8000000' },
];

afterEach(() => vi.useRealTimers());

describe('TierLadder', () => {
  it('marks where the pool is now and shows naira prices', () => {
    renderIntl(<TierLadder tiers={tiers} totalUnits={250} ngnPerUsd={1500} />);
    const rows = screen.getAllByTestId('tier');
    expect(rows.map((r) => r.getAttribute('data-reached'))).toEqual(['true', 'true', 'false']);
    expect(screen.getByText('Current price').closest('li')).toHaveTextContent('200+ units');
    expect(rows[1]).toHaveTextContent('₦1,350'); // 0.9 USDC at 1500
  });
  it('highlights the first tier before the minimum is reached', () => {
    renderIntl(<TierLadder tiers={tiers} totalUnits={10} ngnPerUsd={1500} />);
    expect(screen.getAllByTestId('tier').map((r) => r.getAttribute('data-reached'))).toEqual(['false', 'false', 'false']);
    expect(screen.getByText('Current price').closest('li')).toHaveTextContent('100+ units');
  });
  // Issue #60: status must not depend on colour, and must read tier, then price, then status.
  it('spells out reached, current and upcoming tiers in text, in reading order', () => {
    renderIntl(<TierLadder tiers={tiers} totalUnits={250} ngnPerUsd={1500} />);
    const rows = screen.getAllByTestId('tier');
    expect(rows.map((r) => r.getAttribute('data-status'))).toEqual(['reached', 'current', 'upcoming']);
    // textContent follows DOM order, which is the screen-reader order. The decorative glyph is aria-hidden.
    expect(rows[0]!.textContent).toMatch(/^100\+ units₦1,500.*Reached$/);
    expect(rows[1]!.textContent).toMatch(/^200\+ units₦1,350.*Current price$/);
    expect(rows[2]!.textContent).toMatch(/^400\+ units₦1,200.*Not reached yet$/);
    for (const r of rows) expect(r.querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(rows.map((r) => r.getAttribute('aria-current'))).toEqual([null, 'true', null]);
  });
  it('gives every tier a different non-colour cue (shape and border), so they differ in grayscale', () => {
    renderIntl(<TierLadder tiers={tiers} totalUnits={250} ngnPerUsd={1500} />);
    const glyphs = screen.getAllByTestId('tier').map((r) => r.querySelector('[aria-hidden="true"]')!.textContent);
    expect(new Set(glyphs).size).toBe(3);
    expect(screen.getAllByTestId('tier')[2]!.className).toMatch(/border-dashed/);
  });
  it('says so in Pidgin too', () => {
    renderIntl(<TierLadder tiers={tiers} totalUnits={250} ngnPerUsd={1500} />, 'pcm');
    expect(screen.getByText('E don reach')).toBeInTheDocument();
    expect(screen.getByText('Price wey dey now')).toBeInTheDocument();
    expect(screen.getByText('E never reach')).toBeInTheDocument();
  });
  it('shows a dash instead of a wrong price when the rate is unknown', () => {
    renderIntl(<TierLadder tiers={tiers} totalUnits={0} ngnPerUsd={null} />);
    expect(screen.getAllByTestId('tier')[0]).toHaveTextContent('—');
  });
  it('says how many units are needed for the next price break', () => {
    renderIntl(<TierLadder tiers={tiers} totalUnits={250} ngnPerUsd={1500} />);
    expect(screen.getByTestId('tier-next')).toHaveTextContent('150 more units for ₦1,200 per unit');
  });
  it('counts down to the first break before the minimum is reached', () => {
    renderIntl(<TierLadder tiers={tiers} totalUnits={10} ngnPerUsd={1500} />);
    expect(screen.getByTestId('tier-next')).toHaveTextContent('90 more units for ₦1,500 per unit');
  });
  it('drops the next-break line once the lowest price is reached', () => {
    renderIntl(<TierLadder tiers={tiers} totalUnits={500} ngnPerUsd={1500} />);
    expect(screen.queryByTestId('tier-next')).toBeNull();
  });
});

describe('ProgressToMoq', () => {
  it('exposes progress to assistive tech and says how many units are left', () => {
    renderIntl(<ProgressToMoq totalUnits={40} moq={100} />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
    expect(screen.getByText(/60 units to go/)).toBeInTheDocument();
  });
  it('caps at 100% and says the minimum is reached', () => {
    renderIntl(<ProgressToMoq totalUnits={150} moq={100} />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
    expect(screen.getByText('Minimum reached')).toBeInTheDocument();
  });
});

describe('PoolTimeline', () => {
  it('maps pool states to steps', () => {
    expect(timelineStatus('Open', false)).toEqual({ step: 0, failed: false });
    expect(timelineStatus('Delivered', false).step).toBe(4);
    expect(timelineStatus('Delivered', true).step).toBe(5);
    expect(timelineStatus('Settled', true).step).toBe(6);
    expect(timelineStatus('Expired', false)).toEqual({ step: -1, failed: true });
  });
  it('marks done, current and upcoming steps', () => {
    renderIntl(<PoolTimeline state="Dispatched" iCollected={false} />);
    const items = screen.getAllByRole('listitem');
    expect(items.map((i) => i.getAttribute('data-state'))).toEqual(['done', 'done', 'done', 'current', 'todo', 'todo', 'todo']);
    expect(screen.getByText('On the way').closest('li')).toHaveAttribute('aria-current', 'step');
  });
  it('explains a failed pool as a refund, in both languages', () => {
    renderIntl(<PoolTimeline state="Expired" iCollected={false} />);
    expect(screen.getByRole('status')).toHaveTextContent('Not enough people joined');
    renderIntl(<PoolTimeline state="Expired" iCollected={false} />, 'pcm');
    expect(screen.getAllByRole('status')[1]).toHaveTextContent('People no reach');
  });
});

describe('Countdown', () => {
  it('ticks down and then says closed', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-05T10:00:00Z'));
    renderIntl(<Countdown deadline="2026-10-05T10:01:05Z" />);
    act(() => void vi.advanceTimersByTime(0));
    expect(screen.getByText(/Closes in 0h 1m 5s/)).toBeInTheDocument(); // the visual timer, with seconds
    act(() => void vi.advanceTimersByTime(66_000));
    expect(screen.getByText('Closed for joining')).toBeInTheDocument();
  });
});

describe('ShareButton', () => {
  const renderShare = () =>
    renderIntl(
      <ToastProvider>
        <ShareButton slug="abc123" product="Mama Gold Rice" price="₦75,000" />
      </ToastProvider>,
    );

  // jsdom has no matchMedia; the toast reads prefers-reduced-motion with it.
  beforeEach(() => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, 'share');
    Reflect.deleteProperty(navigator, 'clipboard');
    Reflect.deleteProperty(document, 'execCommand');
  });

  it('confirms when the clipboard copy succeeds', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderShare();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    });
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('/p/abc123'));
    expect(await screen.findByText('Link copied to clipboard')).toBeInTheDocument();
    expect(screen.queryByLabelText('Copy this link:')).toBeNull();
  });

  it('falls back to selection copy when clipboard permission is denied', async () => {
    const writeText = vi.fn().mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const exec = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { value: exec, configurable: true });
    renderShare();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    });
    expect(exec).toHaveBeenCalledWith('copy');
    expect(await screen.findByText('Link copied to clipboard')).toBeInTheDocument();
  });

  it('shows the failure and the link to copy by hand when nothing works', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockRejectedValue(new Error('blocked')) }, configurable: true });
    Object.defineProperty(document, 'execCommand', { value: vi.fn(() => false), configurable: true });
    renderShare();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    });
    expect(await screen.findByText("Couldn't copy the link. Copy it from the box below.")).toBeInTheDocument();
    expect((screen.getByLabelText('Copy this link:') as HTMLInputElement).value).toContain('/p/abc123');
    expect(screen.queryByText('Link copied to clipboard')).toBeNull();
  });

  it('copies instead of failing when the share sheet is not allowed', async () => {
    Object.defineProperty(navigator, 'share', { value: vi.fn().mockRejectedValue(new DOMException('no', 'NotAllowedError')), configurable: true });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderShare();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    });
    expect(writeText).toHaveBeenCalled();
  });

  it('does nothing more when the person cancels the share sheet', async () => {
    Object.defineProperty(navigator, 'share', { value: vi.fn().mockRejectedValue(new DOMException('cancel', 'AbortError')), configurable: true });
    const writeText = vi.fn();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderShare();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    });
    expect(writeText).not.toHaveBeenCalled();
  });

  it('opens WhatsApp with a ready-written message containing the link', () => {
    renderIntl(
      <ToastProvider>
        <ShareButton slug="abc123" product="Mama Gold Rice" price="₦75,000" />
      </ToastProvider>,
    );
    const href = screen.getByRole('link', { name: 'Share on WhatsApp' }).getAttribute('href')!;
    expect(href.startsWith('https://wa.me/?text=')).toBe(true);
    const text = decodeURIComponent(href.split('text=')[1]!);
    expect(text).toContain('Mama Gold Rice');
    expect(text).toContain('₦75,000');
    expect(text).toContain('/p/abc123');
  });
});

describe('ErrorExplainer', () => {
  it('maps a contract error to plain language without leaking the code', () => {
    renderIntl(<ErrorExplainer error={new ApiError(422, 'CONTRACT_ERROR', 'x', 310)} />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('This pool has closed for joining.');
    expect(alert).not.toHaveTextContent('310');
  });
  it('speaks Pidgin when asked', () => {
    renderIntl(<ErrorExplainer error={new ApiError(422, 'CONTRACT_ERROR', 'x', 301)} />, 'pcm');
    expect(screen.getByRole('alert')).toHaveTextContent('Dem don pause new activity');
  });
  it('classifies other failures', () => {
    expect(explain(new UserDeclined()).what).toBe('errors.declined.what');
    expect(explain(new ApiError(401, 'OTP_WRONG', 'x')).what).toBe('errors.OTP_WRONG.what');
    expect(explain(new TypeError('fetch failed')).what).toBe('errors.network.what');
    expect(explain(new ApiError(500, 'INTERNAL', 'stack trace here')).what).toBe('errors.generic.what');
  });
  it('offers a retry button that works', () => {
    const retry = vi.fn();
    renderIntl(<ErrorExplainer error={new Error('x')} onRetry={retry} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalled();
  });
});

describe('useConfirm', () => {
  function Harness({ onResult }: { onResult: (v: boolean) => void }) {
    const { ask, dialog } = useConfirm();
    return (
      <>
        <button onClick={async () => onResult(await ask())}>pay</button>
        {dialog}
      </>
    );
  }
  it('resolves true on Confirm and false on Cancel, with an accessible dialog', async () => {
    const results: boolean[] = [];
    renderIntl(<Harness onResult={(v) => results.push(v)} />);
    fireEvent.click(screen.getByText('pay'));
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Approve this payment');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await screen.findByText('pay');
    fireEvent.click(screen.getByText('pay'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(results).toEqual([true, false]));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('AmountInput', () => {
  it('accepts digits and formats with grouping', () => {
    const onChange = vi.fn();
    renderIntl(<AmountInput value={null} onChange={onChange} min={0n} max={1000000n} label="Amount" id="amount" />);
    const input = screen.getByLabelText('Amount') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '1500000' } });
    expect(onChange).toHaveBeenCalledWith(1500000n);
    expect(input.value).toBe('1,500,000');
  });

  it('handles pasting text with commas and naira sign', () => {
    const onChange = vi.fn();
    renderIntl(<AmountInput value={null} onChange={onChange} min={0n} max={10000000n} label="Amount" id="amount" />);
    const input = screen.getByLabelText('Amount');
    fireEvent.paste(input, { clipboardData: { getData: () => '₦2,500,000' } });
    expect(onChange).toHaveBeenCalledWith(2500000n);
  });

  it('shows validation errors for min and max', () => {
    const onChange = vi.fn();
    const low = renderIntl(<AmountInput value={50n} onChange={onChange} min={100n} max={1000n} label="Amount" id="amount" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Minimum is ₦100');
    low.unmount();
    renderIntl(<AmountInput value={2000n} onChange={onChange} min={100n} max={1000n} label="Amount" id="amount2" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Maximum is ₦1,000');
  });

  it('returns null for empty input', () => {
    const onChange = vi.fn();
    renderIntl(<AmountInput value={1000n} onChange={onChange} min={0n} max={10000n} label="Amount" id="amount" />);
    const input = screen.getByLabelText('Amount');
    fireEvent.change(input, { target: { value: '' } });
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it('handles backspace and zero correctly', () => {
    const onChange = vi.fn();
    renderIntl(<AmountInput value={100n} onChange={onChange} min={0n} max={10000n} label="Amount" id="amount" />);
    const input = screen.getByLabelText('Amount');
    fireEvent.change(input, { target: { value: '0' } });
    expect(onChange).toHaveBeenCalledWith(0n);
  });
});

describe('UnitsStepper', () => {
  it('increments and decrements with button clicks', () => {
    const onChange = vi.fn();
    renderIntl(<UnitsStepper value={5} onChange={onChange} min={1} max={10} label="Units" id="units" />);
    fireEvent.click(screen.getByLabelText('Increase units'));
    expect(onChange).toHaveBeenCalledWith(6);
    fireEvent.click(screen.getByLabelText('Decrease units'));
    expect(onChange).toHaveBeenCalledWith(4);
  });

  it('enforces min and max limits', () => {
    const onChange = vi.fn();
    const low = renderIntl(<UnitsStepper value={1} onChange={onChange} min={1} max={5} label="Units" id="units" />);
    expect(screen.getByLabelText('Decrease units')).toBeDisabled();
    low.unmount();
    renderIntl(<UnitsStepper value={5} onChange={onChange} min={1} max={5} label="Units" id="units2" />);
    expect(screen.getByLabelText('Increase units')).toBeDisabled();
  });

  it('supports long press with acceleration', () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    renderIntl(<UnitsStepper value={1} onChange={onChange} min={1} max={100} label="Units" id="units" />);
    const btn = screen.getByLabelText('Increase units');
    fireEvent.pointerDown(btn, { button: 0 });
    expect(onChange).toHaveBeenCalledTimes(1); // Initial click
    act(() => void vi.advanceTimersByTime(200)); // Repeats start
    expect(onChange.mock.calls.length).toBeGreaterThan(1);
    fireEvent.pointerUp(btn);
    vi.useRealTimers();
  });

  it('allows direct keyboard input', () => {
    const onChange = vi.fn();
    renderIntl(<UnitsStepper value={5} onChange={onChange} min={1} max={20} label="Units" id="units" />);
    const input = screen.getByDisplayValue('5');
    fireEvent.change(input, { target: { value: '15' } });
    expect(onChange).toHaveBeenCalledWith(15);
  });

  it('shows limit information', () => {
    renderIntl(<UnitsStepper value={10} onChange={vi.fn()} min={1} max={10} label="Units" id="units" />);
    expect(screen.getByText(/Limits: 1 – 10 units/)).toBeInTheDocument();
    expect(screen.getByText('Maximum reached')).toBeInTheDocument();
  });
});
