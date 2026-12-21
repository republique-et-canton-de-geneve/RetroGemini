import { test, expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { dismissAnnouncementsIfPresent } from './helpers/announcements';
import { audit } from './helpers/axe';
import { createRetroFromDialog } from './helpers/newRetro';

/**
 * Kudos and quick polls, two tools of the session tools dialog a
 * retrospective and a health check share (docs/agents/session-tools.md).
 *
 * In a retrospective, a participant asks a poll; the facilitator's button says
 * in words that it awaits their answer, also on a 320px phone, and opens on
 * it; each answers, the "n of m participants answered" line follows live, the
 * author shows the results (counts and shares written out), the facilitator
 * closes the poll and deletes it after confirming. The participant thanks the
 * facilitator with a kudos, which the facilitator's screen reader is told;
 * the facilitator turns kudos off and the kudos given stay readable. The
 * Dashboard's Members tab then counts the kudos each member received. A health
 * check offers the same tools: a poll with options of one's own, answered and
 * shown.
 */

const PASSWORD = 'kudos-polls-e2e-password';
const PARTICIPANT_NAME = 'Pat Polls';
const QUESTION = 'Ship on Friday?';

const createTeam = async (page: Page, name: string) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: '+ New Team' }).click();
  await page.getByPlaceholder('e.g. Design Team').fill(name);
  await page.locator('input[type="password"]').fill(PASSWORD);
  await page.getByLabel('Recovery Email').fill('facilitator@example.com');
  await page.getByRole('button', { name: 'Create & Join' }).click();
  await expect(page.getByText(`${name} Dashboard`)).toBeVisible({ timeout: 10_000 });
  await dismissAnnouncementsIfPresent(page);
};

/** The session tools button: in the header, or from lg in the participants panel. */
const toolsButton = (page: Page) => page.getByRole('button', { name: /^Session tools/ });

const openTools = async (page: Page) => {
  await toolsButton(page).click();
  const dialog = page.getByRole('dialog', { name: 'Session tools' });
  await expect(dialog).toBeVisible();
  return dialog;
};

const pollCard = (dialog: Locator, question: string) => dialog.getByRole('article', { name: question });
const answerGroup = (dialog: Locator, question: string) => dialog.getByRole('group', { name: `Your answer to “${question}”` });

/** Chooses an answer by its visible pill, as a pointer does: the radio inside is visually hidden. */
const answer = async (dialog: Locator, question: string, option: string) => {
  const group = answerGroup(dialog, question);
  await group.getByText(option, { exact: true }).click();
  await expect(group.getByRole('radio', { name: option })).toBeChecked();
};

