import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LanguageProvider from '../i18n/LanguageProvider';
import type { Language } from '../i18n/languages';
import Dashboard from '../components/Dashboard';
import InsightsTab from '../components/dashboard/insights/InsightsTab';
import type { Team, User } from '../types';
import { insightsTeam, NOW, sprint1, sprint10, sprint12 } from './helpers/insightsFixture';

/**
 * The Insights tab as a reader meets it: the period, the key figures, a chart
 * per trend with its table, the words. The numbers themselves are pinned by
 * insightsModel.test.ts; here, that each one reaches the screen, in words a
 * screen reader can reach, in both languages.
 */

vi.mock('../services/dataService', () => ({
  dataService: {
    getHealthCheckTemplates: vi.fn(() => []),
    getAuthenticatedPassword: vi.fn(() => 'pw'),
    getSessionToken: vi.fn(() => 'token')
  }
}));

const facilitator: User = { id: 'fac-1', name: 'Facilitator', color: 'bg-indigo-500', role: 'facilitator' };

const renderTab = (team: Team, language: Language = 'en') =>
  render(
    <LanguageProvider initialLanguage={language}>
      <InsightsTab team={team} />
    </LanguageProvider>
  );

/** A key figure's tile, found by its label: its value first, then what the value counts. */
const figure = (label: string) => {
  const tile = screen.getByText(label, { selector: 'dt' }).parentElement as HTMLElement;
  return [...tile.querySelectorAll('dd')].map((dd) => dd.textContent);
};

/** A chart's card: a group named by its title. */
const chartCard = (title: string) => screen.getByRole('group', { name: title });

/** A button's words as a screen reader reads them: its text, less what is hidden from it (an icon's ligature). */
const nameOf = (element: Element): string => {
  const copy = element.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove());
  return copy.textContent?.replace(/\s+/g, ' ').trim() ?? '';
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({}) }) as never;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('the Insights tab on the dashboard', () => {
  it('sits after Health Checks and opens the team’s insights', () => {
    render(
      <LanguageProvider initialLanguage="en">
        <Dashboard
          team={insightsTeam({ members: [facilitator] })}
          currentUser={facilitator}
          onOpenSession={vi.fn()}
          onOpenHealthCheck={vi.fn()}
          onRefresh={vi.fn()}
        />
      </LanguageProvider>
    );
    const names = [...document.querySelectorAll('.dash-tab')].map(nameOf);
    expect(names.indexOf('Insights')).toBe(names.indexOf('Health Checks') + 1);

    const tab = screen.getByRole('button', { name: 'Insights' });
    fireEvent.click(tab);
    expect(tab).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { level: 2, name: 'Team insights' })).toBeInTheDocument();
    expect(screen.getByText('Retrospectives held', { selector: 'dt' })).toBeInTheDocument();
  });
});

describe('the period', () => {
  it('reads the last six months first, and keeps the period chosen', () => {
    renderTab(insightsTeam());
    const group = screen.getByRole('group', { name: 'Period' });
    const pressed = () => within(group).getAllByRole('button').filter((button) => button.getAttribute('aria-pressed') === 'true').map((button) => button.textContent);
    expect(within(group).getAllByRole('button').map((button) => button.textContent)).toEqual(['3 months', '6 months', '12 months', 'All time']);
    expect(pressed()).toEqual(['6 months']);
    expect(screen.getByText('From June 2026 to today')).toBeInTheDocument();

    fireEvent.click(within(group).getByRole('button', { name: '3 months' }));
    expect(pressed()).toEqual(['3 months']);
    expect(screen.getByText('From September 2026 to today')).toBeInTheDocument();
    expect(figure('Actions created')[0]).toBe('5');

    fireEvent.click(within(group).getByRole('button', { name: 'All time' }));
    expect(pressed()).toEqual(['All time']);
    expect(screen.getByText("Since the team's first session")).toBeInTheDocument();
    expect(figure('Retrospectives held')[0]).toBe('4');
  });
});

