import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import StatementPage from '@/app/supplier/statement/page';
import { buildStatementCsv, buildStatementPdf, filterStatementLines } from '@/lib/supplier-statement';

vi.mock('@/lib/api', () => ({
  api: vi.fn(),
  session: { access: 'token' },
}));
vi.mock('@/lib/auth', () => ({
  useRequireAuth: () => ({ ready: true }),
}));

import { api } from '@/lib/api';

const messages = {
  statement: {
    title: 'Statement',
    note: 'All amounts in USD.',
    empty: 'No settled pools yet.',
    product: 'Product',
    gross: 'Gross',
    fees: 'Fees',
    net: 'Net',
    total: 'Total',
    settled: 'Settled',
    units: 'units',
    csv: 'Download CSV',
    pdf: 'Download PDF',
    pool: 'Pool',
    fromDate: 'From date',
    toDate: 'To date',
    clearDates: 'Clear dates',
    invalidDateRange: 'Start date must be on or before end date.',
    emptyRange: 'No settled pools in this date range.',
    platformFee: 'Platform fee',
    organizerFee: 'Organizer fee',
  },
  common: { loading: 'Loading...' },
};

const sampleStatement = {
  lines: [
    { poolId: 'p1', product: 'Rice', settledAt: '2026-11-01T10:00:00Z', unitsDelivered: 10, gross: '100000000', platformFee: '1500000', organizerFee: '500000', net: '98000000' },
    { poolId: 'p2', product: 'Beans', settledAt: '2026-11-05T10:00:00Z', unitsDelivered: 5, gross: '50000000', platformFee: '750000', organizerFee: '250000', net: '49000000' },
  ],
  total: { gross: '150000000', platformFee: '2250000', organizerFee: '750000', net: '147000000' },
};

function wrap() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={messages}>
        <StatementPage />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe('StatementPage (#125 & #264)', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('shows empty state when there are no lines', async () => {
    vi.mocked(api).mockResolvedValue({ lines: [], total: { gross: '0', platformFee: '0', organizerFee: '0', net: '0' } });
    wrap();
    await waitFor(() => expect(screen.getByTestId('statement-empty')).toBeTruthy());
  });

  it('renders one row per statement line', async () => {
    vi.mocked(api).mockResolvedValue(sampleStatement);
    wrap();
    await waitFor(() => expect(screen.getAllByTestId('statement-line')).toHaveLength(2));
  });

  it('renders totals row', async () => {
    vi.mocked(api).mockResolvedValue({
      lines: [sampleStatement.lines[0]],
      total: { gross: '100000000', platformFee: '1500000', organizerFee: '500000', net: '98000000' },
    });
    wrap();
    await waitFor(() => expect(screen.getByTestId('statement-total')).toBeTruthy());
  });

  it('shows all four columns in the table', async () => {
    vi.mocked(api).mockResolvedValue({
      lines: [sampleStatement.lines[0]],
      total: { gross: '100000000', platformFee: '1500000', organizerFee: '500000', net: '98000000' },
    });
    wrap();
    await waitFor(() => screen.getByText('Product'));
    expect(screen.getByText('Gross')).toBeTruthy();
    expect(screen.getByText('Fees')).toBeTruthy();
    expect(screen.getByText('Net')).toBeTruthy();
  });

  it('filters lines by date range and updates totals', async () => {
    vi.mocked(api).mockResolvedValue(sampleStatement);
    wrap();
    await waitFor(() => expect(screen.getAllByTestId('statement-line')).toHaveLength(2));

    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2026-11-04' } });
    expect(screen.getAllByTestId('statement-line')).toHaveLength(1);
    expect(screen.getByText('Beans')).toBeTruthy();
    expect(screen.queryByText('Rice')).toBeNull();
    expect(screen.getByTestId('statement-total').textContent).toContain('4.9');

    fireEvent.click(screen.getByRole('button', { name: 'Clear dates' }));
    expect(screen.getAllByTestId('statement-line')).toHaveLength(2);
  });

  it('builds CSV export content with date range, fees, and payouts', () => {
    const csv = buildStatementCsv(sampleStatement, { fromDate: '2026-11-01', toDate: '2026-11-03' });
    const rows = csv.split('\n');
    expect(rows[0]).toBe(
      'Pool ID,Product,Settled Date,Units Delivered,Gross (USD),Platform Fee (USD),Organizer Fee (USD),Total Fees (USD),Net Payout (USD)',
    );
    expect(rows).toHaveLength(3);
    expect(rows[1]).toBe('p1,Rice,2026-11-01,10,10,0.15,0.05,0.2,9.8');
    expect(rows[2]).toBe('TOTAL,1 pool(s),2026-11-01 to 2026-11-03,10,10,0.15,0.05,0.2,9.8');
  });

  it('builds valid PDF export content with date range, fees, and payouts', () => {
    const pdfBytes = buildStatementPdf(sampleStatement, { fromDate: '2026-11-01', toDate: '2026-11-05' });
    const text = new TextDecoder().decode(pdfBytes);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('Date range: 2026-11-01 to 2026-11-05');
    expect(text).toContain('Rice');
    expect(text).toContain('Beans');
    expect(text).toContain('Platform fee: 0.15');
    expect(text).toContain('Organizer fee: 0.05');
    expect(text).toContain('Total Fees: 0.3 USD');
    expect(text).toContain('Total Net Payout: 14.7 USD');
  });

  it('triggers CSV and PDF downloads from the page buttons', async () => {
    vi.mocked(api).mockResolvedValue(sampleStatement);
    const blobs: Blob[] = [];
    const createUrl = vi.fn(() => 'blob:mock-url');
    const revokeUrl = vi.fn();
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: (b: Blob) => {
        blobs.push(b);
        return createUrl();
      },
      revokeObjectURL: revokeUrl,
    });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    wrap();
    await waitFor(() => expect(screen.getAllByTestId('statement-line')).toHaveLength(2));
    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2026-11-05' } });

    fireEvent.click(screen.getByRole('button', { name: 'Download CSV' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));

    expect(clickSpy).toHaveBeenCalledTimes(2);
    expect(blobs).toHaveLength(2);
    expect(blobs[0]!.type).toBe('text/csv;charset=utf-8');
    expect(blobs[1]!.type).toBe('application/pdf');
    expect(filterStatementLines(sampleStatement.lines, '2026-11-05', '')).toHaveLength(1);

    clickSpy.mockRestore();
    vi.unstubAllGlobals();
  });
});
