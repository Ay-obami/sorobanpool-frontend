import { describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import pcm from '@/messages/pcm.json';
import type { PoolCard, WalletActivity } from './types';
import { buildCsv, escapeCsvCell, formatHistoryActivityCsv, formatHistoryPoolsCsv } from './format';

describe('CSV formatting and sanitization (#257)', () => {
  it('escapes commas, quotes, newlines, and formula prefixes while keeping negative numbers intact', () => {
    expect(escapeCsvCell('Rice, 50kg')).toBe('"Rice, 50kg"');
    expect(escapeCsvCell('Grade "A"')).toBe('"Grade ""A"""');
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell('+cmd')).toBe("'+cmd");
    expect(escapeCsvCell('@evil')).toBe("'@evil");
    expect(escapeCsvCell('-15')).toBe('-15');
    expect(buildCsv(['A', 'B'], [['x', 'y']])).toBe('A,B\nx,y');
  });

  it('exports pool history with localized headers and omits sensitive organizer/supplier/slug fields', () => {
    const pools: PoolCard[] = [
      {
        id: 'pool-1',
        state: 'Settled',
        organizer: 'GSECRETORGANIZERWALLET56CHARS1234567890ABCDEFGHIJKLMN',
        supplier: 'GSECRETSUPPLIERWALLET56CHARS1234567890ABCDEFGHIJKLMNOP',
        shareSlug: 'private-invite-slug-999',
        title: 'Mama Gold Rice',
        unitLabel: '50kg bag',
        currentUnitPriceNaira: '75,000',
        moq: 10,
        totalUnits: 20,
        progressPct: 100,
        fillDeadline: '2026-10-01T10:00:00Z',
        hub: 'Wuse Market',
      },
    ];

    const enCsv = formatHistoryPoolsCsv(pools, {
      headers: en.history.csvHeaders,
      getStatusLabel: (s) => en.states[s],
      locale: 'en',
    });
    expect(enCsv.split('\n')[0]).toBe('Product,Status,Units,Unit price,Pickup hub,Date');
    expect(enCsv).toContain('Mama Gold Rice,Done,20 50kg bag,"₦75,000",Wuse Market,');
    expect(enCsv).not.toContain('GSECRETORGANIZERWALLET');
    expect(enCsv).not.toContain('GSECRETSUPPLIERWALLET');
    expect(enCsv).not.toContain('private-invite-slug-999');

    const pcmCsv = formatHistoryPoolsCsv(pools, {
      headers: pcm.history.csvHeaders,
      getStatusLabel: (s) => pcm.states[s],
      locale: 'pcm',
    });
    expect(pcmCsv.split('\n')[0]).toBe('Product,Status,Units,Unit price,Pickup place,Date');
    expect(pcmCsv).toContain('E don finish');
  });

  it('exports wallet activity history with localized headers and without internal ids', () => {
    const activities: WalletActivity[] = [
      {
        id: 'internal-secret-act-id',
        kind: 'refund',
        timestamp: '2026-11-21T10:00:00Z',
        amountUsdc: '150000000',
        poolId: 'internal-pool-id',
        poolTitle: 'Beans Group Buy',
      },
    ];

    const csv = formatHistoryActivityCsv(activities, {
      headers: en.history.csvHeaders,
      getTypeLabel: (k) => en.history.csvActivityTypes[k],
      formatAmount: () => '+15 USDC',
      locale: 'en',
    });

    expect(csv.split('\n')[0]).toBe('Date,Activity type,Product,Amount');
    expect(csv).toContain("Refund received,Beans Group Buy,'+15 USDC");
    expect(csv).not.toContain('internal-secret-act-id');
    expect(csv).not.toContain('internal-pool-id');
  });
});
