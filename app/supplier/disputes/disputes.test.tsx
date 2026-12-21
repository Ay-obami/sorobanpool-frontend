import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockGetSupplierDisputes = vi.fn();
const mockSubmitDisputeResponse = vi.fn();
const mockUploadEvidence = vi.fn();

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode; [key: string]: unknown }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));
vi.mock('@/lib/api', () => ({
  getSupplierDisputes: (...args: unknown[]) => mockGetSupplierDisputes(...args),
  submitDisputeResponse: (...args: unknown[]) => mockSubmitDisputeResponse(...args),
}));
vi.mock('@/lib/auth', () => ({ useRequireAuth: vi.fn(() => ({ ready: true })) }));
vi.mock('@/lib/store', () => ({ useSession: (select: (s: unknown) => unknown) => select({ me: { walletAddress: 'SUPPLIER123' } }) }));
vi.mock('@/lib/upload', () => ({ uploadEvidence: (...args: unknown[]) => mockUploadEvidence(...args) }));

const messages = {
  supplier: {
    disputes: {
      title: 'My Disputes',
      loading: 'Loading…',
      loadError: 'Failed to load',
      empty: 'No disputes',
      openSection: 'Open',
      closedSection: 'Closed',
      respondButton: 'Respond',
      cancelButton: 'Cancel',
      submitButton: 'Submit Response',
      submitting: 'Submitting…',
      responseTitle: 'Your Response',
      resolutionLabel: 'Resolution',
      resolutionRefund: 'Offer Refund',
      resolutionReplace: 'Replace Item',
      resolutionReject: 'Reject Claim',
      messageLabel: 'Message',
      messagePlaceholder: 'Explain your position…',
      evidenceLabel: 'Evidence (optional)',
      evidenceHint: 'Upload photo or PDF',
      openedBy: 'Opened by {opener}',
      claimedAmount: 'Claimed: ₦{amount}',
      unknownItem: 'Unknown item',
      slaBreached: 'SLA breached',
      slaHours: '{hrs}h left',
      slaOnTime: 'On time · {hrs}h left',
      slaDueSoon: 'Due soon · {hrs}h left',
      slaOverdue: 'Overdue',
      slaDeadline: 'Response deadline: {deadline}',
      slaRemindersTitle: 'Dispute response reminders',
      slaRemindersHint: 'Respond before the deadline to protect your supplier reputation.',
      viewDispute: 'View dispute',
      stateOPEN: 'Open',
      stateRESOLVED: 'Resolved',
      stateTIMED_OUT: 'Timed out',
    },
  },
};

function makeDispute(overrides = {}) {
  return {
    id: 'd-1',
    poolId: 'pool-1',
    opener: 'BUYER123456789',
    state: 'OPEN',
    claimedAmount: 50000,
    openedAt: new Date().toISOString(),
    slaDueAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
    msToSla: 24 * 3600 * 1000,
    itemName: 'Rice 50kg',
    ...overrides,
  };
}

