import { describe, expect, it } from 'vitest';
import {
  actionDueDate,
  actionPriority,
  buildHealthCheckSummary,
  buildRetroSummary,
  columnEntryOrder,
  discussTopicOrder,
  isSummaryReady,
  summaryParticipants
} from '../utils/sessionSummary.js';
import { discussTopics } from '../components/session/discussTopics';
import { getColumnEntries } from '../utils/retroColumnOrder';
import { ROTI_FOLLOW_UP_LINK_ID } from '../components/session/retroConstants';
import type { RetroSession, HealthCheckSession, Team } from '../types';

/**
 * The summary of a session as data (docs/agents/export-share.md): what the
 * downloads, the print view and the summary e-mail all render. Its promise is
 * anonymity: whatever the settings, nothing says who wrote, voted or rated what.
 */

const team = {
  id: 'team-1',
  name: 'Platform',
  members: [
    { id: 'ada', name: 'Ada', color: 'bg-indigo-500', role: 'facilitator', email: 'ada@example.org' },
    { id: 'bob', name: 'Bob', color: 'bg-rose-500', role: 'participant' }
  ],
  archivedMembers: [{ id: 'old', name: 'Olga', color: 'bg-slate-500', role: 'participant' }],
  retrospectives: [],
  globalActions: []
} as unknown as Team;

const retro = (overrides: Partial<RetroSession> = {}): RetroSession => ({
  id: 'retro-1',
  teamId: 'team-1',
  name: 'Sprint 42',
  date: '20/12/2026',
  status: 'IN_PROGRESS',
  phase: 'REVIEW',
  participants: [
    { id: 'ada', name: 'Ada', color: 'x', role: 'facilitator' },
    { id: 'bob', name: 'Bob', color: 'x', role: 'participant' },
    { id: 'cy', name: 'Cy', color: 'x', role: 'participant' }
  ],
  leftUsers: ['cy'],
  columns: [
    { id: 'well', title: 'Went well', color: '', border: '', icon: '', text: '', ring: '' },
    { id: 'better', title: 'To improve', color: '', border: '', icon: '', text: '', ring: '' }
  ],
  settings: {
    isAnonymous: false,
    maxVotes: 5,
    oneVotePerTicket: false,
    revealBrainstorm: true,
    revealHappiness: true,
    revealRoti: true
  },
  icebreakerQuestion: '',
  tickets: [
    { id: 't1', colId: 'well', text: 'Faster CI', authorId: 'ada', groupId: 'g1', votes: [] },
    { id: 't2', colId: 'well', text: 'Pairing', authorId: 'bob', groupId: null, votes: ['ada', 'bob'] },
    { id: 't3', colId: 'well', text: 'Flaky tests', authorId: 'bob', groupId: 'g1', votes: [], originColId: 'better' },
    { id: 't4', colId: 'better', text: 'Long meetings', authorId: 'cy', groupId: null, votes: [] }
  ],
  groups: [{ id: 'g1', title: 'Tooling', colId: 'well', votes: ['ada', 'bob', 'bob'] }],
  actions: [
    { id: 'a1', text: 'Upgrade the runners', assigneeId: 'ada', done: false, type: 'new', linkedTicketId: 'g1', proposalVotes: {} },
    { id: 'a2', text: 'Pair on Fridays', assigneeId: null, done: true, type: 'new', linkedTicketId: 't2', proposalVotes: {} },
    { id: 'a3', text: 'Shorter retro', assigneeId: 'ghost', done: false, type: 'new', linkedTicketId: ROTI_FOLLOW_UP_LINK_ID, proposalVotes: {} },
    { id: 'p1', text: 'A proposal', assigneeId: null, done: false, type: 'proposal', proposalVotes: { ada: 'up' } },
    { id: 'prev', text: 'An older action', assigneeId: null, done: false, type: 'prev', proposalVotes: {} },
    { id: 'blank', text: '   ', assigneeId: null, done: false, type: 'new', proposalVotes: {} }
  ],
  happiness: { ada: 4, bob: 3, cy: 1 },
  roti: { ada: 5, bob: 4, cy: 1 },
  reviewSummary: '  We shipped.  ',
  ...overrides
} as RetroSession);

