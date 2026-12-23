import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderIntl } from '@/tests/render';
import type { PoolCard, WalletActivity } from '@/lib/types';
import History, { groupActivitiesByDate, getActivityDetails } from '@/app/history/page';

let pools: PoolCard[] = [];
let mockReady = true;

vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  api: vi.fn(async () => pools),
}));

vi.mock('@/lib/auth', () => ({
  useRequireAuth: () => ({ ready: mockReady }),
}));

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const card = (
  id: string,
  state: PoolCard['state'],
  title: string,
  fillDeadline: string,
): PoolCard => ({
  id,
  state,
  title,
  fillDeadline,
  organizer: 'G',
  supplier: 'G',
  shareSlug: id,
  unitLabel: 'bag',
  currentUnitPriceNaira: null,
  moq: 10,
  totalUnits: 10,
  progressPct: 100,
  hub: 'Wuse',
});

const wrap = (ui = <History />) =>
  renderIntl(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {ui}
    </QueryClientProvider>,
  );

describe('history page (existing tests)', () => {
  it('lists only finished group buys, newest first, with the outcome in plain words', async () => {
    pools = [
      card('1', 'Settled', 'Rice', '2026-10-01T10:00:00Z'),
      card('2', 'Open', 'Beans', '2026-11-20T10:00:00Z'),
      card('3', 'Expired', 'Garri', '2026-10-20T10:00:00Z'),
      card('4', 'Failed', 'Oil', '2026-09-01T10:00:00Z'),
    ];
    wrap();
    const links = await screen.findAllByRole('link');
    expect(links.map((l) => l.getAttribute('href')).filter((h) => h?.startsWith('/pools/'))).toEqual(['/pools/3', '/pools/1', '/pools/4']);
    expect(screen.getByText(/Did not fill: money returned/)).toBeInTheDocument();
    expect(screen.getByText(/Supplier did not deliver: money returned/)).toBeInTheDocument();
    expect(screen.queryByText('Beans')).toBeNull();
  });

  it('says so when nothing has finished', async () => {
    pools = [card('2', 'Open', 'Beans', '2026-11-20T10:00:00Z')];
    wrap();
    expect(await screen.findByText('No finished group buys yet.')).toBeInTheDocument();
  });
});

describe('wallet activity history (#111)', () => {
  const mockActivities: WalletActivity[] = [
    {
      id: 'act-1',
      kind: 'pool_payment',
      timestamp: '2026-11-20T23:55:00Z',
      amountUsdc: '150000000', // 15 USDC
      poolId: 'pool-rice',
      poolTitle: 'Rice Group Buy',
    },
    {
      id: 'act-2',
      kind: 'refund',
      timestamp: '2026-11-21T00:05:00Z', // 10 minutes later, crossing midnight
      amountUsdc: '150000000',
      poolId: 'pool-beans',
      poolTitle: 'Beans Group Buy',
    },
    {
      id: 'act-3',
      kind: 'deposit',
      timestamp: '2026-11-15T12:00:00Z',
      amountUsdc: '500000000', // 50 USDC
    },
  ];

  it('groups activities by calendar date across midnight boundary (newest first)', () => {
    const groups = groupActivitiesByDate(mockActivities);
    expect(groups.length).toBeGreaterThanOrEqual(2);
    // Newest date first
    expect(groups[0]!.items[0]!.id).toBe('act-2');
  });

  it('formats amounts and titles for each activity kind with clear signs and wording', () => {
    const pay = getActivityDetails(mockActivities[0]!);
    expect(pay.title).toBe('Paid into pool');
    expect(pay.sign).toBe('-');
    expect(pay.formattedAmount).toBe('-15 USDC');
    expect(pay.isPositive).toBe(false);

    const ref = getActivityDetails(mockActivities[1]!);
    expect(ref.title).toBe('Refund received');
    expect(ref.sign).toBe('+');
    expect(ref.formattedAmount).toBe('+15 USDC');
    expect(ref.isPositive).toBe(true);

    const dep = getActivityDetails(mockActivities[2]!);
    expect(dep.title).toBe('Deposit completed');
    expect(dep.sign).toBe('+');
    expect(dep.formattedAmount).toBe('+50 USDC');
    expect(dep.isPositive).toBe(true);
  });

  it('handles unknown activity kind with safe fallback display', () => {
    const unknownAct = {
      id: 'act-unk',
      kind: 'unknown' as const,
      timestamp: '2026-11-10T10:00:00Z',
      amountUsdc: '50000000',
    };
    const details = getActivityDetails(unknownAct);
    expect(details.title).toBe('Wallet activity');
    expect(details.formattedAmount).toBe('5 USDC');
  });

  it('renders wallet activity panel with pool links and rows without pools without links', async () => {
    wrap(<History initialTab="activity" initialActivities={mockActivities} />);

    expect(await screen.findByText('Paid into pool')).toBeInTheDocument();
    expect(screen.getByText('Refund received')).toBeInTheDocument();
    expect(screen.getByText('Deposit completed')).toBeInTheDocument();

    const links = screen.getAllByRole('link');
    const hrefs = links.map((l) => l.getAttribute('href'));
    expect(hrefs).toContain('/pools/pool-rice');
    expect(hrefs).toContain('/pools/pool-beans');

    // Deposit has no poolId, so it is rendered without a link
    expect(hrefs).not.toContain('/pools/undefined');
  });

  it('shows empty activity state when no transactions exist', async () => {
    wrap(<History initialTab="activity" initialActivities={[]} />);
    expect(await screen.findByText('No wallet activity yet.')).toBeInTheDocument();
  });

  it('shows loading state when auth or query is not ready', () => {
    mockReady = false;
    wrap(<History initialTab="activity" />);
    expect(screen.getByLabelText('Loading history')).toBeInTheDocument();
    mockReady = true;
  });

  it('switches between group buys and wallet activity tabs', async () => {
    pools = [card('1', 'Settled', 'Rice', '2026-10-01T10:00:00Z')];
    wrap(<History initialTab="pools" initialActivities={mockActivities} />);

    // Starts on group buys
    expect(await screen.findByText('Rice')).toBeInTheDocument();

    // Click wallet activity tab
    const activityTab = screen.getByRole('tab', { name: /wallet activity/i });
    fireEvent.click(activityTab);

    // Shows activity
    expect(screen.getByText('Deposit completed')).toBeInTheDocument();
  });
});