describe('the key figures', () => {
  it('writes each figure with what it counts', () => {
    renderTab(insightsTeam());
    expect(figure('Retrospectives held')).toEqual(['3', '1 in progress', 'Plus 1 open board, counted apart']);
    expect(figure('Health checks held')).toEqual(['2', '1 in progress']);
    expect(figure('Participants per session')).toEqual(['3.0', 'Over 4 sessions']);
    expect(figure('Cards per retrospective')).toEqual(['2.3', 'Over 3 retrospectives']);
    expect(figure('Actions created')).toEqual(['6', '1 action has no date: it counts under All time only']);
    expect(figure('Actions closed')).toEqual(['4', '2 still open']);
    expect(figure('Share closed')).toEqual(['67%', '4 of 6 actions created']);
    expect(figure('Median time to close')).toEqual([
      '6 days',
      'Over 2 closed actions with both dates',
      '2 closed actions left out: a date is missing'
    ]);
    // The backlog as it stands today: g1, g2 and g3 are open, g1 for more than 30 days.
    expect(figure('Open for more than 30 days')).toEqual(['1', 'Of 3 open today, whatever the period']);
  });

  it('says in words that a figure cannot be computed, rather than drawing a zero', () => {
    renderTab(insightsTeam({ retrospectives: [], healthChecks: [], globalActions: [sprint10.actions[0]] }));
    const [value] = figure('Participants per session');
    expect(value).toBe('–Not enough data');
    const tile = screen.getByText('Participants per session', { selector: 'dt' }).parentElement as HTMLElement;
    expect(within(tile).getByText('–')).toHaveAttribute('aria-hidden', 'true');
    expect(within(tile).getByText('Not enough data')).toHaveClass('sr-only');
  });
});

