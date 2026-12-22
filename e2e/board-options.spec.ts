import { test, expect, Page, BrowserContext } from '@playwright/test';
import { dismissAnnouncementsIfPresent } from './helpers/announcements';
import { audit } from './helpers/axe';
import { createRetroFromDialog } from './helpers/newRetro';

/**
 * The voting options and the search of a retrospective's board
 * (docs/agents/session-shared.md, *Vote options*, *What gets discussed* and
 * *Searching a board*), across two browsers: the facilitator requires every
 * vote to be cast, and a participant's "I'm Finished" waits, saying why in
 * words; the facilitator resets everyone's votes behind a confirmation, and
 * both screens lose them; the Discuss step keeps the topics the facilitator
 * chose and says the others are set aside; and each person searches the
 * board's cards, or the Discuss step's topics, on their own screen only.
 *
 * The unit suites (`__tests__/sessionBoardOptions.test.tsx`,
 * `__tests__/discussBoardOptions.test.tsx`) drive one client; this spec
 * guards the seams they cannot see: the settings and the reset reaching the
 * other screen through the server, and the three new states audited.
 */

const PASSWORD = 'board-options-e2e-password';
const PARTICIPANT_NAME = 'Pat Votes';

const IDEAS: [number, string][] = [
  [0, 'Automate the deploy pipeline'],
  [1, 'Manual release steps every Friday'],
  [2, 'Keep the Wednesday demo'],
  [0, 'Pair on the flaky tests'],
];

const card = (page: Page, text: string) => page.locator('[data-ticket-id]', { hasText: text });
const topic = (page: Page, text: string) => page.locator('[data-topic-id]', { hasText: text });
const bar = (page: Page) => page.getByTestId('phase-action-bar');

/** What a card says, to a screen reader, of the reader's own votes on it. */
const myVotes = (count: number) => `You gave it ${count} ${count === 1 ? 'vote' : 'votes'}`;

/** Adds votes one press at a time, each one counted on the reader's card before the next. */
const vote = async (page: Page, text: string, from: number, times: number) => {
  const plus = card(page, text).getByRole('button', { name: 'Add a vote to this ticket' });
  for (let count = from + 1; count <= from + times; count++) {
    await plus.click();
    await expect(card(page, text).getByText(myVotes(count), { exact: true })).toBeAttached({ timeout: 10_000 });
  }
};

