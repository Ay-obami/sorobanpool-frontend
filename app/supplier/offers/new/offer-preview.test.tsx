import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const bondState = vi.hoisted(() => ({ total: '500000000', reserved: '0' }));
vi.mock('@/lib/api', () => ({
  createOffer: vi.fn(),
  saveOfferDraft: vi.fn(async () => ({ id: 'draft-1', revision: '1' })),
  deleteOfferDraft: vi.fn(async () => undefined),
  getBond: vi.fn(async () => ({ total: bondState.total, reserved: bondState.reserved })),
  ApiError: class ApiError extends Error {},
}));
const fxQuote = vi.hoisted(() => ({ rate: 1500 as number | null }));
vi.mock('@/lib/fx', async () => {
  const actual = await vi.importActual<typeof import('@/lib/fx')>('@/lib/fx');
  return { ...actual, fetchFxQuote: vi.fn(async () => { if (fxQuote.rate === null) throw new Error('down'); return { ngnPerUsd: fxQuote.rate, sources: 2, at: '2026-11-08T12:00:00.000Z', ttlSeconds: 60 }; }) };
});
vi.mock('@/lib/auth', () => ({ useRequireAuth: vi.fn(() => ({ ready: true })) }));
vi.mock('next/navigation', () => ({ useRouter: vi.fn(() => ({ push: vi.fn() })) }));

const messages = {
  supplier: {
    offer: {
      newTitle: 'New Offer',
      formTab: 'Form',
      previewTab: 'Preview',
      productSection: 'Product',
      titleLabel: 'Title',
      brandLabel: 'Brand',
      unitLabel: 'Unit',
      categoryLabel: 'Category',
      descriptionLabel: 'Description',
      tiersSection: 'Pricing Tiers',
      minUnitsLabel: 'Min Units',
      priceNairaLabel: 'Price (₦)',
      addTierButton: 'Add tier',
      removeTierButton: 'Remove',
      deliverySection: 'Delivery Areas',
      poolSettingsSection: 'Pool Settings',
      maxUnitsLabel: 'Pool Cap',
      maxPerMemberLabel: 'Max per Member',
      leadTimeLabel: 'Lead Time (hrs)',
      validDaysLabel: 'Valid Days',
      previewButton: 'Preview',
      publishButton: 'Publish',
      publishing: 'Publishing…',
      submitError: 'Failed to publish',
      tierUsd: '≈ {usd} per unit',
      fxLoading: 'Loading the dollar rate…',
      fxUnavailable: 'The dollar rate is unavailable.',
      fxUnavailableShort: 'Rate unavailable',
      fxRateLine: 'Rate: {rate} per $1',
      fxDiverged: 'Rate moved from {shown} to {now} (more than {pct}%).',
      fxAccept: 'Use the new rate',
      fxBlockedPublish: 'Publishing is blocked: the rate moved too far.',
      bondSection: 'Bond requirement',
      bondRequiredLabel: 'Required bond (10% of max pool)',
      bondFreeLabel: 'Your free bond',
      bondLoading: 'Checking bond balance…',
      bondUnavailable: 'Set a pool cap, price, and rate to estimate bond',
      bondFreeUnavailable: 'Could not load free bond',
      bondSufficient: 'Your free bond covers this offer.',
      bondInsufficient: 'Insufficient bond: you need {shortfall} more in free bond before publishing this offer.',
      bondInsufficientError: 'Your free bond is too low for this offer. Add bond before publishing.',
      bondManageLink: 'Manage bond',
      bondTopUpLink: 'Add to your bond',
      characters: '{count} / {max} characters',
      draft: {
        idle: 'Draft changes pending',
        saving: 'Saving draft…',
        saved: 'Draft saved',
        conflict: 'Draft conflict',
        error: 'Draft save error',
      },
      preview: {
        untitled: 'Untitled offer',
        priceFrom: 'from',
        unit: 'unit',
        units: 'units',
        tierBreaks: 'Price breaks',
        minUnits: 'Min units',
        pricePerUnit: 'Price / unit',
        savingsRange: 'Up to {pct}% savings',
        poolCap: 'Pool cap',
        maxPerMember: 'Max per member',
        leadTime: 'Lead time',
        validFor: 'Valid for',
        deliveryAreas: 'Delivery areas',
        noAreas: 'Nationwide',
        trustNote: 'Protected by SorobanPool escrow — payment released only on confirmed delivery.',
      },
      areaPicker: {
        stateLabel: 'State',
        statePlaceholder: 'Select state',
        lgaLabel: 'LGA',
        lgaAllOption: 'All LGAs',
        addButton: 'Add',
        selectedAreasLabel: 'Selected areas',
        removeLabel: 'Remove {area}',
        emptyHint: 'No areas selected',
      },
    },
  },
};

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

