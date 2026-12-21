import { readFile } from 'fs/promises';
import { test, expect, type Download, type Locator, type Page } from '@playwright/test';
import { dismissAnnouncementsIfPresent } from './helpers/announcements';
import { audit } from './helpers/axe';
import { createRetroFromDialog } from './helpers/newRetro';

/**
 * Download, print and e-mail the results of a meeting
 * (docs/agents/export-share.md): the Review and Close steps of a
 * retrospective and of a health check, the dashboard's closed sessions and its
 * Actions tab. The files are made in the page from the session it holds; the
 * mail is built by the server from the stored session, and this suite's
 * server has no SMTP, so its answers are stood in for once the real route has
 * said that it cannot mail.
 */

const TEAM_PASSWORD = 'export-share-e2e-password';
const CARD_TEXT = 'Deploys got faster';
const ACTION_TEXT = 'Automate the release notes';
const FACILITATOR_ADDRESS = 'facilitator@example.com';

const createTeam = async (page: Page, teamName: string) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: '+ New Team' }).click();
  await page.getByPlaceholder('e.g. Design Team').fill(teamName);
  await page.locator('input[type="password"]').fill(TEAM_PASSWORD);
  await page.getByLabel('Recovery Email').fill(FACILITATOR_ADDRESS);
  await page.getByRole('button', { name: 'Create & Join' }).click();
  await expect(page.getByText(`${teamName} Dashboard`)).toBeVisible({ timeout: 10_000 });
  await dismissAnnouncementsIfPresent(page);
};

// A Dashboard tab is named by its label alone: the icon beside it is aria-hidden.
const dashboardTab = (page: Page, label: string) => page.getByRole('button', { name: label, exact: true });

/** What a download saved: its name and its bytes. */
const saved = async (download: Download) => {
  const path = await download.path();
  if (!path) throw new Error('the download was not saved');
  return { name: download.suggestedFilename(), bytes: await readFile(path) };
};

const downloadFrom = async (page: Page, control: Locator) => {
  const [download] = await Promise.all([page.waitForEvent('download'), control.click()]);
  return saved(download);
};

const exportPanel = (page: Page) => page.getByRole('region', { name: 'Share the results' });

