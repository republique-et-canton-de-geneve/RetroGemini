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
 * says it in words), and the drawer shows it, its results with it; the
 * facilitator answers, the results (counts and shares written out) and the
 * "n of m participants answered" line following on both screens; the author
 * hides the results from everyone, answers, and shows them again; the
 * facilitator closes the poll (its answers locked, still in the tab order)
 * and deletes it after confirming.
 * The participant proposes an agreement and thanks the facilitator with a
 * kudos: each is news on the facilitator's rail until its section is on
 * screen, and the facilitator's screen reader is told. Kudos go to any
 * member of the team: the recipient list offers the
 * people in the session, then the team's other members, and the participant
 * thanks a member who never joins. The facilitator turns kudos off and the
 * kudos given stay readable. A poll asked from a card opens with the card's
 * words; hidden with its card from the other screen, it is news there once the
 * cards are shown, where the side panel says it is on a
 * card; both screens draw it on the card, its results with it, where the
 * participant answers it, the facilitator hides its results and shows them
 * again, the button keeping its place, and answers too, the count following
 * on each screen. The facilitator asks a poll on the agreement scale on a
 * second card; that card grouped with the first, they ask a poll on the
 * group's topic in Discuss: the topic's poll and its small cards' polls take answers
 * and presses above the topic's stretched focus button; on a 390px and a
 * 320px phone the topic's header wraps, its column, polls included, as wide
 * as the topic, no word of an answer broken, the small cards' long answers
 * and their counts included (beside them at 390px, under them at 320px), and
 * choosing another answer moves no row, the results shown or hidden. The
 * Dashboard's Members tab then counts the kudos each member received, the
 * absent member's too. A health check offers the same tools: a poll with
 * options of one's own, its results following the answer.
 *
 * A poll and kudos are also written with a card, in the column's field, as an
 * idea is: the answers a poll can offer, or a kind and a person, one press
 * chooses, and the card is added with it. Hidden cards hide what they carry;
 * once they are shown, the poll is answered on its card, and rewording or
 * deleting a card rewords or deletes what it carries, on both screens.
 */

const PASSWORD = 'kudos-polls-e2e-password';
const PARTICIPANT_NAME = 'Pat Polls';
const QUESTION = 'Ship on Friday?';
const CARD_TEXT = 'Deploys on Friday keep breaking the weekend';
// Grouped with the card above: a topic of two cards in Discuss.
const SECOND_CARD = 'Hotfixes skip the review';
const GROUP_TITLE = 'Release habits';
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

/** Starts a retrospective from the dashboard, on its icebreaker; answers its invitation link. */
const startRetrospective = async (page: Page): Promise<string> => {
  await page.getByRole('button', { name: 'New Retrospective' }).click();
  await createRetroFromDialog(page, 'start_stop_continue');
  await expect(page.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 15_000 });
  await page.locator('button[title="Invite / Join"]').click();
  await page.getByRole('button', { name: 'CODE & LINK' }).click();
  const linkElement = page.locator('code').first();
  await expect(linkElement).toContainText('?join=', { timeout: 10_000 });
  const inviteUrl = (await linkElement.textContent()) ?? '';
  await page.getByRole('button', { name: 'Done' }).click();
  return inviteUrl;
};

/** Joins the retrospective of an invitation link, by a new name. */
const joinRetrospective = async (page: Page, inviteUrl: string, name: string) => {
  await page.goto(inviteUrl);
  await page.waitForLoadState('networkidle');
  const notInList = page.getByRole('button', { name: "I'm not in the list" });
  const nameField = page.getByPlaceholder('e.g. John Doe');
  await expect(notInList.or(nameField).first()).toBeVisible({ timeout: 10_000 });
  if (await notInList.isVisible()) await notInList.click();
  await nameField.fill(name);
  await page.getByRole('button', { name: 'Join Retrospective' }).click();
  await expect(page.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 15_000 });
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
  // Exact: "Agree" is also in "Strongly agree".
  await expect(group.getByRole('radio', { name: option, exact: true })).toBeChecked();
};