describe('when a session has a summary', () => {
  it('is from the Review step on, or once closed', () => {
    expect(isSummaryReady('retrospective', retro({ phase: 'REVIEW' }))).toBe(true);
    expect(isSummaryReady('retrospective', retro({ phase: 'CLOSE' }))).toBe(true);
    expect(isSummaryReady('retrospective', retro({ phase: 'BRAINSTORM', status: 'CLOSED' }))).toBe(true);
    expect(isSummaryReady('retrospective', retro({ phase: 'DISCUSS' }))).toBe(false);
    expect(isSummaryReady('healthCheck', { phase: 'SURVEY', status: 'IN_PROGRESS' })).toBe(false);
    expect(isSummaryReady('healthCheck', { phase: 'REVIEW', status: 'IN_PROGRESS' })).toBe(true);
  });

  it('is never for an open board, nor for what is not a session', () => {
    expect(isSummaryReady('retrospective', retro({ phase: 'OPEN_BOARD' as RetroSession['phase'], status: 'CLOSED' }))).toBe(false);
    expect(isSummaryReady('retrospective', null)).toBe(false);
    expect(isSummaryReady('healthCheck', 'session')).toBe(false);
  });
});

describe('the summary of a retrospective', () => {
  it('names the session, its team, its date and its participants', () => {
    const summary = buildRetroSummary(retro(), team);
    expect(summary).toMatchObject({
      kind: 'retrospective',
      name: 'Sprint 42',
      date: '20/12/2026',
      teamName: 'Platform',
      anonymous: false,
      participantCount: 3,
      participantNames: ['Ada', 'Bob', 'Cy']
    });
  });

  it('counts each person once and skips what is not a person', () => {
    expect(summaryParticipants([
      { id: 'a', name: 'Ada' },
      { id: 'a', name: 'Ada again' },
      { id: 'b', name: ' ada ' },
      { id: 'c', name: 'Cy' },
      { id: 7, name: 'Not a person' },
      'nobody',
      null
    ])).toEqual(['Ada', 'Cy']);
    expect(summaryParticipants('not a list')).toEqual([]);
  });

  it('gives the board in its order: groups with their cards, loose cards, votes and the column a card came from', () => {
    const [well, better] = buildRetroSummary(retro(), team).columns;
    expect(well.title).toBe('Went well');
    expect(well.entries).toEqual([
      {
        kind: 'group',
        group: {
          title: 'Tooling',
          votes: 3,
          cards: [
            { text: 'Faster CI', votes: 0, fromColumn: null },
            { text: 'Flaky tests', votes: 0, fromColumn: 'To improve' }
          ]
        }
      },
      { kind: 'card', card: { text: 'Pairing', votes: 2, fromColumn: null } }
    ]);
    expect(better.entries).toEqual([{ kind: 'card', card: { text: 'Long meetings', votes: 0, fromColumn: null } }]);
  });

  it('lists the topics with a vote or an action, most voted first, with the actions decided on each', () => {
    const { topics } = buildRetroSummary(retro(), team);
    expect(topics.map((topic) => [topic.text, topic.votes, topic.actions.map((action) => action.text)])).toEqual([
      ['Tooling', 3, ['Upgrade the runners']],
      ['Pairing', 2, ['Pair on Fridays']]
    ]);
  });

  it('puts an action decided on a card a group took in since under the group', () => {
    const session = retro();
    session.actions = [{ ...session.actions[0], linkedTicketId: 't1' }];
    expect(buildRetroSummary(session, team).topics[0].actions.map((action) => action.text)).toEqual(['Upgrade the runners']);
  });

  it('lists the decided actions only, with assignee, status and topic, and no proposal nor previous action', () => {
    const { actions } = buildRetroSummary(retro(), team);
    expect(actions).toEqual([
      { text: 'Upgrade the runners', assignee: 'Ada', assigneeMissing: false, done: false, priority: null, dueDate: null, topic: 'Tooling', rotiFollowUp: false },
      { text: 'Pair on Fridays', assignee: null, assigneeMissing: false, done: true, priority: null, dueDate: null, topic: 'Pairing', rotiFollowUp: false },
      { text: 'Shorter retro', assignee: null, assigneeMissing: true, done: false, priority: null, dueDate: null, topic: null, rotiFollowUp: true }
    ]);
  });

  it('reads an action priority and due date when they are there, and ignores anything else', () => {
    expect(actionPriority({ priority: 'high' })).toBe('high');
    expect(actionPriority({ priority: 'urgent' })).toBeNull();
    expect(actionPriority(null)).toBeNull();
    expect(actionDueDate({ dueDate: '2027-01-15' })).toBe('2027-01-15');
    expect(actionDueDate({ dueDate: '2027-02-30' })).toBeNull();
    expect(actionDueDate({ dueDate: '15.01.2027' })).toBeNull();
    expect(actionDueDate({ dueDate: 20270115 })).toBeNull();
    expect(actionDueDate(undefined)).toBeNull();

    const session = retro();
    session.actions = [{ ...session.actions[0], priority: 'low', dueDate: '2027-03-01' } as RetroSession['actions'][number]];
    expect(buildRetroSummary(session, team).actions[0]).toMatchObject({ priority: 'low', dueDate: '2027-03-01' });
  });

  it('names an assignee the roster archived, or a guest of the session', () => {
    const session = retro({
      participants: [{ id: 'guest', name: 'Gina', color: 'x', role: 'participant' }]
    });
    session.actions = [
      { ...session.actions[0], assigneeId: 'old' },
      { ...session.actions[1], assigneeId: 'guest' }
    ];
    expect(buildRetroSummary(session, team).actions.map((action) => action.assignee)).toEqual(['Olga', 'Gina']);
  });

  it('gives the revealed happiness and ROTI averages, without the people who left', () => {
    const summary = buildRetroSummary(retro(), team);
    expect(summary.mood).toEqual({ average: 3.5, votes: 2 });
    expect(summary.roti).toEqual({ average: 4.5, votes: 2 });
  });

  it('gives no score the room has not revealed, and none without a vote', () => {
    const hidden = retro();
    hidden.settings = { ...hidden.settings, revealHappiness: false, revealRoti: false };
    expect(buildRetroSummary(hidden, team)).toMatchObject({ mood: null, roti: null });
    expect(buildRetroSummary(retro({ roti: { ada: 9 } as Record<string, number>, happiness: {} }), team)).toMatchObject({ mood: null, roti: null });
  });

  it('keeps the Review summary text', () => {
    expect(buildRetroSummary(retro(), team).reviewSummary).toBe('We shipped.');
    expect(buildRetroSummary(retro({ reviewSummary: undefined }), team).reviewSummary).toBe('');
  });

  it('survives a session whose lists are not lists and a missing team', () => {
    const broken = { name: 'Broken', tickets: 'x', groups: null, columns: [{ id: 'c', title: 'Col' }, 'junk'], actions: {} };
    const summary = buildRetroSummary(broken);
    expect(summary).toMatchObject({ name: 'Broken', teamName: '', participantCount: 0, topics: [], actions: [], mood: null, roti: null });
    expect(summary.columns).toEqual([{ title: 'Col', entries: [] }]);
    expect(buildRetroSummary(null).name).toBe('');
  });
});

