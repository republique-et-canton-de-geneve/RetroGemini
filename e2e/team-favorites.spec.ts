import { test, expect, Page } from '@playwright/test';
import { dismissAnnouncementsIfPresent } from './helpers/announcements';

/**
 * E2E tests for the shortcuts of the team list, kept in this browser
 * (localStorage): the favourites a person stars, listed first, then the teams
 * this browser opened last (53.0), the latest first and the favourites left
 * out, then "All Teams", every team, those above included.
 */

const TEAM_PREFIX = `Fav-E2E-${Date.now()}`;
const TEAM_PASSWORD = 'testpass123456';
const teamName = (i: number) => `${TEAM_PREFIX}-${i}`;

test.describe('Team Favorites', () => {
  let page: Page;

  const group = (name: string) => page.getByRole('group', { name });

  /** The names of this spec's teams a group lists, in order. */
  const namesIn = async (name: string) =>
    (await group(name).getByRole('button').allInnerTexts())
      .map((text) => text.match(new RegExp(`${TEAM_PREFIX}-\\d`))?.[0])
      .filter((found): found is string => !!found);

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext();
    page = await context.newPage();

    // Create 3 teams so we have something to favorite: each one is opened
    // as it is created, so the browser keeps the three as opened last.
    for (let i = 1; i <= 3; i++) {
      await page.goto('/');
      await page.waitForLoadState('networkidle');
      await page.getByRole('button', { name: '+ New Team' }).click();
      await expect(page.getByRole('heading', { name: 'Create New Team' })).toBeVisible();
      await page.getByPlaceholder('e.g. Design Team').fill(teamName(i));
      await page.locator('input[type="password"]').fill(TEAM_PASSWORD);
      await page.getByLabel('Recovery Email').fill('facilitator@example.com');
      await page.getByRole('button', { name: 'Create & Join' }).click();
      await expect(page.getByText(`${teamName(i)} Dashboard`)).toBeVisible({ timeout: 10_000 });

      await dismissAnnouncementsIfPresent(page);

      // Go back to team list by logging out
      await page.getByRole('button', { name: 'Logout' }).click();
      await expect(page.getByRole('heading', { name: 'Your Teams' })).toBeVisible({ timeout: 10_000 });
    }
  });

  test.afterAll(async () => {
    await page.context().close();
  });

  test('Lists the teams this browser opened, the latest first, above every team', async () => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await expect(group('Recently opened')).toBeVisible({ timeout: 10_000 });

    expect(await namesIn('Recently opened')).toEqual([teamName(3), teamName(2), teamName(1)]);
    // Every team, those above included.
    for (const i of [1, 2, 3]) {
      await expect(group('All Teams').getByRole('button', { name: teamName(i) })).toBeVisible();
    }
    await expect(page.getByText('Favorites')).not.toBeVisible();
  });

  test('Can favorite a team and see it in Favorites section', async () => {
    // Initially no Favorites section
    await expect(page.getByText('Favorites')).not.toBeVisible();

    // The star of team 2, among all teams
    await group('All Teams').getByLabel(`Add ${teamName(2)} to favorites`).click();

    // Favorites section should now appear, with team 2, which leaves the
    // teams opened last
    await expect(group('Favorites')).toBeVisible();
    expect(await namesIn('Favorites')).toEqual([teamName(2)]);
    expect(await namesIn('Recently opened')).toEqual([teamName(3), teamName(1)]);
    await expect(page.getByText('All Teams')).toBeVisible();

    // Each of the starred team's toggles, in the favourites and among all
    // teams, should be checked
    const stars = page.getByLabel(`Remove ${teamName(2)} from favorites`);
    await expect(stars).toHaveCount(2);
    for (const star of await stars.all()) await expect(star).toHaveAttribute('aria-checked', 'true');
  });

  test('Favorites persist after page reload', async () => {
    // The previous test favorited team 2 — reload and verify
    await page.reload();
    await page.waitForLoadState('networkidle');
    await expect(group('Favorites')).toBeVisible({ timeout: 10_000 });

    expect(await namesIn('Favorites')).toEqual([teamName(2)]);
    await expect(group('Favorites').getByLabel(`Remove ${teamName(2)} from favorites`)).toHaveAttribute('aria-checked', 'true');
  });

  test('Can unfavorite a team', async () => {
    await group('Favorites').getByLabel(`Remove ${teamName(2)} from favorites`).click();

    // Favorites section should disappear (no favorites left), and team 2 is
    // back among the teams opened last, at its place
    await expect(page.getByText('Favorites')).not.toBeVisible();
    expect(await namesIn('Recently opened')).toEqual([teamName(3), teamName(2), teamName(1)]);

    // Its stars should be unchecked
    const stars = page.getByLabel(`Add ${teamName(2)} to favorites`);
    await expect(stars).toHaveCount(2);
    for (const star of await stars.all()) await expect(star).toHaveAttribute('aria-checked', 'false');
  });

  test('Clicking star does not navigate to login', async () => {
    // Click star — should stay on list view
    await group('All Teams').getByLabel(`Add ${teamName(1)} to favorites`).click();

    // Should still see the teams list, not the login form
    await expect(page.getByRole('heading', { name: 'Your Teams' })).toBeVisible();
    await expect(page.getByText('Enter the team password to continue.')).not.toBeVisible();

    // Clean up: unfavorite
    await group('All Teams').getByLabel(`Remove ${teamName(1)} from favorites`).click();
    await expect(page.getByText('Favorites')).not.toBeVisible();
  });

  test('Favorite team appears before non-favorite teams', async () => {
    // Favorite team 3
    await group('All Teams').getByLabel(`Add ${teamName(3)} to favorites`).click();
    await expect(group('Favorites')).toBeVisible();

    // Get all team card buttons
    const teamButtons = page.locator('button').filter({ hasText: new RegExp(`${TEAM_PREFIX}-\\d`) });
    const allTexts = await teamButtons.allInnerTexts();

    // The first occurrence of team-3 text should be before team-1 and team-2
    const firstOf = (i: number) => allTexts.findIndex((text) => text.includes(teamName(i)));
    expect(firstOf(3)).toBeLessThan(firstOf(1));
    expect(firstOf(3)).toBeLessThan(firstOf(2));
  });

  test('Opens a team from the teams opened last, which then comes first among them', async () => {
    // Team 3 is a favourite now: the teams opened last are team 2, then team 1
    expect(await namesIn('Recently opened')).toEqual([teamName(2), teamName(1)]);

    await group('Recently opened').getByRole('button', { name: teamName(1) }).click();
    await expect(page.getByRole('heading', { name: `Login to ${teamName(1)}` })).toBeVisible();
    await page.getByLabel('Password').fill(TEAM_PASSWORD);
    await page.getByRole('button', { name: 'Enter Workspace' }).click();
    await expect(page.getByText(`${teamName(1)} Dashboard`)).toBeVisible({ timeout: 10_000 });
    await dismissAnnouncementsIfPresent(page);

    await page.getByRole('button', { name: 'Logout' }).click();
    await expect(group('Recently opened')).toBeVisible({ timeout: 10_000 });
    expect(await namesIn('Recently opened')).toEqual([teamName(1), teamName(2)]);
  });
});
