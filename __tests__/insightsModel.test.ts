import { describe, expect, it } from 'vitest';
import { computeInsights, type Insights } from '../components/dashboard/insights/insightsModel';
import { periodStart } from '../components/dashboard/insights/insightsPeriod';
import {
  cardsShownToEveryone,
  healthCheckParticipantCount,
  moodShown,
  retroParticipantCount,
  rotiShown
} from '../components/dashboard/insights/insightsSessions';
import {
  action,
  at,
  DAY,
  globalActions,
  healthEmpty,
  healthQ4,
  insightsTeam as team,
  leanCoffee,
  NOW,
  people,
  retro,
  sprint1,
  sprint10,
  sprint12
} from './helpers/insightsFixture';
import type { Team } from '../types';

/**
 * Every number of the Insights tab comes from `computeInsights`, a pure
 * function of the team record the dashboard already holds, a period and the
 * day it is read, here 20 December 2026. The fixture team
 * (helpers/insightsFixture.ts) holds known sessions and actions, and the edge
 * cases the tab has to read well: an action with no date, an anonymous
 * session, an open board, a session in progress, a health check with no
 * ratings, a ROTI not revealed yet.
 */

const sixMonths = (): Insights => computeInsights(team(), '6m', NOW);

describe('the period', () => {
  it('starts on the first day of the month that many months before this one', () => {
    expect(periodStart('3m', NOW)).toEqual(new Date(2026, 8, 1));
    expect(periodStart('6m', NOW)).toEqual(new Date(2026, 5, 1));
    expect(periodStart('12m', NOW)).toEqual(new Date(2025, 11, 1));
    expect(periodStart('all', NOW)).toBeNull();
  });

  it('crosses a year at its start', () => {
    expect(periodStart('3m', new Date(2027, 1, 3))).toEqual(new Date(2026, 10, 1));
  });
});

describe('what each session shows everyone', () => {
  it('reads a ROTI once revealed, or once the session is finished', () => {
    expect(rotiShown(sprint10)).toBe(true);
    expect(rotiShown(sprint12)).toBe(false);
    expect(rotiShown({ ...sprint12, settings: { ...sprint12.settings, revealRoti: true } })).toBe(true);
    // Finished because it reached Close, whatever its stored status says.
    expect(rotiShown({ ...sprint12, phase: 'CLOSE' })).toBe(true);
    expect(rotiShown(healthEmpty)).toBe(false);
  });

  it('reads a mood once revealed, or once the retrospective is finished', () => {
    expect(moodShown(sprint10)).toBe(true);
    expect(moodShown(sprint12)).toBe(true);
    expect(moodShown({ ...sprint12, settings: { ...sprint12.settings, revealHappiness: false } })).toBe(false);
  });

  it('reads the cards everyone can read: from Group on, once revealed, or once finished', () => {
    expect(cardsShownToEveryone(sprint12)).toBe(false);
    expect(cardsShownToEveryone({ ...sprint12, phase: 'GROUP' })).toBe(true);
    expect(cardsShownToEveryone({ ...sprint12, settings: { ...sprint12.settings, revealBrainstorm: true } })).toBe(true);
    expect(cardsShownToEveryone(sprint10)).toBe(true);
    expect(cardsShownToEveryone(leanCoffee)).toBe(true);
    // A board with its cards hidden shows each person only their own.
    expect(cardsShownToEveryone({ ...leanCoffee, settings: { ...leanCoffee.settings, revealBrainstorm: false } })).toBe(false);
  });

  it('counts everyone who took part: listed, rated, voted a mood or a ROTI, or wrote a card', () => {
    expect(retroParticipantCount(sprint10)).toBe(3);
    expect(healthCheckParticipantCount(healthQ4)).toBe(3);
    expect(healthCheckParticipantCount(healthEmpty)).toBe(0);
    // A session from before the participant list: its contributions still say who was there.
    expect(retroParticipantCount({ ...sprint10, participants: undefined })).toBe(3);
  });
});