describe('anonymity is a promise', () => {
  const anonymous = () => {
    const session = retro();
    session.settings = { ...session.settings, isAnonymous: true };
    return session;
  };

  it('gives the number of participants of an anonymous session, never their names', () => {
    const summary = buildRetroSummary(anonymous(), team);
    expect(summary.anonymous).toBe(true);
    expect(summary.participantCount).toBe(3);
    expect(summary.participantNames).toEqual([]);
  });

  it('never carries an author, a voter or a proposal vote, whatever the settings', () => {
    for (const session of [retro(), anonymous()]) {
      const text = JSON.stringify(buildRetroSummary(session, team));
      // The voters and authors are ids; Cy wrote a card and voted, and left.
      expect(text).not.toContain('authorId');
      expect(text).not.toContain('"cy"');
      expect(text).not.toContain('proposalVotes');
      expect(text).not.toContain('"votes":[');
    }
    expect(JSON.stringify(buildRetroSummary(anonymous(), team))).not.toContain('Cy');
  });
});

describe('the summary of a health check', () => {
  const healthCheck = (overrides: Partial<HealthCheckSession> = {}): HealthCheckSession => ({
    id: 'hc-1',
    teamId: 'team-1',
    name: 'Q4 health',
    date: '20/12/2026',
    status: 'CLOSED',
    phase: 'CLOSE',
    templateId: 'team_health_en',
    templateName: 'Team health',
    dimensions: [
      { id: 'd1', name: 'Ownership', goodDescription: '', badDescription: '' },
      { id: 'd2', name: 'Speed', goodDescription: '', badDescription: '' }
    ],
    participants: [
      { id: 'ada', name: 'Ada', color: 'x', role: 'facilitator' },
      { id: 'bob', name: 'Bob', color: 'x', role: 'participant' }
    ],
    settings: { isAnonymous: true, revealRoti: true },
    ratings: {
      ada: { d1: { rating: 4, comment: 'Zebra comment' }, d2: { rating: 2 } },
      bob: { d1: { rating: 5, comment: 'Apple comment' }, d2: { comment: 'No score here' } },
      cy: { d1: { rating: 7 }, d2: 'junk' }
    },
    actions: [
      { id: 'a1', text: 'Own the backlog', assigneeId: 'bob', done: false, type: 'new', linkedTicketId: 'd1', proposalVotes: {} },
      { id: 'a2', text: 'General action', assigneeId: null, done: true, type: 'new', proposalVotes: {} },
      { id: 'p1', text: 'Proposal', assigneeId: null, done: false, type: 'proposal', linkedTicketId: 'd1', proposalVotes: {} }
    ],
    roti: { ada: 3, bob: 4 },
    ...overrides
  } as unknown as HealthCheckSession);

  it('gives each dimension its average, the count of each score and its comments without authors', () => {
    const summary = buildHealthCheckSummary(healthCheck(), team);
    expect(summary).toMatchObject({ kind: 'healthCheck', name: 'Q4 health', templateName: 'Team health', teamName: 'Platform', anonymous: true, participantCount: 2, participantNames: [] });
    expect(summary.dimensions[0]).toEqual({
      name: 'Ownership',
      score: { average: 4.5, votes: 2 },
      counts: [0, 0, 0, 1, 1],
      comments: ['Apple comment', 'Zebra comment'],
      actions: [{ text: 'Own the backlog', assignee: 'Bob', assigneeMissing: false, done: false, priority: null, dueDate: null, topic: 'Ownership', rotiFollowUp: false }]
    });
    expect(summary.dimensions[1]).toMatchObject({ name: 'Speed', score: { average: 2, votes: 1 }, counts: [0, 1, 0, 0, 0], comments: ['No score here'], actions: [] });
  });

  it('lists every decided action with its dimension, and the revealed ROTI', () => {
    const summary = buildHealthCheckSummary(healthCheck(), team);
    expect(summary.actions.map((action) => [action.text, action.topic])).toEqual([
      ['Own the backlog', 'Ownership'],
      ['General action', null]
    ]);
    expect(summary.roti).toEqual({ average: 3.5, votes: 2 });
    expect(buildHealthCheckSummary(healthCheck({ settings: { isAnonymous: false, revealRoti: false } }), team).roti).toBeNull();
  });

  it('flags an action decided on the ROTI as a retrospective does', () => {
    // HealthCheckSession writes it with the retrospective's link id.
    const followUp = { id: 'r1', text: 'Shorter sessions', assigneeId: null, done: false, type: 'new', linkedTicketId: ROTI_FOLLOW_UP_LINK_ID, proposalVotes: {} };
    const summary = buildHealthCheckSummary(healthCheck({ actions: [followUp] } as Partial<HealthCheckSession>), team);
    expect(summary.actions).toEqual([
      { text: 'Shorter sessions', assignee: null, assigneeMissing: false, done: false, priority: null, dueDate: null, topic: null, rotiFollowUp: true }
    ]);
    expect(summary.dimensions.map((dimension) => dimension.actions)).toEqual([[], []]);
    expect(summary.actions).toEqual(buildRetroSummary(retro({ actions: [followUp] } as Partial<RetroSession>), team).actions);
  });

  it('never carries a rater, whatever the settings', () => {
    const text = JSON.stringify(buildHealthCheckSummary(healthCheck({ settings: { isAnonymous: false, revealRoti: true } }), team));
    expect(text).not.toContain('"ada"');
    expect(text).not.toContain('"bob"');
    expect(text).not.toContain('ratings');
  });

  it('gives a dimension nobody rated no score', () => {
    const summary = buildHealthCheckSummary(healthCheck({ ratings: {} }), team);
    expect(summary.dimensions[0]).toMatchObject({ score: null, counts: [0, 0, 0, 0, 0], comments: [] });
    expect(buildHealthCheckSummary(undefined).dimensions).toEqual([]);
  });
});

