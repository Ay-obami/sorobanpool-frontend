import fs from 'node:fs';
import path from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderIntl } from '@/tests/render';
import { formatDate, formatUsdNumber } from '@/lib/format';
import type { PoolView } from '@/lib/types';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'pool-receipt-1' }),
  usePathname: () => '/history/pool-receipt-1/receipt',
}));
vi.mock('@/lib/auth', () => ({
  useRequireAuth: () => ({ ready: true }),
}));
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  api: vi.fn(),
}));
vi.mock('@/lib/store', () => ({
  useSession: (selector: (s: { status: string; me: { roles: string[] } | null }) => unknown) =>
    selector({ status: 'authed', me: { roles: ['TRADER'] } }),
}));
vi.mock('@/components/ServiceWorker', () => ({ ServiceWorker: () => null }));
vi.mock('@/components/InstallCard', () => ({ InstallCard: () => null }));
vi.mock('@/components/LanguagePicker', () => ({ LanguagePicker: () => null }));
vi.mock('@/components/OfflineBanner', () => ({ OfflineBanner: () => null }));
vi.mock('@/lib/receipt-share', () => ({
  shareReceipt: vi.fn().mockResolvedValue(undefined),
}));

import { api } from '@/lib/api';
import { Shell } from '@/components/Shell';
import ReceiptPage from '@/app/history/[id]/receipt/page';

const settledPool: PoolView & { txHash: string } = {
  id: 'pool-receipt-1',
  state: 'Settled',
  shareSlug: 'rice-pool',
  offerId: 'offer-1',
  organizer: 'GORG123',
  supplier: 'GSUP456',
  hub: { address: 'Wuse Market Hub 4', contact: '+2348000000000' },
  pickupWindow: {},
  fillDeadline: '2026-11-01T10:00:00Z',
  totalUnits: 20,
  receivedUnits: 20,
  moq: 10,
  maxUnits: 50,
  members: 4,
  ngnPerUsd: 1600,
  filledAt: '2026-11-01T12:00:00Z',
  progressPct: 100,
  currentUnitPriceUsdc: '150000000',
  currentUnitPriceNaira: '24000',
  tiersUsdc: [{ minUnits: 10, unitPrice: '150000000' }],
  finalUnitPriceUsdc: '150000000',
  offer: {
    id: 'offer-1',
    title: 'Parboiled Rice 50kg',
    brand: 'Mama Gold',
    description: 'Clean stone-free rice',
    unitLabel: 'bag',
    category: 'food',
    images: [],
    moq: 10,
    maxUnits: 50,
    maxPerMember: 10,
    leadTimeHours: 24,
    tiersUsdc: [{ minUnits: 10, unitPrice: '150000000' }],
    tiersNgn: [{ minUnits: 10, priceNgn: '24000' }],
    validUntil: '2026-12-01T00:00:00Z',
  },
  trustMessage: 'Escrow verified',
  myCommitment: { units: 2, paid: '300000000', pickedUp: true },
  tierDifferenceRefund: '5.00',
  txHash: 'abcdef1234567890fedcba0987654321abcdef1234567890fedcba0987654321',
};

function wrap() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderIntl(
    <QueryClientProvider client={qc}>
      <Shell>
        <ReceiptPage />
      </Shell>
    </QueryClientProvider>,
  );
}

describe('Printable receipt (#258)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api).mockResolvedValue(settledPool);
  });

  it('includes print stylesheet rules in app/globals.css hiding navigation chrome', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'app/globals.css'), 'utf8');
    const match = css.match(/@media print\s*\{[\s\S]*\}/);
    expect(match).not.toBeNull();
    const printCss = match![0];
    expect(printCss).toContain('header');
    expect(printCss).toContain('footer');
    expect(printCss).toContain('nav');
    expect(printCss).toContain('display: none !important');
    expect(printCss).toContain('.receipt-container');
    expect(printCss).toContain('.receipt-content');
  });

  it('renders pool, amounts, and hash while hiding navigation chrome in print media', async () => {
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
    const { container } = wrap();

    await screen.findByRole('heading', { name: 'Purchase Receipt' });

    const poolSection = screen.getByTestId('receipt-pool');
    expect(poolSection).toHaveTextContent('Parboiled Rice 50kg (pool-receipt-1)');

    const amountsSection = screen.getByTestId('receipt-amounts');
    expect(amountsSection).toHaveTextContent('2');
    expect(amountsSection).toHaveTextContent('15 USDC');
    expect(amountsSection).toHaveTextContent('30 USDC');

    const hashSection = screen.getByTestId('receipt-hash');
    expect(hashSection).toHaveTextContent(settledPool.txHash);

    const header = container.querySelector('header');
    const footer = container.querySelector('footer');
    const navs = container.querySelectorAll('nav');
    const actions = screen.getByTestId('receipt-actions');
    expect(header?.className).toContain('print:hidden');
    expect(footer?.className).toContain('print:hidden');
    expect(navs.length).toBeGreaterThan(0);
    for (const nav of navs) {
      expect(nav.closest('.print\\:hidden') ?? nav).toHaveClass('print:hidden');
    }
    expect(actions).toHaveClass('print:hidden');

    fireEvent.click(screen.getByRole('button', { name: 'Print Receipt' }));
    expect(printSpy).toHaveBeenCalledTimes(1);
    printSpy.mockRestore();

    // Print media snapshot: verify printable content matches expected layout without chrome
    const printableClone = container.querySelector('.receipt-container')!.cloneNode(true) as HTMLElement;
    printableClone.querySelectorAll('.print\\:hidden').forEach((el) => el.remove());
    // textContent has no separators between sibling elements, so compare with all whitespace removed.
    const printText = printableClone.textContent?.replace(/\s+/g, '');
    const expectedDate = formatDate(settledPool.filledAt!, 'en');
    const expectedRefund = formatUsdNumber(5, 'en');
    expect(printText).toBe(
      `Purchase Receipt SorobanPool Receipt ID pool-receipt-1 Pool Parboiled Rice 50kg (pool-receipt-1) Date ${expectedDate} Product Details Parboiled Rice 50kg Clean stone-free rice Units Purchased 2 Unit Price 15 USDC Total Paid 30 USDC Refunds Tier price difference ${expectedRefund} Total Refund ${expectedRefund} Supplier Details Supplier GSUP456 Pickup Location Wuse Market Hub 4 Blockchain Reference ${settledPool.txHash} Thank you for using SorobanPool`.replace(/\s+/g, ''),
    );
  });
});
