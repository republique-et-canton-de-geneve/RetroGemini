import { test, expect, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { dismissAnnouncementsIfPresent } from './helpers/announcements';
import { audit } from './helpers/axe';
import { createRetroFromDialog } from './helpers/newRetro';

/**
 * The super-admin console in the axe audit (audit H42): the whole page, once
 * per tab, at zero serious or critical rules.
 *
 * The console was the one screen family no audit walked whole, and it showed:
 * 182 color-contrast nodes on 2026-10-20 — muted grey on its grey page, mid-tone
 * buttons, a per-team action in amber-600. The fix was by surface, not by
 * sweep (AGENTS.md): `text-slate-500` is fine on the console's white cards and
 * stays there; it went one step darker only where it lands on the grey page or
 * a tinted panel. This spec is what keeps that true.
 *
 * Every state is audited with real data behind it: a team with a feedback, and
 * a retrospective kept live in a second browser so the Live tab has a session
 * card to show. The settings cards are opened up (the AI fields, an info
 * message preview, a restore file chosen) and then discarded by a reload. The
 * one state no real data brings, an AI key saved (the e2e server holds none),
 * comes from the card's read answered in the browser: a read, nothing stored.
 *
 * **Nothing here may change the server for the specs that follow.** The page
 * carries whole-store actions — "Upload & Restore" once a file is chosen and
 * confirmed, a row's restore, "Clear" logs — so every console call is checked
 * against an allowlist: the reads the tabs make, and the three backup writes
 * the Backups state means to make. Anything else is aborted and recorded, and
 * the test fails on it. An allowlist fails closed: a new console write route is
 * blocked until someone decides it belongs here.
 *
 * Each of those actions asks first, in a dialog of the page
 * (components/admin/ConsoleConfirmation.tsx), not the browser's `confirm()`:
 * clearing the logs, restoring and deleting a stored backup, deleting a
 * feedback, and saving another Jira address. Each dialog is audited on its
 * own, with the keyboard on Cancel, then cancelled; only the checkpoint's
 * deletion is confirmed, as the Backups state always ended.
 */

const STAMP = Date.now();
const TEAM = `Console-A11y-${STAMP}`;
const PASSWORD = 'console-a11y-password';
const FEEDBACK_TITLE = `Console audit feedback ${STAMP}`;
const CHECKPOINT = `Console audit checkpoint ${STAMP}`;
const SUPER_ADMIN_PASSWORD = 'e2e-super-admin-password';

const ALLOWED_CONSOLE_CALLS = new Set([
  // Reads
  'verify',
  'validate-session',
  'teams',
  'feedbacks',
  'active-sessions',
  'logs',
  'backups/list',
  'ai-settings',
  'jira-settings',
  'admin-email',
  // The Backups state's own writes: a checkpoint, protected, then removed.
  'backups/create',
  'backups/update',
  'backups/delete',
]);

let teamContext: BrowserContext | undefined;
let adminContext: BrowserContext | undefined;

test.afterAll(async () => {
  await teamContext?.close();
  await adminContext?.close();
});

const openConsole = async (page: Page) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Super Admin Access' }).click();
  await page.getByLabel('Super Admin Password').fill(SUPER_ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Access Admin Panel' }).click();
  await expect(page.getByRole('heading', { name: /Super Admin Dashboard/ })).toBeVisible({ timeout: 10_000 });
};

const teamRow = (page: Page, name: string) =>
  page.getByRole('row').filter({ has: page.getByText(name, { exact: true }) });

/** Every console audit runs with the pointer off the page, so no `hover:` colour is measured. */
const auditConsole = async (page: Page, testInfo: TestInfo, screen: string, options?: Parameters<typeof audit>[3]) => {
  await page.mouse.move(0, 0);
  await audit(page, testInfo, screen, options);
};

test('audits every tab of the super-admin console with axe-core', async ({ browser }, testInfo) => {
  // ---- The data the tabs show: a team, a feedback, a live session --------
  teamContext = await browser.newContext();
  const teamPage = await teamContext.newPage();
  await teamPage.goto('/');
  await teamPage.waitForLoadState('networkidle');
  await teamPage.getByRole('button', { name: '+ New Team' }).click();
  await teamPage.getByPlaceholder('e.g. Design Team').fill(TEAM);
  await teamPage.locator('input[type="password"]').fill(PASSWORD);
  await teamPage.getByLabel('Recovery Email').fill('facilitator@example.com');
  await teamPage.getByRole('button', { name: 'Create & Join' }).click();
  await expect(teamPage.getByText(`${TEAM} Dashboard`)).toBeVisible({ timeout: 15_000 });
  await dismissAnnouncementsIfPresent(teamPage);

  await teamPage.getByRole('button', { name: 'Feedback Hub' }).click();
  await teamPage.getByRole('button', { name: /New Feedback/i }).click();
  await teamPage.getByLabel('Title').fill(FEEDBACK_TITLE);
  await teamPage.getByLabel('Description').fill('Filed so the console has a card to show.');
  const created = teamPage.waitForResponse((response) => response.url().endsWith('/api/feedbacks/create'));
  await teamPage.getByRole('button', { name: 'Submit' }).click();
  expect((await created).status()).toBe(200);

  // Left open on the Icebreaker: the session stays live for the Live tab.
  // The console reads its team list once, when it opens, and the Teams tab
  // counts the retrospectives the team record holds: the creation's save must
  // have landed first.
  const retroSaved = teamPage.waitForResponse((response) =>
    response.request().method() === 'POST'
    && /^\/api\/team\/[^/]+\/retrospective\/[^/]+$/.test(new URL(response.url()).pathname));
  await teamPage.locator('.dash-tab', { hasText: 'Actions' }).click();
  await teamPage.getByRole('button', { name: 'New Retrospective' }).click();
  await createRetroFromDialog(teamPage, 'start_stop_continue');
  await expect(teamPage.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 15_000 });
  expect((await retroSaved).ok()).toBe(true);

  // ---- The console, behind the allowlist --------------------------------
  adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  const blocked: string[] = [];
  await admin.route('**/api/super-admin/**', (route) => {
    const call = new URL(route.request().url()).pathname.replace(/^\/api\/super-admin\//, '');
    if (ALLOWED_CONSOLE_CALLS.has(call)) return route.continue();
    blocked.push(call);
    return route.abort();
  });

  // 1. Teams, its retrospective count included in the audit.
  await openConsole(admin);
  await expect(teamRow(admin, TEAM)).toHaveCount(1, { timeout: 10_000 });
  await expect(teamRow(admin, TEAM).getByRole('cell', { name: '1 retrospective', exact: true })).toBeVisible();
  await auditConsole(admin, testInfo, 'admin-console-teams');

  // 2. A team's inline editor (opening it writes nothing).
  await teamRow(admin, TEAM).getByRole('button', { name: 'Rename' }).click();
  await expect(admin.getByPlaceholder('Team name')).toBeVisible();
  await auditConsole(admin, testInfo, 'admin-console-team-edit');
  await admin.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(admin.getByPlaceholder('Team name')).toHaveCount(0);

  // 3. The settings cards opened up, nothing saved: turning AI *on* only shows
  //    its fields (only turning it off posts), the message preview is local,
  //    and a chosen restore file only enables "Upload & Restore", whose click
  //    opens the confirmation, audited and then cancelled: only its confirm
  //    button uploads (and `restore` is not on the allowlist anyway). The
  //    reload throws all of it away.
  //    The AI card's switch says whether it is on (aria-checked) under a name
  //    no state changes.
  const aiSwitch = admin.getByRole('switch', { name: 'AI Assistant', exact: true });
  if ((await aiSwitch.getAttribute('aria-checked')) !== 'true') await aiSwitch.click();
  await expect(aiSwitch).toHaveAttribute('aria-checked', 'true');
  await expect(admin.getByLabel(/API URL/)).toBeVisible();
  await admin.getByPlaceholder(/Scheduled maintenance/).fill('Maintenance on Sunday, 2-4 AM.');
  await expect(admin.locator('p', { hasText: 'Maintenance on Sunday, 2-4 AM.' })).toBeVisible();
  await admin.getByLabel('Backup file to restore').setInputFiles({
    name: 'not-restored.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{}'),
  });
  await expect(admin.getByRole('button', { name: 'Upload & Restore' })).toBeEnabled();
  await auditConsole(admin, testInfo, 'admin-console-settings-open');
  await admin.getByRole('button', { name: 'Upload & Restore' }).click();
  const restoreDialog = admin.getByRole('dialog', { name: 'Replace all data with this file?' });
  await expect(restoreDialog).toBeVisible();
  await expect(restoreDialog).toContainText('not-restored.json');
  // Cancel is the first control: the keyboard lands on the way out.
  await expect(restoreDialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await auditConsole(admin, testInfo, 'admin-console-restore-confirm', { scope: restoreDialog });
  await admin.keyboard.press('Escape');
  await expect(restoreDialog).toHaveCount(0);
  await admin.reload();
  await expect(admin.getByRole('heading', { name: /Super Admin Dashboard/ })).toBeVisible({ timeout: 10_000 });
  await expect(admin.getByRole('button', { name: 'Upload & Restore' })).toBeDisabled();

  // 3b. The AI card with a key saved, which the e2e server never holds: its
  //     read is answered here (`apiKeySet`, as a pod of this release answers),
  //     and the card audited on its own in the three states only a saved key
  //     brings: the address moved to another server, which Save refuses before
  //     sending anything (the warning and the key's error, beside the key); the
  //     key marked for removal; and both fields refused at once, each
  //     `aria-invalid` with its error. Every refusal is the card's own, so no
  //     save is sent (nor allowed: the save route is not on the allowlist), and
  //     the reload throws it all away.
  const AI_READ = '**/api/super-admin/ai-settings';
  await admin.route(AI_READ, (route) => route.fulfill({
    json: { ai: { enabled: true, apiUrl: 'http://127.0.0.1:11434/v1', allowSelfSignedCerts: false, apiKeySet: true } },
  }));
  await admin.reload();
  const aiCard = admin.getByRole('region', { name: 'AI Assistant', exact: true });
  const keyGroup = aiCard.getByRole('group', { name: 'API Key', exact: true });
  await expect(keyGroup).toContainText('A key is saved. It is never shown again.', { timeout: 10_000 });
  await aiCard.getByLabel(/API URL/).fill('http://127.0.0.1:8080/v1');
  await expect(keyGroup).toContainText('The address now points to another server');
  await aiCard.getByRole('button', { name: 'Save Settings' }).click();
  await expect(keyGroup.getByRole('alert')).toHaveText(
    'The saved key belongs to another server. Enter the key for this address, or remove the saved key.',
  );
  await expect(keyGroup.getByRole('button', { name: 'Replace the key' })).toBeFocused();
  await auditConsole(admin, testInfo, 'admin-console-ai-key-moved', { scope: aiCard });

  await keyGroup.getByRole('button', { name: 'Remove the key' }).click();
  await expect(keyGroup).toContainText('The saved key is removed when you save the settings.');
  await expect(keyGroup.getByRole('button', { name: 'Keep the saved key' })).toBeFocused();
  await auditConsole(admin, testInfo, 'admin-console-ai-key-remove', { scope: aiCard });

  await keyGroup.getByRole('button', { name: 'Keep the saved key' }).click();
  await aiCard.getByRole('button', { name: 'Replace the key' }).click();
  const keyField = aiCard.getByLabel('API Key', { exact: true });
  await expect(keyField).toBeFocused();
  await aiCard.getByLabel(/API URL/).fill('not an address');
  await aiCard.getByRole('button', { name: 'Save Settings' }).click();
  await expect(aiCard.getByLabel(/API URL/)).toBeFocused();
  await expect(aiCard.getByLabel(/API URL/)).toHaveAttribute('aria-invalid', 'true');
  await expect(keyField).toHaveAttribute('aria-invalid', 'true');
  await expect(aiCard.getByRole('alert')).toHaveText([
    /^Enter the base URL of the API, starting with http:\/\/ or https:\/\//,
    'Enter the new key, or keep the saved one.',
  ]);
  await auditConsole(admin, testInfo, 'admin-console-ai-field-errors', { scope: aiCard });

  await admin.unroute(AI_READ);

  // 3c. The info message and notification cards when their stored values
  //     could not be read: both reads answered here with a server error. Each
  //     card says so in its status region, with "Try again", and nothing it
  //     would save is available: Save is aria-disabled and described by that
  //     line, the switch disabled. "Try again" then reads them for real.
  const INFO_READ = '**/api/info-message';
  const NOTIFICATIONS_READ = '**/api/super-admin/admin-email';
  await admin.route(INFO_READ, (route) => route.fulfill({ status: 500, json: { error: 'failed' } }));
  await admin.route(NOTIFICATIONS_READ, (route) => route.fulfill({ status: 500, json: { error: 'failed' } }));
  await admin.reload();
  const infoCard = admin.getByRole('region', { name: 'Info Message', exact: true });
  const notificationsCard = admin.getByRole('region', { name: 'Feedback Notifications', exact: true });
  await expect(infoCard.getByRole('status')).toHaveText(
    'The info message could not be read. Nothing was changed; try again.',
    { timeout: 10_000 },
  );
  await expect(notificationsCard.getByRole('status')).toHaveText(
    'The notification settings could not be read. Nothing was changed; try again.',
  );
  await expect(infoCard.getByRole('button', { name: 'Save Message' })).toHaveAttribute('aria-disabled', 'true');
  await expect(notificationsCard.getByRole('button', { name: 'Save Email' })).toHaveAttribute('aria-disabled', 'true');
  await expect(notificationsCard.getByRole('switch', { name: 'New Team Notification' })).toBeDisabled();
  await auditConsole(admin, testInfo, 'admin-console-settings-read-failed');
  await admin.unroute(INFO_READ);
  await admin.unroute(NOTIFICATIONS_READ);
  await infoCard.getByRole('button', { name: 'Try again' }).click();
  await notificationsCard.getByRole('button', { name: 'Try again' }).click();
  await expect(infoCard.getByRole('button', { name: 'Save Message' })).not.toHaveAttribute('aria-disabled', { timeout: 10_000 });
  await expect(notificationsCard.getByRole('button', { name: 'Save Email' })).not.toHaveAttribute('aria-disabled');
  await expect(infoCard.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await expect(notificationsCard.getByRole('button', { name: 'Try again' })).toHaveCount(0);

  // 3d. Saving another Jira address asks first: every team's token stops
  //     working. The read is answered here with a saved address (the e2e
  //     server holds none), another one typed, Save pressed, and the dialog
  //     audited on its own, then cancelled with Escape, which gives the
  //     keyboard back to Save. The save route is not on the allowlist anyway.
  const JIRA_READ = '**/api/super-admin/jira-settings';
  await admin.route(JIRA_READ, (route) => route.fulfill({
    json: { enabled: true, baseUrl: 'https://jira.example.org', allowSelfSignedCerts: false },
  }));
  await admin.reload();
  const jiraCard = admin.getByRole('region', { name: 'Jira', exact: true });
  await expect(jiraCard.getByLabel('Jira base URL')).toHaveValue('https://jira.example.org', { timeout: 10_000 });
  await jiraCard.getByLabel('Jira base URL').fill('https://jira.other.example.org');
  const jiraSave = jiraCard.getByRole('button', { name: 'Save the Jira settings' });
  await jiraSave.click();
  const addressDialog = admin.getByRole('dialog', { name: 'Change the Jira address?' });
  await expect(addressDialog).toContainText('Every team will have to enter its Jira token again.');
  await expect(addressDialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await auditConsole(admin, testInfo, 'admin-console-jira-address-confirm', { scope: addressDialog });
  await admin.keyboard.press('Escape');
  await expect(addressDialog).toHaveCount(0);
  await expect(jiraSave).toBeFocused();
  await admin.unroute(JIRA_READ);
  await admin.reload();
  await expect(admin.getByRole('heading', { name: /Super Admin Dashboard/ })).toBeVisible({ timeout: 10_000 });

  // 4. Feedback, and the comment dialog over it.
  await admin.getByRole('button', { name: /Feedback \(\d+\)/ }).click();
  const feedbackHeading = admin.getByRole('heading', { name: FEEDBACK_TITLE, exact: true });
  await expect(feedbackHeading).toBeVisible({ timeout: 10_000 });
  await auditConsole(admin, testInfo, 'admin-console-feedbacks');
  await feedbackHeading.locator('xpath=..').getByRole('button', { name: 'Add Comment' }).click();
  const commentDialog = admin.getByRole('dialog', { name: 'Add Comment' });
  await expect(commentDialog).toBeVisible();
  await auditConsole(admin, testInfo, 'admin-console-comment-dialog', { scope: commentDialog });
  await admin.keyboard.press('Escape');
  await expect(commentDialog).toHaveCount(0);
  // Its Delete asks first, naming the team and the feedback; cancelled.
  await feedbackHeading.locator('xpath=..').getByRole('button', { name: 'Delete', exact: true }).click();
  const deleteFeedbackDialog = admin.getByRole('dialog', { name: `Delete this feedback from "${TEAM}"?` });
  await expect(deleteFeedbackDialog).toContainText(`"${FEEDBACK_TITLE}" is deleted for good, with its comments and images.`);
  await expect(deleteFeedbackDialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await auditConsole(admin, testInfo, 'admin-console-feedback-delete-confirm', { scope: deleteFeedbackDialog });
  await deleteFeedbackDialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(deleteFeedbackDialog).toHaveCount(0);
  await expect(feedbackHeading).toBeVisible();

  // 5. Live, with the team's retrospective running in the other browser.
  await admin.getByRole('button', { name: /Live Sessions/ }).click();
  await expect(admin.getByText(`Team: ${TEAM}`)).toBeVisible({ timeout: 15_000 });
  await auditConsole(admin, testInfo, 'admin-console-live');

  // 6. Logs. "Clear" is never confirmed: it is an audited action
  //    (`logs.clear`), it empties the ring the later specs read, and it is not
  //    on the allowlist anyway. Its confirmation is audited, then cancelled.
  //    What the table shows depends on what was logged; every branch of the
  //    level and source badges was fixed by reading the source as well.
  await admin.getByRole('button', { name: /Server Logs/ }).click();
  await expect(admin.getByRole('table')).toBeVisible({ timeout: 10_000 });
  await auditConsole(admin, testInfo, 'admin-console-logs');
  await admin.getByRole('button', { name: /Clear Logs/ }).click();
  const clearDialog = admin.getByRole('dialog', { name: 'Clear the server logs?' });
  await expect(clearDialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await auditConsole(admin, testInfo, 'admin-console-clear-logs-confirm', { scope: clearDialog });
  await admin.keyboard.press('Escape');
  await expect(clearDialog).toHaveCount(0);
  await expect(admin.getByRole('table')).toBeVisible();

  // 7. Backups, with a protected and an unprotected row — then cleaned up.
  await admin.getByRole('button', { name: 'Backups' }).click();
  await admin.getByPlaceholder('Optional label (e.g. Before v10 upgrade)').fill(CHECKPOINT);
  await admin.getByRole('button', { name: 'Create Checkpoint' }).click();
  const checkpointRow = admin.getByRole('row').filter({ hasText: CHECKPOINT });
  await expect(checkpointRow).toBeVisible({ timeout: 15_000 });
  await checkpointRow.getByTitle('Click to protect from auto-cleanup').click();
  await expect(checkpointRow.getByTitle('Protected from auto-cleanup')).toBeVisible({ timeout: 10_000 });
  await expect(admin.getByTitle('Click to protect from auto-cleanup').first()).toBeVisible();
  await auditConsole(admin, testInfo, 'admin-console-backups');
  await checkpointRow.getByTitle('Protected from auto-cleanup').click();
  await expect(checkpointRow.getByTitle('Click to protect from auto-cleanup')).toBeVisible({ timeout: 10_000 });
  // A row's restore asks first, naming the backup and the snapshot taken
  // before it; cancelled (`backups/restore` is not on the allowlist anyway).
  await checkpointRow.getByRole('button', { name: 'Restore backup' }).click();
  const restoreBackupDialog = admin.getByRole('dialog', { name: `Restore the backup "${CHECKPOINT}"?` });
  await expect(restoreBackupDialog).toContainText('A protected snapshot of the current data is taken first');
  await expect(restoreBackupDialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await auditConsole(admin, testInfo, 'admin-console-backup-restore-confirm', { scope: restoreBackupDialog });
  await restoreBackupDialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(restoreBackupDialog).toHaveCount(0);
  // Its deletion asks too, and is confirmed: the checkpoint goes.
  await checkpointRow.getByRole('button', { name: 'Delete backup' }).click();
  const deleteBackupDialog = admin.getByRole('dialog', { name: `Delete the backup "${CHECKPOINT}"?` });
  await expect(deleteBackupDialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await auditConsole(admin, testInfo, 'admin-console-backup-delete-confirm', { scope: deleteBackupDialog });
  await deleteBackupDialog.getByRole('button', { name: 'Delete this backup' }).click();
  await expect(checkpointRow).toHaveCount(0, { timeout: 10_000 });

  expect(blocked, 'console calls outside the allowlist were attempted (and aborted)').toEqual([]);
});
