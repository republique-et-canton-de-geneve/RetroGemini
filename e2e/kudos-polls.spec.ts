import { test, expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { dismissAnnouncementsIfPresent } from './helpers/announcements';
import { audit } from './helpers/axe';
import { createRetroFromDialog } from './helpers/newRetro';

/**
 * Kudos and quick polls, two of the session tools a retrospective and a
 * health check share (docs/agents/session-tools.md). From lg each opens in
 * the side panel's drawer, from its button on the rail; below lg the header's
 * button opens the tools dialog.
 *
 * In a retrospective, a participant asks a poll; the facilitator's rail counts
 * it as news on its Polls button (and, on a 320px phone, the header's button
 * says it in words), and the drawer shows it; each answers, the "n of m
 * participants answered" line follows live, the author shows the results
 * (counts and shares written out), the facilitator closes the poll and
 * deletes it after confirming. The participant proposes an agreement and
 * thanks the facilitator with a kudos: each is news on the facilitator's
 * rail until its section is on screen, and the facilitator's screen reader
 * is told. Kudos go to any member of the team: the recipient list offers the
 * people in the session, then the team's other members, and the participant
 * thanks a member who never joins. The facilitator turns kudos off and the
 * kudos given stay readable. A poll asked from a card opens with the card's
 * words and reaches the other screen, where the side panel says it is on a
 * card; both screens draw it on the card, where the participant answers it,
 * the facilitator shows its results and answers too, the count following on
 * each screen. The Dashboard's Members tab then counts the kudos each member
 * received, the absent member's too. A health check offers the same tools: a
 * poll with options of one's own, answered and shown.
 */

const PASSWORD = 'kudos-polls-e2e-password';
const PARTICIPANT_NAME = 'Pat Polls';
const QUESTION = 'Ship on Friday?';
const CARD_TEXT = 'Deploys on Friday keep breaking the weekend';
// A member of the team who never joins the retrospective.
const ABSENT_MEMBER = 'Robin Remote';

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

/**
 * Adds a member to the team the page is signed in to, through the API, as
 * someone who joined an earlier session would be; the page is reloaded so
 * its team holds them.
 */
const addTeamMember = async (page: Page, member: { id: string; name: string }) => {
  const saved = await page.evaluate(() => localStorage.getItem('retro-open-session'));
  const { teamId, sessionToken } = JSON.parse(saved ?? '{}') as { teamId?: string; sessionToken?: string };
  expect(teamId && sessionToken, 'the dashboard saved its session').toBeTruthy();
  const current = await page.request.post(`/api/team/${teamId}`, { data: { sessionToken } });
  expect(current.ok()).toBe(true);
  const { team } = (await current.json()) as { team: { name: string; members: unknown[] } };
  // The route replaces the roster, so the current members go first.
  const savedMembers = await page.request.post(`/api/team/${teamId}/members`, {
    data: { sessionToken, members: [...team.members, { ...member, color: 'bg-emerald-500', role: 'participant' }] }
  });
  expect(savedMembers.ok()).toBe(true);
  await page.reload();
  await expect(page.getByText(`${team.name} Dashboard`)).toBeVisible({ timeout: 15_000 });
  await dismissAnnouncementsIfPresent(page);
};

type Section = 'Participants' | 'Agreements' | 'Polls' | 'Kudos';

/** A section's button on the side panel's rail (from lg), named by its word and, with news, its count. */
const railButton = (page: Page, section: Section) =>
  page.getByTestId('session-rail').getByRole('button', { name: new RegExp(`^${section}`) });

/** Shows a tool in the side panel's drawer, from its rail button. */
const openSection = async (page: Page, section: Exclude<Section, 'Participants'>) => {
  await railButton(page, section).click();
  await expect(railButton(page, section)).toHaveAttribute('aria-pressed', 'true');
  const drawer = page.getByTestId('session-tool-drawer');
  await expect(drawer).toHaveAttribute('data-tool', section.toLowerCase());
  return drawer;
};

const pollCard = (within: Locator, question: string) => within.getByRole('article', { name: question });
const answerGroup = (within: Locator, question: string) => within.getByRole('group', { name: `Your answer to “${question}”` });

/** Chooses an answer by its visible words, as a pointer does: a pill in the side panel, a row on a card. */
const answer = async (within: Locator, question: string, option: string) => {
  const group = answerGroup(within, question);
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
    await addTeamMember(facilitator, { id: 'e2e-absent-member', name: ABSENT_MEMBER });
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
    const participantPolls = await openSection(participant, 'Polls');
    await expect(participantPolls.getByText('No polls yet.')).toBeVisible();
    await participantPolls.getByRole('button', { name: 'New poll' }).click();
    await expect(participantPolls.getByLabel('Question')).toBeFocused();
    await participantPolls.getByLabel('Question').fill(QUESTION);
    await expect(participantPolls.getByLabel('Answers')).toHaveValue('yesNo');
    await audit(participant, test.info(), 'session-polls-form', { scope: participantPolls });
    await participantPolls.getByRole('button', { name: 'Create the poll' }).click();
    const participantPoll = pollCard(participantPolls, QUESTION);
    await expect(participantPoll.getByText('Asked by you')).toBeVisible();
    await expect(participantPoll.getByTestId('poll-answered')).toHaveText('0 of 2 participants answered');
    await expect(participantPolls.getByRole('button', { name: 'New poll' })).toBeFocused();

    // ---- The facilitator's rail counts it as news --------------------------
    // The drawer shows the participants; the Polls button says it in words,
    // its badge says it in figures, and the header's button is not drawn from lg.
    await expect(railButton(facilitator, 'Polls')).toHaveAccessibleName('Polls, 1 new', { timeout: 10_000 });
    await expect(railButton(facilitator, 'Polls').getByTestId('rail-badge')).toHaveText('1');
    await expect(facilitator.getByTestId('session-agreements-button')).toBeHidden();
    // On the narrowest phone, the header's button, with its badge, in view.
    await facilitator.setViewportSize({ width: 320, height: 900 });
    const headerButton = facilitator.getByTestId('session-agreements-button');
    await expect(headerButton).toHaveAccessibleName('Session tools: team agreements, polls and kudos. 1 new');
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

    // The facilitator answers in the drawer: nothing is news any more.
    const facilitatorPolls = await openSection(facilitator, 'Polls');
    const facilitatorPoll = pollCard(facilitatorPolls, QUESTION);
    await expect(facilitatorPoll.getByText(`Asked by ${PARTICIPANT_NAME}`)).toBeVisible();
    await answer(facilitatorPolls, QUESTION, 'Yes');
    await expect(facilitatorPoll.getByTestId('poll-answered')).toHaveText('1 of 2 participants answered');
    await expect(participantPoll.getByTestId('poll-answered')).toHaveText('1 of 2 participants answered', { timeout: 10_000 });
    await expect(railButton(facilitator, 'Polls')).toHaveAccessibleName('Polls');
    await expect(facilitator.getByTestId('rail-badge')).toHaveCount(0);
    // Hidden until shown, for everyone, its author included.
    await expect(facilitatorPoll.getByText('Results hidden')).toBeVisible();
    await expect(facilitatorPoll.getByTestId('poll-results')).toHaveCount(0);
    await audit(facilitator, test.info(), 'session-polls-open', { scope: facilitatorPolls });

    // ---- The participant answers, and shows the results -------------------
    await answer(participantPolls, QUESTION, 'No');
    await expect(facilitatorPoll.getByTestId('poll-answered')).toHaveText('2 of 2 participants answered', { timeout: 10_000 });
    await participantPoll.getByRole('button', { name: `Show results of the poll “${QUESTION}”` }).click();
    const results = facilitatorPolls.getByRole('list', { name: `Results of “${QUESTION}”` });
    await expect(results.getByRole('listitem')).toHaveText([/^Yes\s*1 answer, 50%$/, /^No\s*1 answer, 50%$/], { timeout: 10_000 });
    await expect(facilitatorPoll.getByText('Results shown')).toBeVisible();
    await audit(facilitator, test.info(), 'session-polls-results', { scope: facilitatorPolls });

    // ---- The facilitator closes it, then deletes it -----------------------
    await facilitatorPoll.getByRole('button', { name: `Close poll “${QUESTION}”` }).click();
    // "Close poll" goes with the close: the focus stays on the poll, never on the page.
    await expect(facilitatorPoll.getByRole('button', { name: `Hide results of the poll “${QUESTION}”` })).toBeFocused();
    await expect(participantPoll.getByText('Closed', { exact: true })).toBeVisible({ timeout: 10_000 });
    await expect(answerGroup(participantPolls, QUESTION).getByRole('radio', { name: 'Yes' })).toBeDisabled();
    await facilitatorPoll.getByRole('button', { name: `Delete the poll “${QUESTION}”` }).click();
    const confirm = facilitator.getByRole('dialog', { name: 'Delete this poll?' });
    await expect(confirm).toBeVisible();
    await audit(facilitator, test.info(), 'session-polls-delete-dialog', { scope: confirm });
    await confirm.getByRole('button', { name: 'Delete' }).click();
    await expect(confirm).toHaveCount(0);
    await expect(participantPoll).toHaveCount(0, { timeout: 10_000 });
    await expect(facilitatorPolls.getByText('No polls yet.')).toBeVisible();

    // ---- An agreement someone else proposes is news -----------------------
    const participantAgreements = await openSection(participant, 'Agreements');
    await participantAgreements.getByLabel('Propose an agreement').fill('Cameras on');
    await participantAgreements.getByRole('button', { name: 'Propose' }).click();
    await expect(railButton(facilitator, 'Agreements')).toHaveAccessibleName('Agreements, 1 new', { timeout: 10_000 });
    await expect(railButton(facilitator, 'Agreements').getByTestId('rail-badge')).toHaveText('1');
    await expect(facilitator.getByTestId('session-tools-announcer')).toHaveText(`${PARTICIPANT_NAME} proposed an agreement: Cameras on`);
    await audit(facilitator, test.info(), 'session-rail-news', { scope: facilitator.getByTestId('session-rail') });
    const facilitatorAgreements = await openSection(facilitator, 'Agreements');
    await expect(facilitatorAgreements.getByText(`Proposed by ${PARTICIPANT_NAME}`)).toBeVisible();
    await expect(railButton(facilitator, 'Agreements')).toHaveAccessibleName('Agreements');
    await expect(facilitator.getByTestId('rail-badge')).toHaveCount(0);

    // ---- A kudos for the facilitator --------------------------------------
    const participantKudosTool = await openSection(participant, 'Kudos');
    await participantKudosTool.getByText('Great job', { exact: true }).click();
    await expect(participantKudosTool.getByRole('radio', { name: 'Great job' })).toBeChecked();
    // Whom it may go to: the people in the session, then the team's other
    // members, each group under its label.
    const recipientGroups = participantKudosTool.getByLabel('Recipient').locator('optgroup');
    await expect(recipientGroups).toHaveCount(2);
    await expect(recipientGroups.nth(0)).toHaveAttribute('label', 'In this session');
    await expect(recipientGroups.nth(0).locator('option')).toHaveText(['Facilitator']);
    await expect(recipientGroups.nth(1)).toHaveAttribute('label', 'Other team members');
    await expect(recipientGroups.nth(1).locator('option')).toHaveText([ABSENT_MEMBER]);
    await participantKudosTool.getByLabel('Recipient').selectOption({ label: 'Facilitator' });
    await participantKudosTool.getByLabel('Message (optional)').fill('Thanks for the demo');
    await participantKudosTool.getByRole('button', { name: 'Send kudos' }).click();
    await expect(participantKudosTool.getByText('Kudos sent to Facilitator.')).toBeVisible();
    // Each entry's text after its kind's icon, whose ligature is text too.
    const participantKudos = participantKudosTool.getByTestId('session-kudos');
    await expect(participantKudos.getByRole('listitem')).toHaveText([/Great job for Facilitator\s*Thanks for the demo\s*From you$/]);
    await audit(participant, test.info(), 'session-kudos', { scope: participantKudosTool });

    // The facilitator's screen reader is told, politely; the rail counts it
    // until the kudos are on screen, where the list names the sender.
    await expect(facilitator.getByTestId('session-tools-announcer')).toHaveText(`${PARTICIPANT_NAME} sent you kudos: Great job`, { timeout: 10_000 });
    await expect(railButton(facilitator, 'Kudos')).toHaveAccessibleName('Kudos, 1 new');
    const facilitatorKudosTool = await openSection(facilitator, 'Kudos');
    await expect(railButton(facilitator, 'Kudos')).toHaveAccessibleName('Kudos');
    await expect(facilitatorKudosTool.getByTestId('session-kudos').getByRole('listitem')).toHaveText([
      new RegExp(`Great job for you\\s*Thanks for the demo\\s*From ${PARTICIPANT_NAME}$`)
    ]);

    // ---- A kudos for a member who is not in the session -------------------
    await participantKudosTool.getByText('Thank you', { exact: true }).click();
    await expect(participantKudosTool.getByRole('radio', { name: 'Thank you' })).toBeChecked();
    await participantKudosTool.getByLabel('Recipient').selectOption({ label: ABSENT_MEMBER });
    await participantKudosTool.getByRole('button', { name: 'Send kudos' }).click();
    await expect(participantKudosTool.getByText(`Kudos sent to ${ABSENT_MEMBER}.`)).toBeVisible();
    await expect(participantKudos.getByRole('listitem')).toHaveText([
      new RegExp(`Thank you for ${ABSENT_MEMBER}\\s*From you$`),
      /Great job for Facilitator\s*Thanks for the demo\s*From you$/
    ]);
    // The facilitator's drawer shows it as it comes, with the member's name.
    await expect(facilitatorKudosTool.getByTestId('session-kudos').getByRole('listitem').first()).toHaveText(
      new RegExp(`Thank you for ${ABSENT_MEMBER}\\s*From ${PARTICIPANT_NAME}$`),
      { timeout: 10_000 }
    );
    await expect(railButton(facilitator, 'Kudos')).toHaveAccessibleName('Kudos');

    // ---- The facilitator turns kudos off; the kudos given stay ------------
    const kudosSwitch = facilitatorKudosTool.getByRole('switch', { name: 'Kudos in this session' });
    await expect(kudosSwitch).toHaveAttribute('aria-checked', 'true');
    await kudosSwitch.click();
    await expect(kudosSwitch).toHaveAttribute('aria-checked', 'false');
    await expect(participantKudosTool.getByTestId('kudos-off')).toBeVisible({ timeout: 10_000 });
    await expect(participantKudosTool.getByRole('button', { name: 'Send kudos' })).toHaveCount(0);
    await expect(participantKudos.getByRole('listitem')).toHaveCount(2);
    await audit(participant, test.info(), 'session-kudos-off', { scope: participantKudosTool });

    // The drawer closes from the button shown, the rail staying.
    await railButton(facilitator, 'Kudos').click();
    await expect(facilitator.getByTestId('session-tool-drawer')).toHaveCount(0);
    await expect(facilitator.getByRole('button', { name: 'Expand panel' })).toBeVisible();

    // ---- A poll asked from a card -----------------------------------------
    // The card's tools button opens the card's dialog, its words in a new
    // poll; the poll reaches the facilitator's screen, news on the rail.
    await facilitator.getByRole('button', { name: 'BRAINSTORM', exact: true }).click();
    const idea = participant.getByRole('textbox', { name: 'Add an idea...' }).first();
    await expect(idea).toBeVisible({ timeout: 15_000 });
    await idea.fill(CARD_TEXT);
    await idea.press('Enter');
    const card = participant.locator('[data-ticket-id]', { hasText: CARD_TEXT });
    await card.hover();
    const cardTools = card.getByRole('button', { name: 'Card tools' });
    await expect(cardTools).toHaveAttribute('title', 'Poll the room or propose an agreement');
    await cardTools.click();
    const cardDialog = participant.getByRole('dialog', { name: 'Card tools' });
    await expect(cardDialog.getByTestId('card-tools-quote')).toHaveText(CARD_TEXT);
    // Kudos are off, and the card is the participant's own: a poll and an agreement.
    await expect(cardDialog.getByRole('tab')).toHaveText([/Poll$/, /Agreement$/]);
    await expect(cardDialog.getByLabel('Question')).toHaveValue(CARD_TEXT);
    await expect(cardDialog.getByLabel('Question')).toBeFocused();
    await cardDialog.getByRole('button', { name: 'Create the poll' }).click();
    // It stays on its tab, the poll shown.
    await expect(pollCard(cardDialog, CARD_TEXT).getByText('Asked by you')).toBeVisible();
    await participant.keyboard.press('Escape');
    await expect(cardDialog).toHaveCount(0);
    await expect(cardTools).toBeFocused();
    await expect(railButton(facilitator, 'Polls')).toHaveAccessibleName('Polls, 1 new', { timeout: 10_000 });
    const facilitatorCardPoll = pollCard(await openSection(facilitator, 'Polls'), CARD_TEXT);
    await expect(facilitatorCardPoll.getByText(`Asked by ${PARTICIPANT_NAME}`)).toBeVisible();
    await expect(facilitatorCardPoll.getByText('On a card', { exact: true })).toBeVisible();

    // ---- It is drawn on the card, and answered there -----------------------
    // Group shows every card to everyone: the poll on both screens, under
    // the card's words, which it does not write again.
    await facilitator.getByRole('button', { name: 'GROUP', exact: true }).click();
    const facilitatorCard = facilitator.locator('[data-ticket-id]', { hasText: CARD_TEXT });
    await expect(answerGroup(facilitatorCard, CARD_TEXT)).toBeVisible({ timeout: 10_000 });
    await expect(answerGroup(card, CARD_TEXT)).toBeVisible({ timeout: 10_000 });
    await expect(card.getByText(CARD_TEXT, { exact: true })).toHaveCount(1);
    await expect(card.getByText('Poll', { exact: true })).toBeVisible();
    await expect(card.getByText('Results hidden for now.')).toBeVisible();
    await answer(card, CARD_TEXT, 'Yes');
    await expect(facilitatorCard.getByText('1 of 2 participants answered')).toBeVisible({ timeout: 10_000 });
    await expect(card.getByText('1 of 2 participants answered')).toBeVisible();
    // The facilitator shows the results on the card, then answers there.
    await facilitatorCard.getByRole('button', { name: `Show results of the poll “${CARD_TEXT}”` }).click();
    await expect(answerGroup(card, CARD_TEXT).getByRole('radio', { name: 'Yes' })).toHaveAccessibleDescription('1 answer, 100%', { timeout: 10_000 });
    await answer(facilitatorCard, CARD_TEXT, 'No');
    await expect(card.getByText('2 of 2 participants answered')).toBeVisible({ timeout: 10_000 });
    await expect(answerGroup(card, CARD_TEXT).getByRole('radio', { name: 'No' })).toHaveAccessibleDescription('1 answer, 50%');
    await expect(answerGroup(facilitatorCard, CARD_TEXT).getByRole('radio', { name: 'Yes' })).toHaveAccessibleDescription('1 answer, 50%');
    // Answering moved nothing: neither card is held to be grouped.
    await expect(participant.getByRole('button', { name: /^Selected for grouping/ })).toHaveCount(0);
    await expect(facilitator.getByRole('button', { name: /^Selected for grouping/ })).toHaveCount(0);
    await audit(participant, test.info(), 'retro-card-poll', { scope: card });

    // ---- The Dashboard counts the kudos each member received --------------
    // The facilitator's, and the absent member's: by id, in the session or not.
    await facilitator.getByRole('button', { name: 'Leave the retrospective' }).click();
    await facilitator.reload();
    await facilitator.waitForLoadState('networkidle');
    await dismissAnnouncementsIfPresent(facilitator);
    await facilitator.locator('.dash-tab', { hasText: 'Members' }).click();
    await expect(facilitator.getByTestId('member-kudos-count')).toHaveText([/1 kudos received$/, /1 kudos received$/], { timeout: 10_000 });
    const absentMember = facilitator.getByText(ABSENT_MEMBER, { exact: true }).locator('xpath=..');
    await expect(absentMember.getByTestId('member-kudos-count')).toHaveText(/1 kudos received$/);
    await audit(facilitator, test.info(), 'dashboard-members-kudos');
  });
});

