import { test, expect } from '@playwright/test';
import { dismissAnnouncementsIfPresent } from './helpers/announcements';
import { createRetroFromDialog } from './helpers/newRetro';

/**
 * Open Actions phase E2E flow (nominal case):
 * 1. Create team
 * 2. Seed three open team actions from the dashboard Actions tab
 * 3. Start a retro and advance to the OPEN_ACTIONS phase
 * 4. Verify the three open actions are listed
 * 5. Mark the first action as done
 * 6. Verify the action is struck through AND the other actions stay visible
 *    (regression: they used to disappear after the sync round-trip)
 */

const TEAM_NAME = `E2E-OpenActions-${Date.now()}`;
const TEAM_PASSWORD = 'testpass123456';

const ACTION_TEXTS = [
  'Prepare the sprint demo checklist',
  'Document the release process',
  'Set up the team knowledge base'
];

// Helper: wait for WebSocket sync round-trips (write, CAS heal, re-send) to settle
const waitForSync = (ms = 2000) => new Promise(r => setTimeout(r, ms));

test.describe('Open Actions phase', () => {
  test('marking the first action done keeps the other actions visible', async ({ page }) => {
    // ================================================================
    // STEP 1: Create Team
    // ================================================================
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    await page.getByRole('button', { name: '+ New Team' }).click();
    await expect(page.getByRole('heading', { name: 'Create New Team' })).toBeVisible();

    await page.getByPlaceholder('e.g. Design Team').fill(TEAM_NAME);
    await page.locator('input[type="password"]').fill(TEAM_PASSWORD);
    await page.getByLabel('Recovery Email').fill('facilitator@example.com');
    await page.getByRole('button', { name: 'Create & Join' }).click();

    await expect(page.getByText(`${TEAM_NAME} Dashboard`)).toBeVisible({ timeout: 10_000 });
    await dismissAnnouncementsIfPresent(page);

    // ================================================================
    // STEP 2: Seed three open team actions (dashboard Actions tab)
    // ================================================================
    const newActionInput = page.getByPlaceholder('What needs to be done?');
    await expect(newActionInput).toBeVisible({ timeout: 5_000 });

    for (const text of ACTION_TEXTS) {
      await newActionInput.fill(text);
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      // Dashboard renders each action's text as an input value
      await expect(page.locator(`input[value="${text}"]`)).toBeVisible({ timeout: 5_000 });
    }

    // ================================================================
    // STEP 3: Start a retro and advance to OPEN_ACTIONS
    // ================================================================
    await page.getByRole('button', { name: 'New Retrospective' }).click();
    await expect(page.getByRole('heading', { name: 'Start New Retrospective' })).toBeVisible();
    await createRetroFromDialog(page, 'start_stop_continue');

    await expect(page.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Start Session' }).click();

    await expect(page.getByText('Happiness Check')).toBeVisible({ timeout: 5_000 });
    await page.getByRole('button', { name: 'Next Phase' }).click();

    await expect(page.getByText('Review Open Actions')).toBeVisible({ timeout: 5_000 });

    // ================================================================
    // STEP 4: All three seeded actions are listed
    // ================================================================
    const actionRows = page.getByTestId('open-action-row');
    await expect(actionRows).toHaveCount(3, { timeout: 5_000 });
    for (const text of ACTION_TEXTS) {
      await expect(page.getByText(text)).toBeVisible({ timeout: 5_000 });
    }

    // Let the phase-entry snapshot sync settle (this is where a lost write
    // race used to leave the session without its open-actions snapshot).
    await waitForSync();

    // ================================================================
    // STEP 5: Mark the first listed action as done
    // ================================================================
    const firstRow = actionRows.first();
    const firstRowText = await firstRow.locator('span.font-medium').textContent();
    expect(firstRowText).not.toBeNull();

    await firstRow.getByTestId('toggle-open-action-done').click();

    // The toggled action is struck through and shows the done icon
    await expect(firstRow.locator('span.line-through')).toBeVisible({ timeout: 5_000 });
    await expect(firstRow.getByText('check_circle')).toBeVisible({ timeout: 5_000 });

    // ================================================================
    // STEP 6: The other actions must stay visible — immediately...
    // ================================================================
    await expect(actionRows).toHaveCount(3);
    for (const text of ACTION_TEXTS) {
      await expect(page.getByText(text)).toBeVisible();
    }

    // ...and after the sync round-trips settle (regression: the healed
    // server state used to shrink the snapshot to only the toggled action,
    // making the other actions disappear).
    await waitForSync(2500);
    await expect(actionRows).toHaveCount(3);
    for (const text of ACTION_TEXTS) {
      await expect(page.getByText(text)).toBeVisible();
    }
    // The done state also survived the round-trip
    await expect(firstRow.locator('span.line-through')).toHaveText(firstRowText as string);

    // ================================================================
    // STEP 7: The facilitator can still advance to the next phase
    // ================================================================
    await page.getByRole('button', { name: 'Next Phase' }).click();
    await expect(page.getByRole('heading', { name: 'Brainstorm' })).toBeVisible({ timeout: 5_000 });
  });

  /**
   * The impact rating round (block b of the Open Actions phase).
   *
   * What only an e2e can prove here: `closedAt` really is stamped by the
   * dashboard close, really reaches the team record through the server, and
   * really drives the selection that seeds `closedActionsSnapshot` over the
   * socket. Every rule of the selection itself is unit-tested; this is the
   * wiring between them.
   */
  test('a previously closed action comes up for rating in the next retro', async ({ page }) => {
    const teamName = `E2E-Impact-${Date.now()}`;
    const CLOSED_ACTION = 'Automate the release notes';

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    await page.getByRole('button', { name: '+ New Team' }).click();
    await page.getByPlaceholder('e.g. Design Team').fill(teamName);
    await page.locator('input[type="password"]').fill(TEAM_PASSWORD);
    await page.getByLabel('Recovery Email').fill('facilitator@example.com');
    await page.getByRole('button', { name: 'Create & Join' }).click();
    await expect(page.getByText(`${teamName} Dashboard`)).toBeVisible({ timeout: 10_000 });
    await dismissAnnouncementsIfPresent(page);

    // Seed an action and close it from the dashboard: that is the path that
    // stamps `closedAt`, and an action with no stamp is never proposed.
    const newActionInput = page.getByPlaceholder('What needs to be done?');
    await newActionInput.fill(CLOSED_ACTION);
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    const actionRow = page.locator(`input[value="${CLOSED_ACTION}"]`);
    await expect(actionRow).toBeVisible({ timeout: 5_000 });
    await page.getByRole('button', { name: 'Mark action as done' }).first().click();
    await waitForSync();

    // A retro started afterwards asks the team about it.
    await page.getByRole('button', { name: 'New Retrospective' }).click();
    await createRetroFromDialog(page, 'start_stop_continue');
    await expect(page.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Start Session' }).click();
    await expect(page.getByText('Happiness Check')).toBeVisible({ timeout: 5_000 });
    await page.getByRole('button', { name: 'Next Phase' }).click();
    await expect(page.getByText('Review Open Actions')).toBeVisible({ timeout: 5_000 });
    await waitForSync();

    const ratingBlock = page.getByTestId('closed-actions-rating');
    await expect(ratingBlock).toBeVisible({ timeout: 10_000 });
    await expect(ratingBlock.getByText(CLOSED_ACTION)).toBeVisible();
    // The one-time note pointing at the off switch.
    await expect(page.getByTestId('impact-rating-notice')).toBeVisible();

    // The facilitator has no vote buttons — the human behind that seat votes
    // under their participant identity.
    await expect(ratingBlock.getByRole('button', { name: '3 of 3 — Clear impact' })).toHaveCount(0);

    // Before reveal: how many answered, never what they said.
    await expect(ratingBlock.getByTestId('impact-vote-count')).toBeVisible();
    await expect(ratingBlock.getByTestId('impact-result')).toHaveCount(0);

    await ratingBlock.getByTestId('toggle-impact-reveal').click();
    await expect(ratingBlock.getByTestId('impact-result')).toBeVisible({ timeout: 5_000 });

    // "Rate later" is a toggle, not a one-way door. It used to delete the row,
    // and the only control that could bring one back lives on the *open*
    // actions list above — which no longer holds a closed action — so a
    // mis-click cost the round that action with no undo in the session. The
    // deferral goes through the team record and comes back over the socket,
    // which is the part no unit test reaches.
    const deferToggle = ratingBlock.getByTestId('defer-impact-rating');
    await deferToggle.click();
    await expect(ratingBlock.getByTestId('impact-deferred-note')).toBeVisible({ timeout: 5_000 });
    await expect(ratingBlock.getByText(CLOSED_ACTION)).toBeVisible();
    await deferToggle.click();
    await expect(ratingBlock.getByTestId('impact-deferred-note')).toHaveCount(0);
    await expect(ratingBlock.getByTestId('impact-result')).toBeVisible({ timeout: 5_000 });

    // Nothing is ever blocked on a rating.
    await page.getByRole('button', { name: 'Next Phase' }).click();
    await expect(page.getByRole('heading', { name: 'Brainstorm' })).toBeVisible({ timeout: 5_000 });
  });
});
