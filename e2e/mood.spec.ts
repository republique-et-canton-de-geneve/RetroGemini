import { test, expect, Page, BrowserContext, Locator } from '@playwright/test';
import { dismissAnnouncementsIfPresent } from './helpers/announcements';
import { audit } from './helpers/axe';
import { createRetroFromDialog } from './helpers/newRetro';

/**
 * The Welcome step's opening question (docs/agents/mood.md), in two real
 * browsers on the real server and socket. The facilitator F chooses the
 * question when starting the retrospective. A participant P, on a French
 * phone, reads it in French and answers from the keyboard. F changes the
 * question in the Welcome step after being warned that one person has
 * answered. The reveal then counts only the answers to the question in force.
 *
 * Unit suites hold the rules one by one:
 *  - `moodQuestions.test.ts`: what is stored;
 *  - `welcomeMood.test.tsx`: the step;
 *  - `moodLedger.test.ts` and `twoBrowserSessionConvergence.test.ts`: the
 *    own-change ledger;
 *  - `moodCreation.test.tsx`: the creation dialog;
 *  - `moodCounts.test.tsx`: the header and the panel;
 *  - `insightsMood.test.tsx` and `moodSummary.test.ts`.
 * The "Start New Retrospective" dialog, with its "Opening question" field,
 * is audited whole in `content-library.spec.ts`.
 */

const TEAM_NAME = `E2E-Mood-${Date.now()}`;
const PASSWORD = 'mood-e2e-password';
const PARTICIPANT_NAME = 'Lea Humeur';
/** The narrowest phone, for the longest answers (the French safety question's). */
const PHONE = { width: 320, height: 568 };

/**
 * How `items` sit inside the step that scrolls around them. It measures how
 * far the step scrolls sideways and how many items reach past its edges, as
 * `no-stray-scrollbars.spec.ts` measures the sprint question's answers.
 */
const fitOf = (items: Locator) =>
  items.evaluateAll(async (elements) => {
    await document.fonts.ready;
    let screen = elements[0]?.parentElement ?? null;
    while (screen && getComputedStyle(screen).overflowY === 'visible') screen = screen.parentElement;
    if (!screen) throw new Error('no scrolling box around the items');
    const edges = screen.getBoundingClientRect();
    return {
      sideways: screen.scrollWidth - screen.clientWidth,
      cutOff: elements
        .map((element) => element.getBoundingClientRect())
        .filter((box) => box.left < edges.left - 0.5 || box.right > edges.right + 0.5).length,
    };
  });

/** The accessible names of the answers, in the order they are drawn. */
const answerNames = (group: Locator) =>
  group.getByRole('button').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')));