test.describe('voting options and a search on the board of a retrospective', () => {
  let facilitatorContext: BrowserContext;
  let participantContext: BrowserContext;
  let facilitator: Page;
  let participant: Page;

  test.beforeAll(async ({ browser }) => {
    facilitatorContext = await browser.newContext();
    participantContext = await browser.newContext();
    facilitator = await facilitatorContext.newPage();
    participant = await participantContext.newPage();
  });

  test.afterAll(async () => {
    await facilitatorContext?.close();
    await participantContext?.close();
  });

  test('every vote cast before finishing, a reset for everyone, the topics discussed, and a search of the board', async () => {
    test.setTimeout(180_000);
    const teamName = `E2E-BoardOptions-${Date.now()}`;

    // ---- Team, retrospective, and a participant through the invite link ----
    await facilitator.goto('/');
    await facilitator.waitForLoadState('networkidle');
    await facilitator.getByRole('button', { name: '+ New Team' }).click();
    await facilitator.getByPlaceholder('e.g. Design Team').fill(teamName);
    await facilitator.locator('input[type="password"]').fill(PASSWORD);
    await facilitator.getByLabel('Recovery Email').fill('facilitator@example.com');
    await facilitator.getByRole('button', { name: 'Create & Join' }).click();
    await expect(facilitator.getByText(`${teamName} Dashboard`)).toBeVisible({ timeout: 15_000 });
    await dismissAnnouncementsIfPresent(facilitator);

    await facilitator.getByRole('button', { name: 'New Retrospective' }).click();
    await createRetroFromDialog(facilitator, 'start_stop_continue');
    await expect(facilitator.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 15_000 });

    await facilitator.locator('button[title="Invite / Join"]').click();
    await facilitator.getByRole('button', { name: 'CODE & LINK' }).click();
    const linkElement = facilitator.locator('code').first();
    await expect(linkElement).toContainText('?join=', { timeout: 15_000 });
    const inviteUrl = (await linkElement.textContent()) ?? '';
    await facilitator.getByRole('button', { name: 'Done' }).click();

    await participant.goto(inviteUrl);
    await participant.waitForLoadState('networkidle');
    const notInList = participant.getByRole('button', { name: "I'm not in the list" });
    const nameField = participant.getByPlaceholder('e.g. John Doe');
    await expect(notInList.or(nameField).first()).toBeVisible({ timeout: 20_000 });
    if (await notInList.isVisible()) await notInList.click();
    await nameField.fill(PARTICIPANT_NAME);
    await participant.getByRole('button', { name: 'Join Retrospective' }).click();
    await expect(participant.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 20_000 });

    // ---- Brainstorm: four ideas, and the facilitator's search of them ----
    await facilitator.locator('.phase-nav-btn', { hasText: 'BRAINSTORM' }).click();
    const textareas = facilitator.locator('textarea[placeholder="Add an idea..."]');
    for (const [column, text] of IDEAS) {
      await textareas.nth(column).click();
      await textareas.nth(column).fill(text);
      await facilitator.keyboard.press('Enter');
      await expect(card(facilitator, text)).toBeVisible({ timeout: 10_000 });
    }

    const brainstormSearch = bar(facilitator).getByRole('searchbox', { name: 'Search the cards' });
    await brainstormSearch.fill('deploy');
    await expect(bar(facilitator).getByRole('status').filter({ hasText: '1 result' })).toBeVisible();
    await expect(card(facilitator, 'Automate the deploy pipeline')).toBeVisible();
    await expect(card(facilitator, 'Keep the Wednesday demo')).toHaveCount(0);
    // Local to the person looking: the participant's screen is not filtered.
    await expect(bar(participant).getByRole('searchbox', { name: 'Search the cards' })).toHaveValue('');
    await brainstormSearch.press('Escape');
    await expect(brainstormSearch).toHaveValue('');
    await expect(card(facilitator, 'Keep the Wednesday demo')).toBeVisible();

    // ---- Vote: the facilitator requires every vote to be cast ----
    await facilitator.locator('.phase-nav-btn', { hasText: 'VOTE' }).click();
    const mustCastAll = bar(facilitator).getByRole('checkbox', { name: 'Must cast all votes' });
    await mustCastAll.check();
    await expect(mustCastAll).toBeChecked();

    // The participant's "I'm Finished" waits, and says why in words.
    const finish = bar(participant).getByRole('button', { name: "I'm Finished" });
    await expect(finish).toHaveAttribute('aria-disabled', 'true', { timeout: 15_000 });
    await expect(finish).toHaveAccessibleDescription('Place your 5 remaining votes to finish');
    await expect(bar(participant).getByText('Place your 5 remaining votes to finish')).toBeVisible();
    // A press from the keyboard is refused: the button stays in the tab order.
    await finish.focus();
    await participant.keyboard.press('Enter');
    await expect(bar(participant).getByRole('button', { name: 'Finished!' })).toHaveCount(0);

    // The participant's own search of the cards, in the Vote bar.
    const voteSearch = bar(participant).getByRole('searchbox', { name: 'Search the cards' });
    await voteSearch.fill('release');
    await expect(bar(participant).getByRole('status').filter({ hasText: '1 result' })).toBeVisible();
    await expect(card(participant, 'Manual release steps every Friday')).toBeVisible();
    await expect(card(participant, 'Automate the deploy pipeline')).toHaveCount(0);
    await audit(participant, test.info(), 'retro-vote-must-cast-all', { scope: bar(participant) });
    await voteSearch.press('Escape');
    await expect(card(participant, 'Automate the deploy pipeline')).toBeVisible();

    await vote(participant, 'Automate the deploy pipeline', 0, 3);
    await vote(participant, 'Manual release steps every Friday', 0, 1);
    await expect(finish).toHaveAccessibleDescription('Place your last vote to finish');
    // Every vote placed: finished on its own, as a full budget always was.
    await vote(participant, 'Manual release steps every Friday', 1, 1);
    await expect(bar(participant).getByRole('button', { name: 'Finished!' })).toBeVisible({ timeout: 10_000 });
    await vote(facilitator, 'Keep the Wednesday demo', 0, 1);

    // ---- The facilitator resets everyone's votes, behind a confirmation ----
    await bar(facilitator).getByRole('button', { name: 'Reset votes' }).click();
    const resetDialog = facilitator.getByRole('dialog', { name: 'Reset everyone’s votes?' });
    await expect(resetDialog).toBeVisible();
    await expect(resetDialog.getByText('This takes back 6 votes.')).toBeVisible({ timeout: 10_000 });
    await expect(resetDialog.getByText('Nobody is marked finished any more.', { exact: false })).toBeVisible();
    await audit(facilitator, test.info(), 'retro-vote-reset-dialog', { scope: resetDialog });
    await resetDialog.getByRole('button', { name: 'Reset the votes' }).click();
    await expect(resetDialog).toHaveCount(0);

    // Gone on both screens, and the participant's finished mark with them.
    await expect(card(participant, 'Automate the deploy pipeline').getByText(myVotes(0), { exact: true })).toBeAttached({ timeout: 15_000 });
    await expect(card(facilitator, 'Keep the Wednesday demo').getByText(myVotes(0), { exact: true })).toBeAttached();
    await expect(finish).toHaveAttribute('aria-disabled', 'true', { timeout: 15_000 });
    await expect(finish).toHaveAccessibleDescription('Place your 5 remaining votes to finish');

    // The vote again, for the ranking the Discuss step reads.
    await vote(participant, 'Automate the deploy pipeline', 0, 3);
    await vote(participant, 'Manual release steps every Friday', 0, 2);
    await vote(facilitator, 'Keep the Wednesday demo', 0, 1);

    // ---- Discuss: the facilitator keeps the two most voted topics ----
    await facilitator.locator('.phase-nav-btn', { hasText: 'DISCUSS' }).click();
    await expect(facilitator.getByText('Discuss & Propose Actions')).toBeVisible({ timeout: 15_000 });
    await expect(participant.getByLabel('Topics to discuss')).toHaveCount(0);
    await facilitator.getByLabel('Topics to discuss').selectOption({ label: 'The 2 most voted' });

    await expect(participant.getByRole('heading', { name: '2 topics set aside' })).toBeVisible({ timeout: 15_000 });
    await expect(participant.getByTestId('topic-set-aside')).toHaveCount(2);
    await expect(topic(participant, 'Keep the Wednesday demo').getByText('Set aside')).toBeVisible();
    await expect(topic(participant, 'Pair on the flaky tests').getByText('Set aside')).toBeVisible();
    await expect(topic(participant, 'Automate the deploy pipeline').getByTestId('topic-set-aside')).toHaveCount(0);
    // The topics keep their numbers: set aside, not renumbered.
    await expect(topic(participant, 'Keep the Wednesday demo').getByTestId('topic-number')).toHaveAttribute('data-topic-number', '3');

    // The participant's own search of the topics.
    const topicSearch = participant.getByRole('searchbox', { name: 'Search the topics' });
    await topicSearch.fill('flaky');
    await expect(participant.getByRole('status').filter({ hasText: '1 result' })).toBeVisible();
    await expect(topic(participant, 'Pair on the flaky tests')).toBeVisible();
    await expect(topic(participant, 'Keep the Wednesday demo')).toHaveCount(0);
    await audit(participant, test.info(), 'retro-discuss-set-aside');
    await topicSearch.press('Escape');
    await expect(topic(participant, 'Keep the Wednesday demo')).toBeVisible();

    // Only the topics with votes: one topic set aside.
    await facilitator.getByLabel('Topics to discuss').selectOption({ label: 'With votes' });
    await expect(participant.getByRole('heading', { name: '1 topic set aside' })).toBeVisible({ timeout: 15_000 });
    await expect(participant.getByTestId('topic-set-aside')).toHaveCount(1);
  });
});
