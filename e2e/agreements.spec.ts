import { test, expect, Page, BrowserContext } from '@playwright/test';
import { dismissAnnouncementsIfPresent } from './helpers/announcements';
import { audit } from './helpers/axe';
import { createRetroFromDialog } from './helpers/newRetro';

/**
 * Team agreements (docs/agents/agreements.md): the facilitator keeps them on
 * the Dashboard, each in force with its number, the same wherever the team
 * reads it; in a retrospective and a health check everyone reads them in
 * the side panel's drawer, proposes one and gives a straw vote, and the
 * facilitator accepts or rejects it, everyone seeing it live; the Open
 * Actions step reminds the team of them, and the Review steps list the ones
 * the session accepted.
 */

const PASSWORD = 'agreements-e2e-password';
const PARTICIPANT_NAME = 'Pat Proposes';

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

const addOnDashboard = async (page: Page, text: string) => {
  const tab = page.getByTestId('dashboard-agreements');
  await tab.getByLabel('New agreement').fill(text);
  await tab.getByRole('button', { name: 'Add' }).click();
  await expect(tab.getByRole('region', { name: 'In force' }).getByText(text, { exact: true })).toBeVisible({ timeout: 10_000 });
};

// The team agreements in the side panel's drawer (docs/agents/session-tools.md),
// from their button on the rail.
const openAgreements = async (page: Page) => {
  const button = page.getByTestId('session-rail').getByRole('button', { name: /^Agreements/ });
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  const drawer = page.getByTestId('session-tool-drawer');
  await expect(drawer).toHaveAttribute('data-tool', 'agreements');
  return drawer;
};

/** An agreement in a list, after its number, read "Agreement 2": the team's, on every screen. */
const numbered = (number: number, text: string) => new RegExp(`Agreement ${number}\\s*${text}`);

const proposalRow = (page: Page, text: string) =>
  page.getByTestId('session-tool-drawer').locator('[data-agreement-proposal]').filter({ hasText: text });