test.describe('kudos and polls in a retrospective', () => {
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

  test('a participant asks a poll, everyone answers, the results are shown, and kudos go round', async () => {
    test.setTimeout(180_000);
    await createTeam(facilitator, `E2E-Kudos-Polls-${Date.now()}`);
    await facilitator.getByRole('button', { name: 'New Retrospective' }).click();
    await createRetroFromDialog(facilitator, 'start_stop_continue');
    await expect(facilitator.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 15_000 });

    await facilitator.locator('button[title="Invite / Join"]').click();
    await facilitator.getByRole('button', { name: 'CODE & LINK' }).click();
    const linkElement = facilitator.locator('code').first();
    await expect(linkElement).toContainText('?join=', { timeout: 10_000 });
    const inviteUrl = (await linkElement.textContent()) ?? '';
    await facilitator.getByRole('button', { name: 'Done' }).click();

    await participant.goto(inviteUrl);
    await participant.waitForLoadState('networkidle');
    const notInList = participant.getByRole('button', { name: "I'm not in the list" });
    const nameField = participant.getByPlaceholder('e.g. John Doe');
    await expect(notInList.or(nameField).first()).toBeVisible({ timeout: 10_000 });
    if (await notInList.isVisible()) await notInList.click();
    await nameField.fill(PARTICIPANT_NAME);
    await participant.getByRole('button', { name: 'Join Retrospective' }).click();
    await expect(participant.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 15_000 });

    // ---- A participant asks a poll ----------------------------------------
    const participantDialog = await openTools(participant);
    await participantDialog.getByRole('tab', { name: 'Polls' }).click();
    await expect(participantDialog.getByText('No polls yet.')).toBeVisible();
    await participantDialog.getByRole('button', { name: 'New poll' }).click();
    await expect(participantDialog.getByLabel('Question')).toBeFocused();
    await participantDialog.getByLabel('Question').fill(QUESTION);
    await expect(participantDialog.getByLabel('Answers')).toHaveValue('yesNo');
    await audit(participant, test.info(), 'session-polls-form', { scope: participantDialog });
    await participantDialog.getByRole('button', { name: 'Create the poll' }).click();
    const participantPoll = pollCard(participantDialog, QUESTION);
    await expect(participantPoll.getByText('Asked by you')).toBeVisible();
    await expect(participantPoll.getByTestId('poll-answered')).toHaveText('0 of 2 participants answered');
    await expect(participantDialog.getByRole('button', { name: 'New poll' })).toBeFocused();

    // ---- The facilitator's button says the poll awaits them ---------------
    await expect(toolsButton(facilitator)).toHaveAccessibleName(
      'Session tools: team agreements, polls and kudos. 1 poll awaits your answer',
      { timeout: 10_000 }
    );
    await expect(toolsButton(facilitator).getByTestId('session-tools-badge')).toHaveText('1');
    // On the narrowest phone too: the header's button, with its badge, in view.
    await facilitator.setViewportSize({ width: 320, height: 900 });
    const headerButton = facilitator.getByTestId('session-agreements-button');
    await expect(headerButton).toHaveAccessibleName(/1 poll awaits your answer$/);
    const narrow = await facilitator.evaluate(() => {
      const header = document.querySelector('header')!;
      const box = document.querySelector('[data-testid="session-agreements-button"]')!.getBoundingClientRect();
      const badge = document.querySelector('header [data-testid="session-tools-badge"]')!.getBoundingClientRect();
      return {
        overflow: header.scrollWidth - header.clientWidth,
        button: box.width > 0 && box.left >= 0 && box.right <= window.innerWidth,
        badge: badge.width > 0 && badge.left >= 0 && badge.right <= window.innerWidth
      };
    });
    expect(narrow).toEqual({ overflow: 0, button: true, badge: true });
    await facilitator.setViewportSize({ width: 1280, height: 900 });

    // It opens on the poll; the facilitator answers.
    const facilitatorDialog = await openTools(facilitator);
    await expect(facilitatorDialog.getByRole('tab', { name: 'Polls' })).toHaveAttribute('aria-selected', 'true');
    const facilitatorPoll = pollCard(facilitatorDialog, QUESTION);
    await expect(facilitatorPoll.getByText(`Asked by ${PARTICIPANT_NAME}`)).toBeVisible();
    await answer(facilitatorDialog, QUESTION, 'Yes');
    await expect(facilitatorPoll.getByTestId('poll-answered')).toHaveText('1 of 2 participants answered');
    await expect(participantPoll.getByTestId('poll-answered')).toHaveText('1 of 2 participants answered', { timeout: 10_000 });
    await expect(toolsButton(facilitator)).toHaveAccessibleName('Session tools: team agreements, polls and kudos');
    // Hidden until shown, for everyone, its author included.
    await expect(facilitatorPoll.getByText('Results hidden')).toBeVisible();
    await expect(facilitatorPoll.getByTestId('poll-results')).toHaveCount(0);
    await audit(facilitator, test.info(), 'session-polls-open', { scope: facilitatorDialog });

    // ---- The participant answers, and shows the results -------------------
    await answer(participantDialog, QUESTION, 'No');
    await expect(facilitatorPoll.getByTestId('poll-answered')).toHaveText('2 of 2 participants answered', { timeout: 10_000 });
    await participantPoll.getByRole('button', { name: `Show results of the poll “${QUESTION}”` }).click();
    const results = facilitatorDialog.getByRole('list', { name: `Results of “${QUESTION}”` });
    await expect(results.getByRole('listitem')).toHaveText([/^Yes\s*1 answer, 50%$/, /^No\s*1 answer, 50%$/], { timeout: 10_000 });
    await expect(facilitatorPoll.getByText('Results shown')).toBeVisible();
    await audit(facilitator, test.info(), 'session-polls-results', { scope: facilitatorDialog });

    // ---- The facilitator closes it, then deletes it -----------------------
    await facilitatorPoll.getByRole('button', { name: `Close poll “${QUESTION}”` }).click();
    // "Close poll" goes with the close: the focus stays on the poll, never on the page.
    await expect(facilitatorPoll.getByRole('button', { name: `Hide results of the poll “${QUESTION}”` })).toBeFocused();
    await expect(participantPoll.getByText('Closed', { exact: true })).toBeVisible({ timeout: 10_000 });
    await expect(answerGroup(participantDialog, QUESTION).getByRole('radio', { name: 'Yes' })).toBeDisabled();
    await facilitatorPoll.getByRole('button', { name: `Delete the poll “${QUESTION}”` }).click();
    const confirm = facilitator.getByRole('dialog', { name: 'Delete this poll?' });
    await expect(confirm).toBeVisible();
    await audit(facilitator, test.info(), 'session-polls-delete-dialog', { scope: confirm });
    await confirm.getByRole('button', { name: 'Delete' }).click();
    await expect(confirm).toHaveCount(0);
    await expect(participantPoll).toHaveCount(0, { timeout: 10_000 });
    await expect(facilitatorDialog.getByText('No polls yet.')).toBeVisible();

    // ---- A kudos for the facilitator --------------------------------------
    await participantDialog.getByRole('tab', { name: 'Kudos' }).click();
    await facilitatorDialog.getByRole('tab', { name: 'Kudos' }).click();
    await participantDialog.getByText('Great job', { exact: true }).click();
    await expect(participantDialog.getByRole('radio', { name: 'Great job' })).toBeChecked();
    await participantDialog.getByLabel('Recipient').selectOption({ label: 'Facilitator' });
    await participantDialog.getByLabel('Message (optional)').fill('Thanks for the demo');
    await participantDialog.getByRole('button', { name: 'Send kudos' }).click();
    await expect(participantDialog.getByText('Kudos sent to Facilitator.')).toBeVisible();
    // Each entry's text after its kind's icon, whose ligature is text too.
    const participantKudos = participantDialog.getByTestId('session-kudos');
    await expect(participantKudos.getByRole('listitem')).toHaveText([/Great job for Facilitator\s*Thanks for the demo\s*From you$/]);
    await audit(participant, test.info(), 'session-kudos', { scope: participantDialog });

    // The facilitator's screen reader is told, politely; the list names the sender.
    await expect(facilitator.getByTestId('kudos-announcer')).toHaveText(`${PARTICIPANT_NAME} sent you kudos: Great job`, { timeout: 10_000 });
    await expect(facilitatorDialog.getByTestId('session-kudos').getByRole('listitem')).toHaveText([
      new RegExp(`Great job for you\\s*Thanks for the demo\\s*From ${PARTICIPANT_NAME}$`)
    ]);

    // ---- The facilitator turns kudos off; the kudos given stay ------------
    const kudosSwitch = facilitatorDialog.getByRole('switch', { name: 'Kudos in this session' });
    await expect(kudosSwitch).toHaveAttribute('aria-checked', 'true');
    await kudosSwitch.click();
    await expect(kudosSwitch).toHaveAttribute('aria-checked', 'false');
    await expect(participantDialog.getByTestId('kudos-off')).toBeVisible({ timeout: 10_000 });
    await expect(participantDialog.getByRole('button', { name: 'Send kudos' })).toHaveCount(0);
    await expect(participantKudos.getByRole('listitem')).toHaveCount(1);
    await audit(participant, test.info(), 'session-kudos-off', { scope: participantDialog });

    await participantDialog.getByRole('button', { name: 'Close' }).click();
    await facilitatorDialog.getByRole('button', { name: 'Close' }).click();
    await expect(facilitatorDialog).toHaveCount(0);
    // The focus goes back to the button that opened the dialog.
    await expect(toolsButton(facilitator)).toBeFocused();

    // ---- The Dashboard counts the kudos each member received --------------
    await facilitator.getByRole('button', { name: 'Leave the retrospective' }).click();
    await facilitator.reload();
    await facilitator.waitForLoadState('networkidle');
    await dismissAnnouncementsIfPresent(facilitator);
    await facilitator.locator('.dash-tab', { hasText: 'Members' }).click();
    await expect(facilitator.getByTestId('member-kudos-count')).toHaveText([/1 kudos received$/], { timeout: 10_000 });
    await audit(facilitator, test.info(), 'dashboard-members-kudos');
  });
});