/** Presses a button from the keyboard: the board's keyboard path for grouping. */
const press = async (page: Page, name: RegExp) => {
  await page.getByRole('button', { name }).focus();
  await page.keyboard.press('Enter');
};

/**
 * Where a Discuss topic's header (DiscussPhase.tsx) puts its parts: its
 * number; the column of the topic's words, votes, polls and cards; the
 * topic's polls; "Move On"; the chevron's column; the header's box inside
 * its padding. With the words of the polls' answers drawn on more than one
 * line, and how far the topic or the page overflows to the side.
 */
const topicHeader = (page: Page, title: string) =>
  page.evaluate(async (title) => {
    await document.fonts.ready;
    const topic = [...document.querySelectorAll<HTMLElement>('[data-topic-id]')].find((element) => element.textContent?.includes(title));
    const header = topic?.firstElementChild;
    if (!topic || !header) throw new Error(`no topic “${title}”`);
    const column = header.querySelector('button[aria-expanded]')?.parentElement;
    const moveOn = [...header.querySelectorAll('button')].find((button) => button.textContent?.includes('Move On'));
    const chevron = moveOn?.nextElementSibling;
    const number = header.querySelector('[data-testid="topic-number"]');
    const polls = header.querySelector('[data-card-polls]');
    if (!column || !moveOn || !chevron || !number || !polls) throw new Error(`a part of the header of “${title}” is missing`);
    const box = (element: Element) => {
      const { left, right, top, bottom } = element.getBoundingClientRect();
      return { left, right, top, bottom };
    };
    const brokenWords: string[] = [];
    for (const label of header.querySelectorAll('[data-card-polls] label span[id*="-option-"]')) {
      const text = label.firstChild;
      if (!text) continue;
      for (const word of (text.textContent ?? '').matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(text, word.index ?? 0);
        range.setEnd(text, (word.index ?? 0) + word[0].length);
        if (new Set([...range.getClientRects()].map((line) => Math.round(line.top))).size > 1) brokenWords.push(word[0]);
      }
    }
    const edge = header.getBoundingClientRect();
    const style = getComputedStyle(header);
    return {
      inner: { left: edge.left + parseFloat(style.paddingLeft), right: edge.right - parseFloat(style.paddingRight) },
      number: box(number),
      column: box(column),
      polls: box(polls),
      moveOn: box(moveOn),
      chevron: box(chevron),
      brokenWords,
      overflow: Math.max(topic.scrollWidth - topic.clientWidth, document.documentElement.scrollWidth - window.innerWidth)
    };
  }, title);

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
    await joinRetrospective(participant, await startRetrospective(facilitator), PARTICIPANT_NAME);

    // ---- A participant asks a poll ----------------------------------------
    const participantPolls = await openSection(participant, 'Polls');
    await expect(participantPolls.getByText('No polls yet.')).toBeVisible();
    await participantPolls.getByRole('button', { name: 'New poll' }).click();
    await expect(participantPolls.getByLabel('Question')).toBeFocused();
    await participantPolls.getByLabel('Question').fill(QUESTION);
    // Every set of answers in view, the plainest chosen.
    const presets = participantPolls.getByRole('group', { name: 'Answers' });
    await expect(presets.getByRole('radio')).toHaveCount(8);
    await expect(presets.getByRole('radio', { name: 'Yes / No', exact: true })).toBeChecked();
    await audit(participant, test.info(), 'session-polls-form', { scope: participantPolls });
    await participantPolls.getByRole('button', { name: 'Create the poll' }).click();
    const participantPoll = pollCard(participantPolls, QUESTION);
    await expect(participantPoll.getByText('Asked by you')).toBeVisible();
    await expect(participantPoll.getByText('Results shown')).toBeVisible();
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
    // Shown from the start, for everyone, the results follow each answer.
    const results = (within: Locator) => within.getByRole('list', { name: `Results of “${QUESTION}”` }).getByRole('listitem');
    await expect(facilitatorPoll.getByText('Results shown')).toBeVisible();
    await expect(results(facilitatorPolls)).toHaveText([/^Yes\s*1 answer, 100%$/, /^No\s*0 answers, 0%$/]);
    await expect(results(participantPolls)).toHaveText([/^Yes\s*1 answer, 100%$/, /^No\s*0 answers, 0%$/]);

    // ---- The participant hides the results, answers, and shows them again --
    // Hidden from everyone, the facilitator included.
    await participantPoll.getByRole('button', { name: `Hide results of the poll “${QUESTION}”` }).click();
    await expect(facilitatorPoll.getByText('Results hidden')).toBeVisible({ timeout: 10_000 });
    await expect(facilitatorPoll.getByTestId('poll-results')).toHaveCount(0);
    await audit(facilitator, test.info(), 'session-polls-open', { scope: facilitatorPolls });
    await answer(participantPolls, QUESTION, 'No');
    await expect(facilitatorPoll.getByTestId('poll-answered')).toHaveText('2 of 2 participants answered', { timeout: 10_000 });
    await participantPoll.getByRole('button', { name: `Show results of the poll “${QUESTION}”` }).click();
    await expect(results(facilitatorPolls)).toHaveText([/^Yes\s*1 answer, 50%$/, /^No\s*1 answer, 50%$/], { timeout: 10_000 });
    await expect(facilitatorPoll.getByText('Results shown')).toBeVisible();
    await audit(facilitator, test.info(), 'session-polls-results', { scope: facilitatorPolls });

    // ---- The facilitator closes it, then deletes it -----------------------
    await facilitatorPoll.getByRole('button', { name: `Close poll “${QUESTION}”` }).click();
    // "Close poll" goes with the close: the focus stays on the poll, never on the page.
    await expect(facilitatorPoll.getByRole('button', { name: `Hide results of the poll “${QUESTION}”` })).toBeFocused();
    await expect(participantPoll.getByText('Closed', { exact: true })).toBeVisible({ timeout: 10_000 });
    // Its answers take none any more, and stay in the tab order: `aria-disabled`.
    const closedAnswer = answerGroup(participantPolls, QUESTION).getByRole('radio', { name: 'Yes' });
    await expect(closedAnswer).toBeDisabled();
    await expect(closedAnswer).not.toHaveAttribute('disabled');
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
    await idea.fill(SECOND_CARD);
    await idea.press('Enter');
    await expect(participant.locator('[data-ticket-id]', { hasText: SECOND_CARD })).toBeVisible();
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

    // ---- It is drawn on the card, and answered there -----------------------
    // Group shows every card to everyone: the poll on both screens, under
    // the card's words, which it does not write again. Hidden until then, the
    // card hid its poll, whose question is its words: news only now.
    await expect(facilitator.getByText('Hidden card', { exact: true })).toHaveCount(2, { timeout: 10_000 });
    await expect(railButton(facilitator, 'Polls')).toHaveAccessibleName('Polls');
    await facilitator.getByRole('button', { name: 'GROUP', exact: true }).click();
    await expect(railButton(facilitator, 'Polls')).toHaveAccessibleName('Polls, 1 new', { timeout: 10_000 });
    const facilitatorCardPoll = pollCard(await openSection(facilitator, 'Polls'), CARD_TEXT);
    await expect(facilitatorCardPoll.getByText(`Asked by ${PARTICIPANT_NAME}`)).toBeVisible();
    await expect(facilitatorCardPoll.getByText('On a card', { exact: true })).toBeVisible();
    const facilitatorCard = facilitator.locator('[data-ticket-id]', { hasText: CARD_TEXT });
    await expect(answerGroup(facilitatorCard, CARD_TEXT)).toBeVisible({ timeout: 10_000 });
    await expect(answerGroup(card, CARD_TEXT)).toBeVisible({ timeout: 10_000 });
    await expect(card.getByText(CARD_TEXT, { exact: true })).toHaveCount(1);
    await expect(card.getByText('Poll', { exact: true })).toBeVisible();
    await answer(card, CARD_TEXT, 'Yes');
    await expect(facilitatorCard.getByText('1 of 2 participants answered')).toBeVisible({ timeout: 10_000 });
    await expect(card.getByText('1 of 2 participants answered')).toBeVisible();
    const yesOnCard = answerGroup(card, CARD_TEXT).getByRole('radio', { name: 'Yes' });
    await expect(yesOnCard).toHaveAccessibleDescription('1 answer, 100%');
    await expect(answerGroup(facilitatorCard, CARD_TEXT).getByRole('radio', { name: 'Yes' })).toHaveAccessibleDescription('1 answer, 100%');
    // The facilitator hides the results on the card, from everyone, shows
    // them again, then answers there. The button keeps its place and its size
    // whichever it says: a second press lands where the first did.
    const hideOnCard = facilitatorCard.getByRole('button', { name: `Hide results of the poll “${CARD_TEXT}”` });
    const showOnCard = facilitatorCard.getByRole('button', { name: `Show results of the poll “${CARD_TEXT}”` });
    await hideOnCard.scrollIntoViewIfNeeded();
    const pressedAt = await hideOnCard.boundingBox();
    await hideOnCard.click();
    await expect(card.getByText('Results hidden for now.')).toBeVisible({ timeout: 10_000 });
    await expect(yesOnCard).toHaveAccessibleDescription('');
    expect(await showOnCard.boundingBox()).toEqual(pressedAt);
    await showOnCard.click();
    await expect(yesOnCard).toHaveAccessibleDescription('1 answer, 100%', { timeout: 10_000 });
    expect(await hideOnCard.boundingBox()).toEqual(pressedAt);
    await answer(facilitatorCard, CARD_TEXT, 'No');
    await expect(card.getByText('2 of 2 participants answered')).toBeVisible({ timeout: 10_000 });
    await expect(answerGroup(card, CARD_TEXT).getByRole('radio', { name: 'No' })).toHaveAccessibleDescription('1 answer, 50%');
    await expect(answerGroup(facilitatorCard, CARD_TEXT).getByRole('radio', { name: 'Yes' })).toHaveAccessibleDescription('1 answer, 50%');
    await audit(participant, test.info(), 'retro-card-poll', { scope: card });

    // ---- In Discuss, polls on a topic of two cards ------------------------
    // The facilitator asks a poll on the second card, on the agreement scale,
    // and answers it: in Discuss its long words sit in a small card with
    // their counts, beside them at 390px, under them at 320px.
    const secondCard = facilitator.locator('[data-ticket-id]', { hasText: SECOND_CARD });
    await secondCard.hover();
    await secondCard.getByRole('button', { name: 'Card tools' }).click();
    const secondDialog = facilitator.getByRole('dialog', { name: 'Card tools' });
    await expect(secondDialog.getByLabel('Question')).toHaveValue(SECOND_CARD);
    await secondDialog.getByRole('radio', { name: 'Strongly agree to strongly disagree' }).check();
    await secondDialog.getByRole('button', { name: 'Create the poll' }).click();
    await expect(pollCard(secondDialog, SECOND_CARD).getByText('Asked by you')).toBeVisible();
    await facilitator.keyboard.press('Escape');
    await expect(secondDialog).toHaveCount(0);
    await answer(secondCard, SECOND_CARD, 'Strongly disagree');
    await expect(answerGroup(secondCard, SECOND_CARD).getByRole('radio', { name: 'Strongly disagree' })).toHaveAccessibleDescription('1 answer, 100%');
    // The second card grouped with the first, from the keyboard, the group
    // named: one topic, each card a small card of its own with its poll.
    await press(facilitator, new RegExp(`Pick up the ticket ${SECOND_CARD}`));
    await press(facilitator, new RegExp(`group the selected ticket with ${CARD_TEXT}`));
    const groupTitle = facilitator.locator('.group-container').getByPlaceholder('Name this group...');
    await groupTitle.fill(GROUP_TITLE);
    await groupTitle.press('Enter');
    await facilitator.getByRole('button', { name: 'DISCUSS', exact: true }).click();
    const topic = facilitator.locator('[data-topic-id]', { hasText: GROUP_TITLE });
    // Discuss opens on its first topic.
    const focusButton = topic.getByRole('button', { name: GROUP_TITLE, exact: true });
    await expect(focusButton).toHaveAttribute('aria-expanded', 'true', { timeout: 15_000 });
    await expect(answerGroup(topic, CARD_TEXT)).toBeVisible();

    // The facilitator asks a poll on the topic, from its tools.
    await topic.hover();
    await topic.getByRole('button', { name: 'Card tools' }).click();
    const topicDialog = facilitator.getByRole('dialog', { name: 'Card tools' });
    await expect(topicDialog.getByLabel('Question')).toHaveValue(GROUP_TITLE);
    await topicDialog.getByRole('radio', { name: 'Strongly agree to strongly disagree' }).check();
    await topicDialog.getByRole('button', { name: 'Create the poll' }).click();
    await expect(pollCard(topicDialog, GROUP_TITLE).getByText('Asked by you')).toBeVisible();
    await facilitator.keyboard.press('Escape');
    await expect(topicDialog).toHaveCount(0);

    // Answered, its results hidden and shown again, the small card's hidden:
    // each press is the poll's, above the stretched focus button, which none
    // of them presses.
    const topicAnswers = answerGroup(topic, GROUP_TITLE);
    const agree = topicAnswers.getByRole('radio', { name: 'Agree', exact: true });
    await answer(topic, GROUP_TITLE, 'Agree');
    await expect(agree).toHaveAccessibleDescription('1 answer, 100%');
    await expect(focusButton).toHaveAttribute('aria-expanded', 'true');
    await topic.getByRole('button', { name: `Hide results of the poll “${GROUP_TITLE}”` }).click();
    await expect(agree).toHaveAccessibleDescription('');
    await expect(focusButton).toHaveAttribute('aria-expanded', 'true');
    await topic.getByRole('button', { name: `Show results of the poll “${GROUP_TITLE}”` }).click();
    await expect(agree).toHaveAccessibleDescription('1 answer, 100%');
    await expect(focusButton).toHaveAttribute('aria-expanded', 'true');
    await topic.getByRole('button', { name: `Hide results of the poll “${CARD_TEXT}”` }).click();
    await expect(answerGroup(topic, CARD_TEXT).getByRole('radio', { name: 'Yes' })).toHaveAccessibleDescription('');
    await expect(focusButton).toHaveAttribute('aria-expanded', 'true');

    // Out of focus, its header is at its widest: "Click to discuss" under the chevron.
    await focusButton.click();
    await expect(focusButton).toHaveAttribute('aria-expanded', 'false');
    await expect(topic.getByText('Click to discuss')).toBeVisible();
    // From sm, one line: "Move On" and the chevron beside the topic's column.
    const wide = await topicHeader(facilitator, GROUP_TITLE);
    expect(wide.moveOn.left).toBeGreaterThanOrEqual(wide.column.right);
    expect(Math.abs(wide.moveOn.top - wide.column.top)).toBeLessThanOrEqual(1);
    expect(wide.brokenWords).toEqual([]);
    // On a phone, the column beside the number, as wide as the topic, its
    // polls with it; "Move On" and the chevron at the end of a line of their
    // own. Beside them, the answers broke letter by letter.
    for (const width of [390, 320]) {
      await facilitator.setViewportSize({ width, height: 900 });
      const phone = await topicHeader(facilitator, GROUP_TITLE);
      expect(Math.abs(phone.column.left - phone.number.right - 12), `${width}px: the column beside the number`).toBeLessThanOrEqual(1);
      expect(Math.abs(phone.column.right - phone.inner.right), `${width}px: the column as wide as the topic`).toBeLessThanOrEqual(1);
      expect(Math.abs(phone.polls.right - phone.inner.right), `${width}px: the topic's polls as wide as the column`).toBeLessThanOrEqual(1);
      expect(phone.moveOn.top, `${width}px: "Move On" under the column`).toBeGreaterThanOrEqual(phone.column.bottom);
      expect(Math.abs(phone.chevron.right - phone.inner.right), `${width}px: the chevron at the line's end`).toBeLessThanOrEqual(1);
      expect(phone.brokenWords, `${width}px: no word of an answer broken`).toEqual([]);
      expect(phone.overflow, `${width}px: nothing past the side`).toBeLessThanOrEqual(0);
    }
    // At 320px, choosing another answer moves no row and rewraps no answer:
    // the results shown, each count keeps the room of the widest, and hidden,
    // the tick has a corner on every row all the same.
    const answerRows = () =>
      topicAnswers.evaluate((group) => {
        const top = group.getBoundingClientRect().top;
        return [...group.querySelectorAll('label')].map((row) => {
          const { top: rowTop, height } = row.getBoundingClientRect();
          const words = row.querySelector('span[id]')?.getBoundingClientRect();
          return { top: rowTop - top, height, words: words && { left: words.left, width: words.width, height: words.height } };
        });
      });
    const rowsShown = await answerRows();
    await answer(topic, GROUP_TITLE, 'Neither agree nor disagree');
    await expect(agree).toHaveAccessibleDescription('0 answers, 0%');
    expect(await answerRows()).toEqual(rowsShown);
    await topic.getByRole('button', { name: `Hide results of the poll “${GROUP_TITLE}”` }).click();
    await expect(agree).toHaveAccessibleDescription('');
    const rowsHidden = await answerRows();
    await answer(topic, GROUP_TITLE, 'Agree');
    expect(await answerRows()).toEqual(rowsHidden);
    await facilitator.setViewportSize({ width: 1280, height: 900 });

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

