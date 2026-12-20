import type { ActionItem, HealthCheckSession, RetroSession, Team, Ticket } from '../../types';

/**
 * A team with known sessions and actions, dated around 20 December 2026, for
 * the Insights tab's tests (`insightsModel.test.ts`, `insightsTab.test.tsx`).
 * It holds the edge cases the tab has to read well: an action with no date,
 * an anonymous session, an open board, a session in progress, a health check
 * with no ratings, a ROTI not revealed yet.
 */

export const NOW = new Date(2026, 11, 20, 12, 0, 0);
export const DAY = 86_400_000;

/** An instant at midday UTC on a day, so that the day is the same in every time zone from UTC-11 to UTC+11. */
export const at = (isoDay: string) => `${isoDay}T12:00:00.000Z`;

export const action = (overrides: Partial<ActionItem> & { id: string }): ActionItem => ({
  text: `Action ${overrides.id}`,
  assigneeId: null,
  done: false,
  type: 'new',
  proposalVotes: {},
  ...overrides
});

export const ticket = (id: string, text: string, authorId = 'u1'): Ticket => ({
  id,
  colId: 'c1',
  text,
  authorId,
  groupId: null,
  votes: []
});

export const retro = (overrides: Partial<RetroSession> & { id: string }): RetroSession => ({
  teamId: 'team-1',
  name: overrides.id,
  date: '1/1/2026',
  status: 'CLOSED',
  phase: 'CLOSE',
  icebreakerQuestion: '',
  columns: [],
  templateLanguage: 'en',
  settings: {
    isAnonymous: false,
    maxVotes: 5,
    oneVotePerTicket: false,
    revealBrainstorm: false,
    revealHappiness: false,
    revealRoti: false,
    timerSeconds: 0,
    timerRunning: false,
    timerInitial: 0
  },
  tickets: [],
  groups: [],
  actions: [],
  happiness: {},
  roti: {},
  finishedUsers: [],
  ...overrides
});

export const healthCheck = (overrides: Partial<HealthCheckSession> & { id: string }): HealthCheckSession => ({
  teamId: 'team-1',
  name: overrides.id,
  date: '1/1/2026',
  status: 'CLOSED',
  phase: 'CLOSE',
  templateId: 'team_health_en',
  templateName: 'Team health',
  dimensions: [{ id: 'd1', name: 'Speed', goodDescription: '', badDescription: '' }],
  settings: { isAnonymous: false, revealRoti: false },
  ratings: {},
  actions: [],
  roti: {},
  finishedUsers: [],
  ...overrides
});

export const people = (...ids: string[]) => ids.map((id) => ({ id, name: id, color: 'bg-indigo-500', role: 'participant' as const }));

/** Sprint 10: closed, English, three cards, its mood never revealed (read because it is closed). */
export const sprint10 = retro({
  id: 'sprint-10',
  name: 'Sprint 10',
  date: '9/15/2026',
  participants: people('u1', 'u2', 'u3'),
  happiness: { u1: 4, u2: 5 },
  roti: { u1: 4, u2: 3, u3: 5 },
  tickets: [
    ticket('t1', 'The deploy pipeline is slow', 'u1'),
    ticket('t2', 'Deploy on Fridays is scary!', 'u2'),
    ticket('t3', 'Great pairing on the deploy scripts', 'u3')
  ],
  actions: [
    action({
      id: 'a1',
      createdAt: at('2026-09-15'),
      done: true,
      closedAt: at('2026-09-20'),
      impactRatings: { u1: 3, u2: 2 }
    }),
    action({ id: 'a2', type: 'proposal', createdAt: at('2026-09-15') })
  ]
});

/** Sprint 11: closed, French, anonymous; its date written the Swiss way; a legacy action with no createdAt. */
export const sprint11 = retro({
  id: 'sprint-11',
  name: 'Sprint 11',
  date: '15.10.2026',
  templateLanguage: 'fr',
  settings: { ...sprint10.settings, isAnonymous: true },
  participants: people('u1', 'u2'),
  roti: { u1: 5, u2: 4 },
  tickets: [ticket('t4', 'Le déploiement est trop lent'), ticket('t5', "L'équipe a bien collaboré sur le déploiement", 'u2')],
  actions: [action({ id: 'b1', done: true, closedAt: at('2026-10-20') })]
});

/** Sprint 12: in progress, in Brainstorm with its cards hidden; its ROTI not revealed, its mood revealed. */
export const sprint12 = retro({
  id: 'sprint-12',
  name: 'Sprint 12',
  date: '11/30/2026',
  status: 'IN_PROGRESS',
  phase: 'BRAINSTORM',
  settings: { ...sprint10.settings, revealHappiness: true },
  participants: people('u1', 'u2', 'u3', 'u4'),
  happiness: { u1: 3 },
  roti: { u1: 2 },
  tickets: [ticket('t6', 'Secret hidden words', 'u1'), ticket('t7', 'More hidden words', 'u4')]
});

/** An open board whose cards everyone reads. */
export const leanCoffee = retro({
  id: 'lean-coffee',
  name: 'Lean coffee',
  date: '12/1/2026',
  status: 'IN_PROGRESS',
  phase: 'OPEN_BOARD',
  settings: { ...sprint10.settings, revealBrainstorm: true },
  participants: people('u1', 'u2', 'u3', 'u4', 'u5', 'u6'),
  tickets: [ticket('t8', 'Deploy pipeline 2 times faster'), ticket('t9', 'Pipeline docs')]
});

/** A retrospective of January, outside the last six months. */
export const sprint1 = retro({
  id: 'sprint-1',
  name: 'Sprint 1',
  date: '1/10/2026',
  participants: people('u1'),
  roti: { u1: 1 },
  tickets: [ticket('t10', 'Kickoff retrospective')]
});

/** A closed health check: one rater is not in its participant list; its ROTI never revealed (read because it is closed). */
export const healthQ4 = healthCheck({
  id: 'health-q4',
  name: 'Health Q4',
  date: '11/5/2026',
  participants: people('u1', 'u2'),
  ratings: { u1: { d1: { rating: 4 } }, u2: { d1: { rating: 2 } }, u5: { d1: { rating: 3 } } },
  roti: { u1: 3, u2: 4 },
  actions: [action({ id: 'h1', createdAt: at('2026-11-05'), done: true, closedAt: at('2026-11-12') })]
});

/** A health check just started: nobody joined, nobody rated. */
export const healthEmpty = healthCheck({
  id: 'health-empty',
  name: 'Health empty',
  date: '12/10/2026',
  status: 'IN_PROGRESS',
  phase: 'SURVEY',
  participants: []
});

export const globalActions: ActionItem[] = [
  action({ id: 'g1', createdAt: at('2026-10-01') }),
  action({ id: 'g2', createdAt: at('2026-12-15') }),
  action({ id: 'g3' }),
  action({ id: 'g4', createdAt: at('2026-08-01'), done: true })
];

export const insightsTeam = (overrides: Partial<Team> = {}): Team => ({
  id: 'team-1',
  name: 'Platform',
  passwordHash: 'hash',
  members: [],
  customTemplates: [],
  // Newest first, as the record keeps them.
  retrospectives: [leanCoffee, sprint12, sprint11, sprint10, sprint1],
  healthChecks: [healthEmpty, healthQ4],
  globalActions,
  ...overrides
});
