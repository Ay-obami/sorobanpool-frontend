import { describe, expect, it } from 'vitest';
import {
  FINAL_STATES,
  organizerNextAction,
  TIMELINE_STEPS,
  timelineStatus,
} from './timeline';
import type { PoolState } from './types';

describe('timeline state mapping (table tests)', () => {
  describe('timelineStatus', () => {
    it.each<{
      caseName: string;
      state: PoolState | string;
      iCollected: boolean;
      expected: { step: number; failed: boolean };
    }>([
      { caseName: 'Open (not collected)', state: 'Open', iCollected: false, expected: { step: 0, failed: false } },
      { caseName: 'Open (collected)', state: 'Open', iCollected: true, expected: { step: 0, failed: false } },
      { caseName: 'Filled (not collected)', state: 'Filled', iCollected: false, expected: { step: 1, failed: false } },
      { caseName: 'Filled (collected)', state: 'Filled', iCollected: true, expected: { step: 1, failed: false } },
      { caseName: 'Accepted (not collected)', state: 'Accepted', iCollected: false, expected: { step: 2, failed: false } },
      { caseName: 'Accepted (collected)', state: 'Accepted', iCollected: true, expected: { step: 2, failed: false } },
      { caseName: 'Dispatched (not collected)', state: 'Dispatched', iCollected: false, expected: { step: 3, failed: false } },
      { caseName: 'Dispatched (collected)', state: 'Dispatched', iCollected: true, expected: { step: 3, failed: false } },
      { caseName: 'Delivered (not collected)', state: 'Delivered', iCollected: false, expected: { step: 4, failed: false } },
      { caseName: 'Delivered (collected)', state: 'Delivered', iCollected: true, expected: { step: 5, failed: false } },
      { caseName: 'Settled (not collected)', state: 'Settled', iCollected: false, expected: { step: 6, failed: false } },
      { caseName: 'Settled (collected)', state: 'Settled', iCollected: true, expected: { step: 6, failed: false } },
      { caseName: 'Expired (not collected)', state: 'Expired', iCollected: false, expected: { step: -1, failed: true } },
      { caseName: 'Expired (collected)', state: 'Expired', iCollected: true, expected: { step: -1, failed: true } },
      { caseName: 'Failed (not collected)', state: 'Failed', iCollected: false, expected: { step: -1, failed: true } },
      { caseName: 'Failed (collected)', state: 'Failed', iCollected: true, expected: { step: -1, failed: true } },
      { caseName: 'Cancelled (not collected)', state: 'Cancelled', iCollected: false, expected: { step: -1, failed: true } },
      { caseName: 'Cancelled (collected)', state: 'Cancelled', iCollected: true, expected: { step: -1, failed: true } },
      { caseName: 'Disputed-like unknown state', state: 'Disputed', iCollected: false, expected: { step: -1, failed: true } },
      { caseName: 'Unknown state fallback', state: 'MysteryState', iCollected: true, expected: { step: -1, failed: true } },
    ])('maps $caseName', ({ state, iCollected, expected }) => {
      expect(timelineStatus(state as PoolState, iCollected)).toEqual(expected);
    });
  });

  describe('organizerNextAction', () => {
    const allStates: PoolState[] = [
      'Open',
      'Filled',
      'Accepted',
      'Dispatched',
      'Delivered',
      'Settled',
      'Expired',
      'Failed',
      'Cancelled',
    ];

    it.each<{
      caseName: string;
      state: PoolState;
      needsAction: boolean;
    }>([
      { caseName: 'Open', state: 'Open', needsAction: true },
      { caseName: 'Filled', state: 'Filled', needsAction: false },
      { caseName: 'Accepted', state: 'Accepted', needsAction: true },
      { caseName: 'Dispatched', state: 'Dispatched', needsAction: true },
      { caseName: 'Delivered', state: 'Delivered', needsAction: false },
      { caseName: 'Settled', state: 'Settled', needsAction: false },
      { caseName: 'Expired', state: 'Expired', needsAction: false },
      { caseName: 'Failed', state: 'Failed', needsAction: false },
      { caseName: 'Cancelled', state: 'Cancelled', needsAction: false },
    ])('returns expected needsAction flag for $caseName', ({ state, needsAction }) => {
      expect(organizerNextAction(state).needsAction).toBe(needsAction);
    });

    it('matches snapshot of organizer labels across all pool states', () => {
      const labelMap = Object.fromEntries(
        allStates.map((state) => [state, organizerNextAction(state)]),
      );
      expect(labelMap).toMatchInlineSnapshot(`
        {
          "Accepted": {
            "label": "Confirm delivery when goods arrive",
            "needsAction": true,
          },
          "Cancelled": {
            "label": "Closed — member refunds apply",
            "needsAction": false,
          },
          "Delivered": {
            "label": "Waiting for members to collect",
            "needsAction": false,
          },
          "Dispatched": {
            "label": "Confirm delivery when goods arrive",
            "needsAction": true,
          },
          "Expired": {
            "label": "Closed — member refunds apply",
            "needsAction": false,
          },
          "Failed": {
            "label": "Closed — member refunds apply",
            "needsAction": false,
          },
          "Filled": {
            "label": "Waiting for supplier acceptance",
            "needsAction": false,
          },
          "Open": {
            "label": "Share this group buy to invite members",
            "needsAction": true,
          },
          "Settled": {
            "label": "Completed",
            "needsAction": false,
          },
        }
      `);
    });
  });

  describe('TIMELINE_STEPS and FINAL_STATES invariants', () => {
    it('has unique ordered steps and terminal states', () => {
      expect(TIMELINE_STEPS).toEqual([
        'joining',
        'filled',
        'accepted',
        'onTheWay',
        'arrived',
        'collected',
        'done',
      ]);
      expect(new Set(TIMELINE_STEPS).size).toBe(TIMELINE_STEPS.length);

      expect(FINAL_STATES).toEqual(['Settled', 'Expired', 'Failed', 'Cancelled']);
      expect(new Set(FINAL_STATES).size).toBe(FINAL_STATES.length);
    });
  });
});
