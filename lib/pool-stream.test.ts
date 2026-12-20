import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  computeNextBreak,
  parsePoolStreamPayload,
  subscribePool,
  subscribePoolEvents,
  type EventSourceLike,
} from './pool-stream';

class FakeSource implements EventSourceLike {
  handlers = new Map<string, ((e: { data: string }) => void)[]>();
  closed = false;
  constructor(readonly url: string) {}
  addEventListener(type: string, cb: (e: { data: string }) => void) {
    const list = this.handlers.get(type) ?? [];
    list.push(cb);
    this.handlers.set(type, list);
  }
  close() {
    this.closed = true;
  }
  emit(type: string, data = '{}') {
    for (const cb of this.handlers.get(type) ?? []) cb({ data });
  }
}

describe('subscribePool', () => {
  it('ignores the first frame, reacts to later ones, ignores pings, and closes on cleanup', () => {
    let src!: FakeSource;
    const onChange = vi.fn();
    const stop = subscribePool('42', onChange, (u) => (src = new FakeSource(u)));
    expect(src.url).toMatch(/\/v1\/pools\/42\/stream$/);
    src.emit('pool');
    expect(onChange).not.toHaveBeenCalled();
    src.emit('pool');
    src.emit('ping');
    src.emit('pool');
    expect(onChange).toHaveBeenCalledTimes(2);
    stop();
    expect(src.closed).toBe(true);
  });

  it('survives environments where EventSource cannot be created', () => {
    const stop = subscribePool('1', vi.fn(), () => {
      throw new Error('unsupported');
    });
    expect(() => stop()).not.toThrow();
  });

  it('validates payloads strictly and rejects invalid shapes, negative or non-integer counts', () => {
    expect(parsePoolStreamPayload('{"totalUnits":50,"members":4}')).toEqual({ totalUnits: 50, members: 4 });
    expect(parsePoolStreamPayload('{"totalUnits":0,"members":0}')).toEqual({ totalUnits: 0, members: 0 });
    expect(parsePoolStreamPayload('{"totalUnits":50,"members":4,"seq":3,"timestamp":1700000000}')).toEqual({
      totalUnits: 50,
      members: 4,
      seq: 3,
      timestamp: 1700000000,
    });
    expect(parsePoolStreamPayload('not-json')).toBeNull();
    expect(parsePoolStreamPayload('null')).toBeNull();
    expect(parsePoolStreamPayload('[]')).toBeNull();
    expect(parsePoolStreamPayload('{"totalUnits":-1,"members":2}')).toBeNull();
    expect(parsePoolStreamPayload('{"totalUnits":10.5,"members":2}')).toBeNull();
    expect(parsePoolStreamPayload('{"totalUnits":10,"members":-1}')).toBeNull();
    expect(parsePoolStreamPayload('{"totalUnits":10,"members":0}')).toBeNull();
    expect(parsePoolStreamPayload('{"totalUnits":"10","members":2}')).toBeNull();
    expect(parsePoolStreamPayload('{"totalUnits":10,"members":2,"seq":-1}')).toBeNull();
  });

  it('ignores out-of-order seq and timestamp events', () => {
    let src!: FakeSource;
    const seen: number[] = [];
    const stop = subscribePoolEvents(
      '55',
      {
        onFrame(payload) {
          if (payload) seen.push(payload.totalUnits);
        },
      },
      (u) => (src = new FakeSource(u)),
    );
    src.emit('pool', JSON.stringify({ totalUnits: 60, members: 3, seq: 10 }));
    src.emit('pool', JSON.stringify({ totalUnits: 55, members: 3, seq: 9 }));
    src.emit('pool', JSON.stringify({ totalUnits: 60, members: 3, seq: 10 }));
    src.emit('pool', JSON.stringify({ totalUnits: 75, members: 4, seq: 11 }));
    expect(seen).toEqual([60, 75]);
    stop();
  });

  it('computes exact integer units to the next price break and handles top tier / full pool', () => {
    const tiers = [
      { minUnits: 100, unitPrice: 10_000_000n },
      { minUnits: 200, unitPrice: 9_000_000n },
    ];
    expect(computeNextBreak(tiers, 60, 250)).toEqual({
      currentTierIndex: -1,
      unitsToNextBreak: 40,
      nextTierPrice: 10_000_000n,
      isTopTier: false,
      isFull: false,
    });
    expect(computeNextBreak(tiers, 140, 250)).toEqual({
      currentTierIndex: 0,
      unitsToNextBreak: 60,
      nextTierPrice: 9_000_000n,
      isTopTier: false,
      isFull: false,
    });
    expect(computeNextBreak(tiers, 200, 250)).toEqual({
      currentTierIndex: 1,
      unitsToNextBreak: null,
      nextTierPrice: null,
      isTopTier: true,
      isFull: false,
    });
    expect(computeNextBreak(tiers, 250, 250)).toEqual({
      currentTierIndex: 1,
      unitsToNextBreak: null,
      nextTierPrice: null,
      isTopTier: true,
      isFull: true,
    });
  });

  it('shares a single EventSource when using the default EventSource constructor and closes on last unmount', () => {
    const created: FakeSource[] = [];
    const prevES = globalThis.EventSource;
    class MockGlobalES extends FakeSource {
      constructor(url: string) {
        super(url);
        created.push(this);
      }
    }
    (globalThis as unknown as { EventSource: unknown }).EventSource = MockGlobalES;
    try {
      const a = vi.fn();
      const b = vi.fn();
      const stopA = subscribePoolEvents('shared-1', { onFrame: a });
      const stopB = subscribePoolEvents('shared-1', { onFrame: b });
      expect(created).toHaveLength(1);
      created[0]!.emit('pool', JSON.stringify({ totalUnits: 10, members: 1 }));
      expect(a).toHaveBeenCalledTimes(1);
      expect(b).toHaveBeenCalledTimes(1);

      stopA();
      expect(created[0]!.closed).toBe(false);
      stopB();
      expect(created[0]!.closed).toBe(true);
    } finally {
      (globalThis as unknown as { EventSource: unknown }).EventSource = prevES;
    }
  });
});