describe('the charts', () => {
  it('names each chart, describes it in words, and draws a retrospective and a health check apart', () => {
    renderTab(insightsTeam());
    const roti = screen.getByRole('img', { name: 'ROTI per session, chart' });
    const summary = document.getElementById(roti.getAttribute('aria-describedby') ?? '');
    expect(summary).toHaveTextContent('Average 4.0 out of 5, over 3 sessions');
    // Two series, told apart by their shape as well as their colour, and named in a legend.
    expect(roti.querySelectorAll('circle.fill-indigo-600')).toHaveLength(2);
    expect(roti.querySelectorAll('rect.fill-cyan-600')).toHaveLength(1);
    const legend = within(chartCard('ROTI per session')).getByRole('list', { name: 'Legend' });
    expect(within(legend).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Retrospectives', 'Health checks']);

    expect(screen.getByRole('img', { name: 'Happiness check per retrospective, chart' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Participants per session, chart' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Actions created and closed per month, chart' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Impact of closed actions per retrospective, chart' })).toBeInTheDocument();
    // Its creation is drawn; only its closing is missing.
    expect(
      screen.getByText('1 action was closed before closing dates were recorded: its closing is not in this chart.')
    ).toBeInTheDocument();
  });

  it('sizes the icon of “Show as a table” with the important modifier, which beats the icon font’s own 24px', () => {
    // docs/agents/offline.md, rule 5: a plain size class on the icon font has no effect.
    renderTab(insightsTeam());
    const icons = within(chartCard('ROTI per session')).getAllByText('table_view');
    expect(icons).toHaveLength(1);
    expect(icons[0]).toHaveClass('material-symbols-outlined', 'text-base!', 'leading-none');
    expect(icons[0]).not.toHaveClass('text-base');
  });

  it('opens the numbers of a chart as a table, from a button the keyboard reaches', () => {
    renderTab(insightsTeam());
    const card = chartCard('ROTI per session');
    const toggle = within(card).getByRole('button', { name: 'Show as a table' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAccessibleDescription('ROTI per session');
    const table = document.getElementById(toggle.getAttribute('aria-controls') ?? '') as HTMLElement;
    expect(table).not.toBeVisible();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveTextContent('Hide the table');
    expect(table).toBeVisible();
    const grid = within(table).getByRole('table', { name: 'ROTI per session' });
    expect(within(grid).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Session',
      'Date',
      'Type',
      'ROTI (out of 5)',
      'Answers'
    ]);
    const rows = within(grid).getAllByRole('row').slice(1).map((row) => [...row.children].map((cell) => cell.textContent));
    expect(rows).toEqual([
      ['Sprint 10', 'Sep 15, 2026', 'Retrospective', '4.0', '3'],
      ['Sprint 11', 'Oct 15, 2026', 'Retrospective', '4.5', '2'],
      ['Health Q4', 'Nov 5, 2026', 'Health check', '3.5', '2']
    ]);
    expect(within(grid).getByRole('rowheader', { name: 'Sprint 10' })).toBeInTheDocument();
  });

  it('lists each month of the actions chart in its table', () => {
    renderTab(insightsTeam());
    const card = chartCard('Actions created and closed per month');
    fireEvent.click(within(card).getByRole('button', { name: 'Show as a table' }));
    const rows = within(within(card).getByRole('table')).getAllByRole('row').slice(1).map((row) => [...row.children].map((cell) => cell.textContent));
    expect(rows).toEqual([
      ['June 2026', '0', '0'],
      ['July 2026', '0', '0'],
      ['August 2026', '1', '0'],
      ['September 2026', '1', '1'],
      ['October 2026', '2', '1'],
      ['November 2026', '1', '1'],
      ['December 2026', '1', '0']
    ]);
  });

  it('leaves the impact chart out while the team does not rate its actions', () => {
    renderTab(insightsTeam({ actionImpactRatingEnabled: false }));
    expect(screen.queryByRole('img', { name: 'Impact of closed actions per retrospective, chart' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Impact of closed actions per retrospective' })).toBeNull();
  });

  it('reads well with a single retrospective', () => {
    renderTab(insightsTeam({ retrospectives: [sprint10], healthChecks: [], globalActions: [] }));
    expect(within(chartCard('ROTI per session')).getByText('Only one point so far: a trend needs at least two.')).toBeInTheDocument();
    expect(within(chartCard('ROTI per session')).queryByRole('list', { name: 'Legend' })).toBeNull();
    expect(within(chartCard('Participants per session')).getByText('Only one point so far: a trend needs at least two.')).toBeInTheDocument();
  });

  it('says a chart has one point, not that the team held one session, where only one session shows its score', () => {
    // Two retrospectives held; only Sprint 10 shows its ROTI (Sprint 12 is in progress and has not revealed it).
    renderTab(insightsTeam({ retrospectives: [sprint12, sprint10], healthChecks: [], globalActions: [] }));
    expect(within(chartCard('ROTI per session')).getByText('Only one point so far: a trend needs at least two.')).toBeInTheDocument();
    expect(screen.queryByText(/one session so far/i)).toBeNull();
  });

  it('says why a chart is empty instead of drawing an empty frame', () => {
    renderTab(insightsTeam({ retrospectives: [{ ...sprint10, happiness: {} }], healthChecks: [], globalActions: [] }));
    const card = chartCard('Happiness check per retrospective');
    expect(within(card).getByText('No retrospective of this period shows its happiness check yet.')).toBeInTheDocument();
    expect(within(card).queryByRole('img')).toBeNull();
    expect(within(card).queryByRole('button', { name: 'Show as a table' })).toBeNull();
  });
});

describe('what the team writes about', () => {
  it('ranks the words of the cards everyone could read, each with its count', () => {
    renderTab(insightsTeam());
    expect(screen.getByText('7 cards read')).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Most frequent words' });
    const items = within(list).getAllByRole('listitem').map((item) => item.textContent);
    expect(items.slice(0, 3)).toEqual(['1deploy4 cards', '2pipeline3 cards', '3déploiement2 cards']);
    expect(within(list).queryByText('secret')).toBeNull();
  });
});

describe('a team with little or nothing', () => {
  it('reads a team with no session as one empty state, without a period to choose', () => {
    renderTab(insightsTeam({ retrospectives: [], healthChecks: [], globalActions: [] }));
    expect(screen.getByText(/No insights yet\./)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Period' })).toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('points to a longer period when the one chosen holds nothing', () => {
    renderTab(insightsTeam({ retrospectives: [sprint1], healthChecks: [], globalActions: [] }));
    expect(screen.getByText(/Nothing happened in this period\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'All time' }));
    expect(figure('Retrospectives held')[0]).toBe('1');
  });
});

describe('in French', () => {
  it('writes the tab, its figures and its charts in French, numbers the Swiss way', () => {
    renderTab(insightsTeam(), 'fr');
    expect(screen.getByRole('heading', { level: 2, name: "Tendances de l'équipe" })).toBeInTheDocument();
    expect(screen.getByText('Depuis juin 2026')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Période' })).toBeInTheDocument();
    expect(figure('Participants par session')).toEqual(['3,0', 'Sur 4 sessions']);
    expect(figure('Part clôturée')).toEqual(['67%', '4 sur 6 actions créées']);
    expect(figure('Délai médian de clôture')[0]).toBe('6 jours');
    const roti = screen.getByRole('img', { name: 'ROTI par session, graphique' });
    expect(document.getElementById(roti.getAttribute('aria-describedby') ?? '')).toHaveTextContent('Moyenne de 4,0 sur 5 pour 3 sessions');
    expect(screen.getAllByRole('button', { name: 'Afficher sous forme de tableau' })).toHaveLength(5);
    expect(screen.getByRole('heading', { level: 3, name: "Ce dont l'équipe parle" })).toBeInTheDocument();
  });

  it.each([
    ['avril', new Date(2026, 9, 15)],
    ['août', new Date(2027, 1, 15)],
    ['octobre', new Date(2027, 3, 15)]
  ])('writes a first month that starts with a vowel, %s, with no elision to make', (month, now) => {
    // Six months back from that day. « De avril » is not French, and « D’avril » would need a rule per month.
    vi.setSystemTime(now);
    renderTab(insightsTeam(), 'fr');
    expect(screen.getByText(`Depuis ${month} 2026`)).toBeInTheDocument();
    expect(screen.queryByText(/^De /)).toBeNull();
  });
});
