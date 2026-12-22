import { test, expect, type Page } from '@playwright/test';
import { dismissAnnouncementsIfPresent } from './helpers/announcements';
import { audit } from './helpers/axe';

/**
 * The Insights tab of the team dashboard (docs/agents/insights.md): a team
 * with two retrospectives, a health check and three actions, seeded through
 * the API with dates counted back from today, so the spec reads the same on
 * any day. The numbers are pinned by `__tests__/insightsModel.test.ts`; here,
 * that they reach the screen in Chromium, that the period and the tables
 * answer the keyboard, and that both states of the tab, empty and full, pass
 * the axe audit at zero.
 */

const TEAM_PASSWORD = 'insights-e2e-password';
const DAY = 86_400_000;

/** A day counted back from today, written as a session stores it ("12/8/2026"), and an instant at its midday. */
const daysAgo = (days: number) => {
  const date = new Date(Date.now() - days * DAY);
  return {
    day: `${date.getMonth() + 1}/${date.getDate()}/${date.getFullYear()}`,
    instant: new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12).toISOString()
  };
};

const person = (id: string) => ({ id, name: id, color: 'bg-indigo-500', role: 'participant' });

const action = (id: string, createdDaysAgo: number, closedDaysAgo?: number) => ({
  id,
  text: `Action ${id}`,
  assigneeId: null,
  done: closedDaysAgo !== undefined,
  type: 'new',
  proposalVotes: {},
  createdAt: daysAgo(createdDaysAgo).instant,
  ...(closedDaysAgo === undefined ? {} : { closedAt: daysAgo(closedDaysAgo).instant })
});

const ticket = (id: string, text: string, authorId: string) => ({ id, colId: 'c1', text, authorId, groupId: null, votes: [] });

const retrospective = (teamId: string, id: string, name: string, days: number, extra: Record<string, unknown>) => ({
  id,
  teamId,
  name,
  date: daysAgo(days).day,
  status: 'CLOSED',
  phase: 'CLOSE',
  icebreakerQuestion: '',
  columns: [{ id: 'c1', title: 'Notes', color: 'bg-indigo-50', border: 'border-indigo-200', icon: 'notes', text: 'text-indigo-700', ring: 'ring-indigo-600' }],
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
  ...extra
});

const createTeam = async (page: Page, teamName: string) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: '+ New Team' }).click();
  await page.getByPlaceholder('e.g. Design Team').fill(teamName);
  await page.locator('input[type="password"]').fill(TEAM_PASSWORD);
  await page.getByLabel('Recovery Email').fill('facilitator@example.com');
  await page.getByRole('button', { name: 'Create & Join' }).click();
  await expect(page.getByText(`${teamName} Dashboard`)).toBeVisible({ timeout: 15_000 });
  await dismissAnnouncementsIfPresent(page);
};

