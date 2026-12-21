import { test, expect, request as apiRequest, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { JIRA_MOCK_PAT, startJiraMock, type JiraMock } from '../__tests__/helpers/jiraMock';
import { dismissAnnouncementsIfPresent } from './helpers/announcements';
import { audit } from './helpers/axe';
import { createRetroFromDialog } from './helpers/newRetro';

/**
 * Creating a team's actions in Jira, end to end, against the Jira mock the unit
 * suites use (`__tests__/helpers/jiraMock.ts`, mounted under `/jira` as a Data
 * Center behind a shared host is).
 *
 * Every rule of the creation is unit-tested — claims, the time budget, stop
 * codes, the live-session patch, the client's retry rule. What only a browser
 * shows is that the pieces meet: the console's address reaches the routes, the
 * token saved in Settings is the one the creation uses, the server's patch of
 * the live session reaches a participant who never clicked anything, and the
 * keys survive a reload because the team record holds them.
 *
 * It also audits the nine screens the feature added (`e2e/helpers/axe.ts`,
 * at zero like every other screen): they need a Jira and a second browser,
 * which `accessibility-audit.spec.ts` has neither of. Two of them are states of
 * the one-parent-per-session mode (41.0): the settings card with both of its
 * type lists, and the dialog with its parent field and its parent issues. Two
 * more have the team's board (50.0): the card with a board read and a
 * member's Jira user found, and the dialog with the board's line and each
 * issue's assignee. The last is the dialog the one click opens for an issue
 * Jira cannot assign to the action's assignee (51.0, *Assignees*).
 *
 * Needs `SESSION_TOKEN_SECRET` on the e2e server (`playwright.config.ts`): the
 * token store refuses to seal a token with a per-process key.
 */

const STAMP = Date.now();
const TEAM_NAME = `Jira-E2E-${STAMP}`;
const TEAM_PASSWORD = 'jira-e2e-pass';
const PARTICIPANT_NAME = 'Noor';
const SUPER_ADMIN_PASSWORD = 'e2e-super-admin-password';
// Every issue this attempt creates carries this label, so the counts below
// never see an issue left by another run, a retry, or another spec.
const LABEL = `e2e-${STAMP}`;

const TICKET = 'Releases keep slipping';
// The first test's own card: longer than every limit the builder has (the
// summary's 255, the 50 the screens cut a quote at), plain words with no
// character Jira reads as markup (so it reaches Jira exactly as typed), and an
// end marker a cut at any length would lose. The issue quotes it whole
// (maintainer, 2026-10-22: "Il ne faut pas abréger sinon on sait plus").
const LONG_TICKET = `Releases keep slipping because ${'the checklist grows and nobody owns the last step '.repeat(5)}END OF THE CARD`;
const NEW_ACTIONS = ['Write the release checklist', 'Book a weekly release review'];
const PREVIOUS_ACTION = 'Automate the changelog';
const REMAINING_ACTION = 'Archive the old wiki pages';

const linkName = (key: string) => `${key}, open in Jira (new tab)`;

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// One action row of the Review step, found by the action's text (a textarea's
// value) — the row also holds its Jira control.
const reviewRow = (page: Page, text: string): Locator =>
  page.locator('div.group').filter({ has: page.locator('textarea', { hasText: text }) });

// One action row of the Dashboard's Actions tab (an input's value).
const dashboardRow = (page: Page, text: string): Locator =>
  page.locator('div.group').filter({ has: page.locator(`input[value="${text}"]`) });

const keyOf = (mock: JiraMock, summary: string): string => {
  const issue = mock.issues({ label: LABEL }).find(candidate => candidate.summary === summary);
  if (!issue) throw new Error(`No issue in the mock for "${summary}"`);
  return issue.key;
};

const issueCount = (mock: JiraMock) => mock.issues({ label: LABEL }).length;

const boxOf = async (locator: Locator) => {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Expected a visible element with a box');
  return { left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height, height: box.height };
};

const openConsole = async (page: Page) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Super Admin Access' }).click();
  await page.getByLabel('Super Admin Password').fill(SUPER_ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Access Admin Panel' }).click();
  await expect(page.getByRole('heading', { name: /Super Admin Dashboard/ })).toBeVisible({ timeout: 10_000 });
};

const createTeam = async (page: Page, teamName = TEAM_NAME) => {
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

const addBacklogAction = async (page: Page, text: string) => {
  await page.getByPlaceholder('What needs to be done?').fill(text);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.locator(`input[value="${text}"]`)).toBeVisible({ timeout: 10_000 });
};

const readInviteLink = async (page: Page) => {
  await page.locator('button[title="Invite / Join"]').click();
  await page.getByRole('button', { name: 'CODE & LINK' }).click();
  const link = page.locator('code').first();
  await expect(link).toContainText('?join=', { timeout: 10_000 });
  const url = (await link.textContent()) ?? '';
  await page.getByRole('button', { name: 'Done' }).click();
  return url;
};

const joinThroughInvite = async (page: Page, inviteUrl: string, teamName = TEAM_NAME) => {
  await page.goto(inviteUrl);
  const joinHeading = page.getByText(`Join ${teamName}`);
  const phaseHeading = page.getByRole('heading', { name: 'Icebreaker' });
  const mode = await Promise.race([
    joinHeading.waitFor({ state: 'visible', timeout: 15_000 }).then(() => 'JOIN' as const),
    phaseHeading.waitFor({ state: 'visible', timeout: 15_000 }).then(() => 'AUTO' as const),
  ]);
  if (mode === 'JOIN') {
    const notInList = page.getByRole('button', { name: "I'm not in the list" });
    if (await notInList.isVisible({ timeout: 2_000 }).catch(() => false)) await notInList.click();
    await page.getByPlaceholder('e.g. John Doe').fill(PARTICIPANT_NAME);
    await page.getByRole('button', { name: 'Join Retrospective' }).click();
  }
  await expect(phaseHeading).toBeVisible({ timeout: 15_000 });
};

// A Dashboard tab, by its role and its label: the icon beside the label is
// aria-hidden, so the label is the tab's whole name ("Settings").
const dashboardTab = (page: Page, label: string) => page.getByRole('button', { name: label, exact: true });

const discoveryNote = (page: Page) => page.getByRole('note', { name: 'New: create your actions in Jira' });

// Another address than any mock's (nothing listens on port 9), saved before
// each test: see the describe's beforeEach.
const ANOTHER_JIRA_URL = 'http://127.0.0.1:9/jira';

// Saves the console's Jira card. Saving another address than the stored one
// asks first, in a dialog of the page (every team's token stops opening), and
// only its confirm button saves; with the stored address, Save saves at once.
const saveJiraSettings = async (page: Page, card: Locator) => {
  await card.getByRole('button', { name: 'Save the Jira settings' }).click();
  const saved = card.getByText('Jira settings saved');
  const addressDialog = page.getByRole('dialog', { name: 'Change the Jira address?' });
  await expect(saved.or(addressDialog).first()).toBeVisible({ timeout: 10_000 });
  if (await addressDialog.count()) await addressDialog.getByRole('button', { name: 'Change the address' }).click();
  await expect(saved).toBeVisible({ timeout: 10_000 });
};

// The console's Jira, pointed at this run's mock: the first test's console
// steps, for a test that must stand on its own.
const enableJira = async (page: Page, mock: JiraMock) => {
  await openConsole(page);
  const card = page.getByRole('region', { name: 'Jira', exact: true });
  await expect(card.getByRole('button', { name: 'Save the Jira settings' })).not.toHaveAttribute('aria-disabled', 'true');
  const enable = card.getByRole('switch', { name: 'Enable Jira' });
  if ((await enable.getAttribute('aria-checked')) !== 'true') await enable.click();
  await expect(enable).toHaveAttribute('aria-checked', 'true');
  await card.getByLabel('Jira base URL').fill(mock.url);
  await saveJiraSettings(page, card);
  await page.getByRole('button', { name: 'Exit Admin Mode' }).click();
  await expect(page.getByRole('heading', { name: 'Your Teams' })).toBeVisible({ timeout: 10_000 });
};

// A retrospective with a participant, run up to Review with these actions.
const runRetroToReview = async (facilitator: Page, participant: Page, teamName: string, actions: string[]) => {
  await dashboardTab(facilitator, 'Actions').click();
  await facilitator.getByRole('button', { name: 'New Retrospective' }).click();
  await createRetroFromDialog(facilitator, 'start_stop_continue');
  await expect(facilitator.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 15_000 });
  const inviteUrl = await readInviteLink(facilitator);
  await joinThroughInvite(participant, inviteUrl, teamName);

  await facilitator.getByRole('button', { name: 'BRAINSTORM', exact: true }).click();
  const idea = facilitator.getByRole('textbox', { name: 'Add an idea...' }).first();
  await expect(idea).toBeVisible({ timeout: 15_000 });
  await idea.fill(TICKET);
  await idea.press('Enter');
  await expect(facilitator.getByText(TICKET)).toBeVisible();
  await wait(1_000);

  await facilitator.getByRole('button', { name: 'DISCUSS', exact: true }).click();
  await expect(facilitator.getByText('Discuss & Propose Actions')).toBeVisible({ timeout: 15_000 });
  const proposal = facilitator.getByPlaceholder('Propose an action...').first();
  for (const text of actions) {
    await proposal.fill(text);
    await facilitator.getByRole('button', { name: 'Directly Accept Action' }).first().click();
    await expect(facilitator.getByText(`Accepted: ${text}`)).toBeVisible({ timeout: 10_000 });
  }
  await wait(1_000);

  await facilitator.getByRole('button', { name: 'REVIEW', exact: true }).click();
  await expect(facilitator.getByText('Review Actions')).toBeVisible({ timeout: 15_000 });
  await expect(participant.getByText('Review Actions')).toBeVisible({ timeout: 15_000 });
  for (const text of actions) await expect(reviewRow(facilitator, text)).toBeVisible({ timeout: 10_000 });
};

