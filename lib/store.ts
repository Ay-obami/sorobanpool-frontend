'use client';
import { create } from 'zustand';
import { clearApiCache } from '@/components/ServiceWorker';
import { api, session } from './api';
import { cookieLocale, profileLocale, writeLocaleCookie } from './language';

// Loaded when first needed: visitors who are only browsing should not download them up front.
const wallets = () => import('./wallet');
const loadWallet = async () => (await wallets()).loadWallet();
const startOfflineQueue = () => void import('./offline-queue').then((m) => m.initOfflineQueue());

export const AUTH_BROADCAST_CHANNEL = 'sorobanpool-auth';
export const SIGN_OUT_STORAGE_KEY = 'sp.signout';

const cacheClearers = new Set<() => void>();
const crossTabSignOutListeners = new Set<() => void>();

let broadcastChannel: BroadcastChannel | null = null;
let storageFallbackAttached = false;

/** Register a store or query-cache reset callback to run on local and cross-tab sign-out. */
export function registerCacheClearer(clearFn: () => void): () => void {
  cacheClearers.add(clearFn);
  return () => {
    cacheClearers.delete(clearFn);
  };
}

/** Subscribe to remote sign-out signals received from another browser tab. */
export function onCrossTabSignOut(listener: () => void): () => void {
  crossTabSignOutListeners.add(listener);
  return () => {
    crossTabSignOutListeners.delete(listener);
  };
}

function clearLocalSessionState(): void {
  session.clear();
  clearApiCache();
  for (const clearFn of cacheClearers) {
    try {
      clearFn();
    } catch {
      // Ignore individual cache clearer failures so sign-out always completes
    }
  }
  useSession.setState({ status: 'anon', me: null, devicePublicKey: null });
  // A passkey wallet is only an address here (the passkey is the key), so forget it: the next person on a shared
  // phone must not inherit it. A device-key wallet is kept, because clearing it would lose the only copy of the key.
  void loadWallet().then((w) => (w?.kind === 'passkey' ? wallets().then((m) => m.clearWallet()) : undefined));
}

function handleRemoteSignOutSignal(): void {
  clearLocalSessionState();
  for (const listener of crossTabSignOutListeners) {
    try {
      listener();
    } catch {
      // Ignore listener errors
    }
  }
}

const handleBroadcastMessage = (event: MessageEvent) => {
  if (event.data && typeof event.data === 'object' && (event.data as { type?: string }).type === 'SIGN_OUT') {
    handleRemoteSignOutSignal();
  }
};

const handleStorageEvent = (event: StorageEvent) => {
  if (event.key === SIGN_OUT_STORAGE_KEY && event.newValue) {
    handleRemoteSignOutSignal();
  }
};

/** Initialize BroadcastChannel (and storage fallback) listener for cross-tab sign-out. */
export function initCrossTabSignOut(): () => void {
  if (typeof window === 'undefined') return () => undefined;

  if (typeof BroadcastChannel !== 'undefined' && !broadcastChannel) {
    try {
      broadcastChannel = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
      broadcastChannel.addEventListener('message', handleBroadcastMessage);
    } catch {
      broadcastChannel = null;
    }
  }

  if (!storageFallbackAttached && typeof window.addEventListener === 'function') {
    window.addEventListener('storage', handleStorageEvent);
    storageFallbackAttached = true;
  }

  return () => {
    // Kept active for the tab lifetime unless explicitly reset in tests
  };
}

function broadcastSignOut(): void {
  const payload = { type: 'SIGN_OUT', at: Date.now() };
  let sentViaChannel = false;

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      if (!broadcastChannel) {
        initCrossTabSignOut();
      }
      if (broadcastChannel) {
        broadcastChannel.postMessage(payload);
        sentViaChannel = true;
      } else {
        const ch = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
        ch.postMessage(payload);
        ch.close();
        sentViaChannel = true;
      }
    } catch {
      sentViaChannel = false;
    }
  }

  if (!sentViaChannel && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(SIGN_OUT_STORAGE_KEY, String(payload.at));
      localStorage.removeItem(SIGN_OUT_STORAGE_KEY);
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }
}

export function _resetCrossTabForTesting(): void {
  if (broadcastChannel) {
    try {
      broadcastChannel.removeEventListener('message', handleBroadcastMessage);
      broadcastChannel.close();
    } catch {
      // Ignore close errors
    }
    broadcastChannel = null;
  }
  if (typeof window !== 'undefined' && storageFallbackAttached) {
    window.removeEventListener('storage', handleStorageEvent);
    storageFallbackAttached = false;
  }
  cacheClearers.clear();
  crossTabSignOutListeners.clear();
}

export interface Me {
  id: string;
  phone: string;
  displayName: string | null;
  language: string;
  walletAddress: string | null;
  roles: string[];
}

interface SessionState {
  status: 'loading' | 'anon' | 'authed';
  me: Me | null;
  devicePublicKey: string | null;
  bootstrap(): Promise<void>;
  /** Resolves true when the profile's language was applied to this device, so the caller should refresh. */
  signedIn(tokens: { accessToken: string; refreshToken: string }): Promise<boolean>;
  reload(): Promise<void>;
  signOut(): void;
}

export const useSession = create<SessionState>((set, get) => ({
  status: 'loading',
  me: null,
  devicePublicKey: null,
  async bootstrap() {
    initCrossTabSignOut();
    if (!session.hasRefresh && !session.access) return set({ status: 'anon', me: null });
    const wallet = await loadWallet();
    set({ devicePublicKey: wallet?.publicKey ?? null });
    try {
      set({ status: 'authed', me: await api<Me>('/me') });
    } catch {
      session.clear();
      set({ status: 'anon', me: null });
      return;
    }
    // The session is restored, so changes queued while offline (e.g. the language) can now replay with auth.
    startOfflineQueue();
  },
  async signedIn(tokens) {
    initCrossTabSignOut();
    session.set(tokens);
    await get().reload();
    startOfflineQueue();
    // A new phone has no language cookie: use the one saved on the profile. An explicit choice on this device wins.
    const saved = profileLocale(get().me?.language);
    if (cookieLocale() || !saved) return false;
    writeLocaleCookie(saved);
    return true;
  },
  async reload() {
    const wallet = await loadWallet();
    set({ status: 'authed', me: await api<Me>('/me'), devicePublicKey: wallet?.publicKey ?? null });
  },
  signOut() {
    clearLocalSessionState();
    broadcastSignOut();
  },
}));
