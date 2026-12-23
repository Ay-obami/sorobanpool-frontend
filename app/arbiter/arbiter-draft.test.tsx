import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import { arbiterDraftKey } from '@/lib/disputes';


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
    mockApi.mockImplementation(async (path) => {
      if (path.endsWith('/resolve/prepare')) return { txXdr: 'XDR' };
      if (path === '/arbiter/queue') return [];
      return workspacePayload;
    });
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