/** The team's history, posted through the routes a session uses, oldest first: a new session goes to the top of the list. */
const seedHistory = async (page: Page) => {
  const saved = await page.evaluate(() => localStorage.getItem('retro-open-session'));
  const { teamId, sessionToken } = JSON.parse(saved ?? '{}') as { teamId?: string; sessionToken?: string };
  expect(teamId && sessionToken, 'the dashboard saved its session').toBeTruthy();

  const alpha = retrospective(teamId!, 'insights-alpha', 'Sprint Alpha', 40, {
    participants: ['p1', 'p2', 'p3'].map(person),
    happiness: { p1: 4, p2: 4 },
    roti: { p1: 4, p2: 5, p3: 3 },
    tickets: [
      ticket('t1', 'Deploy pipeline is slow', 'p1'),
      ticket('t2', 'Deploy on Friday again', 'p2'),
      ticket('t3', 'Pairing helped', 'p3')
    ],
    actions: [{ ...action('insights-a1', 40, 30), impactRatings: { p1: 3 } }]
  });
  const beta = retrospective(teamId!, 'insights-beta', 'Sprint Beta', 12, {
    templateLanguage: 'fr',
    participants: ['p1', 'p2'].map(person),
    roti: { p1: 5, p2: 4 },
    tickets: [ticket('t4', 'Le déploiement est lent', 'p1')],
    actions: [action('insights-b1', 12)]
  });
  const healthCheck = {
    id: 'insights-hc',
    teamId,
    name: 'Team health',
    date: daysAgo(8).day,
    status: 'CLOSED',
    phase: 'CLOSE',
    templateId: 'team_health_en',
    templateName: 'Team health',
    dimensions: [{ id: 'd1', name: 'Speed', goodDescription: 'Fast', badDescription: 'Slow' }],
    participants: ['p1', 'p2'].map(person),
    settings: { isAnonymous: false, revealRoti: false },
    ratings: { p1: { d1: { rating: 4 } }, p2: { d1: { rating: 3 } } },
    actions: [],
    roti: { p1: 3 },
    finishedUsers: []
  };

  for (const retro of [alpha, beta]) {
    const response = await page.request.post(`/api/team/${teamId}/retrospective/${retro.id}`, { data: { sessionToken, retrospective: retro } });
    expect(response.ok()).toBe(true);
  }
  const savedCheck = await page.request.post(`/api/team/${teamId}/healthcheck/${healthCheck.id}`, { data: { sessionToken, healthCheck } });
  expect(savedCheck.ok()).toBe(true);
  // A backlog action left open for 45 days.
  const savedAction = await page.request.post(`/api/team/${teamId}/action`, { data: { sessionToken, action: action('insights-g1', 45) } });
  expect(savedAction.ok()).toBe(true);
};

/** One more retrospective, posted through the route a session uses. */
const postRetrospective = async (page: Page, build: (teamId: string) => { id: string }) => {
  const saved = await page.evaluate(() => localStorage.getItem('retro-open-session'));
  const { teamId, sessionToken } = JSON.parse(saved ?? '{}') as { teamId?: string; sessionToken?: string };
  expect(teamId && sessionToken, 'the dashboard saved its session').toBeTruthy();
  const retro = build(teamId!);
  const response = await page.request.post(`/api/team/${teamId}/retrospective/${retro.id}`, { data: { sessionToken, retrospective: retro } });
  expect(response.ok()).toBe(true);
};

/** A key figure's tile, found by its label: its value is its first `dd`. */
const figure = (page: Page, label: string) => page.locator('dt').filter({ hasText: label }).locator('..');