function wrapper({ children }: { children: React.ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={messages}>
        {children}
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
}

async function importPage() {
  const { default: Page } = await import('./page');
  return Page;
}

describe('SupplierDisputesPage', () => {
  beforeEach(() => {
    vi.resetModules();
    mockGetSupplierDisputes.mockReset();
    mockSubmitDisputeResponse.mockReset();
    mockUploadEvidence.mockReset();
  });

  it('shows loading state', async () => {
    mockGetSupplierDisputes.mockReturnValue(new Promise(() => {}));
    const Page = await importPage();
    render(<Page />, { wrapper });
    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });

  it('shows empty message when no disputes', async () => {
    mockGetSupplierDisputes.mockResolvedValue([]);
    const Page = await importPage();
    render(<Page />, { wrapper });
    await screen.findByText('No disputes');
  });

  it('renders open dispute card with respond button', async () => {
    mockGetSupplierDisputes.mockResolvedValue([makeDispute()]);
    const Page = await importPage();
    render(<Page />, { wrapper });
    await screen.findByRole('heading', { name: 'My Disputes' });
    expect(screen.getAllByText('Rice 50kg').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: 'Respond' })).toBeInTheDocument();
  });

  it('shows response form when Respond clicked', async () => {
    mockGetSupplierDisputes.mockResolvedValue([makeDispute()]);
    const Page = await importPage();
    render(<Page />, { wrapper });
    await screen.findByRole('button', { name: 'Respond' });
    fireEvent.click(screen.getByRole('button', { name: 'Respond' }));
    expect(screen.getByText('Your Response')).toBeInTheDocument();
    expect(screen.getByLabelText('Resolution')).toBeInTheDocument();
    expect(screen.getByLabelText('Message')).toBeInTheDocument();
  });

  it('submits response without evidence', async () => {
    mockGetSupplierDisputes.mockResolvedValue([makeDispute()]);
    mockSubmitDisputeResponse.mockResolvedValue({ ok: true });
    const Page = await importPage();
    render(<Page />, { wrapper });
    await screen.findByRole('button', { name: 'Respond' });
    fireEvent.click(screen.getByRole('button', { name: 'Respond' }));
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Delivered as agreed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Response' }));
    await waitFor(() => expect(mockSubmitDisputeResponse).toHaveBeenCalledWith('d-1', {
      resolution: 'REFUND',
      message: 'Delivered as agreed',
      evidenceId: undefined,
    }));
  });

  it('shows SLA breach badge for breached disputes', async () => {
    mockGetSupplierDisputes.mockResolvedValue([makeDispute({ msToSla: -1000 })]);
    const Page = await importPage();
    render(<Page />, { wrapper });
    await screen.findByText('SLA breached');
    expect(screen.getAllByText('Overdue').length).toBeGreaterThanOrEqual(1);
  });

  it('renders all SLA deadline states with escalated colour, text, deadline, and dispute links', async () => {
    const now = Date.now();
    mockGetSupplierDisputes.mockResolvedValue([
      makeDispute({
        id: 'd-on-time',
        itemName: 'On-time Item',
        slaDueAt: new Date(now + 24 * 3_600_000).toISOString(),
        msToSla: 24 * 3_600_000,
      }),
      makeDispute({
        id: 'd-soon',
        itemName: 'Due-soon Item',
        slaDueAt: new Date(now + 4 * 3_600_000).toISOString(),
        msToSla: 4 * 3_600_000,
      }),
      makeDispute({
        id: 'd-overdue',
        itemName: 'Overdue Item',
        slaDueAt: new Date(now - 2 * 3_600_000).toISOString(),
        msToSla: -2 * 3_600_000,
      }),
    ]);

    const Page = await importPage();
    const { container } = render(<Page />, { wrapper });

    const reminders = await screen.findByRole('region', { name: 'Dispute response reminders' });
    expect(within(reminders).getByText(/On time/)).toBeInTheDocument();
    expect(within(reminders).getByText(/Due soon/)).toBeInTheDocument();
    expect(within(reminders).getByText('Overdue')).toBeInTheDocument();
    expect(within(reminders).getAllByText(/Response deadline:/).length).toBe(3);

    const onTimeBadge = container.querySelector('[data-sla-state="on_time"]');
    const dueSoonBadge = container.querySelector('[data-sla-state="due_soon"]');
    const overdueBadge = container.querySelector('[data-sla-state="overdue"]');
    expect(onTimeBadge?.className).toContain('bg-emerald-100');
    expect(dueSoonBadge?.className).toContain('bg-amber-100');
    expect(overdueBadge?.className).toContain('bg-red-100');

    const links = screen.getAllByRole('link', { name: 'View dispute' });
    expect(links.map((l) => l.getAttribute('href'))).toContain('/disputes/d-on-time');
    expect(links.map((l) => l.getAttribute('href'))).toContain('/disputes/d-soon');
    expect(links.map((l) => l.getAttribute('href'))).toContain('/disputes/d-overdue');
  });

  it('renders resolved dispute in closed section without respond button', async () => {
    mockGetSupplierDisputes.mockResolvedValue([makeDispute({ state: 'RESOLVED' })]);
    const Page = await importPage();
    render(<Page />, { wrapper });
    await screen.findByText('Closed (1)');
    expect(screen.queryByRole('button', { name: 'Respond' })).not.toBeInTheDocument();
  });

  it('cancels response form', async () => {
    mockGetSupplierDisputes.mockResolvedValue([makeDispute()]);
    const Page = await importPage();
    render(<Page />, { wrapper });
    await screen.findByRole('button', { name: 'Respond' });
    fireEvent.click(screen.getByRole('button', { name: 'Respond' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Your Response')).not.toBeInTheDocument();
  });
});
