import { describe, expect, it } from 'vitest';
import {
  MAX_DRAWN_SPEAKERS,
  clearSpeakerDraw,
  drawNextSpeaker,
  drawableIds,
  readSpeakerDraw,
  remainingSpeakers,
} from '../utils/speakerDraw';
import type { SpeakerDraw } from '../types';

/**
 * Drawing who answers the icebreaker next (docs/agents/content-library.md):
 * at random among the people connected who have not had a turn in this round,
 * nobody twice until everyone has gone. The draw is written on the session by
 * the facilitator (`speakerDraw`, protected by server/services/sessionGuard.js)
 * and read back by every client, an older or a crafted one included: whatever
 * it holds, it reads as a draw or as none, never as a crash.
 */

const draw = (currentId: string | null, drawnIds: string[], round = 1): SpeakerDraw => ({ currentId, drawnIds, round });

describe('reading a stored draw', () => {
  it('reads nothing, or anything malformed, as no draw', () => {
    for (const value of [undefined, null, 'alice', 42, [], { drawnIds: 'alice' }, { currentId: 5, drawnIds: [], round: 1 }]) {
      expect(readSpeakerDraw(value), JSON.stringify(value)).toBeNull();
    }
  });

  it('keeps a well-formed draw as it is', () => {
    expect(readSpeakerDraw(draw('bob', ['alice', 'bob'], 2))).toEqual(draw('bob', ['alice', 'bob'], 2));
    expect(readSpeakerDraw(draw(null, [], 3))).toEqual(draw(null, [], 3));
  });

  it('drops what is not an id, repeats, and anything past the cap, and repairs the round', () => {
    const stored = { currentId: 'bob', drawnIds: ['alice', 7, '', 'alice', 'bob', { id: 'x' }], round: -4 };
    expect(readSpeakerDraw(stored)).toEqual(draw('bob', ['alice', 'bob'], 1));
    const many = Array.from({ length: MAX_DRAWN_SPEAKERS + 20 }, (_, index) => `user-${index}`);
    expect(readSpeakerDraw({ currentId: null, drawnIds: many, round: 1 })?.drawnIds).toHaveLength(MAX_DRAWN_SPEAKERS);
    // A current speaker the list lacks has had their turn all the same.
    expect(readSpeakerDraw({ currentId: 'zed', drawnIds: ['alice'], round: 1 })).toEqual(draw('zed', ['alice', 'zed'], 1));
  });
});

describe('who can be drawn', () => {
  const people = [{ id: 'fac' }, { id: 'bob' }, { id: 'cy' }, { id: 'dee' }];

  it('is everyone listed who is connected and not marked as having left, in the order listed', () => {
    // Dee closed her tab; Cy is still connected, but the facilitator marked her as having left.
    expect(drawableIds(people, ['cy'], new Set(['cy', 'bob', 'fac']))).toEqual(['fac', 'bob']);
  });

  it('reads a retro with no one marked as having left as everyone connected', () => {
    expect(drawableIds(people, undefined, new Set(['bob', 'dee']))).toEqual(['bob', 'dee']);
  });

  it('never draws someone connected whom the session does not list: the screens could not name them', () => {
    expect(drawableIds([{ id: 'fac' }], [], new Set(['fac', 'stranger']))).toEqual(['fac']);
  });

  it('draws nobody when nobody listed is connected', () => {
    expect(drawableIds(people, [], new Set())).toEqual([]);
  });
});

describe('who is left to draw', () => {
  it('is everyone connected who has not had a turn in this round', () => {
    expect(remainingSpeakers(null, ['alice', 'bob', 'carol'])).toEqual(['alice', 'bob', 'carol']);
    expect(remainingSpeakers(draw('bob', ['alice', 'bob']), ['alice', 'bob', 'carol'])).toEqual(['carol']);
    // Someone who left after their turn is simply no longer in the pool.
    expect(remainingSpeakers(draw('bob', ['alice', 'bob']), ['bob', 'carol', 'dan'])).toEqual(['carol', 'dan']);
  });
});

describe('drawing the next person', () => {
  it('draws at random among those left, and records the turn', () => {
    const eligible = ['alice', 'bob', 'carol'];
    expect(drawNextSpeaker(null, eligible, () => 0)).toEqual(draw('alice', ['alice']));
    expect(drawNextSpeaker(null, eligible, () => 0.999)).toEqual(draw('carol', ['carol']));
    expect(drawNextSpeaker(draw('alice', ['alice']), eligible, () => 0)).toEqual(draw('bob', ['alice', 'bob']));
  });

  it('draws nobody twice until everyone has had a turn', () => {
    const eligible = ['alice', 'bob', 'carol', 'dan'];
    let state: SpeakerDraw | null = null;
    const seen: string[] = [];
    for (let turn = 0; turn < eligible.length; turn++) {
      state = drawNextSpeaker(state, eligible, () => 0.6);
      seen.push(state!.currentId!);
    }
    expect([...seen].sort()).toEqual([...eligible].sort());
    expect(state!.round).toBe(1);
  });

  it('starts a new round once everyone has gone, without drawing the last one first', () => {
    const eligible = ['alice', 'bob'];
    const next = drawNextSpeaker(draw('bob', ['alice', 'bob']), eligible, () => 0.999);
    expect(next).toEqual(draw('alice', ['alice'], 2));
  });

  it('draws someone who joined mid-round in this round', () => {
    expect(drawNextSpeaker(draw('alice', ['alice']), ['alice', 'erin'], () => 0)).toEqual(draw('erin', ['alice', 'erin']));
  });

  it('changes nothing when nobody is connected to draw from', () => {
    const before = draw('alice', ['alice']);
    expect(drawNextSpeaker(before, [], () => 0)).toEqual(before);
    expect(drawNextSpeaker(null, [], () => 0)).toBeNull();
  });

  it('never keeps more turns than the cap, however long the session', () => {
    const eligible = Array.from({ length: MAX_DRAWN_SPEAKERS + 5 }, (_, index) => `user-${index}`);
    const full = draw('user-0', eligible.slice(0, MAX_DRAWN_SPEAKERS));
    expect(drawNextSpeaker(full, eligible, () => 0)!.drawnIds.length).toBeLessThanOrEqual(MAX_DRAWN_SPEAKERS);
  });
});

describe('starting over', () => {
  it('clears the name and the turns, in a round of its own', () => {
    expect(clearSpeakerDraw(draw('bob', ['alice', 'bob'], 2))).toEqual(draw(null, [], 3));
    expect(clearSpeakerDraw(null)).toEqual(draw(null, [], 1));
  });
});