test('a retrospective’s summary is downloaded, printed and mailed, from the session and from the dashboard', async ({ page }, testInfo) => {
  const teamName = `Export-${Date.now()}`;
  await createTeam(page, teamName);

  // The facilitator's own address, so the e-mail has someone to go to.
  await dashboardTab(page, 'Members').click();
  await page.getByRole('button', { name: 'Edit member' }).click();
  await page.getByLabel('Email', { exact: true }).fill(FACILITATOR_ADDRESS);
  await page.getByRole('button', { name: 'Save member' }).click();
  await expect(page.getByRole('button', { name: 'Edit member' })).toBeVisible();
  await expect(page.getByText(FACILITATOR_ADDRESS, { exact: true }).first()).toBeVisible();

  await dashboardTab(page, 'Actions').click();
  await page.getByRole('button', { name: 'New Retrospective' }).click();
  await createRetroFromDialog(page, 'start_stop_continue');
  await expect(page.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'BRAINSTORM', exact: true }).click();
  const idea = page.getByRole('textbox', { name: 'Add an idea...' }).first();
  await expect(idea).toBeVisible({ timeout: 15_000 });
  await idea.fill(CARD_TEXT);
  await idea.press('Enter');
  await expect(page.getByText(CARD_TEXT)).toBeVisible();

  await page.getByRole('button', { name: 'DISCUSS', exact: true }).click();
  await expect(page.getByText('Discuss & Propose Actions')).toBeVisible({ timeout: 15_000 });
  await page.getByPlaceholder('Propose an action...').first().fill(ACTION_TEXT);
  await page.getByRole('button', { name: 'Directly Accept Action' }).first().click();
  await expect(page.getByText(`Accepted: ${ACTION_TEXT}`)).toBeVisible({ timeout: 10_000 });

  // Review: the real route answers that this server cannot mail, so the
  // e-mail is not offered; the downloads and the print are, to everyone.
  const status = page.waitForResponse((response) => response.url().includes('/session-summary/status'));
  await page.getByRole('button', { name: 'REVIEW', exact: true }).click();
  await expect(page.getByText('Review Actions')).toBeVisible({ timeout: 15_000 });
  const statusAnswer = await status;
  expect(statusAnswer.status()).toBe(200);
  expect(await statusAnswer.json()).toEqual({ email: false });

  const reviewPanel = exportPanel(page);
  await expect(reviewPanel).toBeVisible();
  await expect(reviewPanel.getByRole('button')).toHaveText(['Download Markdown', 'Download CSV', 'Print or save as PDF'].map((label) => new RegExp(`${label}$`)));

  const markdown = await downloadFrom(page, reviewPanel.getByRole('button', { name: 'Download Markdown' }));
  expect(markdown.name).toMatch(/_\d{1,2}-\d{1,2}-\d{4}\.md$/);
  const markdownText = markdown.bytes.toString('utf8');
  expect(markdownText).toMatch(/^# /);
  expect(markdownText).toContain(CARD_TEXT);
  expect(markdownText).toContain(ACTION_TEXT);
  expect(markdownText).toContain('- Participants: 1 (Facilitator)');

  const csv = await downloadFrom(page, reviewPanel.getByRole('button', { name: 'Download CSV' }));
  expect(csv.name).toMatch(/\.csv$/);
  expect([...csv.bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  expect(csv.bytes.toString('utf8')).toContain(`${ACTION_TEXT},Unassigned,Open`);

  // Print: the browser's dialog opens on the summary alone.
  await page.evaluate(() => {
    const counted = window as unknown as { __prints: number };
    counted.__prints = 0;
    window.print = () => {
      counted.__prints += 1;
    };
  });
  await reviewPanel.getByRole('button', { name: 'Print or save as PDF' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __prints: number }).__prints)).toBe(1);
  const printView = page.getByTestId('print-summary');
  await expect(printView).toBeHidden();
  await page.emulateMedia({ media: 'print' });
  await expect(printView).toBeVisible();
  await expect(printView.getByRole('heading', { level: 2, name: 'Actions' })).toBeVisible();
  await expect(printView).toContainText(ACTION_TEXT);
  await expect(page.locator('#root')).toBeHidden();
  const printed = await printView.evaluate((element) => {
    const style = getComputedStyle(element);
    return { color: style.color, background: style.backgroundColor };
  });
  expect(printed.background).toBe('rgb(255, 255, 255)');
  expect(printed.color).not.toBe('rgb(255, 255, 255)');
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(printView).toHaveCount(0);
  await expect(page.locator('#root')).toBeVisible();

  await audit(page, testInfo, 'export-panel-review', { scope: reviewPanel });

  // From here, a server that can mail: the status says so, and the send
  // answers as the real route does. What the page sends is read: ids only.
  const sends: Record<string, unknown>[] = [];
  await page.route('**/session-summary/status', (route) => route.fulfill({ json: { email: true } }));
  await page.route('**/session-summary/email', async (route) => {
    sends.push(route.request().postDataJSON());
    await route.fulfill({ json: { sent: 1, failed: 0, skipped: 0 } });
  });

  await page.getByRole('button', { name: 'Next: Close Retro' }).click();
  await expect(page.getByText('Session Closed')).toBeVisible({ timeout: 15_000 });
  const closePanel = exportPanel(page);
  const mailButton = closePanel.getByRole('button', { name: 'Send by e-mail' });
  await expect(mailButton).toBeVisible({ timeout: 10_000 });
  await audit(page, testInfo, 'export-panel-close', { scope: closePanel });

  await mailButton.click();
  const mailDialog = page.getByRole('dialog', { name: 'Send the summary by e-mail' });
  await expect(mailDialog).toBeVisible();
  const recipient = mailDialog.getByRole('checkbox', { name: `Facilitator (${FACILITATOR_ADDRESS})` });
  await expect(recipient).toBeChecked();
  await expect(mailDialog.getByRole('textbox')).toHaveCount(0);
  await audit(page, testInfo, 'export-email-dialog', { scope: mailDialog });

  await mailDialog.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(mailDialog.getByRole('status')).toHaveText('The summary was sent to 1 member.');
  expect(sends).toHaveLength(1);
  expect(sends[0]).toMatchObject({ sessionType: 'retrospective', language: 'en' });
  expect(sends[0].recipientIds).toEqual([expect.stringMatching(/^admin-/)]);
  // The browser names the session and the people; the server writes the mail.
  for (const field of ['subject', 'text', 'html', 'to', 'email', 'addresses']) expect(sends[0]).not.toHaveProperty(field);
  await mailDialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(mailDialog).toHaveCount(0);
  await expect(mailButton).toBeFocused();

  // The dashboard: the closed retrospective's row, for the facilitator.
  await page.getByRole('button', { name: 'Return to Dashboard' }).click();
  await expect(page.getByText(`${teamName} Dashboard`)).toBeVisible({ timeout: 10_000 });
  await dashboardTab(page, 'Retrospectives').click();
  await page.getByRole('button', { name: /^Download or share / }).click();
  const dashboardDialog = page.getByRole('dialog', { name: 'Download or share' });
  await expect(dashboardDialog.getByRole('button', { name: 'Send by e-mail' })).toBeVisible();
  await audit(page, testInfo, 'export-dashboard-dialog', { scope: dashboardDialog });

  const fromDashboard = await downloadFrom(page, dashboardDialog.getByRole('button', { name: 'Download CSV' }));
  expect(fromDashboard.bytes.toString('utf8')).toContain(CARD_TEXT);

  // The e-mail in the same dialog, its title taking the focus, and back.
  await dashboardDialog.getByRole('button', { name: 'Send by e-mail' }).click();
  await expect(page.getByRole('dialog', { name: 'Send the summary by e-mail' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Send the summary by e-mail' })).toBeFocused();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(dashboardDialog.getByRole('button', { name: 'Send by e-mail' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dashboardDialog).toHaveCount(0);

  // The Actions tab: every action of the team as a CSV file.
  await dashboardTab(page, 'Actions').click();
  const actions = await downloadFrom(page, page.getByRole('button', { name: 'Download actions (CSV)' }));
  expect(actions.name).toMatch(/^Export-\d+-Actions_\d{4}-\d{2}-\d{2}\.csv$/);
  const rows = actions.bytes.toString('utf8').replace(/^\uFEFF/, '').split('\r\n');
  expect(rows[0]).toBe('Action,Status,Assignee,Created,Closed,Origin,Jira issue');
  expect(rows.some((row) => row.startsWith(`${ACTION_TEXT},Open,Unassigned,`))).toBe(true);
});

test('a health check’s summary is offered on its Review and Close steps and on the dashboard', async ({ page }) => {
  const teamName = `Export-HC-${Date.now()}`;
  await createTeam(page, teamName);

  await dashboardTab(page, 'Health Checks').click();
  await page.getByText('START HEALTH CHECK').click();
  await page.getByRole('button', { name: 'Start Health Check', exact: true }).click();
  await expect(page.getByText('Rate each health dimension')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Next: Discuss' }).click();
  await page.getByRole('button', { name: 'Next: Review' }).click();
  await expect(page.getByText('Review Actions')).toBeVisible({ timeout: 15_000 });

  const markdown = await downloadFrom(page, exportPanel(page).getByRole('button', { name: 'Download Markdown' }));
  const text = markdown.bytes.toString('utf8');
  expect(text).toContain('- Type: Health check');
  expect(text).toContain('## Dimensions');

  await page.getByRole('button', { name: 'Next: Close' }).click();
  await expect(page.getByText('Health Check Complete')).toBeVisible({ timeout: 15_000 });
  await expect(exportPanel(page).getByRole('button', { name: 'Print or save as PDF' })).toBeVisible();

  await page.getByRole('button', { name: 'Return to Dashboard' }).click();
  await dashboardTab(page, 'Health Checks').click();
  await page.getByRole('button', { name: /^Download or share / }).click();
  const dialog = page.getByRole('dialog', { name: 'Download or share' });
  const csv = await downloadFrom(page, dialog.getByRole('button', { name: 'Download CSV' }));
  expect(csv.bytes.toString('utf8')).toContain('Health check,');
});
