import { readFile } from 'fs/promises';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { dismissAnnouncementsIfPresent } from '../e2e/helpers/announcements';
import { watchForViolations } from './helpers';

/**
 * A session's summary downloads under the enforcing policy
 * (docs/agents/export-share.md, docs/agents/security-headers.md). The file is
 * a Blob the page builds, saved through a temporary `blob:` URL on a link,
 * with no request to the server and none elsewhere. `default-src 'self'`
 * governs a navigation no more than a download, but a policy that one day
 * names `blob:` for something else could catch it: this proves, in the
 * browser, under the header `server.js` sends, that the files arrive whole
 * and nothing is refused.
 */

const saveFrom = async (page: Page, control: Locator) => {
  const [download] = await Promise.all([page.waitForEvent('download'), control.click()]);
  const path = await download.path();
  if (!path) throw new Error('the download was not saved');
  return { name: download.suggestedFilename(), text: await readFile(path, 'utf8') };
};

test('a session’s summary and the team’s actions download under the policy, and print, with no violations', async ({ page }) => {
  const violations = watchForViolations(page);
  const elsewhere: string[] = [];
  page.on('request', (request) => {
    if (!request.url().startsWith('http://localhost:3100/') && !request.url().startsWith('data:') && !request.url().startsWith('blob:')) {
      elsewhere.push(request.url());
    }
  });

  const teamName = `CSP Export ${Date.now()}`;
  await page.goto('/');
  await page.getByRole('button', { name: '+ New Team' }).click();
  await page.getByPlaceholder('e.g. Design Team').fill(teamName);
  await page.locator('input[type="password"]').fill('csp-export-password');
  await page.getByLabel('Recovery Email').fill('facilitator@example.com');
  await page.getByRole('button', { name: 'Create & Join' }).click();
  await expect(page.getByText(`${teamName} Dashboard`)).toBeVisible({ timeout: 15_000 });
  await dismissAnnouncementsIfPresent(page);

  await page.getByRole('button', { name: 'Health Checks', exact: true }).click();
  await page.getByText('START HEALTH CHECK').click();
  await page.getByRole('button', { name: 'Start Health Check', exact: true }).click();
  await expect(page.getByText('Rate each health dimension')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Next: Discuss' }).click();
  await page.getByRole('button', { name: 'Next: Review' }).click();
  await expect(page.getByText('Review Actions')).toBeVisible({ timeout: 15_000 });

  const panel = page.getByRole('region', { name: 'Share the results' });
  const markdown = await saveFrom(page, panel.getByRole('button', { name: 'Download Markdown' }));
  expect(markdown.name).toMatch(/\.md$/);
  expect(markdown.text).toContain('- Type: Health check');
  const csv = await saveFrom(page, panel.getByRole('button', { name: 'Download CSV' }));
  expect(csv.text.startsWith('\uFEFFHealth check,')).toBe(true);

  // The print view is drawn in the page and printed by the browser: nothing to load.
  await page.evaluate(() => {
    window.print = () => undefined;
  });
  await panel.getByRole('button', { name: 'Print or save as PDF' }).click();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByTestId('print-summary')).toBeVisible();
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(page.getByTestId('print-summary')).toHaveCount(0);

  await page.getByRole('button', { name: 'Next: Close' }).click();
  await page.getByRole('button', { name: 'Return to Dashboard' }).click();
  await page.getByRole('button', { name: 'Actions', exact: true }).click();
  const actions = await saveFrom(page, page.getByRole('button', { name: 'Download actions (CSV)' }));
  expect(actions.text.startsWith('\uFEFFAction,Status,Assignee,')).toBe(true);

  expect(await violations()).toEqual([]);
  expect(elsewhere).toEqual([]);
});