describe('the key figures of the last six months', () => {
  it('counts the retrospectives and health checks held, those in progress among them, and the open boards apart', () => {
    const insights = sixMonths();
    expect(insights.since).toEqual(new Date(2026, 5, 1).getTime());
    expect(insights.retrospectives).toEqual({ held: 3, inProgress: 1 });
    expect(insights.openBoards).toBe(1);
    expect(insights.healthChecks).toEqual({ held: 2, inProgress: 1 });
  });

  it('averages the participants over the sessions someone joined, open boards left out', () => {
    // Sprint 10: 3, Sprint 11: 2, Sprint 12: 4, Health Q4: 3; nobody joined Health empty.
    expect(sixMonths().participantsPerSession).toEqual({ average: 3, sessions: 4 });
  });

  it('averages the cards over the retrospectives that hold one, hidden cards counted', () => {
    // 3 + 2 + 2 cards over three retrospectives: 2.33, to one decimal.
    expect(sixMonths().cardsPerRetrospective).toEqual({ average: 2.3, retrospectives: 3 });
  });

  it('reads the actions created in the period, proposals left out, an undated one counted only for all time', () => {
    const { actions } = sixMonths();
    // a1, b1 (dated by its retrospective), h1, g1, g2, g4; g3 has no date at all.
    expect(actions.created).toBe(6);
    expect(actions.closed).toBe(4);
    expect(actions.closedShare).toBeCloseTo(4 / 6, 5);
    expect(actions.stillOpen).toBe(2);
    expect(actions.undated).toBe(1);
  });

  it('takes the median days open over the closed actions that carry both dates, and says how many it leaves out', () => {
    const { actions } = sixMonths();
    // a1: 15 → 20 September, 5 days; h1: 5 → 12 November, 7 days. b1 has no
    // createdAt, g4 no closedAt.
    expect(actions.medianDaysOpen).toBe(6);
    expect(actions.medianCount).toBe(2);
    expect(actions.medianLeftOut).toBe(2);
  });

  it('counts the open actions older than thirty days', () => {
    // g1, open since 1 October; g2 is five days old.
    expect(sixMonths().actions.openOver30Days).toBe(1);
  });

  it('counts every action open for more than thirty days, whatever the period, out of every action open today', () => {
    // Open since March: older than the six months, and the oldest of the backlog.
    const old = action({ id: 'old', createdAt: at('2026-03-01') });
    for (const period of ['3m', '6m', '12m', 'all'] as const) {
      const { actions } = computeInsights(team({ globalActions: [...globalActions, old] }), period, NOW);
      // g1 (1 October) and old; g2 is five days old, and g3 has no date to age it by.
      expect(actions.openOver30Days, period).toBe(2);
      // g1, g2, g3 and old, proposals left out.
      expect(actions.openNow, period).toBe(4);
    }
    // The cohort's own figures still add up: created = closed + still open.
    const { actions } = computeInsights(team({ globalActions: [...globalActions, old] }), '6m', NOW);
    expect(actions.created).toBe(actions.closed + actions.stillOpen);
  });
});

