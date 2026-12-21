import { test, expect, Page, BrowserContext } from '@playwright/test';
import { dismissAnnouncementsIfPresent } from './helpers/announcements';
import { audit } from './helpers/axe';
import { createRetroFromDialog } from './helpers/newRetro';

/**
 * Team agreements (docs/agents/agreements.md): the facilitator keeps them on
 * the Dashboard; in a retrospective and a health check everyone reads them,
 * proposes one and gives a straw vote, and the facilitator accepts or rejects
 * it, everyone seeing it live; the Open Actions step reminds the team of them,
 * and the Review steps list the ones the session accepted.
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

// The session tools dialog (docs/agents/session-tools.md) opens on its team
// agreements tab while no poll awaits the viewer.
const openAgreements = async (page: Page) => {
  await page.getByRole('button', { name: /^Session tools/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Session tools' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('tab', { name: 'Agreements' })).toHaveAttribute('aria-selected', 'true');
  return dialog;
};

const proposalRow = (page: Page, text: string) =>
  page.getByRole('dialog', { name: 'Session tools' }).locator('[data-agreement-proposal]').filter({ hasText: text });

test('the facilitator keeps the team agreements on the Dashboard', async ({ page }, testInfo) => {
  await createTeam(page, `E2E-Agreements-${Date.now()}`);
  await page.getByRole('button', { name: 'Agreements' }).click();
  const tab = page.getByTestId('dashboard-agreements');
  await expect(tab.getByText('No team agreements yet.')).toBeVisible();

  await addOnDashboard(page, 'We start every meeting on time');
  await addOnDashboard(page, 'Cameras on in planning');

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
  await expect(tab.getByRole('region', { name: 'In force' }).getByText('We start every meeting on time')).toBeVisible({ timeout: 10_000 });
  await expect(tab.getByRole('region', { name: 'Archived' }).getByText('Cameras on when we can')).toBeVisible();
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
    const participantDialog = await openAgreements(participant);
    await expect(participantDialog.getByText('We start on time')).toBeVisible();
    await participantDialog.getByLabel('Propose an agreement').fill('Cameras on');
    await participantDialog.getByRole('button', { name: 'Propose' }).click();
    await expect(proposalRow(participant, 'Cameras on').getByText('Waiting for the facilitator')).toBeVisible();

    // The facilitator sees it live, and the straw vote.
    const facilitatorDialog = await openAgreements(facilitator);
    await expect(proposalRow(facilitator, 'Cameras on').getByText(`Proposed by ${PARTICIPANT_NAME}`)).toBeVisible({ timeout: 10_000 });
    await proposalRow(participant, 'Cameras on').getByRole('button', { name: 'Vote for' }).click();
    await expect(proposalRow(participant, 'Cameras on').getByRole('button', { name: '1 vote for' })).toHaveAttribute('aria-pressed', 'true');
    await expect(proposalRow(facilitator, 'Cameras on').getByRole('button', { name: '1 vote for' })).toHaveAttribute('aria-pressed', 'false', { timeout: 10_000 });
    await audit(participant, test.info(), 'session-agreements-dialog', { scope: participantDialog });

    // Accepted: it joins the team's agreements, for everyone.
    await facilitatorDialog.getByRole('button', { name: 'Accept the proposal “Cameras on”' }).click();
    await expect(proposalRow(participant, 'Cameras on').getByText('Accepted')).toBeVisible({ timeout: 10_000 });
    await expect(participantDialog.getByTestId('session-agreements').getByText('Cameras on')).toBeVisible();

    // Rejected: it stays, struck through and said in words.
    await participantDialog.getByLabel('Propose an agreement').fill('No laptops');
    await participantDialog.getByRole('button', { name: 'Propose' }).click();
    await facilitatorDialog.getByRole('button', { name: 'Reject the proposal “No laptops”' }).click({ timeout: 10_000 });
    await expect(proposalRow(participant, 'No laptops').getByText('Rejected')).toBeVisible({ timeout: 10_000 });
    await expect(proposalRow(participant, 'No laptops').getByText('No laptops', { exact: true })).toHaveClass(/line-through/);

    // The facilitator adds one directly.
    await facilitatorDialog.getByLabel('Add an agreement').fill('Rotate the note taker');
    await facilitatorDialog.getByRole('button', { name: 'Add' }).click();
    await expect(participantDialog.getByTestId('session-agreements').getByText('Rotate the note taker')).toBeVisible({ timeout: 10_000 });
    await audit(facilitator, test.info(), 'session-agreements-facilitator', { scope: facilitatorDialog });

    await participantDialog.getByRole('button', { name: 'Close' }).click();
    await facilitatorDialog.getByRole('button', { name: 'Close' }).click();
    await expect(participantDialog).toHaveCount(0);

    // The Open Actions step reminds the team of its agreements.
    await facilitator.getByRole('button', { name: 'OPEN ACTIONS', exact: true }).click();
    const reminder = participant.getByTestId('agreements-reminder');
    await expect(reminder).toBeVisible({ timeout: 10_000 });
    await expect(reminder.getByRole('listitem')).toHaveText(['We start on time', 'Cameras on', 'Rotate the note taker']);
    await audit(participant, test.info(), 'retro-open-actions-agreements', { scope: reminder });

    // The Review step lists the ones this session accepted.
    await facilitator.getByRole('button', { name: 'REVIEW', exact: true }).click();
    const accepted = participant.getByRole('region', { name: 'Agreements accepted in this session' });
    await expect(accepted.getByRole('listitem')).toHaveText(['Cameras on', 'Rotate the note taker'], { timeout: 10_000 });
  });
});

test('a health check reads and adds team agreements, and lists the ones it accepted with its outcomes', async ({ page }) => {
  await createTeam(page, `E2E-Agreements-Check-${Date.now()}`);
  await page.getByRole('button', { name: 'Health Checks' }).click();
  await page.getByText('START HEALTH CHECK').click();
  await page.getByRole('button', { name: 'Start Health Check', exact: true }).click();
  await expect(page.getByText('Rate each health dimension')).toBeVisible({ timeout: 10_000 });

  const dialog = await openAgreements(page);
  await expect(dialog.getByText('Your team has no agreements yet.')).toBeVisible();
  await dialog.getByLabel('Add an agreement').fill('Ask for help early');
  await dialog.getByRole('button', { name: 'Add' }).click();
  await expect(dialog.getByTestId('session-agreements').getByText('Ask for help early')).toBeVisible({ timeout: 10_000 });
  await dialog.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'Next: Discuss' }).click();
  await page.getByRole('button', { name: 'Next: Review' }).click();
  const accepted = page.getByRole('region', { name: 'Agreements accepted in this session' });
  await expect(accepted.getByRole('listitem')).toHaveText(['Ask for help early'], { timeout: 10_000 });
});
