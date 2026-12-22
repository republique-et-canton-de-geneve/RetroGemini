import type { HealthCheckSession, RetroSession, Team } from '../../../types';
import { isActionImpactRatingEnabled } from '../../session/closedActionsForRating';
import { retroImpactSummaries } from '../actionImpact';
import { readActionFigures, type ActionFigures, type MonthCount } from './insightsActions';
import { periodStart, type InsightsPeriod } from './insightsPeriod';
import {
  byDate,
  healthCheckInsightsSession,
  readActions,
  readHealthCheck,
  readRetro,
  retroInsightsSession,
  type InsightsSession,
  type SessionKind
} from './insightsSessions';
import { rankWords, type RankedWord } from './insightsWords';
import { DEFAULT_MOOD_QUESTION, MOOD_QUESTION_IDS, type MoodQuestionId } from '../../../utils/moodQuestions.js';

/**
 * Every number of the Insights tab, from the team record the dashboard
 * already holds: no route, no stored field. A pure function of the record,
 * the period and the day it is read, so the tab is a drawing of its result
 * and every rule is tested here (`__tests__/insightsModel.test.ts`).
 *
 * - Sessions are placed by their day. A session whose date cannot be read is
 *   counted for all time only, and drawn on no chart.
 * - Guided retrospectives and health checks are the sessions "held", those in
 *   progress included (the tab says how many). An open board is no meeting:
 *   it can stay open for weeks and nobody gives a mood or a ROTI there. It is
 *   counted apart, its shown cards count in the words and its actions in the
 *   actions, and it stays out of the participants, the cards per
 *   retrospective and every per-session trend.
 * - The ROTI and the mood are averaged by `retroRotiSummary`, the rule of the
 *   Retros tab, and read only where the session shows them (insightsSessions).
 *   The trend's average weighs each session the same. The mood trend is the
 *   sprint question's, as it always was; each other opening question a
 *   retrospective of the period asked has a trend of its own
 *   (docs/agents/mood.md).
 * - The impact is the Retros tab's own line (`retroImpactSummaries`), drawn
 *   only while the team rates its closed actions.
 */

export interface TrendPoint {
  sessionId: string;
  kind: SessionKind;
  name: string;
  /** Midnight of the session's day. */
  at: number;
  value: number;
  /** How many people answered (ROTI, mood) or how many actions were rated (impact). */
  count?: number;
}

export interface Trend {
  points: TrendPoint[];
  /** The mean of the points, to one decimal, or null without a point. */
  average: number | null;
}

/** The trend of an opening question other than the sprint one. */
export interface MoodQuestionTrend {
  question: MoodQuestionId;
  trend: Trend;
}

export interface Insights {
  period: InsightsPeriod;
  /** Midnight of the period's first day, or null for all time. */
  since: number | null;
  /** Whether the team holds any session or action at all. */
  teamHasData: boolean;
  /** Whether the period holds any session or action. */
  periodHasData: boolean;
  retrospectives: { held: number; inProgress: number };
  healthChecks: { held: number; inProgress: number };
  openBoards: number;
  participantsPerSession: { average: number; sessions: number } | null;
  cardsPerRetrospective: { average: number; retrospectives: number } | null;
  actions: ActionFigures;
  months: MonthCount[];
  closedWithoutDate: number;
  impactEnabled: boolean;
  /** `otherMoods`: the other opening questions with a point, in the pickers' order. */
  trends: { roti: Trend; mood: Trend; participants: Trend; impact: Trend; otherMoods: MoodQuestionTrend[] };
  words: { list: RankedWord[]; cards: number };
}

const oneDecimal = (value: number) => Math.round(value * 10) / 10;

const mean = (values: number[]): number | null =>
  values.length === 0 ? null : oneDecimal(values.reduce((sum, value) => sum + value, 0) / values.length);

const trendOf = (points: TrendPoint[]): Trend => ({ points, average: mean(points.map((point) => point.value)) });