test('the facilitator keeps the team agreements on the Dashboard', async ({ page }, testInfo) => {
  await createTeam(page, `E2E-Agreements-${Date.now()}`);
  await page.getByRole('button', { name: 'Agreements' }).click();
  const tab = page.getByTestId('dashboard-agreements');
  await expect(tab.getByText('No team agreements yet.')).toBeVisible();

  await addOnDashboard(page, 'We start every meeting on time');
  await addOnDashboard(page, 'Cameras on in planning');
  await addOnDashboard(page, 'No deploys on Fridays');
  const inForce = tab.getByRole('region', { name: 'In force' }).getByRole('listitem');
  await expect(inForce).toHaveText([
    numbered(1, 'We start every meeting on time'),
    numbered(2, 'Cameras on in planning'),
    numbered(3, 'No deploys on Fridays')
  ]);

  await tab.getByRole('button', { name: 'Edit the agreement “Cameras on in planning”' }).click();
  await tab.getByLabel('Agreement text').fill('Cameras on when we can');
  await tab.getByRole('button', { name: 'Save' }).click();
  await tab.getByRole('button', { name: 'Archive the agreement “Cameras on when we can”' }).click();
  await expect(tab.getByRole('region', { name: 'Archived' }).getByText('Cameras on when we can')).toBeVisible({ timeout: 10_000 });

  // Stored by the routes: a reload brings them back from the server.
  await page.reload();
  await page.waitForLoadState('networkidle');
  await dismissAnnouncementsIfPresent(page);
  await page.getByRole('button', { name: 'Agreements' }).click();
  // Archived, an agreement has no number: the next one takes its place.
  await expect(inForce).toHaveText([numbered(1, 'We start every meeting on time'), numbered(2, 'No deploys on Fridays')], { timeout: 10_000 });
  const archived = tab.getByRole('region', { name: 'Archived' });
  await expect(archived.getByText('Cameras on when we can')).toBeVisible();
  await expect(archived.getByTestId('agreement-number')).toHaveCount(0);
  await audit(page, testInfo, 'dashboard-agreements');

  await tab.getByRole('button', { name: 'Delete the agreement “Cameras on when we can”' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete this agreement?' });
  await expect(confirm).toBeVisible();
  await audit(page, testInfo, 'agreements-delete-dialog', { scope: confirm });
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(confirm).toHaveCount(0);
  await expect(tab.getByText('No archived agreements.')).toBeVisible({ timeout: 10_000 });
});

test.describe('team agreements in a retrospective', () => {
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

  test('a participant proposes, everyone votes, the facilitator decides, and the steps list them', async () => {
    test.setTimeout(150_000);
    await createTeam(facilitator, `E2E-Agreements-Retro-${Date.now()}`);
    await facilitator.getByRole('button', { name: 'Agreements' }).click();
    await addOnDashboard(facilitator, 'We start on time');

    await facilitator.getByRole('button', { name: 'Retrospectives' }).click();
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

    // Everyone reads the team's agreements; a participant proposes one.
    const participantDrawer = await openAgreements(participant);
    await expect(participantDrawer.getByTestId('session-agreements').getByRole('listitem')).toHaveText([numbered(1, 'We start on time')]);
    await participantDrawer.getByLabel('Propose an agreement').fill('Cameras on');
    await participantDrawer.getByRole('button', { name: 'Propose' }).click();
    await expect(proposalRow(participant, 'Cameras on').getByText('Waiting for the facilitator')).toBeVisible();

    // The facilitator sees it live, and the straw vote.
    const facilitatorDrawer = await openAgreements(facilitator);
    await expect(proposalRow(facilitator, 'Cameras on').getByText(`Proposed by ${PARTICIPANT_NAME}`)).toBeVisible({ timeout: 10_000 });
    await proposalRow(participant, 'Cameras on').getByRole('button', { name: 'Vote for' }).click();
    await expect(proposalRow(participant, 'Cameras on').getByRole('button', { name: '1 vote for' })).toHaveAttribute('aria-pressed', 'true');
    await expect(proposalRow(facilitator, 'Cameras on').getByRole('button', { name: '1 vote for' })).toHaveAttribute('aria-pressed', 'false', { timeout: 10_000 });
    await audit(participant, test.info(), 'session-agreements-participant', { scope: participantDrawer });

    // Accepted: it joins the team's agreements, for everyone.
    await facilitatorDrawer.getByRole('button', { name: 'Accept the proposal “Cameras on”' }).click();
    await expect(proposalRow(participant, 'Cameras on').getByText('Accepted')).toBeVisible({ timeout: 10_000 });
    await expect(participantDrawer.getByTestId('session-agreements').getByText('Cameras on')).toBeVisible();

    // Rejected: it stays, struck through and said in words.
    await participantDrawer.getByLabel('Propose an agreement').fill('No laptops');
    await participantDrawer.getByRole('button', { name: 'Propose' }).click();
    await facilitatorDrawer.getByRole('button', { name: 'Reject the proposal “No laptops”' }).click({ timeout: 10_000 });
    await expect(proposalRow(participant, 'No laptops').getByText('Rejected')).toBeVisible({ timeout: 10_000 });
    await expect(proposalRow(participant, 'No laptops').getByText('No laptops', { exact: true })).toHaveClass(/line-through/);

    // The facilitator adds one directly.
    await facilitatorDrawer.getByLabel('Add an agreement').fill('Rotate the note taker');
    await facilitatorDrawer.getByRole('button', { name: 'Add' }).click();
    await expect(participantDrawer.getByTestId('session-agreements').getByText('Rotate the note taker')).toBeVisible({ timeout: 10_000 });
    await audit(facilitator, test.info(), 'session-agreements-facilitator', { scope: facilitatorDrawer });

    // "Collapse panel" closes the drawer; the rail stays.
    await participantDrawer.getByRole('button', { name: 'Collapse panel' }).click();
    await facilitatorDrawer.getByRole('button', { name: 'Collapse panel' }).click();
    await expect(participantDrawer).toHaveCount(0);
    await expect(participant.getByRole('button', { name: 'Expand panel' })).toBeFocused();

    // The Open Actions step reminds the team of its agreements.
    await facilitator.getByRole('button', { name: 'OPEN ACTIONS', exact: true }).click();
    const reminder = participant.getByTestId('agreements-reminder');
    await expect(reminder).toBeVisible({ timeout: 10_000 });
    await expect(reminder.getByRole('listitem')).toHaveText([
      numbered(1, 'We start on time'),
      numbered(2, 'Cameras on'),
      numbered(3, 'Rotate the note taker')
    ]);
    await audit(participant, test.info(), 'retro-open-actions-agreements', { scope: reminder });

    // The Review step lists the ones this session accepted, with the same numbers.
    await facilitator.getByRole('button', { name: 'REVIEW', exact: true }).click();
    const accepted = participant.getByRole('region', { name: 'Agreements accepted in this session' });
    await expect(accepted.getByRole('listitem')).toHaveText([numbered(2, 'Cameras on'), numbered(3, 'Rotate the note taker')], { timeout: 10_000 });
  });
});

test('a health check reads and adds team agreements, and lists the ones it accepted with its outcomes', async ({ page }) => {
  await createTeam(page, `E2E-Agreements-Check-${Date.now()}`);
  await page.getByRole('button', { name: 'Health Checks' }).click();
  await page.getByText('START HEALTH CHECK').click();
  await page.getByRole('button', { name: 'Start Health Check', exact: true }).click();
  await expect(page.getByText('Rate each health dimension')).toBeVisible({ timeout: 10_000 });

  const drawer = await openAgreements(page);
  await expect(drawer.getByText('Your team has no agreements yet.')).toBeVisible();
  await drawer.getByLabel('Add an agreement').fill('Ask for help early');
  await drawer.getByRole('button', { name: 'Add' }).click();
  await expect(drawer.getByTestId('session-agreements').getByText('Ask for help early')).toBeVisible({ timeout: 10_000 });
  await drawer.getByRole('button', { name: 'Collapse panel' }).click();
  await expect(drawer).toHaveCount(0);

  await page.getByRole('button', { name: 'Next: Discuss' }).click();
  await page.getByRole('button', { name: 'Next: Review' }).click();
  const accepted = page.getByRole('region', { name: 'Agreements accepted in this session' });
  await expect(accepted.getByRole('listitem')).toHaveText([numbered(1, 'Ask for help early')], { timeout: 10_000 });
});
