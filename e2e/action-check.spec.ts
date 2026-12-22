import { test, expect, request as apiRequest, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { dismissAnnouncementsIfPresent } from './helpers/announcements';
import { audit } from './helpers/axe';
import { startAiTwin, type AiTwin } from './helpers/aiTwin';
import { createRetroFromDialog } from './helpers/newRetro';

/**
 * The AI check of each action (49.0), end to end, on two screens: an action
 * added by anyone is analysed by the server with no gesture, its verdict is
 * shown in words to everyone with its reason behind a toggletip, the author
 * rewords it and the text changes on every screen with its votes, and the
 * original wording is never lost. In a retrospective's Discuss phase and on a
 * health check dimension (one behaviour for both session types).
 *
 * The deployment's LLM is a local twin on 127.0.0.1 (helpers/aiTwin.ts),
 * saved through the super-admin AI settings route and put back after: the
 * server calls it exactly as it would call the real one. The unit suites hold
 * the rest: the claim and its races (socketActionChecks.test.ts), the route
 * (aiRoutes.test.ts), the component and its contrast (proposalCheck.test.tsx,
 * actionCheckRows.test.tsx).
 */

const SUPER_ADMIN_PASSWORD = 'e2e-super-admin-password';
const TEAM_NAME = `E2E-ActionCheck-${Date.now()}`;
const TEAM_PASSWORD = 'testpass123456';

const WISH = 'Communicate better';
const WISH_REASON = 'A wish: it names no step anyone can finish.';
const CHECKLIST = 'Write the release checklist into our team practices';
const CHECKLIST_REASON = 'One step the team can do and check this sprint.';
const VAGUE_REASON = 'Says what to improve, not the first step to take.';
const REWORDINGS = [CHECKLIST, 'Run the release checklist before each deploy'];

const verdictOf = (text: string) => {
  if (text === WISH) return { verdict: 'not_an_action' as const, reason: WISH_REASON };
  if (text === CHECKLIST) return { verdict: 'concrete' as const, reason: CHECKLIST_REASON };
  return { verdict: 'vague' as const, reason: VAGUE_REASON };
};

const proposalRow = (page: Page, text: string): Locator =>
  page.locator('[data-proposal-row]').filter({ hasText: text });

/** A person who joins through an invite link, on a screen of their own. */
const joinThroughInvite = async (page: Page, inviteUrl: string, name: string, joined: Locator) => {
  await page.goto(inviteUrl);
  const joinHeading = page.getByText(`Join ${TEAM_NAME}`);
  const entryMode = await Promise.race([
    joinHeading.waitFor({ state: 'visible', timeout: 20_000 }).then(() => 'JOIN' as const),
    joined.waitFor({ state: 'visible', timeout: 20_000 }).then(() => 'AUTO_JOIN' as const)
  ]);
  if (entryMode === 'JOIN') {
    const notInList = page.getByRole('button', { name: "I'm not in the list" });
    const nameField = page.getByPlaceholder('e.g. John Doe');
    // isVisible() answers at once: wait for the form to draw one of its ways
    // in before choosing one (__tests__/e2eVisibilityWaits.test.ts).
    await expect(notInList.or(nameField).first()).toBeVisible({ timeout: 10_000 });
    if (await notInList.isVisible()) await notInList.click();
    await nameField.fill(name);
    await page.getByRole('button', { name: 'Join Retrospective' }).click();
  }
  await expect(joined).toBeVisible({ timeout: 20_000 });
};

/**
 * Waits for a newcomer to reach the facilitator's screen before the
 * facilitator changes the phase. A phase change sent on the revision before
 * the newcomer's arrival loses the compare-and-swap to it, and the heal puts
 * the phase back (`update-session`, docs/agents/realtime.md): the health
 * check stayed on its survey that way in a Step 5 run. The participants panel
 * draws the session's stored participants, so the newcomer's row there means
 * the facilitator's next write starts from the revision that holds them.
 */
const expectArrival = async (facilitator: Page, name: string) => {
  const row = facilitator.getByTestId('participants-panel').getByTestId('participant-row').filter({ hasText: name });
  await expect(row).toBeVisible({ timeout: 15_000 });
};

const inviteLink = async (facilitator: Page): Promise<string> => {
  await facilitator.locator('button[title="Invite / Join"]').click();
  await facilitator.getByRole('button', { name: 'CODE & LINK' }).click();
  const link = facilitator.locator('code').first();
  await expect(link).toContainText('?join=', { timeout: 15_000 });
  const url = (await link.textContent()) ?? '';
  await facilitator.getByRole('button', { name: 'Done' }).click();
  return url;
};

test.describe('The AI check of each action', () => {
  let twin: AiTwin;
  let api: APIRequestContext;
  let storedAi: Record<string, unknown> = { enabled: false, apiUrl: '' };
  const contexts: BrowserContext[] = [];

  const newPage = async (browser: Browser): Promise<Page> => {
    const context = await browser.newContext();
    contexts.push(context);
    return context.newPage();
  };

  test.beforeAll(async () => {
    twin = await startAiTwin({ check: verdictOf, reword: () => REWORDINGS });
    api = await apiRequest.newContext({ baseURL: 'http://localhost:3000' });
    const stored = await api.post('/api/super-admin/ai-settings', { data: { password: SUPER_ADMIN_PASSWORD } });
    expect(stored.ok(), `reading the AI settings answered ${stored.status()}`).toBe(true);
    storedAi = ((await stored.json()) as { ai?: Record<string, unknown> }).ai ?? storedAi;
    const saved = await api.post('/api/super-admin/update-ai-settings', {
      data: { password: SUPER_ADMIN_PASSWORD, enabled: true, apiUrl: twin.url }
    });
    expect(saved.ok(), `saving the twin as the AI endpoint answered ${saved.status()}`).toBe(true);
  });

  test.afterAll(async () => {
    await Promise.all(contexts.map((context) => context.close()));
    // Later specs must find the deployment's AI as it was: the setting is
    // put back through the console's own route, with its credential.
    try {
      const response = await api.post('/api/super-admin/update-ai-settings', {
        data: { password: SUPER_ADMIN_PASSWORD, ...storedAi }
      });
      expect(response.ok(), `putting the AI settings back answered ${response.status()}`).toBe(true);
    } finally {
      await api.dispose();
      await twin?.close();
    }
  });

  test('checks every action on every screen, and the author rewords one without losing it', async ({ browser }, testInfo) => {
    test.setTimeout(300_000);
    const facilitator = await newPage(browser);
    const participant = await newPage(browser);

    // ---- A team, a retrospective, a participant, one topic -------------
    await facilitator.goto('/');
    await facilitator.waitForLoadState('networkidle');
    await facilitator.getByRole('button', { name: '+ New Team' }).click();
    await facilitator.getByPlaceholder('e.g. Design Team').fill(TEAM_NAME);
    await facilitator.locator('input[type="password"]').fill(TEAM_PASSWORD);
    await facilitator.getByLabel('Recovery Email').fill('facilitator@example.com');
    await facilitator.getByRole('button', { name: 'Create & Join' }).click();
    await expect(facilitator.getByText(`${TEAM_NAME} Dashboard`)).toBeVisible({ timeout: 15_000 });
    await dismissAnnouncementsIfPresent(facilitator);

    await facilitator.getByRole('button', { name: 'New Retrospective' }).click();
    await createRetroFromDialog(facilitator, 'start_stop_continue');
    await expect(facilitator.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 15_000 });
    await joinThroughInvite(participant, await inviteLink(facilitator), 'Alice Participant', participant.getByRole('heading', { name: 'Icebreaker' }));
    await expectArrival(facilitator, 'Alice Participant');

    await facilitator.locator('.phase-nav-btn', { hasText: 'BRAINSTORM' }).click();
    const idea = facilitator.locator('textarea[placeholder="Add an idea..."]').first();
    await idea.click();
    await idea.fill('Releases surprise us');
    await facilitator.keyboard.press('Enter');
    await expect(facilitator.getByText('Releases surprise us')).toBeVisible({ timeout: 10_000 });

    // The first topic opens itself in Discuss.
    await facilitator.locator('.phase-nav-btn', { hasText: 'DISCUSS' }).click();
    await expect(facilitator.getByText('Discuss & Propose Actions')).toBeVisible({ timeout: 15_000 });
    await expect(participant.getByText('Discuss & Propose Actions')).toBeVisible({ timeout: 15_000 });
    // The facilitator's switch is on by default, and theirs alone.
    await expect(facilitator.getByLabel('AI analysis of actions')).toBeChecked();
    await expect(participant.getByLabel('AI analysis of actions')).toHaveCount(0);

    // ---- A participant's proposal is analysed with no gesture -----------
    const participantField = participant.locator('input[placeholder="Propose an action..."]').first();
    await expect(participantField).toBeVisible({ timeout: 10_000 });
    await participantField.fill(WISH);
    await participant.getByRole('button', { name: 'Propose', exact: true }).click();

    const wishOnFacilitator = proposalRow(facilitator, WISH);
    const wishOnParticipant = proposalRow(participant, WISH);
    const notAnAction = 'AI: not an action, show why';
    await expect(wishOnFacilitator.getByRole('button', { name: notAnAction })).toBeVisible({ timeout: 15_000 });
    await expect(wishOnParticipant.getByRole('button', { name: notAnAction })).toBeVisible({ timeout: 15_000 });

    // The reason, behind its toggletip: a click opens it, Escape closes it
    // and leaves the focus on its trigger.
    const why = wishOnFacilitator.getByRole('button', { name: notAnAction });
    await expect(why).toHaveAttribute('aria-expanded', 'false');
    await why.click();
    await expect(why).toHaveAttribute('aria-expanded', 'true');
    await expect(wishOnFacilitator.getByRole('status')).toHaveText(WISH_REASON);
    await facilitator.keyboard.press('Escape');
    await expect(why).toHaveAttribute('aria-expanded', 'false');
    await expect(why).toBeFocused();
    await expect(wishOnFacilitator.getByText(WISH_REASON)).toHaveCount(0);

    // ---- The facilitator's proposal: no rewording for a participant who
    // did not write it, the rewording on every action for the facilitator.
    const facilitatorField = facilitator.locator('input[placeholder="Propose an action..."]').first();
    await facilitatorField.fill('Pair on the release job');
    await facilitator.getByRole('button', { name: 'Propose', exact: true }).click();
    const pairOnParticipant = proposalRow(participant, 'Pair on the release job');
    await expect(pairOnParticipant.getByRole('button', { name: 'AI: needs more detail, show why' })).toBeVisible({ timeout: 15_000 });
    await expect(pairOnParticipant.getByRole('button', { name: 'Suggest a rewording' })).toHaveCount(0);
    await expect(wishOnParticipant.getByRole('button', { name: 'Suggest a rewording' })).toBeVisible();
    await expect(proposalRow(facilitator, 'Pair on the release job').getByRole('button', { name: 'Suggest a rewording' })).toBeVisible();
    await expect(wishOnFacilitator.getByRole('button', { name: 'Suggest a rewording' })).toBeVisible();

    // A vote on the wish, which the rewording keeps.
    await wishOnFacilitator.getByRole('button', { name: 'Vote for' }).click();
    await expect(wishOnFacilitator.getByRole('button', { name: 'Vote for' })).toHaveAttribute('aria-pressed', 'true');

    // ---- The author rewords it: the choices are theirs alone ------------
    await wishOnParticipant.getByRole('button', { name: 'Suggest a rewording' }).click();
    const choices = participant.getByRole('region', { name: `AI rewordings of “${WISH}”` });
    await expect(choices.getByText(REWORDINGS[0], { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(choices.getByText(REWORDINGS[1], { exact: true })).toBeVisible();
    await expect(facilitator.getByRole('region', { name: /^AI rewordings of/ })).toHaveCount(0);

    // The proposal row with its reason and its rewordings open, audited.
    const reason = wishOnParticipant.getByRole('button', { name: notAnAction });
    await reason.click();
    await expect(wishOnParticipant.getByRole('status')).toHaveText(WISH_REASON);
    await audit(participant, testInfo, 'discuss-action-check');
    await participant.keyboard.press('Escape');

    await choices.getByRole('button', { name: `Use “${CHECKLIST}”` }).click();
    await expect(choices).toHaveCount(0);

    // The text changes on every screen, its vote kept, its first wording in
    // view; the new text is analysed in turn.
    const checklistOnFacilitator = proposalRow(facilitator, CHECKLIST);
    const checklistOnParticipant = proposalRow(participant, CHECKLIST);
    await expect(checklistOnFacilitator.getByText(`Original wording: “${WISH}”`)).toBeVisible({ timeout: 15_000 });
    await expect(checklistOnParticipant.getByText(`Original wording: “${WISH}”`)).toBeVisible({ timeout: 15_000 });
    await expect(checklistOnFacilitator.getByRole('button', { name: 'Vote for' })).toHaveAttribute('aria-pressed', 'true');
    await expect(checklistOnFacilitator.getByRole('button', { name: 'AI: concrete action, show why' })).toBeVisible({ timeout: 15_000 });
    await expect(checklistOnParticipant.getByRole('button', { name: 'AI: concrete action, show why' })).toBeVisible({ timeout: 15_000 });
    // A rewording replaces the proposal: there are still two.
    await expect(participant.locator('[data-proposal-row]')).toHaveCount(2);

    // ---- Back to the original, on every screen ---------------------------
    await checklistOnParticipant.getByRole('button', { name: 'Back to the original' }).click();
    await expect(wishOnFacilitator.getByRole('button', { name: notAnAction })).toBeVisible({ timeout: 15_000 });
    await expect(wishOnParticipant.getByText(/^Original wording:/)).toHaveCount(0);
    await expect(proposalRow(facilitator, CHECKLIST)).toHaveCount(0);
    await expect(wishOnFacilitator.getByRole('button', { name: 'Vote for' })).toHaveAttribute('aria-pressed', 'true');

    // ---- An accepted action keeps its check ------------------------------
    await proposalRow(facilitator, 'Pair on the release job').getByRole('button', { name: 'Accept', exact: true }).click();
    const accepted = participant.locator('[data-proposal-state="accepted"]').filter({ hasText: 'Pair on the release job' });
    await expect(accepted.getByRole('button', { name: 'AI: needs more detail, show why' })).toBeVisible({ timeout: 15_000 });

    // ---- The facilitator turns the analysis off: no indicator anywhere,
    // the rewording stays a gesture.
    await facilitator.getByLabel('AI analysis of actions').uncheck();
    await expect(participant.getByRole('button', { name: /^AI: / })).toHaveCount(0, { timeout: 15_000 });
    await expect(facilitator.getByRole('button', { name: /^AI: / })).toHaveCount(0);
    await expect(wishOnParticipant.getByRole('button', { name: 'Suggest a rewording' })).toBeVisible();
    await facilitator.getByLabel('AI analysis of actions').check();
    await expect(wishOnParticipant.getByRole('button', { name: notAnAction })).toBeVisible({ timeout: 15_000 });

    expect(twin.asked).toEqual(expect.arrayContaining([
      `check: ${WISH}`,
      `reword: ${WISH}`,
      `check: ${CHECKLIST}`,
      'check: Pair on the release job'
    ]));

    // ---- A health check: an action added on a dimension ------------------
    await facilitator.locator('header button').first().click();
    await expect(facilitator.getByText(`${TEAM_NAME} Dashboard`)).toBeVisible({ timeout: 15_000 });
    await facilitator.getByRole('button', { name: 'Health Checks' }).click();
    await facilitator.getByText('START HEALTH CHECK').click();
    await expect(facilitator.getByRole('heading', { name: 'Start Health Check' })).toBeVisible();
    await facilitator.getByRole('button', { name: 'Start Health Check', exact: true }).click();
    await expect(facilitator.getByText('Rate each health dimension')).toBeVisible({ timeout: 15_000 });

    const colleague = await newPage(browser);
    await joinThroughInvite(colleague, await inviteLink(facilitator), 'Bob Colleague', colleague.getByText('Rate each health dimension'));
    await expectArrival(facilitator, 'Bob Colleague');

    await facilitator.getByRole('button', { name: 'Next: Discuss' }).click();
    await expect(facilitator.getByText('Discuss survey results and identify actions')).toBeVisible({ timeout: 15_000 });
    await expect(colleague.getByText('Discuss survey results and identify actions')).toBeVisible({ timeout: 15_000 });
    await facilitator.locator('[data-dimension-id]').first().locator('.p-4').first().click();

    const colleagueField = colleague.locator('input[placeholder="Propose an action..."]').first();
    await expect(colleagueField).toBeVisible({ timeout: 10_000 });
    await colleagueField.fill('Pair on the deploy script');
    await colleague.getByRole('button', { name: 'Propose', exact: true }).click();
    await expect(proposalRow(facilitator, 'Pair on the deploy script').getByRole('button', { name: 'AI: needs more detail, show why' }))
      .toBeVisible({ timeout: 15_000 });
    await expect(proposalRow(colleague, 'Pair on the deploy script').getByRole('button', { name: 'Suggest a rewording' })).toBeVisible();
  });
});