describe('NewOfferPage tabs', () => {
  beforeEach(() => { vi.resetModules(); fxQuote.rate = 1500; bondState.total = '500000000'; bondState.reserved = '0'; });

  it('shows form tab by default', async () => {
    const Page = await importPage();
    render(<Page />, { wrapper });
    expect(screen.getByLabelText('Title')).toBeInTheDocument();
  });

  it('switches to preview tab when Preview button clicked', async () => {
    const Page = await importPage();
    render(<Page />, { wrapper });
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(screen.getByText('Untitled offer')).toBeInTheDocument();
  });

  it('preview shows tier break table when tiers are filled', async () => {
    const Page = await importPage();
    render(<Page />, { wrapper });

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Rice 50kg' } });

    const minInputs = screen.getAllByLabelText('Min Units');
    const priceInputs = screen.getAllByLabelText('Price (₦)');
    fireEvent.change(minInputs[0], { target: { value: '10' } });
    fireEvent.change(priceInputs[0], { target: { value: '45000' } });

    fireEvent.click(screen.getByRole('tab', { name: 'Preview' }).closest('button') ?? screen.getAllByText('Preview')[0]);
    expect(screen.getByText('10+')).toBeInTheDocument();
    expect(screen.getAllByText('₦45,000')).toHaveLength(2); // "from" price and the tier row
  });

  it('preview shows "Nationwide" when no delivery areas selected', async () => {
    const Page = await importPage();
    render(<Page />, { wrapper });
    fireEvent.click(screen.getAllByText('Preview')[0]);
    expect(screen.getByText('Nationwide')).toBeInTheDocument();
  });

  it('preview shows trust note', async () => {
    const Page = await importPage();
    render(<Page />, { wrapper });
    fireEvent.click(screen.getAllByText('Preview')[0]);
    expect(screen.getByText(/SorobanPool escrow/)).toBeInTheDocument();
  });

  it('shows a live dollar amount under each tier price from the rate endpoint', async () => {
    const Page = await importPage();
    render(<Page />, { wrapper });
    await waitFor(() => expect(screen.getByTestId('fx-rate-line')).toHaveTextContent('₦1,500'));
    fireEvent.change(screen.getAllByLabelText('Price (₦)')[0], { target: { value: '3000' } });
    expect(screen.getByTestId('tier-usd-0')).toHaveTextContent('≈ $2.00 per unit');
  });

  it('marks a misordered tier invalid and blocks publishing', async () => {
    const Page = await importPage();
    render(<Page />, { wrapper });
    await waitFor(() => expect(screen.getByTestId('fx-rate-line')).toHaveTextContent('₦1,500'));
    fireEvent.change(screen.getAllByLabelText('Price (₦)')[0], { target: { value: '1500' } });
    fireEvent.click(screen.getByText('Add tier'));
    fireEvent.change(screen.getAllByLabelText('Min Units')[1], { target: { value: '10' } });
    fireEvent.change(screen.getAllByLabelText('Price (₦)')[1], { target: { value: '1600' } });
    expect(screen.getByText('Higher-volume tiers cannot cost more per unit.')).toBeInTheDocument();
    expect(screen.getAllByLabelText('Price (₦)')[1]).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled();
  });

  it('blocks publishing and says why when the rate is unavailable', async () => {
    fxQuote.rate = null;
    const Page = await importPage();
    render(<Page />, { wrapper });
    await waitFor(() => expect(screen.getByTestId('fx-rate-line')).toHaveTextContent('The dollar rate is unavailable.'));
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled();
  });

  it('computes required bond, shows free balance, and links to bond screen', async () => {
    bondState.total = '500000000'; // 50 USD
    bondState.reserved = '100000000'; // 10 USD reserved -> 40 USD free
    const Page = await importPage();
    render(<Page />, { wrapper });

    await waitFor(() => expect(screen.getByTestId('offer-free-bond')).toHaveTextContent('40 USD'));
    fireEvent.change(screen.getAllByLabelText('Price (₦)')[0], { target: { value: '15000' } }); // $10/unit at 1500
    fireEvent.change(screen.getByLabelText('Pool Cap'), { target: { value: '20' } }); // max pool = $200, 10% bond = $20

    expect(screen.getByTestId('offer-required-bond')).toHaveTextContent('20 USD');
    expect(screen.getByTestId('sufficient-bond-note')).toBeInTheDocument();
    expect(screen.getByTestId('bond-screen-link')).toHaveAttribute('href', '/supplier/bond');
    expect(screen.getByRole('button', { name: 'Publish' })).not.toBeDisabled();
  });

  it('blocks publishing and warns with a bond link when bond is insufficient', async () => {
    bondState.total = '100000000'; // 10 USD
    bondState.reserved = '50000000'; // 5 USD reserved -> 5 USD free
    const Page = await importPage();
    render(<Page />, { wrapper });

    await waitFor(() => expect(screen.getByTestId('offer-free-bond')).toHaveTextContent('5 USD'));
    fireEvent.change(screen.getAllByLabelText('Price (₦)')[0], { target: { value: '15000' } }); // $10/unit
    fireEvent.change(screen.getByLabelText('Pool Cap'), { target: { value: '20' } }); // max pool = $200, required = $20

    expect(screen.getByTestId('offer-required-bond')).toHaveTextContent('20 USD');
    const alert = screen.getByTestId('insufficient-bond-alert');
    expect(alert).toHaveTextContent('15 USD');
    expect(screen.getByTestId('top-up-bond-link')).toHaveAttribute('href', '/supplier/bond');
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled();
  });
});

