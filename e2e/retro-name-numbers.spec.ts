import { test, expect, Page } from '@playwright/test';
import { dismissAnnouncementsIfPresent } from './helpers/announcements';
import { createRetroFromDialog } from './helpers/newRetro';

/**
 * The next retro's name, from the last one (46.0). A team that names its
 * sprints "AFC R&S 3/7 2703-Sprint 189" chooses in "Start New Retrospective"
 * which numbers go up, and the next dialog opens on that choice, after a
 * reload too: it is stored with the retro on the server, not in a browser.
 */

const TEAM_PASSWORD = 'testpass123456';

const openNewRetro = async (page: Page) => {
  await page.getByRole('button', { name: 'New Retrospective' }).click();
  return page.getByLabel('Session Name');
};

const startAndLeave = async (page: Page, teamName: string) => {
  await createRetroFromDialog(page, 'start_stop_continue');
  await expect(page.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Leave the retrospective' }).click();
  await expect(page.getByText(`${teamName} Dashboard`)).toBeVisible({ timeout: 10_000 });
};

test('the numbers chosen to go up carry over to the next retrospective', async ({ page }) => {
  const teamName = `E2E-Names-${Date.now()}`;
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: '+ New Team' }).click();
  await page.getByPlaceholder('e.g. Design Team').fill(teamName);
  await page.locator('input[type="password"]').fill(TEAM_PASSWORD);
  await page.getByLabel('Recovery Email').fill('facilitator@example.com');
  await page.getByRole('button', { name: 'Create & Join' }).click();
  await expect(page.getByText(`${teamName} Dashboard`)).toBeVisible({ timeout: 10_000 });
  await dismissAnnouncementsIfPresent(page);

  // The first retro is named by hand.
  await (await openNewRetro(page)).fill('AFC R&S 3/7 2703-Sprint 189');
  await startAndLeave(page, teamName);

  // The next one proposes the last number up, as before, and shows each number.
  const name = await openNewRetro(page);
  await expect(name).toHaveValue('AFC R&S 3/7 2703-Sprint 190');
  const numbers = page.getByRole('group', { name: 'Numbers to increment' });
  await expect(numbers.getByRole('button', { name: '189 (number 4 of 4)' })).toHaveAttribute('aria-pressed', 'true');
  await numbers.getByRole('button', { name: '3 (number 1 of 4)' }).click();
  await expect(name).toHaveValue('AFC R&S 4/7 2703-Sprint 190');
  await startAndLeave(page, teamName);

  // Read back from the server: the release (2703) and its length (7) stay.
  await page.reload();
  await expect(page.getByText(`${teamName} Dashboard`)).toBeVisible({ timeout: 15_000 });
  await expect(await openNewRetro(page)).toHaveValue('AFC R&S 5/7 2703-Sprint 191');
  await expect(page.getByRole('group', { name: 'Numbers to increment' }).getByRole('button', { name: '4 (number 1 of 4)' }))
    .toHaveAttribute('aria-pressed', 'true');
});
