import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CaseContext } from '@/components/dispute/CaseContext';
import en from '@/messages/en.json';
import ArbiterQueue from './page';
import ArbiterWorkspace from './[id]/page';

const pushMock = vi.fn();
const replaceMock = vi.fn();
let mockParamsId = 'd2';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
  usePathname: () => '/arbiter',
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({ id: mockParamsId }),
}));

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('@/lib/auth', () => ({
  useRequireAuth: () => ({ ready: true }),
}));

const queueItems = [
  { id: 'd1', poolId: 'p1', claimedAmount: '10.00', reasonCode: 'Short', poolTitle: 'Rice 50kg', msToSla: 3_600_000, slaDueAt: '2026-12-20T12:00:00Z' },
  { id: 'd2', poolId: 'p2', claimedAmount: '25.00', reasonCode: 'Damaged', poolTitle: 'Palm Oil 25L', msToSla: 7_200_000, slaDueAt: '2026-12-20T13:00:00Z' },
  { id: 'd3', poolId: 'p3', claimedAmount: '40.00', reasonCode: 'Quality', poolTitle: 'Beans 100kg', msToSla: 10_800_000, slaDueAt: '2026-12-20T14:00:00Z' },
];

vi.mock('@/lib/api', () => ({
  api: vi.fn((path: string) => {
    if (path === '/arbiter/queue') return Promise.resolve(queueItems);
    if (path.startsWith('/arbiter/disputes/')) {
      const id = path.split('/').pop();
      const d = queueItems.find((x) => x.id === id) ?? queueItems[1];
      return Promise.resolve({
        dispute: d,
        pool: { id: d.poolId, state: 'Delivered', totalUnits: 20, finalUnitPrice: '1.00' },
        evidence: [],
      });
    }
    return Promise.resolve({});
  }),
}));

const wrap = (ui: React.ReactNode) => render(<NextIntlClientProvider locale="en" messages={en}>{ui}</NextIntlClientProvider>);

function wrapWithQuery(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="en" messages={en}>
        {ui}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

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

describe('Arbiter console keyboard shortcuts (#267)', () => {
  beforeEach(() => {
    pushMock.mockReset();
    replaceMock.mockReset();
    mockParamsId = 'd2';
  });

  it('supports j/k selection, o navigation, and ? help overlay in the arbiter queue', async () => {
    wrapWithQuery(<ArbiterQueue />);
    await screen.findByText(/Rice 50kg/);

    fireEvent.keyDown(window, { key: 'j' });
    const links = screen.getAllByRole('link');
    expect(links[0]).toHaveAttribute('data-selected', 'true');

    fireEvent.keyDown(window, { key: 'j' });
    expect(links[1]).toHaveAttribute('data-selected', 'true');

    fireEvent.keyDown(window, { key: 'k' });
    expect(links[0]).toHaveAttribute('data-selected', 'true');

    fireEvent.keyDown(window, { key: 'o' });
    expect(pushMock).toHaveBeenCalledWith('/arbiter/d1');

    fireEvent.keyDown(window, { key: '?' });
    expect(screen.getByRole('dialog', { name: /Keyboard shortcuts/i })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: /Keyboard shortcuts/i })).toBeNull();
  });

  it('navigates to next (j) and previous (k) disputes in the workspace and ignores text fields', async () => {
    wrapWithQuery(<ArbiterWorkspace />);
    await screen.findAllByText(/Palm Oil 25L/);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Next/i })).not.toBeDisabled();
    });

    // Shortcuts must NOT fire inside textarea, input, select, or contenteditable
    const textarea = screen.getByLabelText(/Your reasoning/i);
    fireEvent.keyDown(textarea, { key: 'j' });
    fireEvent.keyDown(textarea, { key: '?' });
    expect(pushMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();

    const select = document.createElement('select');
    document.body.appendChild(select);
    fireEvent.keyDown(select, { key: 'j' });
    expect(pushMock).not.toHaveBeenCalled();
    select.remove();

    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    document.body.appendChild(editable);
    fireEvent.keyDown(editable, { key: 'k' });
    expect(pushMock).not.toHaveBeenCalled();
    editable.remove();

    // Outside text fields, j goes to d3 and k goes to d1
    fireEvent.keyDown(window, { key: 'j' });
    expect(pushMock).toHaveBeenCalledWith('/arbiter/d3');

    fireEvent.keyDown(window, { key: 'k' });
    expect(pushMock).toHaveBeenCalledWith('/arbiter/d1');
  });
});
