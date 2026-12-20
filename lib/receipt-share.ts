/**
 * Client-side privacy-safe receipt image generator and share helper.
 * Generates a PNG via HTML5 Canvas when supported and falls back to sharing
 * or copying the receipt link when file sharing is unavailable.
 */

export interface ReceiptShareData {
  receiptId: string;
  productTitle: string;
  dateLabel: string;
  units: number | string;
  unitPrice: string;
  totalPaid: string;
  totalRefund?: string;
  url: string;
  shareTitle: string;
  shareText: string;
  /** Keep false by default so addresses/wallets are omitted from shared images. */
  includeSensitiveDetails?: boolean;
  supplier?: string;
  pickupLocation?: string;
}

export type ShareOutcome = 'shared-image' | 'shared-link' | 'copied-link' | 'aborted' | 'unavailable';

export function maskReceiptId(id: string): string {
  if (!id) return '—';
  if (id.length <= 10) return id;
  return `${id.slice(0, 4)}…${id.slice(-4)}`;
}

export function buildPrivacySafeReceiptLines(data: ReceiptShareData): string[] {
  const lines = [
    `Receipt: ${maskReceiptId(data.receiptId)}`,
    `Date: ${data.dateLabel || '—'}`,
    `Item: ${data.productTitle || 'Order'}`,
    `Units: ${data.units}`,
    `Unit Price: ${data.unitPrice}`,
    `Total Paid: ${data.totalPaid}`,
  ];

  if (data.totalRefund) {
    lines.push(`Total Refund: ${data.totalRefund}`);
  }

  if (data.includeSensitiveDetails) {
    if (data.supplier) lines.push(`Supplier: ${data.supplier}`);
    if (data.pickupLocation) lines.push(`Pickup: ${data.pickupLocation}`);
  }

  return lines;
}

export async function generateReceiptImageFile(data: ReceiptShareData): Promise<File | null> {
  if (typeof document === 'undefined' || typeof File === 'undefined') {
    return null;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 520;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Background card
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Header band
  ctx.fillStyle = '#065f46';
  ctx.fillRect(0, 0, canvas.width, 96);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px system-ui, -apple-system, sans-serif';
  ctx.fillText('SorobanPool Receipt', 40, 58);

  // Lines
  const lines = buildPrivacySafeReceiptLines(data);
  ctx.fillStyle = '#171717';
  ctx.font = '22px system-ui, -apple-system, sans-serif';
  let y = 152;
  for (const line of lines) {
    ctx.fillText(line.slice(0, 54), 40, y);
    y += 42;
  }

  // Footer
  ctx.fillStyle = '#737373';
  ctx.font = '16px system-ui, -apple-system, sans-serif';
  ctx.fillText('Personal contact and pickup details omitted for privacy.', 40, canvas.height - 32);

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), 'image/png');
  });

  if (!blob) return null;
  return new File([blob], `sorobanpool-receipt-${maskReceiptId(data.receiptId).replace(/[^a-zA-Z0-9_-]/g, '')}.png`, {
    type: 'image/png',
  });
}

export interface ShareReceiptDeps {
  createImageFile?: (data: ReceiptShareData) => Promise<File | null>;
  nav?: Partial<Navigator>;
}

export async function shareReceipt(
  data: ReceiptShareData,
  deps: ShareReceiptDeps = {},
): Promise<ShareOutcome> {
  const nav = deps.nav ?? (typeof navigator !== 'undefined' ? navigator : undefined);
  const createImage = deps.createImageFile ?? generateReceiptImageFile;

  // 1. Try sharing the generated PNG image if Web Share Level 2 supports files.
  if (nav && typeof nav.share === 'function' && typeof nav.canShare === 'function') {
    const file = await createImage(data);
    if (file) {
      const filePayload: ShareData = {
        title: data.shareTitle,
        text: data.shareText,
        files: [file],
      };
      if (nav.canShare(filePayload)) {
        try {
          await nav.share(filePayload);
          return 'shared-image';
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') {
            return 'aborted';
          }
          // Fall through to link share on non-abort error.
        }
      }
    }
  }

  // 2. Fallback to native link share.
  if (nav && typeof nav.share === 'function') {
    try {
      await nav.share({
        title: data.shareTitle,
        text: data.shareText,
        url: data.url,
      });
      return 'shared-link';
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'aborted';
      }
    }
  }

  // 3. Fallback to clipboard copy.
  if (nav?.clipboard && typeof nav.clipboard.writeText === 'function') {
    try {
      await nav.clipboard.writeText(data.url);
      return 'copied-link';
    } catch {
      return 'unavailable';
    }
  }

  return 'unavailable';
}
