import { describe, expect, it } from 'vitest';
import { clearDraft, DRAFT_KEY, readDraft, writeDraft, type OrganizeDraft } from './organize-draft';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
}

const draft: OrganizeDraft = {
  offerId: 'offer-1',
  deadline: '2026-12-20T10:00',
  address: '12 Market Road',
  contact: '+2348000000000',
  from: '2026-12-21T08:00',
  to: '2026-12-21T12:00',
  feePct: '0.5',
  clusterOnly: true,
  step: 4,
};

describe('organize draft', () => {
  it('returns null when nothing is saved', () => {
    expect(readDraft(memoryStorage())).toBeNull();
  });

  it('round-trips a saved draft', () => {
    const storage = memoryStorage();
    writeDraft(draft, storage);
    expect(readDraft(storage)).toEqual(draft);
  });

  it('ignores a corrupt draft instead of throwing', () => {
    const storage = memoryStorage();
    storage.setItem(DRAFT_KEY, '{not json');
    expect(readDraft(storage)).toBeNull();
  });

  it('ignores a saved value that is not an object', () => {
    const storage = memoryStorage();
    storage.setItem(DRAFT_KEY, '[1,2,3]');
    expect(readDraft(storage)).toBeNull();
  });

  it('clears the draft', () => {
    const storage = memoryStorage();
    writeDraft(draft, storage);
    clearDraft(storage);
    expect(readDraft(storage)).toBeNull();
  });

  it('does not throw when storage is unavailable or full', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota exceeded');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(() => writeDraft(draft, broken)).not.toThrow();
    expect(() => clearDraft(broken)).not.toThrow();
    expect(readDraft(broken)).toBeNull();
  });

  it('does nothing when there is no storage at all', () => {
    expect(readDraft(undefined)).toBeNull();
    expect(() => writeDraft(draft, undefined)).not.toThrow();
  });
});
