import { test, expect, Page, BrowserContext } from '@playwright/test';
import { dismissAnnouncementsIfPresent } from './helpers/announcements';
import { audit } from './helpers/axe';
import { createRetroFromDialog } from './helpers/newRetro';

/**
 * Who facilitates one session (51.0, *Session-shared*), in two real browsers
 * on the real server and socket: the team's facilitator F hands the
 * retrospective to a participant P from the participants panel, P drives it
 * (the phase moves on both screens), with no team password shared, and F
 * takes it back from the band under the header.
 *
 * The rules are held one by one in `sessionFacilitator.test.ts`,
 * `socketSessionAuthorization.test.ts` → "a facilitator for one session"
 * (the server's guard), `sessionFacilitatorUi.test.tsx` and
 * `sessionFacilitatorScreens.test.tsx`.
 */

const TEAM_NAME = `E2E-Facilitator-${Date.now()}`;
const PASSWORD = 'facilitator-e2e-password';
const PARTICIPANT_NAME = 'Pat Facilitates';

const bandOf = (page: Page) => page.getByTestId('facilitator-band');

test.describe('Handing a session over', () => {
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

  test('hands the retrospective to a participant, who drives it, and takes it back', async () => {
    test.setTimeout(150_000);

    // ---- The team, a retrospective at its icebreaker, and a participant ----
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
    await createRetroFromDialog(facilitator, 'start_stop_continue');
    await expect(facilitator.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 10_000 });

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
    // isVisible() answers at once: wait for the join form to draw one of its
    // ways in (the member list, or the name field) before choosing one
    // (__tests__/e2eVisibilityWaits.test.ts).
    await expect(notInList.or(nameField).first()).toBeVisible({ timeout: 10_000 });
    if (await notInList.isVisible()) await notInList.click();
    await nameField.fill(PARTICIPANT_NAME);
    await participant.getByRole('button', { name: 'Join Retrospective' }).click();
    await expect(participant.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 15_000 });
    // Nobody named: the band says nothing, and only the facilitator may start.
    await expect(bandOf(participant).getByRole('status')).toHaveText('');
    await expect(participant.getByRole('button', { name: 'Start Session' })).toHaveCount(0);

    // ---- F hands it over from the participants panel ----
    const panel = facilitator.getByTestId('participants-panel');
    await expect(panel.getByText(PARTICIPANT_NAME)).toBeVisible({ timeout: 10_000 });
    await panel.getByRole('button', { name: 'Choose the facilitator…' }).click();
    const dialog = facilitator.getByRole('dialog', { name: 'Who facilitates this session?' });
    await expect(dialog.getByRole('radio', { name: 'The team’s facilitator' })).toBeChecked();
    await dialog.getByRole('radio', { name: PARTICIPANT_NAME }).check();
    await dialog.getByRole('button', { name: 'Confirm' }).click();
    await expect(dialog).toHaveCount(0);

    // At once, on both screens: P facilitates, F only reads who does.
    await expect(bandOf(participant).getByRole('status')).toHaveText('You facilitate this session.', { timeout: 10_000 });
    await expect(bandOf(facilitator).getByRole('status')).toHaveText(`${PARTICIPANT_NAME} facilitates this session.`);
    await expect(facilitator.getByRole('button', { name: 'Start Session' })).toHaveCount(0);
    // The role lines follow the session (lower-case text, capitalised by CSS).
    const roleLine = (name: string) =>
      panel.getByTestId('participant-row').filter({ hasText: name }).locator('[data-role-line]');
    await expect(roleLine(PARTICIPANT_NAME)).toHaveText('facilitator');

    // P's screen with the band, whole; and the dialog P hands it over with, scoped.
    await audit(participant, test.info(), 'retro-facilitated-by-participant');
    await bandOf(participant).getByRole('button', { name: 'Hand over…' }).click();
    const handOver = participant.getByRole('dialog', { name: 'Who facilitates this session?' });
    await expect(handOver.getByRole('radio', { name: `${PARTICIPANT_NAME} (you)` })).toBeChecked();
    await audit(participant, test.info(), 'session-facilitator-dialog', { scope: handOver });
    await handOver.getByRole('button', { name: 'Cancel' }).click();
    await expect(handOver).toHaveCount(0);

    // ---- P drives the retrospective: the phase moves for everyone ----
    await participant.getByRole('button', { name: 'Start Session' }).click();
    await expect(participant.getByText('Happiness Check')).toBeVisible({ timeout: 10_000 });
    await expect(facilitator.getByText('Happiness Check')).toBeVisible({ timeout: 10_000 });
    // F cannot move it: the phases are P's.
    await expect(facilitator.getByRole('button', { name: 'Next Phase' })).toHaveCount(0);

    // ---- F takes it back, at once ----
    await bandOf(facilitator).getByRole('button', { name: 'Take back facilitation' }).click();
    await expect(bandOf(facilitator).getByRole('status')).toHaveText('', { timeout: 10_000 });
    await expect(bandOf(participant).getByRole('status')).toHaveText('', { timeout: 10_000 });
    await expect(participant.getByRole('button', { name: 'Next Phase' })).toHaveCount(0);
    await facilitator.getByRole('button', { name: 'Next Phase' }).click();
    await expect(participant.getByText('Review Open Actions')).toBeVisible({ timeout: 10_000 });
  });
});
