import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderIntl } from '@/tests/render';
import { useSession } from '@/lib/store';
import Settings from './page';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), refresh }), usePathname: () => '/settings' }));
vi.mock('@/lib/auth', () => ({ useRequireAuth: () => ({ ready: true }) }));
vi.mock('@/lib/passkey', () => ({
  listPasskeys: vi.fn(async () => []),
  passkeyCancelled: () => false,
  removePasskey: vi.fn(),
  registerPasskey: vi.fn(),
  usePasskeySupport: () => false,
}));
vi.mock('@/lib/wallet', () => ({ backupSecret: vi.fn(), confirmWithDevice: vi.fn(), loadWallet: vi.fn(async () => null), clearWallet: vi.fn() }));
const api = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({}));
vi.mock('@/lib/api', () => ({ api: (...args: unknown[]) => api(...args), session: { access: null, hasRefresh: false, set: vi.fn(), clear: vi.fn() } }));

const clearCookie = () => (document.cookie = 'locale=; path=/; max-age=0');
const renderSettings = () =>
  renderIntl(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Settings />
    </QueryClientProvider>,
  );

describe('Settings language choice (#51)', () => {
  beforeEach(() => {
    clearCookie();
    api.mockClear();
    refresh.mockClear();
  });

  it('saves the choice to the profile with PATCH /me when signed in, and sets the cookie', async () => {
    useSession.setState({ status: 'authed', me: { id: '1', phone: '+234', displayName: null, language: 'en', walletAddress: null, roles: [] } });
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Pidgin' }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(api).toHaveBeenCalledWith('/me', { method: 'PATCH', body: { language: 'pcm' }, actionType: 'save-language' });
    expect(document.cookie).toContain('locale=pcm');
  });

  it('only sets the cookie when signed out', async () => {
    useSession.setState({ status: 'anon', me: null });
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(api).not.toHaveBeenCalledWith('/me', expect.anything());
    expect(document.cookie).toContain('locale=en');
  });

  it('marks the current language as pressed', () => {
    renderSettings();
    expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Pidgin' })).toHaveAttribute('aria-pressed', 'false');
  });
});

describe('Settings sensitive value masking (#284)', () => {
  const fullPhone = '+2348031234567';
  const fullAccount = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4';

  beforeEach(() => {
    useSession.setState({
      status: 'authed',
      me: {
        id: '1',
        phone: fullPhone,
        displayName: 'Iya Bisi',
        language: 'en',
        walletAddress: fullAccount,
        roles: [],
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    useSession.setState({ status: 'anon', me: null });
  });

  it('masks phone and account details by default', () => {
    renderSettings();
    expect(screen.getByTestId('settings-phone-value')).toHaveTextContent('+234••••••4567');
    expect(screen.getByTestId('settings-account-value')).toHaveTextContent('••••••••BSC4');
    expect(screen.queryByText(fullPhone)).not.toBeInTheDocument();
    expect(screen.queryByText(fullAccount)).not.toBeInTheDocument();
  });

  it('reveals on tap with accessible attributes and auto-masks after timeout', () => {
    vi.useFakeTimers();
    renderSettings();

    const phoneBtn = screen.getByRole('button', { name: 'Show Phone number' });
    expect(phoneBtn).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(phoneBtn);
    expect(screen.getByTestId('settings-phone-value')).toHaveTextContent(fullPhone);
    const hidePhoneBtn = screen.getByRole('button', { name: 'Hide Phone number' });
    expect(hidePhoneBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Phone number shown temporarily')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(10_000);
    });

    expect(screen.getByTestId('settings-phone-value')).toHaveTextContent('+234••••••4567');
    expect(screen.getByRole('button', { name: 'Show Phone number' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('Phone number hidden')).toBeInTheDocument();
  });

  it('allows hiding revealed account details manually', () => {
    renderSettings();
    const accountBtn = screen.getByRole('button', { name: 'Show Account ID' });
    fireEvent.click(accountBtn);
    expect(screen.getByTestId('settings-account-value')).toHaveTextContent(fullAccount);

    fireEvent.click(screen.getByRole('button', { name: 'Hide Account ID' }));
    expect(screen.getByTestId('settings-account-value')).toHaveTextContent('••••••••BSC4');
  });
});