const { mockReplace } = vi.hoisted(() => ({ mockReplace: vi.fn() }));
let mockSearchParams = new URLSearchParams();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: mockReplace, prefetch: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/history',
  useSearchParams: () => mockSearchParams,
}));

describe('history status filters (#256) and CSV export (#257)', () => {
  it('filters pools by active, completed, and failed chips, syncs state to the URL, and shows empty states per filter', async () => {
    mockReplace.mockClear();
    mockSearchParams = new URLSearchParams();
    pools = [
      card('1', 'Settled', 'Rice', '2026-10-01T10:00:00Z'),
      card('2', 'Open', 'Beans', '2026-11-20T10:00:00Z'),
      card('3', 'Expired', 'Garri', '2026-10-20T10:00:00Z'),
      card('4', 'Failed', 'Oil', '2026-09-01T10:00:00Z'),
    ];
    wrap();

    // Active chip
    const activeChip = await screen.findByRole('button', { name: 'Active' });
    fireEvent.click(activeChip);
    expect(activeChip).toHaveAttribute('aria-pressed', 'true');
    expect(mockReplace).toHaveBeenCalledWith('/history?status=active', { scroll: false });
    expect(screen.getByText('Beans')).toBeInTheDocument();
    expect(screen.queryByText('Rice')).toBeNull();

    // Completed chip
    const completedChip = screen.getByRole('button', { name: 'Completed' });
    fireEvent.click(completedChip);
    expect(mockReplace).toHaveBeenCalledWith('/history?status=completed', { scroll: false });
    expect(screen.getByText('Rice')).toBeInTheDocument();
    expect(screen.queryByText('Garri')).toBeNull();

    // Failed chip
    const failedChip = screen.getByRole('button', { name: 'Failed' });
    fireEvent.click(failedChip);
    expect(mockReplace).toHaveBeenCalledWith('/history?status=failed', { scroll: false });
    expect(screen.getByText('Garri')).toBeInTheDocument();
    expect(screen.getByText('Oil')).toBeInTheDocument();
    expect(screen.queryByText('Rice')).toBeNull();

    // Back to All finished clears URL param
    const allChip = screen.getByRole('button', { name: 'All finished' });
    fireEvent.click(allChip);
    expect(mockReplace).toHaveBeenCalledWith('/history', { scroll: false });

    // Empty states per filter (fresh tree so the earlier render doesn't interfere)
    cleanup();
    pools = [card('1', 'Settled', 'Rice', '2026-10-01T10:00:00Z')];
    wrap();
    fireEvent.click(await screen.findByRole('button', { name: 'Active' }));
    expect(screen.getByText('No active group buys right now.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Failed' }));
    expect(screen.getByText('No failed or cancelled group buys.')).toBeInTheDocument();

    cleanup();
    pools = [card('2', 'Open', 'Beans', '2026-11-20T10:00:00Z')];
    wrap();
    fireEvent.click(await screen.findByRole('button', { name: 'Completed' }));
    expect(screen.getByText('No completed group buys yet.')).toBeInTheDocument();
  });

  it('initializes filter from URL searchParams', async () => {
    mockSearchParams = new URLSearchParams('status=active');
    pools = [
      card('1', 'Settled', 'Rice', '2026-10-01T10:00:00Z'),
      card('2', 'Open', 'Beans', '2026-11-20T10:00:00Z'),
    ];
    wrap();
    expect(await screen.findByText('Beans')).toBeInTheDocument();
    expect(screen.queryByText('Rice')).toBeNull();
    mockSearchParams = new URLSearchParams();
  });

  it('exports localized CSV without sensitive organizer, supplier, or shareSlug data', async () => {
    mockSearchParams = new URLSearchParams();
    pools = [
      {
        ...card('1', 'Settled', 'Rice', '2026-10-01T10:00:00Z'),
        organizer: 'GSECRETORGANIZERADDR999',
        supplier: 'GSECRETSUPPLIERADDR999',
        shareSlug: 'secret-slug-xyz',
      },
    ];

    const blobs: Blob[] = [];
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob);
      return 'blob:history-csv';
    });
    URL.revokeObjectURL = vi.fn();
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    wrap();
    const exportBtn = await screen.findByRole('button', { name: 'Export CSV' });
    expect(exportBtn).toBeEnabled();
    fireEvent.click(exportBtn);

    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    const csvText = typeof blobs[0]!.text === 'function'
      ? await blobs[0]!.text()
      : await new Response(blobs[0]!).text();
    expect(csvText.split('\n')[0]).toBe('Product,Status,Units,Unit price,Pickup hub,Date');
    expect(csvText).toContain('Rice,Done,10 bag');
    expect(csvText).not.toContain('GSECRETORGANIZERADDR999');
    expect(csvText).not.toContain('GSECRETSUPPLIERADDR999');
    expect(csvText).not.toContain('secret-slug-xyz');

    clickSpy.mockRestore();
    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
  });
});