describe('the trends of the last six months', () => {
  it('draws the ROTI of each session that revealed it or is finished, in date order', () => {
    const { roti } = sixMonths().trends;
    expect(roti.points.map((point) => [point.sessionId, point.kind, point.value, point.count])).toEqual([
      ['sprint-10', 'retro', 4, 3],
      ['sprint-11', 'retro', 4.5, 2],
      ['health-q4', 'healthCheck', 3.5, 2]
    ]);
    // The average of the sessions' averages: each session weighs the same.
    expect(roti.average).toBe(4);
  });

  it('draws the mood of each retrospective that revealed it or is finished', () => {
    const { mood } = sixMonths().trends;
    expect(mood.points.map((point) => [point.sessionId, point.value, point.count])).toEqual([
      ['sprint-10', 4.5, 2],
      ['sprint-12', 3, 1]
    ]);
    expect(mood.average).toBe(3.8);
  });

  it('draws the participants of each session someone joined, in date order', () => {
    const { participants } = sixMonths().trends;
    expect(participants.points.map((point) => [point.sessionId, point.value])).toEqual([
      ['sprint-10', 3],
      ['sprint-11', 2],
      ['health-q4', 3],
      ['sprint-12', 4]
    ]);
  });

  it('draws the impact of the actions each retrospective is answerable for, while the team rates them', () => {
    const { impact } = sixMonths().trends;
    expect(sixMonths().impactEnabled).toBe(true);
    expect(impact.points.map((point) => [point.sessionId, point.value, point.count])).toEqual([['sprint-10', 2.5, 1]]);
    const off = computeInsights(team({ actionImpactRatingEnabled: false }), '6m', NOW);
    expect(off.impactEnabled).toBe(false);
    expect(off.trends.impact.points).toEqual([]);
  });

  it('counts the actions created and closed in each month of the period', () => {
    const insights = sixMonths();
    expect(insights.months.map((month) => [new Date(month.start).getMonth(), month.created, month.closed])).toEqual([
      [5, 0, 0],
      [6, 0, 0],
      [7, 1, 0],
      [8, 1, 1],
      [9, 2, 1],
      [10, 1, 1],
      [11, 1, 0]
    ]);
    // g4 was closed before closing dates were recorded.
    expect(insights.closedWithoutDate).toBe(1);
  });
});

describe('what the team writes about', () => {
  it('ranks the words of the cards everyone could read, by each retrospective’s language, open boards included', () => {
    const { words } = sixMonths();
    // Sprint 10 (3 cards), Sprint 11 (2), the open board (2); Sprint 12's cards are hidden.
    expect(words.cards).toBe(7);
    expect(words.list.slice(0, 3)).toEqual([
      { word: 'deploy', cards: 4 },
      { word: 'pipeline', cards: 3 },
      { word: 'déploiement', cards: 2 }
    ]);
    const all = words.list.map((entry) => entry.word);
    expect(all).not.toContain('secret');
    expect(all).not.toContain('kickoff');
    expect(all).not.toContain('le');
    expect(all).not.toContain('2');
  });

  it('reads a kudos card by the message typed on it, never its person’s name nor its kind', () => {
    const kudos = (id: string, ticketId: string) => ({ id, kind: 'thanks' as const, fromId: 'u1', toId: 'u2', createdAt: 1, ticketId });
    const card = (id: string, text: string) => ({ ...sprint10.tickets[0], id, text });
    const thanked = {
      ...sprint10,
      tickets: [card('k1', 'To Marie: Thank you.\nThe release notes'), card('k2', 'To Marie: Thank you'), card('t1', 'Marie answered the release questions')],
      kudos: [kudos('a', 'k1'), kudos('b', 'k2')]
    };
    const { words } = computeInsights({ ...team(), retrospectives: [thanked] }, '6m', NOW);
    expect(words.cards).toBe(3);
    expect(words.list[0]).toEqual({ word: 'release', cards: 2 });
    // Once: in the card somebody wrote about her.
    expect(words.list.find((entry) => entry.word === 'marie')).toEqual({ word: 'marie', cards: 1 });
    expect(words.list.map((entry) => entry.word)).not.toContain('thank');
  });
});