test.describe('Creating actions in Jira', () => {
  let mock: JiraMock;
  const contexts: BrowserContext[] = [];

  const newPage = async (browser: Browser) => {
    const context = await browser.newContext();
    contexts.push(context);
    return context.newPage();
  };

  test.beforeAll(async () => {
    mock = await startJiraMock({ port: 0, contextPath: '/jira' });
  });

  // Each test starts from another saved address, as a run that died before
  // its afterAll leaves one behind (the mock listens on a new port every
  // run), so each one, run alone or after the others, meets the dialog that
  // saving this run's address asks for, and gets through it
  // (saveJiraSettings). Jira stays off until the test turns it on.
  test.beforeEach(async () => {
    const api = await apiRequest.newContext({ baseURL: 'http://localhost:3000' });
    try {
      const response = await api.post('/api/super-admin/update-jira-settings', {
        data: { password: SUPER_ADMIN_PASSWORD, enabled: false, baseUrl: ANOTHER_JIRA_URL, allowSelfSignedCerts: false },
      });
      expect(response.ok(), `saving another Jira address answered ${response.status()}`).toBe(true);
    } finally {
      await api.dispose();
    }
  });

  test.afterAll(async () => {
    await Promise.all(contexts.map(context => context.close()));
    // Later specs must find a deployment without Jira: turn it off through
    // the console's own route, with the console's credential.
    const api = await apiRequest.newContext({ baseURL: 'http://localhost:3000' });
    try {
      const response = await api.post('/api/super-admin/update-jira-settings', {
        data: { password: SUPER_ADMIN_PASSWORD, enabled: false, baseUrl: null, allowSelfSignedCerts: false },
      });
      expect(response.ok(), `turning Jira off answered ${response.status()}`).toBe(true);
    } finally {
      await api.dispose();
      await mock?.close();
    }
  });

  test('a facilitator sends a retrospective\'s actions to Jira, once', async ({ browser }, testInfo) => {
    test.setTimeout(300_000);
    const facilitator = await newPage(browser);
    const participant = await newPage(browser);

    // ---- The console: the deployment's one Jira -------------------------
    await openConsole(facilitator);
    const consoleCard = facilitator.getByRole('region', { name: 'Jira', exact: true });
    await expect(consoleCard).toBeVisible();
    // Wait for the stored settings: Save is unavailable until they are read.
    await expect(consoleCard.getByRole('button', { name: 'Save the Jira settings' })).not.toHaveAttribute('aria-disabled', 'true');
    const enable = consoleCard.getByRole('switch', { name: 'Enable Jira' });
    if ((await enable.getAttribute('aria-checked')) !== 'true') await enable.click();
    await expect(enable).toHaveAttribute('aria-checked', 'true');
    await consoleCard.getByLabel('Jira base URL').fill(mock.url);
    await consoleCard.getByRole('button', { name: 'Test', exact: true }).click();
    await expect(consoleCard.getByText('Jira answered: version 10.3.1, Jira Data Center or Server.')).toBeVisible({ timeout: 10_000 });
    // The card, not the console: the console is audited whole by
    // admin-console-accessibility.spec.ts, but never in this state (Jira on,
    // the mock's address tested), so the card is measured here, on its own.
    // The card warns, beside the field, that the address differs from the
    // saved one (the beforeEach's), and is audited with that warning.
    await audit(facilitator, testInfo, 'jira-console-card', { scope: consoleCard });
    await saveJiraSettings(facilitator, consoleCard);
    await facilitator.getByRole('button', { name: 'Exit Admin Mode' }).click();
    await expect(facilitator.getByRole('heading', { name: 'Your Teams' })).toBeVisible({ timeout: 10_000 });

    // ---- The team: two backlog actions, then Settings → Jira --------------
    await createTeam(facilitator);
    await addBacklogAction(facilitator, PREVIOUS_ACTION);
    await addBacklogAction(facilitator, REMAINING_ACTION);

    // ---- No token yet: the button on the filters' row, the reason under it -
    // The maintainer's screenshot: the reason's column pushed the button into
    // the middle of the page. jsdom cannot measure, so the boxes are read here.
    const dashboardBatch = facilitator.getByRole('button', { name: 'Create in Jira (2)' });
    await expect(dashboardBatch).toHaveAttribute('aria-disabled', 'true', { timeout: 15_000 });
    await expect(dashboardBatch).toHaveAccessibleDescription(/^Jira is not connected for this team: add an access token in Settings → Jira\.$/);
    const reasonId = await dashboardBatch.getAttribute('aria-describedby');
    const reason = facilitator.locator(`[id="${reasonId}"]`);
    const openPill = facilitator.getByRole('button', { name: 'Open', exact: true });
    const actionList = dashboardRow(facilitator, PREVIOUS_ACTION).locator('xpath=..');
    const toolbar = openPill.locator('xpath=../..');
    {
      const [button, pill, note, list, icon] = await Promise.all(
        [dashboardBatch, openPill, reason, actionList, reason.locator('.material-symbols-outlined')].map(boxOf)
      );
      // On the pills' row, the same height (the icon no longer stretches it).
      expect(Math.abs(button.top - pill.top)).toBeLessThanOrEqual(1);
      expect(Math.abs(button.bottom - pill.bottom)).toBeLessThanOrEqual(1);
      // Docked to the list's right edge, the note under it, right edges lined up.
      expect(Math.abs(button.right - list.right)).toBeLessThanOrEqual(1);
      expect(Math.abs(note.right - button.right)).toBeLessThanOrEqual(1);
      expect(note.top).toBeGreaterThanOrEqual(button.bottom);
      // About text height, not the 24px glyph the unlayered icon rule gave it.
      expect(icon.height).toBeLessThanOrEqual(17);
    }
    // A phone: a left-aligned stack, the note within the screen. Re-rendered,
    // not reloaded, so the per-IP read budget is not spent.
    await facilitator.setViewportSize({ width: 320, height: 900 });
    {
      const [button, note, list] = await Promise.all([dashboardBatch, reason, actionList].map(boxOf));
      expect(Math.abs(button.left - list.left)).toBeLessThanOrEqual(1);
      expect(note.left).toBeGreaterThanOrEqual(0);
      expect(note.right).toBeLessThanOrEqual(320);
      expect(button.right).toBeLessThanOrEqual(320);
      expect(await toolbar.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
    }
    await facilitator.setViewportSize({ width: 1280, height: 900 });

    await dashboardTab(facilitator, 'Settings').click();
    const settingsCard = facilitator.getByRole('region', { name: 'Jira', exact: true });
    await expect(settingsCard.getByText('No token saved yet.')).toBeVisible({ timeout: 15_000 });
    await settingsCard.getByLabel('Jira access token').fill(JIRA_MOCK_PAT);
    await settingsCard.getByRole('button', { name: 'Save the token' }).click();
    await expect(settingsCard.getByText(/^Connected to Jira as Retro Bot, set on /)).toBeVisible({ timeout: 15_000 });
    // The token is write-only: nothing on the page holds it any more.
    await expect(facilitator.locator(`input[value="${JIRA_MOCK_PAT}"]`)).toHaveCount(0);

    const projectKey = settingsCard.getByLabel('Project key');
    await projectKey.fill('PROJ');
    await projectKey.press('Enter');
    const issueType = settingsCard.getByLabel('Issue type');
    // The list is read from Jira with the team's token: Task is one of three.
    await expect(issueType.locator('option', { hasText: 'Task' })).toHaveCount(1, { timeout: 10_000 });
    await issueType.selectOption({ label: 'Task' });
    await settingsCard.getByLabel('Labels').fill(LABEL);
    await settingsCard.getByRole('button', { name: 'Save the target' }).click();
    await expect(settingsCard.getByText('Target saved')).toBeVisible({ timeout: 10_000 });
    // The card only, as for the console: the rest of Settings was never audited.
    await audit(facilitator, testInfo, 'jira-settings-card', { scope: settingsCard });

    // ---- A retrospective with a participant, up to Review ------------------
    await dashboardTab(facilitator, 'Actions').click();
    await facilitator.getByRole('button', { name: 'New Retrospective' }).click();
    await createRetroFromDialog(facilitator, 'start_stop_continue');
    await expect(facilitator.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 15_000 });
    const inviteUrl = await readInviteLink(facilitator);
    await joinThroughInvite(participant, inviteUrl);

    await facilitator.getByRole('button', { name: 'BRAINSTORM', exact: true }).click();
    const idea = facilitator.getByRole('textbox', { name: 'Add an idea...' }).first();
    await expect(idea).toBeVisible({ timeout: 15_000 });
    await idea.fill(LONG_TICKET);
    await idea.press('Enter');
    await expect(facilitator.getByText(LONG_TICKET)).toBeVisible();
    await wait(1_000);

    await facilitator.getByRole('button', { name: 'DISCUSS', exact: true }).click();
    await expect(facilitator.getByText('Discuss & Propose Actions')).toBeVisible({ timeout: 15_000 });
    const proposal = facilitator.getByPlaceholder('Propose an action...').first();
    for (const text of NEW_ACTIONS) {
      await proposal.fill(text);
      await facilitator.getByRole('button', { name: 'Directly Accept Action' }).first().click();
      await expect(facilitator.getByText(`Accepted: ${text}`)).toBeVisible({ timeout: 10_000 });
    }
    await wait(1_000);

    await facilitator.getByRole('button', { name: 'REVIEW', exact: true }).click();
    await expect(facilitator.getByText('Review Actions')).toBeVisible({ timeout: 15_000 });
    await expect(participant.getByText('Review Actions')).toBeVisible({ timeout: 15_000 });
    for (const text of NEW_ACTIONS) await expect(reviewRow(facilitator, text)).toBeVisible({ timeout: 10_000 });
    await expect(reviewRow(facilitator, PREVIOUS_ACTION)).toBeVisible({ timeout: 10_000 });

    // ---- The discovery note: everyone sees it once ----------------------
    // The facilitator's Review step, audited with the note, the batch button
    // and every per-action control on screen.
    await expect(discoveryNote(facilitator)).toBeVisible({ timeout: 15_000 });
    await expect(discoveryNote(facilitator)).toContainText('The “Create in Jira” buttons are just below.');
    const batchButton = facilitator.getByRole('button', { name: 'Create in Jira (2)' });
    await expect(batchButton).toBeVisible({ timeout: 15_000 });
    await expect(facilitator.getByRole('button', { name: `Create in Jira, ${PREVIOUS_ACTION}` })).toBeVisible();
    // The step itself, under the session header: the header and the
    // participants panel are the session's chrome, which
    // accessibility-audit.spec.ts audits on five other phases, with two
    // participants of different colours.
    const reviewStep = facilitator.getByRole('heading', { name: 'Review Actions', level: 2 }).locator('xpath=../..');
    await audit(facilitator, testInfo, 'jira-review-step', { scope: reviewStep });

    // A participant reads that it exists, and never gets a button.
    await expect(discoveryNote(participant)).toBeVisible({ timeout: 15_000 });
    await expect(discoveryNote(participant)).toContainText('Your facilitator can send the actions to Jira.');
    await expect(participant.getByRole('button', { name: /^Create in Jira/ })).toHaveCount(0);
    await discoveryNote(participant).getByRole('button', { name: 'Got it', exact: true }).click();
    await expect(discoveryNote(participant)).toHaveCount(0);
    // The note waits for the team's Jira status before it shows, so "not
    // shown" means something only once that status is in.
    const statusRead = participant.waitForResponse(res => res.url().endsWith('/jira/status') && res.status() === 200);
    await participant.reload();
    await statusRead;
    await expect(participant.getByText('Review Actions')).toBeVisible({ timeout: 15_000 });
    for (const text of NEW_ACTIONS) await expect(reviewRow(participant, text)).toBeVisible({ timeout: 10_000 });
    await wait(500);
    await expect(discoveryNote(participant)).toHaveCount(0);

    // ---- "Create in Jira (2)": preview, confirm, keys --------------------
    await batchButton.click();
    const dialog = facilitator.getByRole('dialog', { name: 'Create the actions in Jira' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('In the project PROJ')).toBeVisible();
    await expect(dialog.getByText(`Labels: ${LABEL}`)).toBeVisible();
    // The preview is what Jira receives: each summary, and a description that
    // names the retrospective and who asked.
    for (const text of NEW_ACTIONS) await expect(dialog.getByText(text, { exact: true })).toBeVisible();
    await expect(dialog.getByText(/Requested in RetroGemini as /).first()).toBeVisible();
    await audit(facilitator, testInfo, 'jira-batch-dialog', { scope: dialog });

    // Kept to send it once more below, as a second click from a stale screen would.
    const firstBatch = facilitator.waitForRequest(req => req.method() === 'POST' && req.url().endsWith('/jira/issues'));
    await dialog.getByRole('button', { name: 'Create 2 issues' }).click();
    await expect(dialog.getByText('2 issues created', { exact: true })).toBeVisible({ timeout: 20_000 });
    const sentBody = (await firstBatch).postDataJSON() as Record<string, unknown>;
    expect(sentBody.actionIds).toHaveLength(2);
    expect(issueCount(mock)).toBe(2);
    const newKeys = NEW_ACTIONS.map(text => keyOf(mock, text));
    // The only place the session, the record and the route meet end to end:
    // the issue quotes the card whole, not the 50 characters the screens show.
    expect(mock.issues({ label: LABEL }).find(issue => issue.summary === NEW_ACTIONS[0])?.description).toContain(LONG_TICKET);
    for (const key of newKeys) await expect(dialog.getByRole('link', { name: linkName(key) })).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);

    // Both browsers show each key on its own action: the participant through
    // the server's patch of the live session, without clicking anything.
    for (const page of [facilitator, participant]) {
      for (const [index, text] of NEW_ACTIONS.entries()) {
        await expect(reviewRow(page, text).getByRole('link', { name: linkName(newKeys[index]) })).toBeVisible({ timeout: 15_000 });
      }
    }

    // ---- A previous action, from its own row ------------------------------
    await facilitator.getByRole('button', { name: `Create in Jira, ${PREVIOUS_ACTION}` }).click();
    await expect.poll(() => issueCount(mock), { timeout: 15_000 }).toBe(3);
    const previousKey = keyOf(mock, PREVIOUS_ACTION);
    for (const page of [facilitator, participant]) {
      await expect(reviewRow(page, PREVIOUS_ACTION).getByRole('link', { name: linkName(previousKey) })).toBeVisible({ timeout: 15_000 });
    }

    // ---- Reload: the team record holds the keys ---------------------------
    for (const page of [facilitator, participant]) {
      await page.reload();
      await expect(page.getByText('Review Actions')).toBeVisible({ timeout: 15_000 });
      for (const [index, text] of NEW_ACTIONS.entries()) {
        await expect(reviewRow(page, text).getByRole('link', { name: linkName(newKeys[index]) })).toBeVisible({ timeout: 15_000 });
      }
      await expect(reviewRow(page, PREVIOUS_ACTION).getByRole('link', { name: linkName(previousKey) })).toBeVisible({ timeout: 15_000 });
    }

    // ---- Never twice -------------------------------------------------------
    // Nothing linked is offered again: no batch button over the new actions,
    // and the only per-action button left is the backlog action nobody sent.
    await expect(facilitator.getByRole('button', { name: /^Create in Jira \(/ })).toHaveCount(0);
    await expect(facilitator.getByRole('button', { name: /^Create in Jira, / })).toHaveCount(1);
    await expect(facilitator.getByRole('button', { name: `Create in Jira, ${REMAINING_ACTION}` })).toBeVisible();
    // And the very request that created them, sent again (a second click
    // from a screen that never learnt the keys), creates nothing: the server
    // re-checks the link under the team's write lock.
    const replay = await facilitator.request.post((await firstBatch).url(), { data: sentBody });
    expect(replay.ok()).toBe(true);
    const replayed = await replay.json() as { results: { status: string; key?: string }[] };
    expect(replayed.results.map(result => result.status)).toEqual(['already_linked', 'already_linked']);
    expect(replayed.results.map(result => result.key).sort()).toEqual([...newKeys].sort());
    expect(issueCount(mock)).toBe(3);

    // ---- The Dashboard's Actions tab --------------------------------------
    await facilitator.getByRole('button', { name: 'Leave the retrospective' }).click();
    await expect(facilitator.getByText(`${TEAM_NAME} Dashboard`)).toBeVisible({ timeout: 15_000 });
    await dismissAnnouncementsIfPresent(facilitator);
    await dashboardTab(facilitator, 'Actions').click();
    for (const [index, text] of NEW_ACTIONS.entries()) {
      await expect(dashboardRow(facilitator, text).getByRole('link', { name: linkName(newKeys[index]) })).toBeVisible({ timeout: 15_000 });
    }
    await expect(dashboardRow(facilitator, PREVIOUS_ACTION).getByRole('link', { name: linkName(previousKey) })).toBeVisible();
    // One open action is not in Jira yet: one to offer, in the batch and on its row.
    await expect(facilitator.getByRole('button', { name: 'Create in Jira (1)' })).toBeVisible({ timeout: 15_000 });
    const remainingButton = dashboardRow(facilitator, REMAINING_ACTION).getByRole('button', { name: `Create in Jira, ${REMAINING_ACTION}` });
    await expect(remainingButton).toBeVisible();
    await audit(facilitator, testInfo, 'jira-dashboard-actions');

    await remainingButton.click();
    await expect.poll(() => issueCount(mock), { timeout: 15_000 }).toBe(4);
    const remainingKey = keyOf(mock, REMAINING_ACTION);
    // The keyboard lands on the new link, which replaces the button.
    await expect(dashboardRow(facilitator, REMAINING_ACTION).getByRole('link', { name: linkName(remainingKey) })).toBeFocused({ timeout: 15_000 });

    await facilitator.reload();
    await expect(facilitator.getByText(`${TEAM_NAME} Dashboard`)).toBeVisible({ timeout: 15_000 });
    await dismissAnnouncementsIfPresent(facilitator);
    await expect(dashboardRow(facilitator, REMAINING_ACTION).getByRole('link', { name: linkName(remainingKey) })).toBeVisible({ timeout: 15_000 });
    await expect(facilitator.getByRole('button', { name: /^Create in Jira/ })).toHaveCount(0);

    // Every issue went where the team said, with the team's label, once each.
    const issues = mock.issues({ label: LABEL });
    expect(issues).toHaveLength(4);
    expect(new Set(issues.map(issue => issue.summary))).toEqual(new Set([...NEW_ACTIONS, PREVIOUS_ACTION, REMAINING_ACTION]));
    for (const issue of issues) {
      expect(issue.projectKey).toBe('PROJ');
      expect(issue.issueTypeId).toBe('10001');
      expect(issue.labels).toEqual([LABEL]);
    }
    // The token travelled as Data Center sends it, and only to the mock.
    const creates = mock.requests().filter(entry => entry.method === 'POST' && entry.path === '/jira/rest/api/2/issue');
    expect(creates).toHaveLength(4);
    for (const entry of creates) expect(entry.headers.authorization).toBe(`Bearer ${JIRA_MOCK_PAT}`);
  });

  // One parent issue per retrospective or health check (41.0): created the
  // first time one of its actions is sent, reused for its later ones; the
  // team dashboard's actions go under one issue for the whole team; and a
  // parent can be named for one send. The uncertain-parent, refusal and
  // budget paths are unit- and route-tested, where they are exact and cheap.
  test('a retrospective\'s actions go under one parent issue, reused for its later actions', async ({ browser }, testInfo) => {
    test.setTimeout(300_000);
    const teamName = `Jira-Parent-E2E-${STAMP}`;
    const label = `e2e-parent-${STAMP}`;
    const retroActions = ['Pin the build image', 'Rotate the on-call', 'Write the deploy runbook'];
    const backlogActions = ['Tidy the board', 'Book the demo room', 'Renew the certificate'];
    const parentIssues = () => mock.issues({ label, parentKey: null });
    const subtasksOf = (key: string) => mock.issues({ label, parentKey: key });
    const facilitator = await newPage(browser);
    const participant = await newPage(browser);

    await enableJira(facilitator, mock);
    await createTeam(facilitator, teamName);

    // ---- Settings → Jira: the third mode, two lists from one read ---------
    await dashboardTab(facilitator, 'Settings').click();
    const settingsCard = facilitator.getByRole('region', { name: 'Jira', exact: true });
    await expect(settingsCard.getByText('No token saved yet.')).toBeVisible({ timeout: 15_000 });
    await settingsCard.getByLabel('Jira access token').fill(JIRA_MOCK_PAT);
    await settingsCard.getByRole('button', { name: 'Save the token' }).click();
    await expect(settingsCard.getByText(/^Connected to Jira as Retro Bot, set on /)).toBeVisible({ timeout: 15_000 });

    await settingsCard.getByRole('radio', { name: 'Sub-tasks of a new issue per retrospective or health check' }).check();
    const projectKey = settingsCard.getByLabel('Project key');
    await projectKey.fill('PROJ');
    await projectKey.press('Enter');
    const parentType = settingsCard.getByLabel('Type of the parent issue');
    const subtaskType = settingsCard.getByLabel('Sub-task type');
    // Read once from Jira: the standard types for the parent, and PROJ's one
    // sub-task type (on createmeta's second page), chosen for the facilitator.
    // (`hasText` is a case-insensitive substring: "Sub-task" holds "task".)
    await expect(parentType.locator('option', { hasText: /^Task$/ })).toHaveCount(1, { timeout: 10_000 });
    await expect(parentType.locator('option', { hasText: /^Sub-task$/ })).toHaveCount(0);
    await expect(subtaskType.locator('option', { hasText: /^Sub-task$/ })).toHaveCount(1);
    await expect(subtaskType.locator('option', { hasText: /^Task$/ })).toHaveCount(0);
    await parentType.selectOption({ label: 'Task' });
    await expect(subtaskType).toHaveValue('10005');
    await settingsCard.getByLabel('Labels').fill(label);
    await audit(facilitator, testInfo, 'jira-settings-card-session-parent', { scope: settingsCard });
    await settingsCard.getByRole('button', { name: 'Save the target' }).click();
    await expect(settingsCard.getByText('Target saved')).toBeVisible({ timeout: 10_000 });

    // ---- A retrospective's three actions: one parent, three sub-tasks -----
    await runRetroToReview(facilitator, participant, teamName, retroActions);
    await facilitator.getByRole('button', { name: 'Create in Jira (3)' }).click();
    const dialog = facilitator.getByRole('dialog', { name: 'Create the actions in Jira' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('As sub-tasks of one issue per retrospective or health check, in the project PROJ')).toBeVisible();
    const parentsPreview = dialog.getByRole('list', { name: 'Parent issues' });
    await expect(parentsPreview.getByText(/^New parent issue: Retrospective actions: /)).toBeVisible();
    await expect(dialog.getByLabel('Parent issue (optional)')).toBeVisible();
    await audit(facilitator, testInfo, 'jira-batch-dialog-session-parent', { scope: dialog });
    // Three actions and the retrospective's parent issue.
    await dialog.getByRole('button', { name: 'Create 4 issues' }).click();
    await expect(dialog.getByText('3 issues created', { exact: true })).toBeVisible({ timeout: 20_000 });

    expect(parentIssues()).toHaveLength(1);
    const [retroParent] = parentIssues();
    expect(retroParent.issueTypeId).toBe('10001');
    expect(retroParent.labels).toEqual([label]);
    expect(retroParent.summary).toMatch(/^Retrospective actions: /);
    const subtasks = subtasksOf(retroParent.key);
    expect(subtasks.map(issue => issue.summary).sort()).toEqual([...retroActions].sort());
    for (const issue of subtasks) expect(issue.issueTypeId).toBe('10005');
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);

    // The Review step names the parent issue to the facilitator; both
    // browsers show each sub-task on its action, the participant through the
    // server's patch of the live session.
    const parentLine = facilitator.getByText('Parent issue in Jira:').locator('xpath=..');
    await expect(parentLine.getByRole('link', { name: linkName(retroParent.key) })).toBeVisible({ timeout: 15_000 });
    await expect(participant.getByText('Parent issue in Jira:')).toHaveCount(0);
    for (const page of [facilitator, participant]) {
      for (const text of retroActions) {
        const key = subtasks.find(issue => issue.summary === text)?.key ?? '';
        await expect(reviewRow(page, text).getByRole('link', { name: linkName(key) })).toBeVisible({ timeout: 15_000 });
      }
    }

    // ---- The team dashboard: one parent issue for the whole team ----------
    await facilitator.getByRole('button', { name: 'Leave the retrospective' }).click();
    await expect(facilitator.getByText(`${teamName} Dashboard`)).toBeVisible({ timeout: 15_000 });
    await dismissAnnouncementsIfPresent(facilitator);
    await dashboardTab(facilitator, 'Actions').click();
    for (const text of backlogActions) await addBacklogAction(facilitator, text);

    // The first: its row opens the dialog, which creates the team's parent.
    await dashboardRow(facilitator, backlogActions[0]).getByRole('button', { name: `Create in Jira…, ${backlogActions[0]}` }).click();
    await expect(dialog.getByRole('list', { name: 'Parent issues' }).getByText(`New parent issue: Team actions: ${teamName}`)).toBeVisible();
    await dialog.getByRole('button', { name: 'Create 2 issues' }).click();
    await expect(dialog.getByText('1 issue created', { exact: true })).toBeVisible({ timeout: 20_000 });
    await dialog.getByRole('button', { name: 'Close' }).click();
    expect(parentIssues()).toHaveLength(2);
    const teamParent = parentIssues().find(issue => issue.key !== retroParent.key);
    expect(teamParent?.summary).toBe(`Team actions: ${teamName}`);

    // The second reuses it: no parent issue created.
    await dashboardRow(facilitator, backlogActions[1]).getByRole('button', { name: `Create in Jira…, ${backlogActions[1]}` }).click();
    const reused = dialog.getByRole('list', { name: 'Parent issues' });
    await expect(reused.getByText('Existing parent issue')).toBeVisible();
    await expect(reused.getByRole('link', { name: linkName(teamParent?.key ?? '') })).toBeVisible();
    await dialog.getByRole('button', { name: 'Create 1 issue' }).click();
    await expect(dialog.getByText('1 issue created', { exact: true })).toBeVisible({ timeout: 20_000 });
    await dialog.getByRole('button', { name: 'Close' }).click();
    expect(parentIssues()).toHaveLength(2);
    expect(subtasksOf(teamParent?.key ?? '').map(issue => issue.summary).sort()).toEqual([backlogActions[0], backlogActions[1]].sort());

    // ---- A parent issue named for one send, in another project ------------
    const opsParent = mock.addIssue({ projectKey: 'OPS', issueTypeId: '10001', summary: 'Operations follow-ups' });
    await dashboardRow(facilitator, backlogActions[2]).getByRole('button', { name: `Create in Jira…, ${backlogActions[2]}` }).click();
    const field = dialog.getByLabel('Parent issue (optional)');
    await field.fill(opsParent);
    await field.press('Enter');
    await expect(dialog.getByText(`${opsParent} is in the project OPS.`)).toBeVisible({ timeout: 10_000 });
    // PROJ's sub-task type does not exist in OPS: OPS's own is asked for.
    const opsType = dialog.getByLabel('Sub-task type in OPS');
    await opsType.selectOption({ label: 'Technical sub-task' });
    // The dashboard keeps its own parent issue for its other actions.
    await expect(dialog.getByRole('list', { name: 'Parent issues' })).toContainText(`Goes under ${opsParent}; keeps ${teamParent?.key} for its other actions`);
    await dialog.getByRole('button', { name: 'Create 1 issue' }).click();
    await expect(dialog.getByText('1 issue created', { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(dialog.getByText(/is now its parent issue/)).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Close' }).click();

    const underOps = subtasksOf(opsParent);
    expect(underOps).toHaveLength(1);
    expect(underOps[0]).toMatchObject({ summary: backlogActions[2], projectKey: 'OPS', issueTypeId: '10006' });
    // Still two parent issues of this team: the retrospective's and the dashboard's.
    expect(parentIssues()).toHaveLength(2);
    expect(subtasksOf(teamParent?.key ?? '')).toHaveLength(2);
  });

  // The team's board (50.0): on a Scrum board each issue goes into the active
  // sprint, on a Kanban board to the column chosen; and each issue is
  // assigned to its action's assignee, through the Jira user stored for them,
  // or said before it is created to have nobody Jira can assign it to (51.0).
  // Every refusal, the time bound and the rollout are unit- and
  // route-tested; this shows the settings, the dialog and Jira meet.
  test('each issue lands on the team\'s board, assigned to its action\'s assignee', async ({ browser }, testInfo) => {
    test.setTimeout(240_000);
    const teamName = `Jira-Board-E2E-${STAMP}`;
    const label = `e2e-board-${STAMP}`;
    const [scrumAction, kanbanAction, unassignedAction] = ['Fix the flaky login test', 'Split the deploy job', 'Rotate the on-call schedule'];
    const issueOf = (summary: string) => mock.issues({ label }).find(issue => issue.summary === summary);
    const facilitator = await newPage(browser);

    await enableJira(facilitator, mock);
    await createTeam(facilitator, teamName);

    // ---- Settings → Jira: a Scrum board, and the facilitator's Jira user ---
    await dashboardTab(facilitator, 'Settings').click();
    const settingsCard = facilitator.getByRole('region', { name: 'Jira', exact: true });
    await expect(settingsCard.getByText('No token saved yet.')).toBeVisible({ timeout: 15_000 });
    await settingsCard.getByLabel('Jira access token').fill(JIRA_MOCK_PAT);
    await settingsCard.getByRole('button', { name: 'Save the token' }).click();
    await expect(settingsCard.getByText(/^Connected to Jira as Retro Bot, set on /)).toBeVisible({ timeout: 15_000 });

    const projectKey = settingsCard.getByLabel('Project key');
    await projectKey.fill('PROJ');
    await projectKey.press('Enter');
    const issueType = settingsCard.getByLabel('Issue type');
    await expect(issueType.locator('option', { hasText: 'Task' })).toHaveCount(1, { timeout: 10_000 });
    await issueType.selectOption({ label: 'Task' });
    await settingsCard.getByLabel('Labels').fill(label);
    // Read from Jira with the team's token when the field is left.
    const board = settingsCard.getByLabel('Board (optional)');
    await board.fill('7');
    await board.press('Enter');
    await expect(board).toHaveAccessibleDescription(
      /Scrum board PROJ Scrum board: each issue goes into the active sprint, Sprint 12\./,
      { timeout: 10_000 }
    );
    await settingsCard.getByRole('button', { name: 'Save the target' }).click();
    await expect(settingsCard.getByText('Target saved')).toBeVisible({ timeout: 10_000 });

    // Found in Jira by login before anything is stored.
    await settingsCard.getByRole('textbox', { name: 'Jira user of Facilitator' }).fill('alice');
    await settingsCard.getByRole('button', { name: 'Save, Jira user of Facilitator' }).click();
    await expect(settingsCard.getByText('Alice Martin (alice)')).toBeVisible({ timeout: 10_000 });
    await expect(settingsCard.getByRole('status').filter({ hasText: 'are now assigned to Alice Martin' })).toBeVisible();
    await audit(facilitator, testInfo, 'jira-settings-card-board-users', { scope: settingsCard });

    // ---- An action of the facilitator's, sent from the Dashboard ----------
    await dashboardTab(facilitator, 'Actions').click();
    await addBacklogAction(facilitator, scrumAction);
    await facilitator.getByLabel(`Assignee for the action: ${scrumAction}`).selectOption({ label: 'Facilitator' });
    await facilitator.getByRole('button', { name: 'Create in Jira (1)' }).click();
    const dialog = facilitator.getByRole('dialog', { name: 'Create the actions in Jira' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Board PROJ Scrum board: each issue goes into the active sprint, else the next one')).toBeVisible();
    await expect(dialog.getByText('Assignee in Jira')).toBeVisible();
    await expect(dialog.getByText('Alice Martin', { exact: true })).toBeVisible();
    await audit(facilitator, testInfo, 'jira-batch-dialog-board', { scope: dialog });
    await dialog.getByRole('button', { name: 'Create 1 issue' }).click();
    await expect(dialog.getByText('1 issue created', { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(dialog.getByText('Assigned to Alice Martin')).toBeVisible();
    await expect(dialog.getByText('In the sprint Sprint 12')).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).click();
    expect(issueOf(scrumAction)).toMatchObject({ projectKey: 'PROJ', assignee: 'alice', sprintId: '41', statusId: '10000' });

    // ---- A Kanban board: the column is the issue's status -----------------
    await dashboardTab(facilitator, 'Settings').click();
    await board.fill('8');
    await board.press('Enter');
    await expect(board).toHaveAccessibleDescription(/Kanban board OPS Kanban board: each issue goes to the column chosen below\./, { timeout: 10_000 });
    const column = settingsCard.getByLabel('Column');
    // The columns Jira maps a status to: "Unmapped" has none.
    await expect(column.locator('option', { hasText: 'Unmapped' })).toHaveCount(0);
    await column.selectOption({ label: 'Selected for Development' });
    await settingsCard.getByRole('button', { name: 'Save the target' }).click();
    await expect(settingsCard.getByText('Target saved')).toBeVisible({ timeout: 10_000 });

    await dashboardTab(facilitator, 'Actions').click();
    await addBacklogAction(facilitator, kanbanAction);
    await facilitator.getByLabel(`Assignee for the action: ${kanbanAction}`).selectOption({ label: 'Facilitator' });
    await facilitator.getByRole('button', { name: 'Create in Jira (1)' }).click();
    await expect(dialog.getByText('Board OPS Kanban board: each action’s issue goes to the column Selected for Development')).toBeVisible();
    await dialog.getByRole('button', { name: 'Create 1 issue' }).click();
    await expect(dialog.getByText('1 issue created', { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(dialog.getByText('In the column Selected for Development')).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).click();
    expect(issueOf(kanbanAction)).toMatchObject({ assignee: 'alice', sprintId: null, statusId: '10001' });

    // ---- Nobody Jira can assign it to, said before it is created (51.0) ---
    // The facilitator's Jira user removed, and the roster holds no address
    // for them: the row's one click asks Jira first, and opens the dialog,
    // which says why, instead of creating.
    await dashboardTab(facilitator, 'Settings').click();
    await settingsCard.getByRole('button', { name: 'Remove, Jira user of Facilitator' }).click();
    await expect(settingsCard.getByRole('status').filter({ hasText: 'Facilitator has no Jira user anymore' })).toBeVisible({ timeout: 10_000 });
    await dashboardTab(facilitator, 'Actions').click();
    await addBacklogAction(facilitator, unassignedAction);
    await facilitator.getByLabel(`Assignee for the action: ${unassignedAction}`).selectOption({ label: 'Facilitator' });
    await dashboardRow(facilitator, unassignedAction).getByRole('button', { name: `Create in Jira, ${unassignedAction}` }).click();
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    await expect(dialog.getByText('Nobody: Facilitator has no Jira user in Settings → Jira, and no email address to find one')).toBeVisible();
    await expect(dialog.getByText('1 issue will be created without an assignee in Jira: its line “Assignee in Jira” says why.').first()).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Create 1 issue' })).toHaveAccessibleDescription(/1 issue will be created without an assignee/);
    expect(issueOf(unassignedAction)).toBeUndefined();
    await audit(facilitator, testInfo, 'jira-batch-dialog-assignees', { scope: dialog });
    await dialog.getByRole('button', { name: 'Create 1 issue' }).click();
    await expect(dialog.getByText('1 issue created', { exact: true })).toBeVisible({ timeout: 20_000 });
    await dialog.getByRole('button', { name: 'Close' }).click();
    expect(issueOf(unassignedAction)).toMatchObject({ assignee: null });
  });

  // 54.0, a field report: an improvement action accepted at the ROTI comes
  // after the Review step, where the session's actions were sent to Jira, and
  // stayed out of Jira unless the facilitator went back to Review for it. Its
  // row on the Close step's dark card now has the Review step's control.
  test('a follow-up action accepted at the ROTI goes to Jira from the Close step', async ({ browser }, testInfo) => {
    test.setTimeout(240_000);
    const teamName = `Jira-ROTI-E2E-${STAMP}`;
    const label = `e2e-roti-${STAMP}`;
    const reviewAction = 'Pair on the release';
    const rotiAction = 'Keep the retro to one hour';
    const issueOf = (summary: string) => mock.issues({ label }).find(issue => issue.summary === summary);
    const facilitator = await newPage(browser);
    const participant = await newPage(browser);

    await enableJira(facilitator, mock);
    await createTeam(facilitator, teamName);
    await dashboardTab(facilitator, 'Settings').click();
    const settingsCard = facilitator.getByRole('region', { name: 'Jira', exact: true });
    await expect(settingsCard.getByText('No token saved yet.')).toBeVisible({ timeout: 15_000 });
    await settingsCard.getByLabel('Jira access token').fill(JIRA_MOCK_PAT);
    await settingsCard.getByRole('button', { name: 'Save the token' }).click();
    await expect(settingsCard.getByText(/^Connected to Jira as Retro Bot, set on /)).toBeVisible({ timeout: 15_000 });
    const projectKey = settingsCard.getByLabel('Project key');
    await projectKey.fill('PROJ');
    await projectKey.press('Enter');
    const issueType = settingsCard.getByLabel('Issue type');
    await expect(issueType.locator('option', { hasText: 'Task' })).toHaveCount(1, { timeout: 10_000 });
    await issueType.selectOption({ label: 'Task' });
    await settingsCard.getByLabel('Labels').fill(label);
    await settingsCard.getByRole('button', { name: 'Save the target' }).click();
    await expect(settingsCard.getByText('Target saved')).toBeVisible({ timeout: 10_000 });

    // ---- Review: the session's actions go to Jira, as a team does ---------
    await runRetroToReview(facilitator, participant, teamName, [reviewAction]);
    await facilitator.getByRole('button', { name: 'Create in Jira (1)' }).click();
    const dialog = facilitator.getByRole('dialog', { name: 'Create the actions in Jira' });
    await dialog.getByRole('button', { name: 'Create 1 issue' }).click();
    await expect(dialog.getByText('1 issue created', { exact: true })).toBeVisible({ timeout: 20_000 });
    await dialog.getByRole('button', { name: 'Close' }).click();
    expect(issueOf(reviewAction)).toBeDefined();

    // ---- Close: the ROTI, then a follow-up action accepted at once --------
    await facilitator.getByRole('button', { name: 'Next: Close Retro' }).click();
    await expect(facilitator.getByRole('heading', { name: 'Session Closed' })).toBeVisible({ timeout: 15_000 });
    await expect(participant.getByRole('heading', { name: 'Session Closed' })).toBeVisible({ timeout: 15_000 });
    await facilitator.getByRole('button', { name: 'Reveal Results' }).click();
    const field = facilitator.getByPlaceholder('Propose a follow-up action from ROTI feedback...');
    await expect(field).toBeVisible({ timeout: 10_000 });
    await field.fill(rotiAction);
    await facilitator.getByRole('button', { name: 'Directly Accept Action' }).click();

    // Its own control, on its row: one click in project mode.
    const create = facilitator.getByRole('button', { name: `Create in Jira, ${rotiAction}` });
    await expect(create).toBeVisible({ timeout: 15_000 });
    await expect(participant.getByText(rotiAction)).toBeVisible({ timeout: 15_000 });
    await expect(participant.getByRole('button', { name: /^Create in Jira/ })).toHaveCount(0);
    // The Close step's card, dark, with the control on it.
    const closeCard = facilitator.getByRole('heading', { name: 'ROTI Follow-up Actions' }).locator('xpath=../../..');
    await audit(facilitator, testInfo, 'jira-roti-follow-up', { scope: closeCard });
    await create.click();

    await expect.poll(() => issueOf(rotiAction)?.key ?? null, { timeout: 15_000 }).not.toBeNull();
    const rotiIssue = issueOf(rotiAction)!;
    // Said for what it is: a follow-up of the ROTI, not of a card.
    expect(rotiIssue.description).toContain('ROTI follow');
    expect(rotiIssue.labels).toEqual([label]);
    // Both browsers show its key: the participant through the server's
    // patch of the live session, without clicking anything.
    for (const page of [facilitator, participant]) {
      await expect(page.getByRole('link', { name: linkName(rotiIssue.key) })).toBeVisible({ timeout: 15_000 });
    }
    await expect(facilitator.getByRole('link', { name: linkName(rotiIssue.key) })).toBeFocused();
    // The Review step's issue was not sent again: one issue each.
    expect(mock.issues({ label })).toHaveLength(2);

    // A reload reads the key from the team record.
    await facilitator.reload();
    await expect(facilitator.getByRole('heading', { name: 'Session Closed' })).toBeVisible({ timeout: 15_000 });
    await expect(facilitator.getByRole('link', { name: linkName(rotiIssue.key) })).toBeVisible({ timeout: 15_000 });
    await expect(facilitator.getByRole('button', { name: /^Create in Jira/ })).toHaveCount(0);
  });
});
