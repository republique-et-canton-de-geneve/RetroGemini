import { describe, it, expect } from 'vitest';
import type { Group, RetroSession, Ticket } from '../types';
import { countAllVotes, resetAllVotes, voteRoundOf, votesToPlaceBeforeFinishing } from '../utils/voteOptions';

/**
 * The vote options of a retrospective (utils/voteOptions.ts): "I'm finished"
 * waiting until every vote is placed, and the facilitator's reset of
 * everyone's votes.
 */

const ticket = (id: string, votes: string[], groupId: string | null = null): Ticket => ({
  id, colId: 'col', text: `Card ${id}`, authorId: 'alice', groupId, votes,
});
const group = (id: string, votes: string[]): Group => ({ id, title: `Group ${id}`, colId: 'col', votes });

const session = (overrides: Partial<RetroSession> = {}): RetroSession => ({
  id: 's1',
  teamId: 'team',
  name: 'Retro',
  date: '2026-12-20',
  status: 'IN_PROGRESS',
  phase: 'VOTE',
  icebreakerQuestion: '',
  columns: [],
  settings: {
    isAnonymous: false, maxVotes: 3, oneVotePerTicket: false, revealBrainstorm: true, revealHappiness: false, revealRoti: false,
    timerSeconds: 0, timerRunning: false, timerInitial: 0,
  },
  tickets: [ticket('a', ['bob', 'bob']), ticket('b', ['alice'], 'g'), ticket('c', [])],
  groups: [group('g', ['alice', 'carol'])],
  actions: [{ id: 'p', text: 'Fix it', assigneeId: null, done: false, type: 'proposal', proposalVotes: { bob: 'up' } }],
  happiness: { bob: 4 },
  roti: { bob: 5 },
  finishedUsers: ['bob', 'carol'],
  autoFinishedUsers: ['bob'],
  ...overrides,
});

describe('votesToPlaceBeforeFinishing', () => {
  const on = { mustCastAllVotes: true };

  it('asks for nothing while the facilitator has not asked for every vote', () => {
    expect(votesToPlaceBeforeFinishing({}, 3)).toBe(0);
    expect(votesToPlaceBeforeFinishing({ mustCastAllVotes: false }, 3)).toBe(0);
  });

  it('is the votes the person can still place, once it is asked', () => {
    expect(votesToPlaceBeforeFinishing(on, 3)).toBe(3);
    expect(votesToPlaceBeforeFinishing(on, 1)).toBe(1);
  });

  it('asks for nothing once every vote is placed, or none can be', () => {
    expect(votesToPlaceBeforeFinishing(on, 0)).toBe(0);
    expect(votesToPlaceBeforeFinishing(on, -2)).toBe(0);
    expect(votesToPlaceBeforeFinishing(on, null)).toBe(0);
  });

  // "Every vote" has no end with unlimited votes: the option holds only while
  // votes are limited.
  it('asks for nothing with unlimited votes', () => {
    expect(votesToPlaceBeforeFinishing({ ...on, unlimitedVotes: true }, 3)).toBe(0);
    expect(votesToPlaceBeforeFinishing(on, Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('resetAllVotes', () => {
  it('takes back every vote on the cards and the groups, a grouped card’s own included', () => {
    const retro = session();
    resetAllVotes(retro);
    expect(retro.tickets.map((t) => t.votes)).toEqual([[], [], []]);
    expect(retro.groups.map((g) => g.votes)).toEqual([[]]);
  });

  it('clears every finished mark, the automatic ones too', () => {
    const retro = session();
    resetAllVotes(retro);
    expect(retro.finishedUsers).toEqual([]);
    expect(retro.autoFinishedUsers).toEqual([]);
  });

  it('moves the vote round on by one, from none on a retro from before it', () => {
    const retro = session();
    resetAllVotes(retro);
    expect(retro.voteRound).toBe(1);
    resetAllVotes(retro);
    expect(retro.voteRound).toBe(2);
    const odd = session({ voteRound: 'x' as unknown as number });
    resetAllVotes(odd);
    expect(odd.voteRound).toBe(1);
  });

  it('leaves everything else as it was: the cards, the proposals’ votes, the moods', () => {
    const before = session();
    const retro = structuredClone(before);
    resetAllVotes(retro);
    expect(retro.tickets.map(({ votes: _votes, ...rest }) => rest)).toEqual(before.tickets.map(({ votes: _votes, ...rest }) => rest));
    expect(retro.groups.map(({ votes: _votes, ...rest }) => rest)).toEqual(before.groups.map(({ votes: _votes, ...rest }) => rest));
    expect(retro.actions).toEqual(before.actions);
    expect(retro.happiness).toEqual(before.happiness);
    expect(retro.roti).toEqual(before.roti);
    expect(retro.settings).toEqual(before.settings);
    expect(retro.phase).toBe('VOTE');
  });
});

describe('voteRoundOf', () => {
  it('is 0 for a retro from before the reset, and for any value that is no count', () => {
    expect(voteRoundOf({})).toBe(0);
    for (const value of [-1, 2.5, Number.NaN, Number.POSITIVE_INFINITY, '3', null, {}]) {
      expect(voteRoundOf({ voteRound: value as number }), String(value)).toBe(0);
    }
  });

  it('is the stored count', () => {
    expect(voteRoundOf({ voteRound: 0 })).toBe(0);
    expect(voteRoundOf({ voteRound: 4 })).toBe(4);
  });
});

describe('countAllVotes', () => {
  it('counts every vote a reset takes back, stacked votes one by one', () => {
    expect(countAllVotes(session())).toBe(5);
    expect(countAllVotes(session({ tickets: [], groups: [] }))).toBe(0);
  });
});
