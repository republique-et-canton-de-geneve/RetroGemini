import { test, expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { dismissAnnouncementsIfPresent } from './helpers/announcements';
import { audit } from './helpers/axe';
import { ICEBREAKER_QUESTIONS } from '../i18n/content/icebreakers';
import { ICEBREAKER_LIBRARY } from '../i18n/content/icebreakerLibrary';

/**
 * The content library (docs/agents/content-library.md), in two real browsers
 * on the real server and socket:
 *  - the "Start New Retrospective" dialog finds a format by a word, sorted
 *    by kind; a search that hides the format chosen keeps it chosen and says
 *    so; and a format is chosen, then created, from the keyboard alone;
 *  - the facilitator's Icebreaker draws "Random" from a category, and draws
 *    who answers next among the people connected: everybody sees the name, a
 *    reload keeps it, and "Draw a name" never moves under the finger;
 *  - the "Start Health Check" dialog describes a built-in model before it is
 *    started, and the survey asks its dimensions.
 *
 * Four new states join the axe gate at zero. The rules are held one by one in
 * `retroTemplatePicker.test.tsx`, `newRetroDialog.test.tsx`, `icebreakerCategorySelect.test.tsx`,
 * `speakerDrawPanel.test.tsx`, `speakerDraw.test.ts`, `speakerDrawSession.test.tsx`,
 * `speakerDrawMerge.test.ts`, `sessionGuardRestore.test.ts` and
 * `healthCheckModelSelect.test.tsx`.
 */

const TEAM_NAME = `E2E-Library-${Date.now()}`;
const PASSWORD = 'content-library-e2e';
const PARTICIPANT_NAME = 'Lou Draws';

/** The Icebreaker's card: the panel that holds its title. */
const icebreakerCard = (page: Page) => page.getByRole('heading', { name: 'Icebreaker' }).locator('..');
/** The line that says who answers next, in the card (the header has status lines of its own). */
const drawStatus = (page: Page) => icebreakerCard(page).getByRole('status');

/** How far the facilitator's question scrolls inside its field. */
const fieldScroll = (field: Locator) =>
  field.evaluate(async (element: HTMLTextAreaElement) => {
    await document.fonts.ready;
    return element.scrollHeight - element.clientHeight;
  });

const longest = (questions: readonly string[]) => [...questions].sort((a, b) => b.length - a.length)[0];

test.describe('The content library', () => {
  test.describe.configure({ mode: 'serial' });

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

  test('finds a retrospective format by a word, sorted by kind, and creates it from the keyboard', async () => {
    test.setTimeout(120_000);
    await facilitator.goto('/');
    await facilitator.waitForLoadState('networkidle');
    await facilitator.getByRole('button', { name: '+ New Team' }).click();
    await facilitator.getByPlaceholder('e.g. Design Team').fill(TEAM_NAME);
    await facilitator.locator('input[type="password"]').fill(PASSWORD);
    await facilitator.getByLabel('Recovery Email').fill('library@example.com');
    await facilitator.getByRole('button', { name: 'Create & Join' }).click();
    await expect(facilitator.getByText(`${TEAM_NAME} Dashboard`)).toBeVisible({ timeout: 10_000 });
    await dismissAnnouncementsIfPresent(facilitator);

    await facilitator.getByRole('button', { name: 'New Retrospective' }).click();
    const dialog = facilitator.getByRole('dialog', { name: 'Start New Retrospective' });
    await expect(dialog).toBeVisible();
    for (const kind of ['Quick formats', 'Metaphors', 'Looking ahead', 'Digging deeper', 'Build your own']) {
      await expect(dialog.getByRole('heading', { name: kind })).toBeVisible();
    }
    // The templates that were there keep their place in the list, and the new ones are offered too.
    await expect(dialog.getByTestId('retro-template-start_stop_continue')).toBeVisible();
    await expect(dialog.getByTestId('retro-template-iceberg')).toBeAttached();

    // The first quick format is chosen when the dialog opens, and the footer
    // names it next to the button that creates the retrospective.
    const chosen = dialog.getByTestId('new-retro-chosen-format');
    const create = dialog.getByRole('button', { name: 'Create retrospective' });
    await expect(dialog.getByRole('radio', { name: 'Start, Stop, Continue' })).toBeChecked();
    await expect(chosen).toHaveText('Format: Start, Stop, Continue');
    await expect(create).toHaveAccessibleDescription('Format: Start, Stop, Continue');

    const search = dialog.getByRole('searchbox', { name: 'Find a template' });
    await search.fill('soup');
    await expect(dialog.getByText('1 template matches.')).toBeVisible();
    await expect(dialog.getByTestId('retro-template-circles_soup')).toBeVisible();
    await expect(dialog.getByTestId('retro-template-start_stop_continue')).toHaveCount(0);
    await expect(dialog.getByRole('heading', { name: 'Digging deeper' })).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Quick formats' })).toHaveCount(0);
    // The search hid the format chosen, and did not drop it: it is still the
    // one Create would use, and both the search and the footer say so.
    await expect(dialog.getByRole('status').filter({ hasText: 'template matches' })).toContainText(
      'The format you chose, Start, Stop, Continue, is hidden by this search.',
    );
    await expect(chosen).toHaveText('Format: Start, Stop, Continue Hidden by the search, still chosen.');
    await expect(create).toHaveAccessibleDescription('Format: Start, Stop, Continue Hidden by the search, still chosen.');
    await audit(facilitator, test.info(), 'library-new-retro-search', { scope: dialog });

    // Escape empties the search first, and leaves the dialog open.
    await search.press('Escape');
    await expect(search).toHaveValue('');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('retro-template-start_stop_continue')).toBeVisible();
    await expect(chosen).toHaveText('Format: Start, Stop, Continue');

    await search.fill('no such format');
    await expect(dialog.getByText('No template matches “no such format”.', { exact: false })).toBeVisible();

    // A word without its hyphen, then the keyboard alone: Tab reaches the
    // format the search left, Space chooses it, and the footer's button,
    // reached by Tab, creates the retrospective.
    await search.fill('premortem');
    await expect(dialog.getByText('1 template matches.')).toBeVisible();
    await search.press('Tab');
    const preMortem = dialog.getByRole('radio', { name: 'Pre-mortem' });
    await expect(preMortem).toBeFocused();
    await expect(preMortem).not.toBeChecked();
    await facilitator.keyboard.press('Space');
    await expect(preMortem).toBeChecked();
    await expect(chosen).toHaveText('Format: Pre-mortem');
    // Choosing never creates: the dialog is still open.
    await expect(dialog).toBeVisible();
    await facilitator.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await facilitator.keyboard.press('Tab');
    await expect(create).toBeFocused();
    await facilitator.keyboard.press('Enter');
    await expect(facilitator.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 10_000 });
  });

  test('draws the icebreaker from a category, and who answers next among those connected', async () => {
    test.setTimeout(180_000);

    // ---- "Random" from one category ----
    const category = facilitator.getByRole('combobox', { name: 'Question category' });
    await category.selectOption('fun');
    const question = facilitator.getByTestId('icebreaker-question-input');
    const before = await question.inputValue();
    await facilitator.getByRole('button', { name: /Random/ }).click();
    await expect(question).not.toHaveValue(before, { timeout: 10_000 });
    const funQuestions = ICEBREAKER_LIBRARY.filter(entry => entry.category === 'fun').map(entry => entry.en);
    expect(funQuestions).toContain(await question.inputValue());

    // ---- Alone, the facilitator can already draw; no one is named yet ----
    const draw = facilitator.getByRole('button', { name: 'Draw a name' });
    await expect(draw).toBeEnabled();
    await expect(drawStatus(facilitator)).toHaveText('Draws someone connected who has not had a turn yet.');
    await expect(facilitator.getByRole('button', { name: 'Start over' })).toHaveCount(0);

    // ---- A participant joins ----
    await facilitator.locator('button[title="Invite / Join"]').click();
    await expect(facilitator.getByText('Invite teammates')).toBeVisible();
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
    // Nobody drawn: the participant's line is there, empty, ready to say the first name.
    await expect(drawStatus(participant)).toHaveText('');
    await expect(participant.getByRole('button', { name: 'Draw a name' })).toHaveCount(0);
    await expect(facilitator.getByTestId('participants-panel').getByText(PARTICIPANT_NAME)).toBeVisible({ timeout: 10_000 });

    // ---- The first draw: one of the two, on both screens; the button stays put ----
    const at = await draw.boundingBox();
    await draw.click();
    await expect(drawStatus(facilitator)).toContainText('1 person left to draw.', { timeout: 10_000 });
    expect((await draw.boundingBox())?.y, '"Draw a name" moved after a draw').toBeCloseTo(at!.y, 0);
    const participantFirst = (await drawStatus(facilitator).textContent())?.includes(PARTICIPANT_NAME) ?? false;
    if (participantFirst) {
      await expect(drawStatus(facilitator)).toContainText(`Next to answer: ${PARTICIPANT_NAME}`);
      await expect(drawStatus(participant)).toHaveText('Your turn to answer!', { timeout: 10_000 });
    } else {
      await expect(drawStatus(facilitator)).toContainText('Your turn to answer!');
      await expect(drawStatus(participant)).toContainText('Next to answer: ', { timeout: 10_000 });
    }
    // How many are left is the facilitator's to know.
    await expect(drawStatus(participant)).not.toContainText('left to draw');
    await audit(facilitator, test.info(), 'library-icebreaker-draw');
    await audit(participant, test.info(), 'library-icebreaker-draw-participant');

    // ---- The second draw: the other one; then everyone has had a turn ----
    await draw.click();
    await expect(drawStatus(facilitator)).toContainText('Everyone has had a turn: the next draw starts a new round.', { timeout: 10_000 });
    if (participantFirst) await expect(drawStatus(participant)).toContainText('Next to answer: ', { timeout: 10_000 });
    else await expect(drawStatus(participant)).toHaveText('Your turn to answer!', { timeout: 10_000 });

    // ---- A reload keeps who was drawn ----
    const shown = await drawStatus(participant).textContent();
    await participant.reload();
    await expect(participant.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 15_000 });
    await expect(drawStatus(participant)).toHaveText(shown ?? '', { timeout: 15_000 });

    // ---- Starting over names nobody, on both screens; from the keyboard, the
    // focus goes to "Draw a name" as "Start over" hides, never to the page ----
    await facilitator.getByRole('button', { name: 'Start over' }).focus();
    await facilitator.keyboard.press('Enter');
    await expect(drawStatus(facilitator)).toHaveText('Draws someone connected who has not had a turn yet.', { timeout: 10_000 });
    await expect(draw).toBeFocused();
    await expect(drawStatus(participant)).toHaveText('', { timeout: 10_000 });

    // ---- On a phone, too, a draw leaves "Draw a name" where it was ----
    await facilitator.setViewportSize({ width: 390, height: 844 });
    await draw.scrollIntoViewIfNeeded();
    const onPhone = await draw.boundingBox();
    await draw.click();
    await expect(drawStatus(facilitator)).toContainText('1 person left to draw.', { timeout: 10_000 });
    expect((await draw.boundingBox())?.y, '"Draw a name" moved after a draw on a phone').toBeCloseTo(onPhone!.y, 0);

    // ---- The longest built-in questions fit the facilitator's field beside the draw ----
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 1024, height: 768 },
      { width: 768, height: 1024 },
    ]) {
      await facilitator.setViewportSize(viewport);
      for (const text of [longest(ICEBREAKER_QUESTIONS.fr), longest(ICEBREAKER_QUESTIONS.en)]) {
        await question.fill(text);
        expect(await fieldScroll(question), `"${text}" scrolls inside its field at ${viewport.width} × ${viewport.height}`).toBeLessThanOrEqual(0);
      }
    }
    await facilitator.setViewportSize({ width: 1280, height: 900 });
  });

  test('describes a built-in health check model before it starts, and asks its dimensions', async () => {
    test.setTimeout(120_000);
    await facilitator.getByRole('button', { name: 'Leave the retrospective' }).click();
    await expect(facilitator.getByText(`${TEAM_NAME} Dashboard`)).toBeVisible({ timeout: 10_000 });
    await facilitator.getByRole('button', { name: 'Health Checks' }).click();
    await facilitator.getByText('START HEALTH CHECK').click();
    const dialog = facilitator.getByRole('dialog', { name: 'Start Health Check' });
    await expect(dialog).toBeVisible();

    const model = dialog.getByRole('combobox', { name: 'Template' });
    await model.selectOption('scrum_values_en');
    await expect(dialog.getByText('How the team lives the five values of Scrum day to day.')).toBeVisible();
    await expect(dialog.getByText(/^Dimensions: Commitment to Our Goals, Courage to Speak and Act/)).toBeVisible();
    // The models are listed by language, the reader's first, then the team's own.
    await expect(model.locator('optgroup').first()).toHaveAttribute('label', 'Built-in models in English');
    await audit(facilitator, test.info(), 'library-new-healthcheck', { scope: dialog });

    await dialog.getByRole('button', { name: 'Start Health Check', exact: true }).click();
    await expect(facilitator.getByText('Rate each health dimension')).toBeVisible({ timeout: 10_000 });
    await expect(facilitator.getByText('Commitment to Our Goals').first()).toBeVisible();
    await expect(facilitator.getByText('Respect for Each Other').first()).toBeVisible();
  });
});
