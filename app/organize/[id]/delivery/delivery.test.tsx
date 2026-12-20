import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import type { CapturedEvidenceItem } from '@/components/evidence/EvidenceCapture';

const { mockAsk } = vi.hoisted(() => ({ mockAsk: vi.fn() }));

vi.mock('@/lib/api', () => ({ api: vi.fn() }));
vi.mock('@/lib/auth', () => ({ useRequireAuth: () => ({ ready: true }) }));
vi.mock('@/lib/tx', () => ({ runAction: vi.fn(async (fn: () => Promise<unknown>) => fn()) }));
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'pool-1' }), useRouter: () => ({ replace: vi.fn() }) }));
vi.mock('@/components/ConfirmDialog', () => ({ useConfirm: () => ({ ask: mockAsk, dialog: null }) }));
vi.mock('@/components/pool/PickupChecklist', () => ({ PickupChecklist: () => null }));
vi.mock('@/components/evidence/EvidenceGallery', () => ({ EvidenceGallery: () => null }));
// The capture component compresses and uploads on its own (covered in EvidenceCapture.test.tsx). Here it reports one finished photo on demand.
vi.mock('@/components/evidence/EvidenceCapture', () => ({
  EvidenceCapture: ({ onItemsChange }: { onItemsChange: (items: CapturedEvidenceItem[]) => void }) => (
    <button type="button" onClick={() => onItemsChange([{ id: 'c1', file: new File(['x'], 'a.jpg'), name: 'a.jpg', type: 'image', previewUrl: '', status: 'done', progressPct: 100, evidenceId: 'ev-1' }])}>add photo</button>
  ),
}));

import { api } from '@/lib/api';
import { runAction } from '@/lib/tx';
import Delivery from './page';

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={en}><Delivery /></NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe('delivery confirmation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAsk.mockResolvedValue(true);
    vi.mocked(api).mockResolvedValue({ id: 'pool-1', totalUnits: 20 });
  });

  it('cannot be confirmed without a photo', async () => {
    renderPage();
    const submit = await screen.findByRole('button', { name: en.organize.delivery.submit });
    expect(submit).toBeDisabled();
    fireEvent.click(submit);
    expect(runAction).not.toHaveBeenCalled();
  });

  it('rejects a count above what was ordered, even with a photo', async () => {
    renderPage();
    fireEvent.click(await screen.findByText('add photo'));
    fireEvent.change(screen.getByLabelText(en.organize.delivery.received), { target: { value: '21' } });
    expect(screen.getByRole('button', { name: en.organize.delivery.submit })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('between 0 and 20');
  });

  it('sends the units received with the uploaded photo ids', async () => {
    renderPage();
    fireEvent.click(await screen.findByText('add photo'));
    fireEvent.change(screen.getByLabelText(en.organize.delivery.received), { target: { value: '18' } });
    fireEvent.click(screen.getByRole('button', { name: en.organize.delivery.submit }));
    await waitFor(() => expect(runAction).toHaveBeenCalled());
    const prepare = vi.mocked(runAction).mock.calls[0]![0] as () => Promise<unknown>;
    await prepare();
    expect(api).toHaveBeenLastCalledWith('/pools/pool-1/delivery/prepare', { body: { receivedUnits: 18, evidenceIds: ['ev-1'] } });
  });
});

describe('close pool early confirmation (#254)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAsk.mockResolvedValue(true);
  });

  it('disables close pool early button below MOQ', async () => {
    vi.mocked(api).mockResolvedValue({
      id: 'pool-1',
      state: 'Open',
      totalUnits: 8,
      moq: 10,
      members: 3,
      currentTierLevel: 1,
      currentUnitPriceNaira: '1,500',
    });
    renderPage();
    const closeBtn = await screen.findByRole('button', { name: en.organize.delivery.closeEarly.button });
    expect(closeBtn).toBeDisabled();
    expect(screen.getByText(/Minimum order \(10 units\) not reached yet/)).toBeInTheDocument();
  });

  it('opens confirmation dialog with consequences, current members, and tier when at or above MOQ', async () => {
    vi.mocked(api).mockResolvedValue({
      id: 'pool-1',
      state: 'Open',
      totalUnits: 25,
      moq: 10,
      members: 6,
      currentTierLevel: 2,
      currentUnitPriceNaira: '1,350',
    });
    renderPage();
    const closeBtn = await screen.findByRole('button', { name: en.organize.delivery.closeEarly.button });
    expect(closeBtn).toBeEnabled();
    expect(screen.getByText('6 members')).toBeInTheDocument();
    expect(screen.getByText('Tier 2 (₦1,350 / unit)')).toBeInTheDocument();

    fireEvent.click(closeBtn);
    await waitFor(() => expect(mockAsk).toHaveBeenCalledTimes(1));
    expect(mockAsk).toHaveBeenCalledWith(
      expect.objectContaining({
        title: en.organize.delivery.closeEarly.confirmTitle,
        variant: 'danger',
        details: [
          { label: en.organize.delivery.closeEarly.membersLabel, value: '6 members' },
          { label: en.organize.delivery.closeEarly.tierLabel, value: 'Tier 2 (₦1,350 / unit)' },
        ],
        consequences: [
          en.organize.delivery.closeEarly.consequenceIrreversible,
          en.organize.delivery.closeEarly.consequenceNoMoreJoins,
          en.organize.delivery.closeEarly.consequenceLockPrice,
        ],
      }),
    );

    await waitFor(() => expect(runAction).toHaveBeenCalled());
    const prepare = vi.mocked(runAction).mock.calls[0]![0] as () => Promise<unknown>;
    await prepare();
    expect(api).toHaveBeenLastCalledWith('/pools/pool-1/close/prepare', { body: {} });
  });

  it('does not close the pool when confirmation is declined', async () => {
    mockAsk.mockResolvedValue(false);
    vi.mocked(api).mockResolvedValue({
      id: 'pool-1',
      state: 'Open',
      totalUnits: 15,
      moq: 10,
      members: 4,
      currentTierLevel: 1,
    });
    renderPage();
    const closeBtn = await screen.findByRole('button', { name: en.organize.delivery.closeEarly.button });
    fireEvent.click(closeBtn);
    await waitFor(() => expect(mockAsk).toHaveBeenCalledTimes(1));
    expect(runAction).not.toHaveBeenCalled();
  });
});
