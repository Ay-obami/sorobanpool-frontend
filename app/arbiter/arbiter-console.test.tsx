import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CaseContext } from '@/components/dispute/CaseContext';
import en from '@/messages/en.json';
import { arbiterDraftKey } from '@/lib/disputes';

const wrap = (ui: React.ReactNode) => render(<NextIntlClientProvider locale="en" messages={en}>{ui}</NextIntlClientProvider>);

describe('CaseContext', () => {
  it('shows terms, the case timeline oldest first, and each side’s statement', () => {
    wrap(
      <CaseContext
        reasonCode="Short"
        terms={{ title: 'Rice 50kg', supplier: 'Ade Foods', totalUnits: 40, finalUnitPrice: '0.8' }}
        events={[
          { id: '2', at: '2026-11-10T10:00:00Z', label: 'Dispute opened' },
          { id: '1', at: '2026-11-09T10:00:00Z', label: 'Delivered' },
        ]}
        statements={[{ id: 's1', party: 'opener', at: '2026-11-10T10:05:00Z', text: 'Only 30 bags arrived.' }]}
      />,
    );
    expect(screen.getByText('Rice 50kg')).toBeInTheDocument();
    expect(screen.getByText('Short delivery')).toBeInTheDocument();
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Delivered');
    expect(items[1]).toHaveTextContent('Dispute opened');
    expect(screen.getByText('Only 30 bags arrived.')).toBeInTheDocument();
    expect(screen.getByText(/Buyer/)).toBeInTheDocument();
  });

  it('renders statement markup as text', () => {
    const { container } = wrap(<CaseContext statements={[{ id: 's', party: 'supplier', at: '2026-11-10T10:05:00Z', text: '<img src=x onerror=alert(1)>' }]} />);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText(/<img src=x/)).toBeInTheDocument();
  });

  it('says so when there is nothing to show', () => {
    wrap(<CaseContext />);
    expect(screen.getByText('No terms on record.')).toBeInTheDocument();
    expect(screen.getByText('No events yet.')).toBeInTheDocument();
    expect(screen.getByText('No statements yet.')).toBeInTheDocument();
  });
});

const mockApi = vi.fn<(path: string, opts?: unknown) => Promise<unknown>>();
const mockRunAction = vi.fn<(fn: () => Promise<unknown>, ask: unknown) => Promise<unknown>>(async (fn) => fn());

vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  api: vi.fn((path: string, opts?: unknown) => mockApi(path, opts)),
}));
vi.mock('@/lib/auth', () => ({ useRequireAuth: () => ({ ready: true }) }));
vi.mock('@/lib/tx', () => ({ runAction: (fn: () => Promise<unknown>, ask: unknown) => mockRunAction(fn, ask) }));
vi.mock('@/components/ConfirmDialog', () => ({ useConfirm: () => ({ ask: vi.fn(), dialog: null }) }));
vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'disp-99' }),
  useRouter: () => ({ replace: vi.fn() }),
}));

import ArbiterWorkspace from '@/app/arbiter/[id]/page';

describe('ArbiterWorkspace decision draft autosave', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
    mockApi.mockReset();
    mockRunAction.mockClear();
  });

  const workspacePayload = {
    dispute: {
      id: 'disp-99',
      poolId: 'pool-1',
      opener: 'GOPEN',
      state: 'OPEN',
      claimedAmount: '10',
      openedAt: '2026-11-10T10:00:00Z',
      slaDueAt: '2026-11-15T10:00:00Z',
      poolTitle: 'Rice 50kg',
    },
    pool: { id: 'pool-1', state: 'Dispatched', totalUnits: 20, finalUnitPrice: '0.5' },
    evidence: [],
  };

  const renderWorkspace = () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <NextIntlClientProvider locale="en" messages={en}>
        <QueryClientProvider client={qc}>
          <ArbiterWorkspace />
        </QueryClientProvider>
      </NextIntlClientProvider>,
    );
  };

  it('autosaves reasoning and decision locally, restores on reopen, and clears after submit', async () => {
    mockApi.mockImplementation(async (path) => (path.endsWith('/resolve/prepare') ? { txXdr: 'XDR' } : workspacePayload));
    const first = renderWorkspace();

    const textarea = await screen.findByLabelText('Your reasoning (shown in the record)');
    fireEvent.click(screen.getByLabelText(/Refund the whole group/));
    fireEvent.change(textarea, { target: { value: 'Waybill photos show goods never arrived at hub.' } });

    await waitFor(() => expect(screen.getByTestId('arbiter-draft-saved')).toBeInTheDocument());
    expect(localStorage.getItem(arbiterDraftKey('disp-99'))).toContain('Waybill photos show goods never arrived at hub.');

    first.unmount();

    renderWorkspace();
    const restoredBox = await screen.findByLabelText('Your reasoning (shown in the record)');
    expect(restoredBox).toHaveValue('Waybill photos show goods never arrived at hub.');
    expect(screen.getByLabelText(/Refund the whole group/)).toBeChecked();
    expect(screen.getByTestId('arbiter-draft-restored')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Record decision' }));
    await waitFor(() => expect(screen.getByText('Decision recorded.')).toBeInTheDocument());
    expect(localStorage.getItem(arbiterDraftKey('disp-99'))).toBeNull();
  });
});
