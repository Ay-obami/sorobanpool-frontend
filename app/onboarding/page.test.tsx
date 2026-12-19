/**
 * Step navigation tests for the onboarding progress indicator (issue #317).
 */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderIntl } from '@/tests/render';

vi.mock('@/lib/api', () => ({ api: vi.fn().mockResolvedValue({ phone: '+2348031234567' }), ApiError: class extends Error {} }));
vi.mock('@/lib/store', () => ({ useSession: (sel: (s: { signedIn: () => boolean; reload: () => void }) => unknown) => sel({ signedIn: vi.fn().mockResolvedValue(false), reload: vi.fn() }) }));
vi.mock('@/lib/wallet', () => ({ loadWallet: vi.fn().mockResolvedValue(null), createWallet: vi.fn(), signChallenge: vi.fn(), backupSecret: vi.fn().mockResolvedValue('SECRET'), adoptPasskeyWallet: vi.fn(), signClassicTx: vi.fn() }));
vi.mock('@/lib/passkey', () => ({ usePasskeySupport: vi.fn().mockReturnValue(false), createPasskeyWallet: vi.fn(), signInWithPasskey: vi.fn(), passkeyCancelled: vi.fn().mockReturnValue(false) }));
vi.mock('next/navigation', () => ({ useRouter: vi.fn(() => ({ replace: vi.fn(), refresh: vi.fn() })), useSearchParams: vi.fn(() => ({ get: vi.fn().mockReturnValue(null) })) }));
vi.mock('next-intl', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next-intl')>();
  return actual;
});

import OnboardingPage from './page';

function render() {
  return renderIntl(<OnboardingPage />);
}

describe('onboarding step indicator', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows "Step 1 of 4" on the phone screen', () => {
    render();
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.getByText(/step 1 of 4/i)).toBeInTheDocument();
  });

  it('progress bar aria-valuenow starts at 1', () => {
    render();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
  });

  it('no back button on the first step', () => {
    render();
    expect(screen.queryByRole('button', { name: /back/i })).not.toBeInTheDocument();
  });
});

describe('onboarding back navigation', () => {
  beforeEach(() => vi.clearAllMocks());

  it('code step shows a Back button that returns to phone', async () => {
    const { api } = await import('@/lib/api');
    (api as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ phone: '+2348031234567' });

    render();
    // Fill the phone and submit to reach the code step.
    fireEvent.change(screen.getByLabelText(/phone/i), { target: { value: '08031234567' } });
    fireEvent.submit(screen.getByRole('button', { name: /send code/i }).closest('form')!);

    await waitFor(() => expect(screen.getByLabelText(/6-digit code/i)).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /back/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /back/i }));
    expect(screen.getByLabelText(/phone/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /back/i })).not.toBeInTheDocument();
  });

  it('back button is keyboard-reachable (focusable)', async () => {
    const { api } = await import('@/lib/api');
    (api as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ phone: '+2348031234567' });

    render();
    fireEvent.change(screen.getByLabelText(/phone/i), { target: { value: '08031234567' } });
    fireEvent.submit(screen.getByRole('button', { name: /send code/i }).closest('form')!);

    await waitFor(() => expect(screen.getByLabelText(/6-digit code/i)).toBeInTheDocument());
    const back = screen.getByRole('button', { name: /back/i });
    back.focus();
    expect(document.activeElement).toBe(back);
  });
});