describe('the orders the summary re-states for the server', () => {
  // Tied votes, a group with no anchor, a group anchored on a later card, a
  // group with no card: every rule of both orders.
  const session = retro({
    tickets: [
      { id: 'x1', colId: 'well', text: 'one', authorId: 'a', groupId: null, votes: ['a'] },
      { id: 'x2', colId: 'well', text: 'two', authorId: 'a', groupId: 'gB', votes: [] },
      { id: 'x3', colId: 'well', text: 'three', authorId: 'a', groupId: null, votes: ['a', 'b'] },
      { id: 'x4', colId: 'well', text: 'four', authorId: 'a', groupId: 'gA', votes: [] },
      { id: 'x5', colId: 'better', text: 'five', authorId: 'a', groupId: null, votes: ['a'] }
    ],
    groups: [
      { id: 'gA', title: 'A', colId: 'well', votes: ['a', 'b'], anchorTicketId: 'x4' },
      { id: 'gB', title: 'B', colId: 'well', votes: ['a'] },
      { id: 'gC', title: 'C', colId: 'well', votes: [] }
    ]
  });

  it('orders the Discuss topics as discussTopics does', () => {
    expect(discussTopicOrder(session.tickets as never, session.groups as never).map((topic) => topic.id)).toEqual(
      discussTopics(session).map((topic) => topic.id)
    );
  });

  it('orders a column as the board does', () => {
    for (const column of session.columns) {
      expect(columnEntryOrder(session.tickets as never, session.groups as never, column.id).map((entry) =>
        entry.kind === 'card' ? entry.ticket.id : entry.group.id
      )).toEqual(getColumnEntries(session, column.id).map((entry) => (entry.kind === 'ticket' ? entry.ticket.id : entry.group.id)));
    }
  });
});