describe('other periods', () => {
  it('reads all time: the January retrospective, and the action with no date', () => {
    const insights = computeInsights(team(), 'all', NOW);
    expect(insights.since).toBeNull();
    expect(insights.retrospectives).toEqual({ held: 4, inProgress: 1 });
    expect(insights.actions.created).toBe(7);
    expect(insights.actions.undated).toBe(0);
    expect(insights.trends.roti.points[0]).toMatchObject({ sessionId: 'sprint-1', value: 1 });
    expect(insights.words.list.map((entry) => entry.word)).toContain('kickoff');
    // From the month of the oldest dated action to this one.
    expect(new Date(insights.months[0].start)).toEqual(new Date(2026, 7, 1));
    expect(insights.months).toHaveLength(5);
  });

  it('reads the last three months from 1 September', () => {
    const insights = computeInsights(team(), '3m', NOW);
    expect(insights.retrospectives.held).toBe(3);
    // g4 (1 August) is older.
    expect(insights.actions.created).toBe(5);
    expect(insights.months).toHaveLength(4);
  });

  it('places a day written by a Swiss browser in its own month', () => {
    // "05.10.2026" is 5 October; the native parser reads it as 10 May, outside the three months.
    const swiss = retro({ id: 'swiss', date: '05.10.2026', participants: people('a', 'b') });
    const insights = computeInsights(team({ retrospectives: [swiss] }), '3m', NOW);
    expect(insights.retrospectives.held).toBe(1);
    expect(new Date(insights.trends.participants.points[0].at)).toEqual(new Date(2026, 9, 5));
  });
});

describe('a team with little or nothing', () => {
  it('reads an empty team as no data, with nothing to average', () => {
    const empty = computeInsights(team({ retrospectives: [], healthChecks: [], globalActions: [] }), '6m', NOW);
    expect(empty.teamHasData).toBe(false);
    expect(empty.periodHasData).toBe(false);
    expect(empty.participantsPerSession).toBeNull();
    expect(empty.cardsPerRetrospective).toBeNull();
    expect(empty.actions).toMatchObject({ created: 0, closed: 0, closedShare: null, medianDaysOpen: null, openOver30Days: 0 });
    expect(empty.trends.roti).toEqual({ points: [], average: null });
    expect(empty.months.every((month) => month.created === 0 && month.closed === 0)).toBe(true);
    expect(empty.words).toEqual({ list: [], cards: 0 });
  });

  it('reads a team with one retrospective as one point of each trend', () => {
    const one = computeInsights(team({ retrospectives: [sprint10], healthChecks: [], globalActions: [] }), '6m', NOW);
    expect(one.teamHasData).toBe(true);
    expect(one.retrospectives).toEqual({ held: 1, inProgress: 0 });
    expect(one.trends.roti.points).toHaveLength(1);
    expect(one.trends.roti.average).toBe(4);
    expect(one.participantsPerSession).toEqual({ average: 3, sessions: 1 });
  });

  it('tells a period with nothing in it from a team with nothing at all', () => {
    const old = computeInsights(team({ retrospectives: [sprint1], healthChecks: [], globalActions: [] }), '3m', NOW);
    expect(old.teamHasData).toBe(true);
    expect(old.periodHasData).toBe(false);
  });

  it('keeps a session whose date it cannot read for all time only, and out of the trends', () => {
    const undated = retro({ id: 'undated', date: 'someday', roti: { u1: 5 }, participants: people('u1') });
    const all = computeInsights(team({ retrospectives: [undated], healthChecks: [], globalActions: [] }), 'all', NOW);
    expect(all.retrospectives.held).toBe(1);
    expect(all.trends.roti.points).toEqual([]);
    expect(computeInsights(team({ retrospectives: [undated], healthChecks: [], globalActions: [] }), '12m', NOW).retrospectives.held).toBe(0);
  });

  it('reads a date older than the product as no date', () => {
    const ancient = retro({ id: 'ancient', date: '1.2.3' });
    expect(computeInsights(team({ retrospectives: [ancient], healthChecks: [], globalActions: [] }), '12m', NOW).retrospectives.held).toBe(0);
  });

  it('leaves out of the median an action closed before it was created', () => {
    const backwards = action({ id: 'x', createdAt: at('2026-12-10'), done: true, closedAt: at('2026-12-01') });
    const insights = computeInsights(team({ retrospectives: [], healthChecks: [], globalActions: [backwards] }), '6m', NOW);
    expect(insights.actions).toMatchObject({ closed: 1, medianDaysOpen: null, medianCount: 0, medianLeftOut: 1 });
  });

  it('counts an action listed twice once', () => {
    const copy = action({ id: 'dup', createdAt: at('2026-12-01') });
    const insights = computeInsights(
      team({ retrospectives: [retro({ id: 'r', date: '12/1/2026', actions: [copy] })], healthChecks: [], globalActions: [copy] }),
      '6m',
      NOW
    );
    expect(insights.actions.created).toBe(1);
  });

  it('takes the median of an even count as the middle of the two middle values', () => {
    const closedAfter = (id: string, days: number) =>
      action({ id, createdAt: at('2026-11-01'), done: true, closedAt: new Date(Date.parse(at('2026-11-01')) + days * DAY).toISOString() });
    const insights = computeInsights(
      team({ retrospectives: [], healthChecks: [], globalActions: [closedAfter('p', 1), closedAfter('q', 2), closedAfter('r', 10)] }),
      '6m',
      NOW
    );
    expect(insights.actions.medianDaysOpen).toBe(2);
    const four = computeInsights(
      team({
        retrospectives: [],
        healthChecks: [],
        globalActions: [closedAfter('p', 1), closedAfter('q', 2), closedAfter('r', 3), closedAfter('s', 10)]
      }),
      '6m',
      NOW
    );
    expect(four.actions.medianDaysOpen).toBe(2.5);
  });
});