test.describe('The opening question', () => {
  let facilitatorContext: BrowserContext;
  let participantContext: BrowserContext;
  let facilitator: Page;
  let participant: Page;

  test.beforeAll(async ({ browser }) => {
    facilitatorContext = await browser.newContext();
    participantContext = await browser.newContext({ locale: 'fr-CH', viewport: PHONE });
    facilitator = await facilitatorContext.newPage();
    participant = await participantContext.newPage();
  });

  test.afterAll(async () => {
    await facilitatorContext?.close();
    await participantContext?.close();
  });

  test('is chosen at creation, answered from the keyboard, changed in the Welcome step and revealed', async () => {
    test.setTimeout(180_000);

    // ---- F starts a retrospective that asks about energy ----
    await facilitator.goto('/');
    await facilitator.waitForLoadState('networkidle');
    await facilitator.getByRole('button', { name: '+ New Team' }).click();
    await facilitator.getByPlaceholder('e.g. Design Team').fill(TEAM_NAME);
    await facilitator.locator('input[type="password"]').fill(PASSWORD);
    await facilitator.getByLabel('Recovery Email').fill('facilitator@example.com');
    await facilitator.getByRole('button', { name: 'Create & Join' }).click();
    await expect(facilitator.getByText(`${TEAM_NAME} Dashboard`)).toBeVisible({ timeout: 10_000 });
    await dismissAnnouncementsIfPresent(facilitator);

    await facilitator.getByRole('button', { name: 'New Retrospective' }).click();
    const openingQuestion = facilitator.getByRole('combobox', { name: 'Opening question' });
    // Every new retrospective starts on the sprint question, the default.
    await expect(openingQuestion).toHaveValue('sprint');
    await openingQuestion.selectOption({ label: 'Energy level' });
    await createRetroFromDialog(facilitator, 'start_stop_continue');
    await expect(facilitator.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 10_000 });

    // ---- P joins from the invitation link, on a French phone ----
    await facilitator.locator('button[title="Invite / Join"]').click();
    await facilitator.getByRole('button', { name: 'CODE & LINK' }).click();
    const linkElement = facilitator.locator('code').first();
    await expect(linkElement).toContainText('?join=', { timeout: 10_000 });
    const inviteUrl = (await linkElement.textContent()) ?? '';
    await facilitator.getByRole('button', { name: 'Done' }).click();

    await participant.goto(inviteUrl);
    await participant.waitForLoadState('networkidle');
    const notInList = participant.getByRole('button', { name: 'Je ne suis pas dans la liste' });
    const nameField = participant.getByPlaceholder('p. ex. Jean Dupont');
    // Wait for one of the join form's ways in before choosing one
    // (__tests__/e2eVisibilityWaits.test.ts).
    await expect(notInList.or(nameField).first()).toBeVisible({ timeout: 15_000 });
    if (await notInList.isVisible()) await notInList.click();
    await nameField.fill(PARTICIPANT_NAME);
    await participant.getByRole('button', { name: 'Rejoindre la rétrospective' }).click();
    await expect(participant.locator('header [data-viewer-avatar]')).toBeVisible({ timeout: 15_000 });
    await expect(facilitator.getByTestId('participants-panel').getByText(PARTICIPANT_NAME)).toBeVisible({ timeout: 10_000 });

    // ---- The Welcome step: each reads the question in their own language ----
    await facilitator.getByRole('button', { name: 'Start Session' }).click();
    await expect(facilitator.getByRole('heading', { name: 'Energy Level' })).toBeVisible({ timeout: 10_000 });
    await expect(facilitator.getByText('How is your energy level today?')).toBeVisible();
    await expect(participant.getByRole('heading', { name: "Niveau d'énergie" })).toBeVisible({ timeout: 10_000 });
    const energy = participant.getByRole('group', { name: "Comment est votre niveau d'énergie aujourd'hui\u202f?" });
    // Every answer is named in words, worst to best, its place on the scale after them.
    expect(await answerNames(energy)).toEqual([
      'À plat, 1 sur 5',
      "Peu d'énergie, 2 sur 5",
      'Ça va, 3 sur 5',
      'En forme, 4 sur 5',
      'En pleine forme, 5 sur 5',
    ]);

    // P answers from the keyboard; F's count follows.
    const goodEnergy = energy.getByRole('button', { name: 'En forme, 4 sur 5', exact: true });
    await goodEnergy.press('Enter');
    await expect(goodEnergy).toHaveAttribute('aria-pressed', 'true');
    await expect(facilitator.getByText('1 / 2 voted')).toBeVisible({ timeout: 10_000 });
    await expect(facilitator.getByTestId('participants-panel').getByText('1 / 2 answered')).toBeVisible();

    // ---- F changes the question, warned that one person has answered ----
    const changeQuestion = facilitator.getByRole('button', { name: 'Change question' });
    await changeQuestion.click();
    const dialog = facilitator.getByRole('dialog', { name: 'Choose the opening question' });
    await expect(dialog.getByRole('radio', { name: 'Energy level' })).toBeChecked();
    await expect(
      dialog.getByText('1 person has already answered. Their answer stays with this question, and everyone answers the new one.'),
    ).toBeVisible();
    await audit(facilitator, test.info(), 'mood-question-dialog', { scope: dialog });
    await dialog.getByRole('radio', { name: 'Psychological safety' }).check();
    await dialog.getByRole('button', { name: 'Ask this question' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(changeQuestion).toBeFocused();

    // On both screens: the new question, which nobody has answered yet.
    await expect(facilitator.getByRole('heading', { name: 'Psychological Safety' })).toBeVisible({ timeout: 10_000 });
    await expect(facilitator.getByText('0 / 2 voted')).toBeVisible();
    await expect(participant.getByRole('heading', { name: 'Sécurité psychologique' })).toBeVisible({ timeout: 10_000 });
    const safety = participant.getByRole('group', {
      name: 'À quel point vous sentez-vous en sécurité pour vous exprimer dans cette équipe\u202f?',
    });
    await expect(safety.getByRole('button', { pressed: true })).toHaveCount(0);
    // The longest answers, on the narrowest phone: one per line, none past the screen's edge.
    expect(await fitOf(safety.getByRole('button'))).toEqual({ sideways: 0, cutOff: 0 });

    // ---- Both answer, and F reveals ----
    await safety.getByRole('button', { name: 'Peu en sécurité, 2 sur 5', exact: true }).press('Enter');
    await facilitator
      .getByRole('group', { name: 'How safe does it feel to speak up in this team?' })
      .getByRole('button', { name: 'Completely safe, 5 of 5', exact: true })
      .click();
    await expect(facilitator.getByText('2 / 2 voted')).toBeVisible({ timeout: 10_000 });
    await expect(facilitator.getByTestId('participants-panel').getByText('2 / 2 answered')).toBeVisible();
    // F's step: another question, the link that changes it, both answers counted.
    await audit(facilitator, test.info(), 'mood-welcome-question');

    await facilitator.getByRole('button', { name: 'Reveal Results' }).click();
    const results = participant.getByRole('list', { name: 'Réponses par choix' });
    await expect(results.getByRole('listitem')).toHaveCount(5, { timeout: 10_000 });
    await expect(results.getByRole('listitem').nth(1)).toContainText('Peu en sécurité\u00a0: 1 réponse');
    await expect(results.getByRole('listitem').nth(4)).toContainText('Tout à fait en sécurité\u00a0: 1 réponse');
    await expect(results.getByRole('listitem').nth(0)).toContainText('Pas du tout en sécurité\u00a0: 0 réponse');
    await expect(participant.getByText('2 / 2 participants ont voté')).toBeVisible();
    await expect(facilitator.getByText('2 / 2 participants voted')).toBeVisible({ timeout: 10_000 });
    // Revealed: the question no longer changes.
    await expect(changeQuestion).toHaveCount(0);
    // The results fit the phone as well.
    expect(await fitOf(results.getByRole('listitem'))).toEqual({ sideways: 0, cutOff: 0 });
    // P's revealed results, the whole page.
    await audit(participant, test.info(), 'mood-results-participant');
  });
});