test('a poll and kudos are written with a card, in the field an idea is written in', async ({ browser }) => {
  test.setTimeout(150_000);
  const facilitatorContext = await browser.newContext();
  const participantContext = await browser.newContext();
  try {
    const facilitator = await facilitatorContext.newPage();
    const participant = await participantContext.newPage();
    await createTeam(facilitator, `E2E-Card-Extras-${Date.now()}`);
    await addTeamMember(facilitator, { id: 'e2e-absent-member', name: ABSENT_MEMBER });
    await joinRetrospective(participant, await startRetrospective(facilitator), PARTICIPANT_NAME);
    await facilitator.getByRole('button', { name: 'BRAINSTORM', exact: true }).click();

    // ---- A poll: its answers in one press, then its question -------------
    const composer = participant.locator('[data-card-composer]').first();
    const field = composer.locator('textarea');
    await expect(field).toBeVisible({ timeout: 15_000 });
    await composer.getByRole('button', { name: 'Poll', exact: true }).click();
    const answers = composer.getByRole('group', { name: 'Answers' });
    await expect(answers.getByRole('button')).toHaveCount(8);
    await expect(answers.getByRole('button').first()).toBeFocused();
    await audit(participant, test.info(), 'retro-composer-poll', { scope: composer });
    await answers.getByRole('button', { name: 'Agree / Disagree', exact: true }).click();
    await expect(field).toBeFocused();
    await expect(composer.getByRole('list', { name: 'Answers' }).getByRole('listitem')).toHaveText(['Agree', 'Disagree']);
    await participant.keyboard.type(CARD_TEXT);
    await audit(participant, test.info(), 'retro-composer-poll-chosen', { scope: composer });
    await participant.keyboard.press('Enter');
    const card = participant.locator('[data-ticket-id]', { hasText: CARD_TEXT });
    await expect(answerGroup(card, CARD_TEXT)).toBeVisible();
    await expect(card.getByText(CARD_TEXT, { exact: true })).toHaveCount(1);
    // Ready for the next card.
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('');

    // ---- Kudos: a kind, a person, a message if there is one ---------------
    await composer.getByRole('button', { name: 'Kudos', exact: true }).click();
    const search = composer.getByRole('searchbox', { name: 'Find a teammate…' });
    await expect(search).toBeFocused();
    await expect(composer.getByRole('radio', { name: 'Thank you' })).toBeChecked();
    await expect(composer.getByRole('listitem')).toHaveText([/Facilitator$/, new RegExp(`${ABSENT_MEMBER}$`)]);
    await audit(participant, test.info(), 'retro-composer-kudos', { scope: composer });
    await composer.getByText('Great job', { exact: true }).click();
    await search.fill('robin');
    await expect(composer.getByRole('listitem')).toHaveCount(1);
    await search.press('Enter');
    await expect(field).toBeFocused();
    await expect(composer.locator('[data-kudos-bubble="greatJob"]')).toContainText(`To ${ABSENT_MEMBER}`);
    await participant.keyboard.type('For the rollback plan');
    await audit(participant, test.info(), 'retro-composer-kudos-chosen', { scope: composer });
    await composer.getByRole('button', { name: 'Add the kudos' }).click();
    const kudosCard = participant.locator('[data-ticket-id]', { has: participant.locator('[data-kudos-bubble="greatJob"]') });
    await expect(kudosCard.getByText('Great job', { exact: true })).toBeVisible();
    await expect(kudosCard.getByText('For the rollback plan', { exact: true })).toBeVisible();
    await expect(kudosCard.getByText(`To ${ABSENT_MEMBER}`, { exact: true })).toBeVisible();

    // ---- Hidden with their cards, then shown with them --------------------
    await expect(facilitator.getByText('Hidden card', { exact: true })).toHaveCount(2, { timeout: 10_000 });
    await expect(facilitator.locator('[data-kudos-bubble], [data-card-polls]')).toHaveCount(0);
    for (const section of ['Polls', 'Kudos'] as const) await expect(railButton(facilitator, section)).toHaveAccessibleName(section);
    await facilitator.getByRole('checkbox', { name: 'Reveal cards' }).check();
    const shownCard = facilitator.locator('[data-ticket-id]', { hasText: CARD_TEXT });
    const shownKudos = facilitator.locator('[data-ticket-id]', { has: facilitator.locator('[data-kudos-bubble="greatJob"]') });
    await expect(shownKudos).toContainText('For the rollback plan');
    await expect(railButton(facilitator, 'Polls')).toHaveAccessibleName('Polls, 1 new');
    await expect(railButton(facilitator, 'Kudos')).toHaveAccessibleName('Kudos, 1 new');
    await audit(facilitator, test.info(), 'retro-card-kudos', { scope: shownKudos });
    await answer(shownCard, CARD_TEXT, 'Agree');
    await expect(card.getByText('1 of 2 participants answered')).toBeVisible({ timeout: 10_000 });

    // ---- One thing with the card: reworded, then deleted with it ----------
    await kudosCard.hover();
    await kudosCard.getByRole('button', { name: 'Edit ticket' }).click();
    const message = kudosCard.getByRole('textbox', { name: 'Ticket text' });
    await expect(message).toHaveValue('For the rollback plan');
    await message.fill('For the rollback plan, written on a Sunday');
    await message.press('Enter');
    await expect(shownKudos).toContainText('written on a Sunday', { timeout: 10_000 });
    const kudosTool = await openSection(facilitator, 'Kudos');
    await expect(kudosTool.getByText('For the rollback plan, written on a Sunday')).toBeVisible();
    const pollsTool = await openSection(facilitator, 'Polls');
    await expect(pollCard(pollsTool, CARD_TEXT)).toBeVisible();
    await card.hover();
    await card.getByRole('button', { name: 'Delete ticket' }).click();
    await expect(shownCard).toHaveCount(0, { timeout: 10_000 });
    await expect(pollsTool.getByText('No polls yet.')).toBeVisible();
  } finally {
    await facilitatorContext.close();
    await participantContext.close();
  }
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
  await drawer.getByRole('radio', { name: 'Options of my own' }).check();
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
  await expect(drawer.getByRole('list', { name: 'Results of “Lunch?”' }).getByRole('listitem')).toHaveText([
    /^Pizza\s*0 answers, 0%$/,
    /^Sushi\s*1 answer, 100%$/,
    /^Salad\s*0 answers, 0%$/
  ]);
});
