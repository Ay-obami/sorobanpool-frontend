import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderIntl } from '@/tests/render';
import type { CategoryRow, RiskOverview } from '@/lib/types';

let handler: (path: string, opts?: { method?: string; body?: unknown }) => Promise<unknown>;
const signOut = vi.hoisted(() => vi.fn());

vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  api: vi.fn((p: string, o?: { method?: string; body?: unknown }) => handler(p, o)),
}));
vi.mock('@/lib/store', () => ({ useSession: { getState: () => ({ signOut }) } }));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }), usePathname: () => '/admin' }));

import AdminAudit from '@/app/admin/audit/page';
import AdminParams from '@/app/admin/params/page';
import AdminCategories from '@/app/admin/categories/page';
import Risk from '@/app/admin/page';
import { SessionGuard } from '@/components/SessionGuard';

const wrap = (ui: React.ReactElement) =>
  renderIntl(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

describe('admin parameter proposals', () => {
  const params = [{ key: 'fee', label: 'Platform fee', value: 200, min: 0, max: 500, unit: 'bps' }];

  it('blocks a value above its hard cap', async () => {
    handler = async () => ({ params });
    wrap(<AdminParams />);
    fireEvent.change(await screen.findByLabelText('Platform fee'), { target: { value: '900' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Above the maximum of 500 bps.');
    expect(screen.getByRole('button', { name: 'Prepare change' })).toBeDisabled();
  });

  it('shows the diff and exports the XDR for signers', async () => {
    handler = async (p) => (p === '/admin/params' ? { params } : { txXdr: 'AAAAxdr' });
    wrap(<AdminParams />);
    fireEvent.change(await screen.findByLabelText('Platform fee'), { target: { value: '300' } });
    expect(screen.getByText('200 → 300 bps')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Prepare change' }));
    expect(await screen.findByRole('textbox', { name: 'Transaction XDR' })).toHaveValue('AAAAxdr');
    expect(screen.getByRole('button', { name: 'Download .xdr' })).toBeInTheDocument();
  });
});

describe('admin category allow-list', () => {
  const rows: CategoryRow[] = [
    { id: 'c1', name: 'Rice', perishable: false, enabled: true, onChain: false },
    { id: 'c2', name: 'Tomatoes', perishable: true, enabled: false, onChain: null },
  ];

  it('shows status, the perishable flag and a mismatch with the chain', async () => {
    handler = async () => rows;
    wrap(<AdminCategories />);
    expect(await screen.findByText('Tomatoes')).toBeInTheDocument();
    expect(screen.getByText(/Perishable/)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Differs from the on-chain list.');
  });

  it('asks for confirmation, then prepares the change and shows its XDR', async () => {
    const calls: { path: string; body?: unknown }[] = [];
    handler = async (p, o) => {
      calls.push({ path: p, body: o?.body });
      return p === '/admin/categories' ? rows : { txXdr: 'BBBBxdr' };
    };
    wrap(<AdminCategories />);
    fireEvent.click(await screen.findByRole('button', { name: 'Enable' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Change Tomatoes?');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByRole('textbox', { name: 'Transaction XDR' })).toHaveValue('BBBBxdr');
    expect(calls).toContainEqual({ path: '/admin/categories/c2/toggle/prepare', body: { enabled: true } });
  });
});

describe('admin risk time window', () => {
  const overview: RiskOverview = {
    gmv: '1000000000', escrowHeld: '250000000', poolsByState: {}, failureRate7d: 0.12, dispute7d: { disputes: 1, deliveredPools: 20, rate: 0.05 },
    bySupplier: [], pairs: [], flags: [], generatedAt: '2026-10-10T12:00:00Z',
  };

  it('reloads the overview for the chosen window', async () => {
    const paths: string[] = [];
    handler = async (p) => {
      paths.push(p);
      return overview;
    };
    wrap(<Risk />);
    await screen.findByText('100 USD');
    fireEvent.click(screen.getByRole('button', { name: 'Last 30 days' }));
    await waitFor(() => expect(paths).toContain('/admin/risk/overview?window=30'));
    expect(screen.getByRole('button', { name: 'Last 30 days' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('staff session idle timeout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    signOut.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it('warns in the last minute, and "Stay signed in" resets the clock', () => {
    renderIntl(<SessionGuard />);
    act(() => vi.advanceTimersByTime(14 * 60_000));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('60 seconds');
    fireEvent.click(screen.getByRole('button', { name: 'Stay signed in' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    act(() => vi.advanceTimersByTime(10 * 60_000));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(signOut).not.toHaveBeenCalled();
  });

  it('signs out when the warning runs out', () => {
    renderIntl(<SessionGuard />);
    act(() => vi.advanceTimersByTime(15 * 60_000 + 1000));
    expect(signOut).toHaveBeenCalledTimes(1);
  });
});

describe('admin parameter change history (#270)', () => {
  const params = [{ key: 'fee', label: 'Platform fee', value: 200, min: 0, max: 500, unit: 'bps' }];

  it('renders a timeline with diffs and links to proposals', async () => {
    handler = async (p) => {
      if (p === '/admin/params') return { params };
      if (p === '/admin/params/history') {
        return [
          {
            id: 'h-old',
            proposalId: 'prop-10',
            status: 'EXECUTED',
            actor: 'GADMINOLD123456',
            changedAt: '2026-10-01T10:00:00Z',
            changes: [{ key: 'fee', from: 100, to: 150 }],
          },
          {
            id: 'h-new',
            proposalId: 'prop-11',
            proposalUrl: 'https://governance.example/proposals/11',
            status: 'PROPOSED',
            actor: 'GADMINNEW123456',
            changedAt: '2026-10-12T10:00:00Z',
            changes: [{ key: 'fee', from: 150, to: 200 }],
          },
        ];
      }
      return { txXdr: 'AAAAxdr' };
    };
    wrap(<AdminParams />);
    const items = await screen.findAllByTestId('param-history-entry');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('150 → 200 bps');
    expect(items[0]).toHaveTextContent('+50 bps');
    expect(items[1]).toHaveTextContent('100 → 150 bps');
    expect(screen.getByRole('link', { name: 'Proposal #prop-11' })).toHaveAttribute('href', 'https://governance.example/proposals/11');
    expect(screen.getByRole('link', { name: 'Proposal #prop-10' })).toHaveAttribute('href', '/admin/params/proposals/prop-10');
  });
});

describe('admin audit log export (#269)', () => {
  afterEach(() => {
    sessionStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const auditRows = [
    { id: 'a1', actorId: 'GADMIN111111', action: 'PARAM_UPDATE', target: 'fee', at: '2026-11-10T10:00:00Z', data: { fee: 200, secretKey: 'shh' } },
    { id: 'a2', actorId: 'GMOD222222', action: 'KYB_APPROVE', target: 'sup-1', at: '2026-11-11T10:00:00Z', data: { status: 'APPROVED' } },
  ];

  it('exports only filtered rows as CSV, audits the export, and enforces rate limits', async () => {
    const calls: { path: string; method?: string; body?: unknown }[] = [];
    handler = async (p, o) => {
      calls.push({ path: p, method: o?.method, body: o?.body });
      if (p.startsWith('/admin/audit?')) return auditRows;
      if (p === '/admin/audit/export') return { ok: true };
      return {};
    };

    const createObjectURL = vi.fn(() => 'blob:mock-csv');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    wrap(<AdminAudit />);
    await screen.findAllByText('PARAM_UPDATE');

    fireEvent.change(screen.getByLabelText('Action'), { target: { value: 'PARAM_UPDATE' } });
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));

    await waitFor(() => expect(screen.getByTestId('audit-export-status')).toHaveTextContent('Exported 1 audit entries.'));
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(calls).toContainEqual(
      expect.objectContaining({
        path: '/admin/audit/export',
        method: 'POST',
        body: expect.objectContaining({ filters: { actor: undefined, action: 'PARAM_UPDATE', from: undefined }, rowCount: 1 }),
      }),
    );

    for (let i = 0; i < 4; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
      await waitFor(() => expect(clickSpy).toHaveBeenCalledTimes(i + 2));
    }
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    expect(await screen.findByTestId('audit-rate-limit')).toHaveTextContent(/Export rate limit reached/);
    expect(clickSpy).toHaveBeenCalledTimes(5);
  });
});