test('a health check offers the same tools: a poll with options of one’s own', async ({ page }) => {
  await createTeam(page, `E2E-Kudos-Polls-Check-${Date.now()}`);
  await page.getByRole('button', { name: 'Health Checks' }).click();
  await page.getByText('START HEALTH CHECK').click();
  await page.getByRole('button', { name: 'Start Health Check', exact: true }).click();
  await expect(page.getByText('Rate each health dimension')).toBeVisible({ timeout: 10_000 });

  // The same rail: the participants, then each tool.
  await expect(page.getByRole('group', { name: 'Side panel' }).getByRole('button')).toHaveText([
    /Participants$/,
    /Agreements$/,
    /Polls$/,
    /Kudos$/
  ]);
  const kudosTool = await openSection(page, 'Kudos');
  // Alone in the session: nobody to thank yet.
  await expect(kudosTool.getByText('Nobody else is in the session yet.')).toBeVisible();

  const drawer = await openSection(page, 'Polls');
  await drawer.getByRole('button', { name: 'New poll' }).click();
  await drawer.getByLabel('Question').fill('Lunch?');
  await drawer.getByLabel('Answers').selectOption('custom');
  await drawer.getByLabel('Option 1', { exact: true }).fill('Pizza');
  await drawer.getByLabel('Option 2', { exact: true }).fill('Sushi');
  await drawer.getByRole('button', { name: 'Add an option' }).click();
  await expect(drawer.getByLabel('Option 3', { exact: true })).toBeFocused();
  await drawer.getByLabel('Option 3', { exact: true }).fill('pizza ');
  await drawer.getByRole('button', { name: 'Create the poll' }).click();
  await expect(drawer.getByRole('alert')).toHaveText('Two options say the same thing.');
  await drawer.getByLabel('Option 3', { exact: true }).fill('Salad');
  await audit(page, test.info(), 'session-polls-custom-form', { scope: drawer });
  await drawer.getByRole('button', { name: 'Create the poll' }).click();

  await answer(drawer, 'Lunch?', 'Sushi');
  const poll = pollCard(drawer, 'Lunch?');
  await expect(poll.getByTestId('poll-answered')).toHaveText('1 of 1 participants answered');
  await poll.getByRole('button', { name: 'Show results of the poll “Lunch?”' }).click();
  await expect(drawer.getByRole('list', { name: 'Results of “Lunch?”' }).getByRole('listitem')).toHaveText([
    /^Pizza\s*0 answers, 0%$/,
    /^Sushi\s*1 answer, 100%$/,
    /^Salad\s*0 answers, 0%$/
  ]);
});