test('a health check offers the same tools: a poll with options of one’s own', async ({ page }) => {
  await createTeam(page, `E2E-Kudos-Polls-Check-${Date.now()}`);
  await page.getByRole('button', { name: 'Health Checks' }).click();
  await page.getByText('START HEALTH CHECK').click();
  await page.getByRole('button', { name: 'Start Health Check', exact: true }).click();
  await expect(page.getByText('Rate each health dimension')).toBeVisible({ timeout: 10_000 });

  const dialog = await openTools(page);
  await expect(dialog.getByRole('tab')).toHaveText([/Agreements$/, /Polls$/, /Kudos$/]);
  await dialog.getByRole('tab', { name: 'Kudos' }).click();
  // Alone in the session: nobody to thank yet.
  await expect(dialog.getByText('Nobody else is in the session yet.')).toBeVisible();

  await dialog.getByRole('tab', { name: 'Polls' }).click();
  await dialog.getByRole('button', { name: 'New poll' }).click();
  await dialog.getByLabel('Question').fill('Lunch?');
  await dialog.getByLabel('Answers').selectOption('custom');
  await dialog.getByLabel('Option 1', { exact: true }).fill('Pizza');
  await dialog.getByLabel('Option 2', { exact: true }).fill('Sushi');
  await dialog.getByRole('button', { name: 'Add an option' }).click();
  await expect(dialog.getByLabel('Option 3', { exact: true })).toBeFocused();
  await dialog.getByLabel('Option 3', { exact: true }).fill('pizza ');
  await dialog.getByRole('button', { name: 'Create the poll' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Two options say the same thing.');
  await dialog.getByLabel('Option 3', { exact: true }).fill('Salad');
  await audit(page, test.info(), 'session-polls-custom-form', { scope: dialog });
  await dialog.getByRole('button', { name: 'Create the poll' }).click();

  await answer(dialog, 'Lunch?', 'Sushi');
  const poll = pollCard(dialog, 'Lunch?');
  await expect(poll.getByTestId('poll-answered')).toHaveText('1 of 1 participants answered');
  await poll.getByRole('button', { name: 'Show results of the poll “Lunch?”' }).click();
  await expect(dialog.getByRole('list', { name: 'Results of “Lunch?”' }).getByRole('listitem')).toHaveText([
    /^Pizza\s*0 answers, 0%$/,
    /^Sushi\s*1 answer, 100%$/,
    /^Salad\s*0 answers, 0%$/
  ]);
});
