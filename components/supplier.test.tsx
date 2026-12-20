import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderIntl } from '@/tests/render';
import type { PoolCard, PoolView } from '@/lib/types';

let view: Partial<PoolView>;
let perfHandler: (range: string) => Promise<{ range: '7d' | '30d' | '90d' | 'all'; created: number; filled: number; failed: number }> = async (range) => ({ range: range as '30d', created: 0, filled: 0, failed: 0 });
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  api: vi.fn(async () => view),
  getSupplierPerformance: vi.fn((range: string) => perfHandler(range)),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }), usePathname: () => '/supplier' }));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

import { OfferPerformanceCard, PoolRow } from '@/app/supplier/page';

const card: PoolCard = { id: '7', state: 'Filled', organizer: 'GO', supplier: 'GS', shareSlug: 'abc', title: 'Honeywell Beans', unitLabel: '50kg', currentUnitPriceNaira: '1,400', moq: 50, totalUnits: 60, progressPct: 100, fillDeadline: '2026-01-01T00:00:00Z', hub: 'Gate B' };
const wrap = (ui: React.ReactElement) => renderIntl(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

describe('supplier dashboard row', () => {
  it('shows accept and decline with a payout estimate from the stroop price (regression: it parsed a decimal and crashed)', async () => {
    view = { totalUnits: 60, finalUnitPriceUsdc: '9317800', ngnPerUsd: 1500, filledAt: new Date().toISOString() }; // 0.93178 USDC per unit
    wrap(<PoolRow card={card} />);
    expect(await screen.findByRole('button', { name: 'Accept order' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Decline order' })).toBeInTheDocument();
    // 60 units x 0.93178 USD x 98.5% x 1500 NGN/USD = about ₦82,600
    expect(screen.getByText(/You will be paid about ₦82,\d{3}/)).toBeInTheDocument();
  });
  it('offers dispatch once the order is accepted and no accept/decline', async () => {
    view = { totalUnits: 60, finalUnitPriceUsdc: '9317800', ngnPerUsd: 1500 };
    wrap(<PoolRow card={{ ...card, state: 'Accepted' }} />);
    expect(await screen.findByRole('button', { name: 'Mark as dispatched' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accept order' })).toBeNull();
  });
});

describe('supplier offer performance summary', () => {
  it('shows created, filled, and failed counts and reloads when the time range changes', async () => {
    const ranges: string[] = [];
    perfHandler = async (range) => {
      ranges.push(range);
      return range === '7d'
        ? { range: '7d', created: 2, filled: 1, failed: 1 }
        : { range: '30d', created: 8, filled: 5, failed: 2 };
    };
    wrap(<OfferPerformanceCard />);
    expect(await screen.findByTestId('perf-created')).toHaveTextContent('8');
    expect(screen.getByTestId('perf-filled')).toHaveTextContent('5');
    expect(screen.getByTestId('perf-failed')).toHaveTextContent('2');

    fireEvent.click(screen.getByRole('button', { name: '7 days' }));
    await waitFor(() => expect(screen.getByTestId('perf-created')).toHaveTextContent('2'));
    expect(screen.getByRole('button', { name: '7 days' })).toHaveAttribute('aria-pressed', 'true');
    expect(ranges).toEqual(['30d', '7d']);
  });

  it('shows an empty state when the supplier has no pools in the selected range', async () => {
    perfHandler = async (range) => ({ range: range as '30d', created: 0, filled: 0, failed: 0 });
    wrap(<OfferPerformanceCard />);
    expect(await screen.findByTestId('offer-performance-empty')).toBeInTheDocument();
    expect(screen.getByText('No pools from your offers in this period yet.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create your first offer' })).toHaveAttribute('href', '/supplier/offers/new');
  });
});
