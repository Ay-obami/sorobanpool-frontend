import React from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const replaceMock = vi.fn();
let currentPath = '/organize/new';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: replaceMock, push: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn() }),
  usePathname: () => currentPath,
}));

const sessionClearMock = vi.fn();
const clearApiCacheMock = vi.fn();
const clearWalletMock = vi.fn();
const loadWalletMock = vi.fn(async () => ({ kind: 'passkey', publicKey: 'GPASSKEY123' }));

vi.mock('./api', () => ({
  api: vi.fn(),
  session: { set: vi.fn(), clear: sessionClearMock, access: 'token', hasRefresh: true },
}));
vi.mock('@/components/ServiceWorker', () => ({ clearApiCache: clearApiCacheMock }));
vi.mock('./wallet', () => ({ loadWallet: loadWalletMock, clearWallet: clearWalletMock }));
vi.mock('./offline-queue', () => ({ initOfflineQueue: vi.fn() }));

class MockBroadcastChannel {
  static channels = new Map<string, Set<MockBroadcastChannel>>();
  readonly name: string;
  private listeners = new Set<(event: MessageEvent) => void>();

  constructor(name: string) {
    this.name = name;
    const set = MockBroadcastChannel.channels.get(name) ?? new Set();
    set.add(this);
    MockBroadcastChannel.channels.set(name, set);
  }

  addEventListener(type: string, cb: (event: MessageEvent) => void) {
    if (type === 'message') this.listeners.add(cb);
  }

  removeEventListener(type: string, cb: (event: MessageEvent) => void) {
    if (type === 'message') this.listeners.delete(cb);
  }

  postMessage(data: unknown) {
    const peers = MockBroadcastChannel.channels.get(this.name) ?? new Set();
    for (const peer of peers) {
      if (peer === this) continue;
      const event = new MessageEvent('message', { data });
      for (const cb of peer.listeners) {
        cb(event);
      }
    }
  }

  close() {
    MockBroadcastChannel.channels.get(this.name)?.delete(this);
  }

  static reset() {
    MockBroadcastChannel.channels.clear();
  }
}

const {
  AUTH_BROADCAST_CHANNEL,
  SIGN_OUT_STORAGE_KEY,
  _resetCrossTabForTesting,
  initCrossTabSignOut,
  registerCacheClearer,
  useSession,
} = await import('./store');
const { useCrossTabSignOut, useRequireAuth } = await import('./auth');

function CrossTabHarness() {
  useCrossTabSignOut();
  return null;
}

function RequireAuthHarness() {
  useRequireAuth();
  return null;
}

describe('Cross-tab sign-out (#281)', () => {
  beforeEach(() => {
    MockBroadcastChannel.reset();
    _resetCrossTabForTesting();
    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);
    replaceMock.mockReset();
    sessionClearMock.mockClear();
    clearApiCacheMock.mockClear();
    clearWalletMock.mockClear();
    loadWalletMock.mockClear();
    currentPath = '/organize/new';
    useSession.setState({
      status: 'authed',
      me: { id: 'u1', phone: '+234801', displayName: 'Ada', language: 'EN', walletAddress: null, roles: ['TRADER'] },
      devicePublicKey: 'GPASSKEY123',
    });
  });

  afterEach(() => {
    _resetCrossTabForTesting();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('broadcasts SIGN_OUT on BroadcastChannel when signOut() is called', () => {
    const peer = new MockBroadcastChannel(AUTH_BROADCAST_CHANNEL);
    const peerReceived = vi.fn();
    peer.addEventListener('message', peerReceived);

    useSession.getState().signOut();

    expect(sessionClearMock).toHaveBeenCalledTimes(1);
    expect(clearApiCacheMock).toHaveBeenCalledTimes(1);
    expect(useSession.getState().status).toBe('anon');
    expect(useSession.getState().me).toBeNull();
    expect(useSession.getState().devicePublicKey).toBeNull();
    expect(peerReceived).toHaveBeenCalledTimes(1);
    expect(peerReceived.mock.calls[0][0].data).toMatchObject({ type: 'SIGN_OUT' });

    peer.close();
  });

  it('clears stores, caches, passkey wallet, and redirects to sign-in when another tab broadcasts SIGN_OUT', async () => {
    const clearQueryCache = vi.fn();
    const unregister = registerCacheClearer(clearQueryCache);

    render(React.createElement(CrossTabHarness));

    // Simulate another tab posting SIGN_OUT on the BroadcastChannel
    const otherTabChannel = new MockBroadcastChannel(AUTH_BROADCAST_CHANNEL);
    const echoCheck = vi.fn();
    otherTabChannel.addEventListener('message', echoCheck);

    await act(async () => {
      otherTabChannel.postMessage({ type: 'SIGN_OUT', at: Date.now() });
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });

    expect(sessionClearMock).toHaveBeenCalledTimes(1);
    expect(clearApiCacheMock).toHaveBeenCalledTimes(1);
    expect(clearQueryCache).toHaveBeenCalledTimes(1);
    expect(clearWalletMock).toHaveBeenCalledTimes(1);
    expect(useSession.getState().status).toBe('anon');
    expect(useSession.getState().me).toBeNull();
    expect(useSession.getState().devicePublicKey).toBeNull();
    expect(replaceMock).toHaveBeenCalledWith('/onboarding?next=%2Forganize%2Fnew');
    // Remote tab must not re-broadcast and cause a ping-pong loop
    expect(echoCheck).not.toHaveBeenCalled();

    otherTabChannel.close();
    unregister();
  });

  it('falls back to storage event when BroadcastChannel is unavailable', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    initCrossTabSignOut();
    const clearQueryCache = vi.fn();
    const unregister = registerCacheClearer(clearQueryCache);

    render(React.createElement(CrossTabHarness));

    await act(async () => {
      window.dispatchEvent(new StorageEvent('storage', { key: SIGN_OUT_STORAGE_KEY, newValue: '12345' }));
      await Promise.resolve();
    });

    expect(sessionClearMock).toHaveBeenCalledTimes(1);
    expect(clearQueryCache).toHaveBeenCalledTimes(1);
    expect(useSession.getState().status).toBe('anon');
    expect(replaceMock).toHaveBeenCalledWith('/onboarding?next=%2Forganize%2Fnew');

    unregister();
  });

  it('redirects protected routes via useRequireAuth when status becomes anon', () => {
    useSession.setState({ status: 'anon', me: null, devicePublicKey: null });
    render(React.createElement(RequireAuthHarness));
    expect(replaceMock).toHaveBeenCalledWith('/onboarding?next=%2Forganize%2Fnew');
  });
});
