import React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LanguageProvider from '../i18n/LanguageProvider';
import type { Language } from '../i18n/languages';
import InsightsTab from '../components/dashboard/insights/InsightsTab';
import { computeInsights } from '../components/dashboard/insights/insightsModel';
import { retroInsightsSession, retroParticipantCount } from '../components/dashboard/insights/insightsSessions';
import type { RetroSession, Team } from '../types';
import { insightsTeam, NOW, people, retro, sprint10, sprint12 } from './helpers/insightsFixture';

/**
 * The opening question in the Insights tab (docs/agents/mood.md): each
 * retrospective's opening check is averaged on the question it asked, read
 * through the helper the meeting export reads it with. The happiness check
 * chart stays the sprint question's series, as before; every other question a
 * retrospective of the period asked gets a chart of its own.
 */

/** A closed retrospective that asked about energy: two answers, and one older happiness vote. */
const energy1 = retro({
  id: 'energy-1',
  name: 'Sprint 13',
  date: '12/5/2026',
  settings: { ...sprint10.settings, moodQuestion: 'energy' },
  participants: people('u1'),
  happiness: { u1: 5 },
  moodAnswers: { u1: { energy: 2 }, u7: { energy: 4, safety: 1 } }
} as Partial<RetroSession> & { id: string });

/** In progress, energy asked, its results not revealed: nothing to show yet. */
const energyHidden = retro({
  id: 'energy-hidden',
  name: 'Sprint 14',
  date: '12/12/2026',
  status: 'IN_PROGRESS',
  phase: 'WELCOME',
  settings: { ...sprint10.settings, moodQuestion: 'energy', revealHappiness: false },
  moodAnswers: { u1: { energy: 1 } }
} as Partial<RetroSession> & { id: string });

/** Closed, asked about workload. */
const workload1 = retro({
  id: 'workload-1',
  name: 'Sprint 15',
  date: '12/15/2026',
  settings: { ...sprint10.settings, moodQuestion: 'workload' },
  moodAnswers: { u2: { workload: 5 } }
} as Partial<RetroSession> & { id: string });

const team = (): Team => insightsTeam({ retrospectives: [workload1, energyHidden, energy1, sprint12, sprint10], healthChecks: [], globalActions: [] });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('a retrospective’s opening check, as the tab reads it', () => {
  it('is averaged on the question it asked, never on another question’s answers', () => {
    const session = retroInsightsSession(energy1, 0, NOW);
    expect(session.moodQuestion).toBe('energy');
    expect(session.mood).toMatchObject({ average: 3, count: 2 });
    expect(retroInsightsSession(sprint10, 0, NOW)).toMatchObject({ moodQuestion: 'sprint', mood: { average: 4.5, count: 2 } });
  });

  it('counts whoever answered another question among those who took part', () => {
    expect(retroParticipantCount(energy1)).toBe(2);
  });
});

describe('the trends of the opening questions', () => {
  it('keep the sprint question’s series as the happiness check, and draw each other question asked apart', () => {
    const { trends } = computeInsights(team(), '6m', NOW);
    expect(trends.mood.points.map((point) => point.sessionId)).toEqual(['sprint-10', 'sprint-12']);
    expect(trends.otherMoods.map(({ question, trend }) => [question, trend.points.map((point) => [point.sessionId, point.value, point.count])])).toEqual([
      ['energy', [['energy-1', 3, 2]]],
      ['workload', [['workload-1', 5, 1]]]
    ]);
  });

  it('draw no chart for a question no retrospective of the period shows', () => {
    const { trends } = computeInsights(insightsTeam({ retrospectives: [energyHidden, sprint10], healthChecks: [], globalActions: [] }), '6m', NOW);
    expect(trends.otherMoods).toEqual([]);
  });
});

describe('the Insights tab', () => {
  const renderTab = (language: Language = 'en') =>
    render(
      <LanguageProvider initialLanguage={language}>
        <InsightsTab team={team()} />
      </LanguageProvider>
    );

  it('draws a chart for each other question asked, named after it', () => {
    renderTab();
    expect(screen.getByRole('img', { name: 'Happiness check per retrospective, chart' })).toBeInTheDocument();
    const energy = screen.getByRole('group', { name: 'Energy level per retrospective' });
    expect(within(energy).getByRole('img', { name: 'Energy level per retrospective, chart' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Workload per retrospective' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Psychological safety per retrospective' })).toBeNull();
  });

  it('names the charts in French', () => {
    renderTab('fr');
    expect(screen.getByRole('group', { name: "Niveau d'énergie par rétrospective" })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Charge de travail par rétrospective' })).toBeInTheDocument();
  });
});