describe('a team record written by anyone', () => {
  it('reads malformed sessions and actions without throwing', () => {
    const broken = {
      ...team(),
      retrospectives: [
        { id: 'r-broken', date: 42, status: 'CLOSED', phase: 'CLOSE', tickets: 'nope', roti: 'x', happiness: null, participants: [null, { id: 7 }] },
        null,
        { ...sprint10, tickets: [null, { id: 't', text: 12 }, { id: 'u', text: 'Valid words here' }], actions: [null, { id: 'z', createdAt: 99, done: true, closedAt: {} }] }
      ],
      healthChecks: [{ id: 'h-broken', date: {}, ratings: 'nope', roti: [5], actions: 'nope' }],
      globalActions: [{ id: 'g', createdAt: ['2026'], done: 'yes' }]
    } as unknown as Team;
    expect(() => computeInsights(broken, '6m', NOW)).not.toThrow();
    expect(() => computeInsights(broken, 'all', NOW)).not.toThrow();
    expect(() => computeInsights({ id: 't' } as unknown as Team, 'all', NOW)).not.toThrow();
  });

  it('reads a health check carrying a retrospective’s fields, of any type, without throwing', () => {
    // A health check is stored as its client sent it (POST …/healthcheck/:id): it can carry fields it never had.
    for (const stray of [{ tickets: {} }, { tickets: 1 }, { tickets: true }, { tickets: 'cards', happiness: 'abc' }]) {
      const check = { id: 'hc', date: '12/1/2026', status: 'CLOSED', phase: 'CLOSE', ...stray };
      const broken = { ...team(), healthChecks: [check] } as unknown as Team;
      expect(() => computeInsights(broken, '6m', NOW), JSON.stringify(stray)).not.toThrow();
    }
  });

  it('counts the participants of a session from its own kind’s fields only', () => {
    // A health check holds no cards and no mood, a retrospective no ratings: a stray field adds nobody.
    const strays = {
      ...team(),
      retrospectives: [{ ...sprint10, ratings: 'abc' }],
      healthChecks: [{ ...healthQ4, tickets: [{ id: 'x', text: 'x', authorId: 'ghost' }], happiness: { ghost: 3 } }]
    } as unknown as Team;
    const { participants } = computeInsights(strays, '6m', NOW).trends;
    expect(participants.points.map((point) => [point.sessionId, point.value])).toEqual([
      ['sprint-10', 3],
      ['health-q4', 3]
    ]);
  });
});
