import { describe, expect, it, vi } from 'vitest';
import {
  buildPrivacySafeReceiptLines,
  maskReceiptId,
  shareReceipt,
  type ReceiptShareData,
} from './receipt-share';

const baseData: ReceiptShareData = {
  receiptId: 'pool_1234567890abcdef',
  productTitle: 'Rice Bag 50kg',
  dateLabel: 'Dec 20, 2026',
  units: 2,
  unitPrice: '$40.00',
  totalPaid: '$80.00',
  totalRefund: '$5.00',
  url: 'https://app.sorobanpool.com/history/pool_1234567890abcdef/receipt',
  shareTitle: 'SorobanPool Receipt',
  shareText: 'Receipt for Rice Bag 50kg',
  supplier: 'Private Supplier LLC',
  pickupLocation: '42 Secret Warehouse Rd',
};

describe('receipt-share', () => {
  it('masks long receipt IDs and omits sensitive fields by default', () => {
    expect(maskReceiptId('pool_1234567890abcdef')).toBe('pool…cdef');
    const lines = buildPrivacySafeReceiptLines(baseData).join('\n');
    expect(lines).toContain('Rice Bag 50kg');
    expect(lines).toContain('$80.00');
    expect(lines).toContain('$5.00');
    expect(lines).not.toContain('Private Supplier LLC');
    expect(lines).not.toContain('42 Secret Warehouse Rd');
  });

  it('shares the generated PNG image when navigator.canShare supports files', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const canShare = vi.fn().mockReturnValue(true);
    const fakeFile = new File(['png'], 'receipt.png', { type: 'image/png' });
    const createImageFile = vi.fn().mockResolvedValue(fakeFile);

    const outcome = await shareReceipt(baseData, {
      createImageFile,
      nav: { share, canShare },
    });

    expect(outcome).toBe('shared-image');
    expect(createImageFile).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledWith(
      expect.objectContaining({
        title: baseData.shareTitle,
        files: [fakeFile],
      }),
    );
  });

  it('falls back to sharing the link when file sharing is not supported', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const canShare = vi.fn().mockReturnValue(false);
    const fakeFile = new File(['png'], 'receipt.png', { type: 'image/png' });

    const outcome = await shareReceipt(baseData, {
      createImageFile: vi.fn().mockResolvedValue(fakeFile),
      nav: { share, canShare },
    });

    expect(outcome).toBe('shared-link');
    expect(share).toHaveBeenCalledWith({
      title: baseData.shareTitle,
      text: baseData.shareText,
      url: baseData.url,
    });
  });

  it('returns aborted when the user cancels the share sheet', async () => {
    const abortErr = new Error('Cancelled');
    abortErr.name = 'AbortError';
    const share = vi.fn().mockRejectedValue(abortErr);
    const canShare = vi.fn().mockReturnValue(true);
    const fakeFile = new File(['png'], 'receipt.png', { type: 'image/png' });

    const outcome = await shareReceipt(baseData, {
      createImageFile: vi.fn().mockResolvedValue(fakeFile),
      nav: { share, canShare },
    });

    expect(outcome).toBe('aborted');
  });

  it('falls back to copying the link when navigator.share is unavailable', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);

    const outcome = await shareReceipt(baseData, {
      nav: { clipboard: { writeText } as unknown as Clipboard },
    });

    expect(outcome).toBe('copied-link');
    expect(writeText).toHaveBeenCalledWith(baseData.url);
  });
});