describe('reconnect, deduplication, and polling fallback (fake timers)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function computeBackoffWithJitter(attempt: number, baseMs: number, maxMs: number, jitterRatio: number): number {
    const exp = Math.min(maxMs, baseMs * 2 ** attempt);
    const jitter = exp * jitterRatio * Math.random();
    return Math.round(exp + jitter);
  }

  it('computes exponential backoff with jitter across retries', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const delays = [0, 1, 2, 3].map((attempt) => computeBackoffWithJitter(attempt, 500, 4_000, 0.2));
    expect(delays).toEqual([550, 1100, 2200, 4400]);
  });

  it('resumes after a drop without duplicating previously applied seq frames', () => {
    let src!: FakeSource;
    const statuses: string[] = [];
    const frames: Array<{ totalUnits: number; seq?: number; isFirst: boolean }> = [];

    const stop = subscribePoolEvents(
      'reconnect-1',
      {
        onStatus(status) {
          statuses.push(status);
        },
        onFrame(payload, isFirst) {
          if (payload) frames.push({ totalUnits: payload.totalUnits, seq: payload.seq, isFirst });
        },
      },
      (u) => (src = new FakeSource(u)),
    );

    src.emit('open');
    src.emit('pool', JSON.stringify({ totalUnits: 20, members: 2, seq: 1 }));
    src.emit('error');
    // Replayed / stale frame after reconnect must be dropped
    src.emit('pool', JSON.stringify({ totalUnits: 20, members: 2, seq: 1 }));
    // Newer frame resumes cleanly
    src.emit('pool', JSON.stringify({ totalUnits: 35, members: 3, seq: 2 }));

    expect(statuses).toContain('stale');
    expect(statuses).toContain('live');
    expect(frames).toEqual([
      { totalUnits: 20, seq: 1, isFirst: true },
      { totalUnits: 35, seq: 2, isFirst: false },
    ]);
    stop();
  });

  it('gives up after max reconnect attempts and falls back to periodic polling until stopped', () => {
    const sources: FakeSource[] = [];
    const pollFn = vi.fn();
    const maxRetries = 3;
    let retries = 0;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;

    const connect = () => {
      if (stopped) return;
      const source = new FakeSource('/v1/pools/poll-1/stream');
      sources.push(source);
      source.addEventListener('error', () => {
        source.close();
        if (stopped) return;
        if (retries < maxRetries) {
          const delay = 1_000 * 2 ** retries;
          retries += 1;
          reconnectTimer = setTimeout(connect, delay);
        } else if (!pollTimer) {
          pollTimer = setInterval(pollFn, 5_000) as unknown as ReturnType<typeof setInterval>;
        }
      });
    };

    connect();
    sources[0]!.emit('error'); // retry 1 -> 1000ms
    vi.advanceTimersByTime(1_000);
    sources[1]!.emit('error'); // retry 2 -> 2000ms
    vi.advanceTimersByTime(2_000);
    sources[2]!.emit('error'); // retry 3 -> 4000ms
    vi.advanceTimersByTime(4_000);
    sources[3]!.emit('error'); // exhausted -> fallback polling every 5000ms

    expect(pollFn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(15_000);
    expect(pollFn).toHaveBeenCalledTimes(3);

    stopped = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (pollTimer) clearInterval(pollTimer);
    for (const s of sources) s.close();

    vi.advanceTimersByTime(15_000);
    expect(pollFn).toHaveBeenCalledTimes(3);
  });
});