const pointOf = (session: InsightsSession, value: number, count?: number): TrendPoint => ({
  sessionId: session.id,
  kind: session.kind,
  name: session.name,
  at: session.day ?? 0,
  value,
  ...(count === undefined ? {} : { count })
});

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export const computeInsights = (team: Team, period: InsightsPeriod, now: Date): Insights => {
  const record = (typeof team === 'object' && team !== null ? team : {}) as Partial<Team>;
  const retrospectives = listOf(record.retrospectives).map(readRetro).filter((retro): retro is RetroSession => retro != null);
  const healthChecks = listOf(record.healthChecks)
    .map(readHealthCheck)
    .filter((healthCheck): healthCheck is HealthCheckSession => healthCheck != null);
  const globalActions = readActions(record.globalActions);

  const start = periodStart(period, now);
  const since = start ? start.getTime() : null;
  const inPeriod = (session: InsightsSession) => since == null || (session.day != null && session.day >= since);

  const sessions = [
    ...retrospectives.map((retro, index) => retroInsightsSession(retro, index, now)),
    ...healthChecks.map((healthCheck, index) => healthCheckInsightsSession(healthCheck, index, now))
  ];
  const periodSessions = sessions.filter(inPeriod);
  const meetings = periodSessions.filter((session) => !session.openBoard);
  const retros = meetings.filter((session) => session.kind === 'retro');
  const checks = meetings.filter((session) => session.kind === 'healthCheck');
  const charted = meetings.filter((session) => session.day != null).sort(byDate);

  const joined = meetings.filter((session) => session.participants > 0);
  const withCards = retros.filter((session) => session.cards > 0);
  const shownCards = periodSessions.flatMap((session) => session.shownCards);

  const actionReading = readActionFigures({ globalActions, retrospectives, healthChecks }, since, now);

  const impactEnabled = isActionImpactRatingEnabled(record as Team);
  const impactByRetro = impactEnabled
    ? retroImpactSummaries({ ...record, retrospectives, healthChecks, globalActions } as Team)
    : null;

  const roti: TrendPoint[] = [];
  const mood: TrendPoint[] = [];
  const otherMoods = new Map<MoodQuestionId, TrendPoint[]>();
  const participants: TrendPoint[] = [];
  const impact: TrendPoint[] = [];
  for (const session of charted) {
    if (session.roti) roti.push(pointOf(session, session.roti.average, session.roti.count));
    if (session.mood) {
      const point = pointOf(session, session.mood.average, session.mood.count);
      if (session.moodQuestion === DEFAULT_MOOD_QUESTION) mood.push(point);
      else otherMoods.set(session.moodQuestion, [...(otherMoods.get(session.moodQuestion) ?? []), point]);
    }
    if (session.participants > 0) participants.push(pointOf(session, session.participants));
    const sessionImpact = session.kind === 'retro' ? impactByRetro?.get(session.id) : null;
    if (sessionImpact) impact.push(pointOf(session, sessionImpact.average, sessionImpact.ratedCount));
  }

  const participantsAverage = mean(joined.map((session) => session.participants));
  const cardsAverage = mean(withCards.map((session) => session.cards));

  return {
    period,
    since,
    teamHasData: sessions.length > 0 || actionReading.total > 0,
    periodHasData:
      periodSessions.length > 0 ||
      actionReading.figures.created > 0 ||
      actionReading.months.some((month) => month.closed > 0),
    retrospectives: { held: retros.length, inProgress: retros.filter((session) => session.inProgress).length },
    healthChecks: { held: checks.length, inProgress: checks.filter((session) => session.inProgress).length },
    openBoards: periodSessions.filter((session) => session.openBoard).length,
    participantsPerSession: participantsAverage == null ? null : { average: participantsAverage, sessions: joined.length },
    cardsPerRetrospective: cardsAverage == null ? null : { average: cardsAverage, retrospectives: withCards.length },
    actions: actionReading.figures,
    months: actionReading.months,
    closedWithoutDate: actionReading.closedWithoutDate,
    impactEnabled,
    trends: {
      roti: trendOf(roti),
      mood: trendOf(mood),
      participants: trendOf(participants),
      impact: trendOf(impact),
      otherMoods: MOOD_QUESTION_IDS.flatMap((question) => {
        const points = otherMoods.get(question);
        return points ? [{ question, trend: trendOf(points) }] : [];
      })
    },
    words: { list: rankWords(shownCards), cards: shownCards.length }
  };
};
