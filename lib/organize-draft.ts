/**
 * Local draft for the organizer pool wizard (#24). Saved on every change so a
 * reload on a weak connection keeps the answers. Storage is optional: if it is
 * unavailable or full, the wizard still works without a draft.
 */

export const DRAFT_KEY = 'soroban-pool:organize-draft:v1';

export interface OrganizeDraft {
  offerId: string;
  title: string;
  description: string;
  deadline: string;
  address: string;
  contact: string;
  from: string;
  to: string;
  feePct: string;
  clusterOnly: boolean;
  step: number;
}

type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): DraftStorage | undefined {
  return typeof globalThis !== 'undefined' ? (globalThis as { localStorage?: DraftStorage }).localStorage : undefined;
}

/** The saved draft, or null when there is none or it cannot be read. */
export function readDraft(storage: DraftStorage | undefined = defaultStorage()): Partial<OrganizeDraft> | null {
  try {
    const raw = storage?.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Partial<OrganizeDraft>) : null;
  } catch {
    return null;
  }
}

export function writeDraft(draft: OrganizeDraft, storage: DraftStorage | undefined = defaultStorage()): void {
  try {
    storage?.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Storage is full or blocked: the wizard keeps working without a draft.
  }
}

export function clearDraft(storage: DraftStorage | undefined = defaultStorage()): void {
  try {
    storage?.removeItem(DRAFT_KEY);
  } catch {
    // Nothing to clear if storage is unavailable.
  }
}