test.describe('the Insights tab', () => {
  test('reads a team’s history: figures, trends with their tables, words, and a period to choose', async ({ page }, testInfo) => {
    await createTeam(page, `E2E-Insights-${Date.now()}`);
    // The error boundaries let a render error through in a browser that
    // automation drives (components/common/surfaceRenderErrors.ts): a screen
    // that fails unmounts the page and fails the run, not shows a fallback.
    expect(await page.evaluate(() => navigator.webdriver)).toBe(true);

    // A team with no session yet: one empty state, and nothing to choose.
    await page.getByRole('button', { name: 'Insights', exact: true }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Team insights' })).toBeVisible();
    await expect(page.getByText(/No insights yet\./)).toBeVisible();
    await expect(page.getByRole('group', { name: 'Period' })).toHaveCount(0);
    await audit(page, testInfo, 'dashboard-insights-empty');

    await seedHistory(page);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 15_000 });
    await dismissAnnouncementsIfPresent(page);
    const tab = page.getByRole('button', { name: 'Insights', exact: true });
    await tab.click();
    await expect(tab).toHaveAttribute('aria-current', 'page');
    await expect(page.getByText(/^From .+ to today$/)).toBeVisible();

    // The key figures.
    await expect(figure(page, 'Retrospectives held').locator('dd').first()).toHaveText('2');
    await expect(figure(page, 'Health checks held').locator('dd').first()).toHaveText('1');
    await expect(figure(page, 'Actions created').locator('dd').first()).toHaveText('3');
    await expect(figure(page, 'Share closed').locator('dd').first()).toHaveText('33%');
    await expect(figure(page, 'Median time to close').locator('dd').first()).toHaveText('10 days');
    await expect(figure(page, 'Open for more than 30 days').locator('dd').first()).toHaveText('1');

    // A chart is named and described in words; its numbers open as a table from the keyboard.
    const roti = page.getByRole('img', { name: 'ROTI per session, chart' });
    await expect(roti).toBeVisible();
    await expect(roti).toHaveAccessibleDescription('Average 3.8 out of 5, over 3 sessions');
    const rotiCard = page.getByRole('group', { name: 'ROTI per session' });
    await rotiCard.getByRole('button', { name: 'Show as a table' }).focus();
    await page.keyboard.press('Enter');
    // The same button, now named for what it does next, keeps the focus.
    const hide = rotiCard.getByRole('button', { name: 'Hide the table' });
    await expect(hide).toHaveAttribute('aria-expanded', 'true');
    await expect(hide).toBeFocused();
    const table = rotiCard.getByRole('table', { name: 'ROTI per session' });
    await expect(table.getByRole('rowheader')).toHaveText(['Sprint Alpha', 'Sprint Beta', 'Team health']);

    // The words of the cards, ranked.
    const words = page.getByRole('list', { name: 'Most frequent words' });
    await expect(words.getByRole('listitem').first()).toContainText('deploy');
    await expect(words.getByRole('listitem').first()).toContainText('2 cards');

    // Every table open, the whole page audited.
    // An opened table's button is renamed, so the first closed one is always `first()`.
    const showTable = page.getByRole('button', { name: 'Show as a table' });
    for (let left = await showTable.count(); left > 0; left -= 1) await showTable.first().click();
    await expect(showTable).toHaveCount(0);
    await audit(page, testInfo, 'dashboard-insights');

    // The period: a choice said by its state, kept while the tab stays open.
    const period = page.getByRole('group', { name: 'Period' });
    await expect(period.getByRole('button', { name: '6 months' })).toHaveAttribute('aria-pressed', 'true');
    await period.getByRole('button', { name: '3 months' }).click();
    await expect(period.getByRole('button', { name: '3 months' })).toHaveAttribute('aria-pressed', 'true');
    await expect(period.getByRole('button', { name: '6 months' })).toHaveAttribute('aria-pressed', 'false');
    await period.getByRole('button', { name: 'All time' }).click();
    await expect(page.getByText("Since the team's first session")).toBeVisible();
    await expect(figure(page, 'Retrospectives held').locator('dd').first()).toHaveText('2');

    // The Retrospectives tab reads the ROTI as this tab does: once the room
    // has seen it, a finished session's or one its facilitator revealed,
    // never one still hidden (`rotiShown`). Sprint Gamma was left in progress
    // after its ROTI was answered, as the exit of earlier releases left a
    // retrospective one step back from Close (docs/agents/session-shared.md).
    const gamma = (teamId: string, revealRoti: boolean) => {
      const base = retrospective(teamId, 'insights-gamma', 'Sprint Gamma', 2, {
        status: 'IN_PROGRESS',
        phase: 'REVIEW',
        participants: ['p1', 'p2'].map(person),
        roti: { p1: 2, p2: 1 }
      });
      return { ...base, settings: { ...base.settings, revealRoti } };
    };
    const retroRow = (name: string) => page.getByRole('heading', { level: 3, name, exact: true }).locator('..');
    const openRetrospectives = async () => {
      await page.reload();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 15_000 });
      await dismissAnnouncementsIfPresent(page);
      await page.getByRole('button', { name: 'Retrospectives', exact: true }).click();
    };

    await postRetrospective(page, (teamId) => gamma(teamId, false));
    await openRetrospectives();
    await expect(retroRow('Sprint Alpha').getByRole('img', { name: 'ROTI, how the session went: 4 out of 5, from 3 answers' })).toBeVisible();
    await expect(retroRow('Sprint Gamma')).toBeVisible();
    await expect(retroRow('Sprint Gamma').getByRole('img', { name: /^ROTI/ })).toHaveCount(0);

    await postRetrospective(page, (teamId) => gamma(teamId, true));
    await openRetrospectives();
    await expect(retroRow('Sprint Gamma').getByRole('img', { name: 'ROTI, how the session went: 1.5 out of 5, from 2 answers' })).toBeVisible();
  });
});
