import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderIntl } from '@/tests/render';
import en from '@/messages/en.json';
import type { PoolCard } from '@/lib/types';

let mockPools: PoolCard[] = [];

vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  api: vi.fn(async (path: string) => {
    if (path === '/pools?mine=true') return mockPools;
    return { txXdr: 'AAAA' };
  }),
}));
vi.mock('@/lib/auth', () => ({ useRequireAuth: () => ({ ready: true }) }));
vi.mock('@/lib/tx', () => ({ runAction: vi.fn(async (fn: () => Promise<unknown>) => fn()) }));
vi.mock('@/lib/store', () => ({
  useSession: (selector: (s: { me: { walletAddress: string; roles: string[] } }) => unknown) =>
    selector({ me: { walletAddress: 'GORG1', roles: ['ORGANIZER'] } }),
}));
vi.mock('@/components/pool/PoolQr', () => ({ PoolQr: () => null }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));

import { api } from '@/lib/api';
import { runAction } from '@/lib/tx';
import Organize from './page';

function makePool(id: string, state: PoolCard['state'], title: string): PoolCard {
  return {
    id,
    state,
    organizer: 'GORG1',
    supplier: 'GSUP1',
    shareSlug: id,
    title,
    unitLabel: 'bag',
    currentUnitPriceNaira: '15,000',
    moq: 20,
    totalUnits: 10,
    progressPct: 50,
    fillDeadline: '2026-12-30T10:00:00Z',
    hub: 'Wuse Market',
  };
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderIntl(
    <QueryClientProvider client={qc}>
      <Organize />
    </QueryClientProvider>,
  );
}

describe('organizer pool cancellation UX (#255)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPools = [
      makePool('pool-open', 'Open', 'Mama Gold Rice'),
      makePool('pool-done', 'Settled', 'Beans Pool'),
    ];
  });

  it('shows cancel button only for cancellable pools, explains refunds & consequences, and displays result screen', async () => {
    renderPage();

    const cancelButtons = await screen.findAllByRole('button', { name: en.organize.cancelPool.button });
    expect(cancelButtons).toHaveLength(1);

    // Open cancel confirmation dialog
    fireEvent.click(cancelButtons[0]!);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAccessibleName(en.organize.cancelPool.confirmTitle);
    expect(screen.getByText(en.organize.cancelPool.consequenceRefunds)).toBeInTheDocument();
    expect(screen.getByText(en.organize.cancelPool.consequenceReputation)).toBeInTheDocument();
    expect(screen.getByText(en.organize.cancelPool.consequenceClose)).toBeInTheDocument();

    // Declining keeps the pool open without calling cancel API
    fireEvent.click(screen.getByRole('button', { name: en.organize.cancelPool.keepOpen }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(runAction).not.toHaveBeenCalled();

    // Confirming executes cancel prepare and renders the result screen
    fireEvent.click(screen.getByRole('button', { name: en.organize.cancelPool.button }));
    fireEvent.click(screen.getByRole('button', { name: en.organize.cancelPool.confirmAction }));

    await waitFor(() => expect(runAction).toHaveBeenCalled());
    expect(api).toHaveBeenCalledWith('/pools/pool-open/cancel/prepare', { body: {} });

    expect(await screen.findByRole('heading', { name: en.organize.cancelPool.resultTitle })).toBeInTheDocument();
    expect(screen.getByText(/Mama Gold Rice has been cancelled/)).toBeInTheDocument();
    expect(screen.getByText(en.organize.cancelPool.resultReputationNote)).toBeInTheDocument();

    // Returning to pools list works
    fireEvent.click(screen.getByRole('button', { name: en.organize.cancelPool.backToPools }));
    expect(await screen.findByText('Mama Gold Rice')).toBeInTheDocument();
  });
});
