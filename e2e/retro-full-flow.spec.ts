import { test, expect, Page, BrowserContext, Locator } from '@playwright/test';
import { dismissAnnouncementsIfPresent } from './helpers/announcements';
import { audit } from './helpers/axe';
import { createRetroFromDialog } from './helpers/newRetro';

/**
 * Full retrospective E2E flow:
 * 1. Create team
 * 2. Create "Start, Stop, Continue" retro
 * 3. Invite participant (second browser context)
 * 4. Icebreaker: verify sync when facilitator changes question
 * 5. Welcome: vote happiness, reveal, verify both counted
 * 6. Brainstorm: add tickets, Reveal Cards toggle, Color by Topic, emoji reactions
 * 7. Group: drag to group, verify sync both sides
 * 8. Vote: test voting + 1-vote-per-item, reactions stay visible
 * 9. Discuss: propose action, vote on proposal, accept
 * 10. Review: verify action present, assign to participant, add retro summary
 * 11. Close: both vote ROTI, reveal results, propose follow-up action, accept and assign
 */

const TEAM_NAME = `E2E-Team-${Date.now()}`;
const TEAM_PASSWORD = 'testpass123456';
const PARTICIPANT_NAME = 'Alice Participant';

// Helper: wait for WebSocket sync to propagate (session-update event)
const waitForSync = (ms = 2000) => new Promise(r => setTimeout(r, ms));

// A row of the participants panel must neither move nor change height while
// people work (43.0): the hover-revealed "Mark as left" under the facilitator's
// pointer would otherwise belong to someone else. Measured here: the session's
// first card, a participant's own first card, someone starting to write, and a
// person finishing the vote. What still moves rows, on purpose: entering
// Brainstorm draws the contribution line (the facilitator's own phase change),
// the facilitator's own "Mark as left" sends a row to the bottom, and presence:
// on an open board rows come and go with it, and in a guided retro someone
// joining is listed above the departed rows, while a participant marked as
// having left who reconnects goes back to their place.
type Box = { y: number; height: number };
const expectSameBox = (after: Box | null, before: Box | null) => {
  if (!after || !before) throw new Error('the participant row is not on screen');
  expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(1);
};
// What a row of the facilitator's panel says in place of the role in the Vote phase.
const votesLeftOn = (row: Locator, count: number) =>
  row.getByText(`${count} ${count === 1 ? 'vote' : 'votes'} left`, { exact: true });

test.describe('Full Retrospective Flow', () => {
  let facilitatorContext: BrowserContext;
  let participantContext: BrowserContext;
  let facilitator: Page;
  let participant: Page;

  test.beforeAll(async ({ browser }) => {
    facilitatorContext = await browser.newContext({
      recordVideo: process.env.PW_DISABLE_VIDEO === '1' ? undefined : {
        dir: 'test-results/videos/facilitator',
      },
    });
    participantContext = await browser.newContext({
      recordVideo: process.env.PW_DISABLE_VIDEO === '1' ? undefined : {
        dir: 'test-results/videos/participant',
      },
    });
    facilitator = await facilitatorContext.newPage();
    participant = await participantContext.newPage();
  });

  test.afterAll(async () => {
    await facilitatorContext?.close();
    await participantContext?.close();
  });

  test('Complete retro session with facilitator and participant', async () => {
    // ================================================================
    // STEP 1: Create Team
    // ================================================================
    await facilitator.goto('./');
    await facilitator.waitForLoadState('networkidle');

    // Click "+ New Team"
    await facilitator.getByRole('button', { name: '+ New Team' }).click();
    await expect(facilitator.getByRole('heading', { name: 'Create New Team' })).toBeVisible();

    // Fill team creation form
    await facilitator.getByPlaceholder('e.g. Design Team').fill(TEAM_NAME);
    // Password placeholder uses Unicode bullet dots
    await facilitator.locator('input[type="password"]').fill(TEAM_PASSWORD);

    // Submit
    await facilitator.getByLabel('Recovery Email').fill('facilitator@example.com');
    await facilitator.getByRole('button', { name: 'Create & Join' }).click();

    // Should land on dashboard
    await expect(facilitator.getByText(`${TEAM_NAME} Dashboard`)).toBeVisible({ timeout: 10_000 });

    await dismissAnnouncementsIfPresent(facilitator);

    // ================================================================
    // STEP 2: Create "Start, Stop, Continue" Retro
    // ================================================================
    await facilitator.getByRole('button', { name: 'New Retrospective' }).click();
    await expect(facilitator.getByRole('heading', { name: 'Start New Retrospective' })).toBeVisible();

    // Click the "Start, Stop, Continue" template
    await createRetroFromDialog(facilitator, 'start_stop_continue');

    // Should be in session at ICEBREAKER phase
    await expect(facilitator.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 10_000 });

    const retroTipsPanel = facilitator.getByTestId('retro-tips-panel');
    await expect(retroTipsPanel).toHaveCount(0);
    await facilitator.getByRole('button', { name: 'Show retro tips' }).click();
    await expect(retroTipsPanel).toBeVisible({ timeout: 5_000 });
    await expect(retroTipsPanel).toContainText('Icebreaker');
    await expect(retroTipsPanel).toContainText('Purpose');
    // The suggested timebox the panel announced since 16.0: the icebreaker's five minutes.
    await expect(retroTipsPanel.getByTestId('retro-tips-current-stage')).toContainText(/Suggested timebox\s*5 min/);
    await expect(retroTipsPanel).not.toContainText('Timer resets to');
    await retroTipsPanel.getByRole('button', { name: 'Hide retro tips' }).click();
    await expect(retroTipsPanel).toHaveCount(0);

    // ================================================================
    // STEP 3: Get invite link and open participant browser
    // ================================================================
    // Open invite modal
    await facilitator.locator('button[title="Invite / Join"]').click();
    await expect(facilitator.getByText('Invite teammates')).toBeVisible();

    // Switch to CODE & LINK tab
    await facilitator.getByRole('button', { name: 'CODE & LINK' }).click();

    // The invite link is generated asynchronously (the client fetches an
    // invite credential from the server), so wait until it is rendered.
    const linkElement = facilitator.locator('code').first();
    await expect(linkElement).toContainText('?join=', { timeout: 10_000 });
    const inviteUrl = await linkElement.textContent() ?? '';

    // Close the modal
    await facilitator.getByRole('button', { name: 'Done' }).click();

    // Navigate participant to the invite URL
    await participant.goto(inviteUrl);
    await participant.waitForLoadState('networkidle');

    const participantJoinHeading = participant.getByText(`Join ${TEAM_NAME}`);
    const participantIcebreakerHeading = participant.getByRole('heading', { name: 'Icebreaker' });

    const participantEntryMode = await Promise.race([
      participantJoinHeading.waitFor({ state: 'visible', timeout: 15_000 }).then(() => 'JOIN' as const),
      participantIcebreakerHeading.waitFor({ state: 'visible', timeout: 15_000 }).then(() => 'AUTO_JOIN' as const)
    ]);

    if (participantEntryMode === 'JOIN') {
      // Participant enters their name (if member list shown, click "I'm not in the list" first)
      const notInListButton = participant.getByRole('button', { name: "I'm not in the list" });
      if (await notInListButton.isVisible({ timeout: 2_000 }).catch(() => false)) {
        await notInListButton.click();
      }
      await participant.getByPlaceholder('e.g. John Doe').fill(PARTICIPANT_NAME);
      await participant.getByRole('button', { name: 'Join Retrospective' }).click();
    }

    // Participant should be in the session at ICEBREAKER phase
    await expect(participantIcebreakerHeading).toBeVisible({ timeout: 15_000 });

    // ================================================================
    // STEP 4: Icebreaker - Verify sync when facilitator changes question
    // ================================================================
    const facilitatorIcebreakerInput = facilitator.getByTestId('icebreaker-question-input');
    const participantIcebreakerDisplay = participant.getByTestId('icebreaker-question-display');

    // Facilitator clicks "Random" to get a new icebreaker question
    await facilitator.getByRole('button', { name: 'Random' }).click();

    // Get the question shown on facilitator side and ensure participant receives the same value
    const facilitatorQuestion = await facilitatorIcebreakerInput.inputValue();
    expect(facilitatorQuestion.length).toBeGreaterThan(0);
    await expect(participantIcebreakerDisplay).toHaveText(facilitatorQuestion, { timeout: 10_000 });

    // Facilitator types a custom question and verify real-time sync to participant
    const customQuestion = `bonjour from facilitator ${Date.now()}`;
    await facilitatorIcebreakerInput.fill(customQuestion);
    await expect(facilitatorIcebreakerInput).toHaveValue(customQuestion);
    await expect(participantIcebreakerDisplay).toHaveText(customQuestion, { timeout: 10_000 });

    // Facilitator edits the question again and ensure participant reflects the latest value
    const updatedCustomQuestion = `${customQuestion} (updated)`;
    await facilitatorIcebreakerInput.fill(updatedCustomQuestion);
    await expect(participantIcebreakerDisplay).toHaveText(updatedCustomQuestion, { timeout: 10_000 });
    await expect(participantIcebreakerDisplay).not.toHaveText(customQuestion, { timeout: 10_000 });

    // Facilitator starts the session (advances to WELCOME)
    await facilitator.getByRole('button', { name: 'Start Session' }).click();

    // ================================================================
    // STEP 5: Welcome Phase - Vote happiness, reveal, verify both counted
    // ================================================================
    await expect(facilitator.getByText('Happiness Check')).toBeVisible({ timeout: 5_000 });
    await expect(participant.getByText('Happiness Check')).toBeVisible({ timeout: 5_000 });

    // Facilitator votes happiness (score 4 - partly sunny emoji)
    // The 5 emoji buttons have class text-6xl and are ordered scores 1-5
    const facilitatorEmojiButtons = facilitator.locator('button.text-6xl');
    await facilitatorEmojiButtons.nth(3).click(); // Score 4

    // Participant votes happiness (score 5 - sun emoji)
    const participantEmojiButtons = participant.locator('button.text-6xl');
    await participantEmojiButtons.nth(4).click(); // Score 5

    await waitForSync();

    // Verify vote count shows 2/2 voted
    await expect(facilitator.getByText('2 / 2 voted')).toBeVisible({ timeout: 5_000 });

    // Facilitator reveals results
    await facilitator.getByRole('button', { name: 'Reveal Results' }).click();
    await waitForSync();

    // Both should see the results with "2 / 2 participants voted"
    await expect(facilitator.getByText('2 / 2 participants voted')).toBeVisible({ timeout: 5_000 });
    await expect(participant.getByText('2 / 2 participants voted')).toBeVisible({ timeout: 5_000 });

    // Move to next phase (OPEN_ACTIONS)
    await facilitator.getByRole('button', { name: 'Next Phase' }).click();

    // ================================================================
    // STEP 5b: Open Actions Phase - Skip (no previous actions)
    // ================================================================
    await expect(facilitator.getByText('Review Open Actions')).toBeVisible({ timeout: 5_000 });
    await expect(facilitator.locator('span.font-mono.font-bold.text-lg')).toHaveText('3:00');
    await facilitator.getByRole('button', { name: 'Next Phase' }).click();

    // ================================================================
    // STEP 6: Brainstorm Phase
    // ================================================================
    await expect(facilitator.getByRole('heading', { name: 'Brainstorm' })).toBeVisible({ timeout: 5_000 });
    await expect(participant.getByRole('heading', { name: 'Brainstorm' })).toBeVisible({ timeout: 5_000 });
    await expect(facilitator.locator('span.font-mono.font-bold.text-lg')).toHaveText('7:00');

    // Every row draws its contribution line from the start of Brainstorm, so the
    // session's first card moves no row: it used to add the line to every row at
    // once (review of 43.0).
    const participantRowOnFacilitator = facilitator.getByTestId('participant-row').filter({ hasText: PARTICIPANT_NAME });
    const facilitatorOwnRow = facilitator.getByTestId('participant-row').filter({ hasText: '(you)' });
    await expect(participantRowOnFacilitator.getByText('no tickets')).toBeVisible({ timeout: 5_000 });
    await expect(facilitatorOwnRow.getByText('no tickets')).toBeVisible();
    const rowBeforeSessionFirstCard = await participantRowOnFacilitator.boundingBox();

    // Add tickets as facilitator in "Start" column (first textarea)
    const facilitatorTextareas = facilitator.locator('textarea[placeholder="Add an idea..."]');
    await facilitatorTextareas.nth(0).click();
    await facilitatorTextareas.nth(0).fill('Keep doing daily standups');
    await facilitator.keyboard.press('Enter');
    await waitForSync(800);
    await expect(facilitatorOwnRow.getByText('no tickets')).toHaveCount(0, { timeout: 5_000 });
    expectSameBox(await participantRowOnFacilitator.boundingBox(), rowBeforeSessionFirstCard);

    // Add ticket in "Stop" column (second textarea)
    await facilitatorTextareas.nth(1).click();
    await facilitatorTextareas.nth(1).fill('Stop long meetings');
    await facilitator.keyboard.press('Enter');
    await waitForSync(800);

    // Add ticket as participant in "Start" column (first textarea)
    const participantTextareas = participant.locator('textarea[placeholder="Add an idea..."]');
    // The participant's first card turns their "no tickets" line into a dot: the row
    // keeps its height (the "no tickets" line was 7px taller than the dots).
    await expect(participantRowOnFacilitator.getByText('no tickets')).toBeVisible({ timeout: 5_000 });
    const rowBeforeFirstCard = await participantRowOnFacilitator.boundingBox();
    await participantTextareas.nth(0).click();
    await participantTextareas.nth(0).fill('Start code reviews');
    await participant.keyboard.press('Enter');
    await waitForSync(800);
    await expect(participantRowOnFacilitator.getByText('no tickets')).toHaveCount(0, { timeout: 5_000 });
    expectSameBox(await participantRowOnFacilitator.boundingBox(), rowBeforeFirstCard);

    // Add ticket in "Continue" column (third textarea)
    await participantTextareas.nth(2).click();
    await participantTextareas.nth(2).fill('Continue pair programming');
    await participant.keyboard.press('Enter');
    await waitForSync();

    // The field says how to add a card, written beside it where a column has the room
    await expect(facilitatorTextareas.nth(0)).toHaveAccessibleDescription('Press Enter to add');

    // Test the "Add idea" button as an alternative to pressing Enter
    await facilitatorTextareas.nth(0).click();
    await facilitatorTextareas.nth(0).fill('Try mob programming');
    const addButtons = facilitator.getByRole('button', { name: 'Add idea' });
    await addButtons.nth(0).click();
    await waitForSync(800);
    // Verify the ticket was created via the button
    await expect(facilitator.getByText('Try mob programming')).toBeVisible({ timeout: 5_000 });

    // ---- Feature: per-participant contribution counts in the panel ----
    // Five tickets have been added so far (3 by the facilitator, 2 by the
    // participant); the participants panel footer surfaces the running total.
    await expect(facilitator.getByText('5 tickets added so far')).toBeVisible({ timeout: 5_000 });
    // The online dot is a badge on the avatar, clear of the contribution dots:
    // it ends above their line and inside the avatar's box. It used to fall
    // level with them, out in the gap, and read as their first dot (48.0).
    const ownDot = await facilitatorOwnRow.locator('[data-presence-dot]').boundingBox();
    const ownAvatar = await facilitatorOwnRow.locator('[data-row-avatar]').boundingBox();
    const ownContributions = await facilitatorOwnRow.getByTitle('3 tickets added').boundingBox();
    if (!ownDot || !ownAvatar || !ownContributions) throw new Error('the online dot, the avatar or the contribution line is not on screen');
    expect(ownDot.y + ownDot.height).toBeLessThanOrEqual(ownContributions.y);
    expect(ownDot.x + ownDot.width).toBeLessThanOrEqual(ownAvatar.x + ownAvatar.width + 0.5);
    expect(ownDot.y + ownDot.height).toBeLessThanOrEqual(ownAvatar.y + ownAvatar.height + 0.5);

    // ---- Feature: live "is typing" indicator in the panel ----
    // The participant writes without submitting: the facilitator sees the cue on
    // their row and, above the list, a line naming who is writing (43.0). The line is
    // there, saying nobody is, before anyone types, and neither it nor the cue moves a row.
    const typingNow = facilitator.getByTestId('typing-now');
    await expect(typingNow).toHaveText('Nobody is writing', { timeout: 5_000 });
    const rowAtRest = await participantRowOnFacilitator.boundingBox();
    await participantTextareas.nth(0).click();
    await participantTextareas.nth(0).pressSequentially('Thinking out loud', { delay: 40 });
    await expect(facilitator.getByText('writing a ticket')).toBeVisible({ timeout: 5_000 });
    await expect(typingNow).toHaveText(`Writing now (1): ${PARTICIPANT_NAME}`);
    expectSameBox(await participantRowOnFacilitator.boundingBox(), rowAtRest);
    // The cue must persist as long as an unsubmitted draft remains (keepalive regression).
    await participant.waitForTimeout(4_500);
    await expect(facilitator.getByText('writing a ticket')).toBeVisible();
    await expect(typingNow).toHaveText(`Writing now (1): ${PARTICIPANT_NAME}`);
    // Collapsed, the panel's rail counts who is writing.
    await facilitator.getByRole('button', { name: 'Collapse panel' }).click();
    await expect(facilitator.getByRole('img', { name: 'Writing now (1)', exact: true })).toBeVisible();
    await facilitator.getByRole('button', { name: 'Expand panel' }).click();
    await expect(typingNow).toHaveText(`Writing now (1): ${PARTICIPANT_NAME}`);
    // Clearing the draft and blurring removes the cue; the line says nobody is writing.
    await participantTextareas.nth(0).fill('');
    await participantTextareas.nth(0).blur();
    await expect(facilitator.getByText('writing a ticket')).toBeHidden({ timeout: 7_000 });
    await expect(typingNow).toHaveText('Nobody is writing', { timeout: 7_000 });

    // REVEAL CARDS toggle test
    const revealLabel = facilitator.locator('label').filter({ hasText: 'Reveal cards' });
    const revealCheckbox = revealLabel.locator('input[type="checkbox"]');
    await revealCheckbox.check();
    await waitForSync();

    // Verify participant can see facilitator's tickets (not blurred)
    await expect(participant.getByText('Keep doing daily standups')).toBeVisible({ timeout: 5_000 });
    await expect(participant.getByText('Stop long meetings')).toBeVisible({ timeout: 5_000 });

    // Uncheck to hide cards again
    await revealCheckbox.uncheck();
    await waitForSync();

    // When unrevealed, tickets from other users have the ticket-blur class
    const blurredTickets = participant.locator('.ticket-blur');
    const blurCount = await blurredTickets.count();
    expect(blurCount).toBeGreaterThan(0);

    // COLOR BY test: change to Author then back to Topic
    const colorBySelect = facilitator.locator('select').first();
    await colorBySelect.selectOption('author');
    await waitForSync(500);
    await colorBySelect.selectOption('topic');
    await waitForSync(500);

    // Re-reveal cards for subsequent phases
    await revealCheckbox.check();
    await waitForSync();

    // ================================================================
    // STEP 6b: Brainstorm - Ticket Comments (add, edit, delete)
    // ================================================================

    // Facilitator opens comments on "Keep doing daily standups"
    // The ticket card is the element carrying data-ticket-id, a direct container
    const standupCard = facilitator.locator('[data-ticket-id]').filter({ hasText: 'Keep doing daily standups' }).first();
    await standupCard.getByTestId('ticket-comment-btn').click();

    // Comments modal should be visible
    await expect(facilitator.getByTestId('ticket-comments-modal')).toBeVisible({ timeout: 5_000 });
    await expect(facilitator.getByText('No comments yet')).toBeVisible();

    // Add a comment
    const commentInput = facilitator.getByTestId('add-comment-input');
    await commentInput.fill('Great idea, let us keep this!');
    await facilitator.getByTestId('submit-comment-btn').click();
    await waitForSync(800);

    // Comment should appear
    await expect(facilitator.getByText('Great idea, let us keep this!')).toBeVisible({ timeout: 5_000 });
    await expect(facilitator.getByText('No comments yet')).not.toBeVisible();

    // Edit the comment
    await facilitator.getByTestId('edit-comment-btn').first().click();
    const editInput = facilitator.getByTestId('edit-comment-input');
    await expect(editInput).toBeVisible({ timeout: 5_000 });
    await editInput.fill('Great idea, definitely keep this!');
    await facilitator.keyboard.press('Enter');
    await waitForSync(800);

    // Edited text should appear
    await expect(facilitator.getByText('Great idea, definitely keep this!')).toBeVisible({ timeout: 5_000 });

    // Add a second comment to test delete
    await commentInput.fill('Second comment to delete');
    await facilitator.getByTestId('submit-comment-btn').click();
    await waitForSync(800);
    await expect(facilitator.getByText('Second comment to delete')).toBeVisible({ timeout: 5_000 });

    // Delete the second comment
    const deleteButtons = facilitator.getByTestId('delete-comment-btn');
    await deleteButtons.last().click();
    await waitForSync(800);
    await expect(facilitator.getByText('Second comment to delete')).not.toBeVisible();

    // Close modal
    await facilitator.keyboard.press('Escape');
    await expect(facilitator.getByTestId('ticket-comments-modal')).not.toBeVisible();

    // Comment count badge should show 1
    await expect(standupCard.getByTestId('comment-count')).toHaveText('1', { timeout: 5_000 });

    // Verify participant can see the comment count synced
    await waitForSync();
    const participantStandupCard = participant.locator('[data-ticket-id]').filter({ hasText: 'Keep doing daily standups' }).first();
    await expect(participantStandupCard.getByTestId('comment-count')).toHaveText('1', { timeout: 5_000 });

    // Participant opens the comment modal and sees the comment
    await participantStandupCard.getByTestId('ticket-comment-btn').click();
    await expect(participant.getByTestId('ticket-comments-modal')).toBeVisible({ timeout: 5_000 });
    await expect(participant.getByText('Great idea, definitely keep this!')).toBeVisible({ timeout: 5_000 });

    // Participant should NOT see edit/delete buttons on the facilitator's comment
    const participantCommentRows = participant.getByTestId('ticket-comment');
    const facilitatorCommentRow = participantCommentRows.first(); // facilitator's comment
    await facilitatorCommentRow.hover();
    await expect(facilitatorCommentRow.getByTestId('edit-comment-btn')).toHaveCount(0);
    await expect(facilitatorCommentRow.getByTestId('delete-comment-btn')).toHaveCount(0);

    // Participant adds their own comment
    const participantCommentInput = participant.getByTestId('add-comment-input');
    await participantCommentInput.fill('Agreed!');
    await participant.getByTestId('submit-comment-btn').click();
    await waitForSync(800);
    await expect(participant.getByText('Agreed!')).toBeVisible({ timeout: 5_000 });

    // Participant CAN see edit/delete on their own comment
    const participantOwnComment = participantCommentRows.last();
    await participantOwnComment.hover();
    await expect(participantOwnComment.getByTestId('edit-comment-btn')).toHaveCount(1);
    await expect(participantOwnComment.getByTestId('delete-comment-btn')).toHaveCount(1);

    // Close participant modal
    await participant.keyboard.press('Escape');
    await expect(participant.getByTestId('ticket-comments-modal')).not.toBeVisible();

    // Facilitator opens the modal and CAN edit/delete the participant's comment
    await standupCard.getByTestId('ticket-comment-btn').click();
    await expect(facilitator.getByTestId('ticket-comments-modal')).toBeVisible({ timeout: 5_000 });
    const facilitatorCommentRows = facilitator.getByTestId('ticket-comment');
    // The participant's comment is the last one
    const participantCommentInFacView = facilitatorCommentRows.last();
    await participantCommentInFacView.hover();
    await expect(participantCommentInFacView.getByTestId('edit-comment-btn')).toHaveCount(1);
    await expect(participantCommentInFacView.getByTestId('delete-comment-btn')).toHaveCount(1);

    // Facilitator edits the participant's comment
    await participantCommentInFacView.getByTestId('edit-comment-btn').click();
    const facEditInput = facilitator.getByTestId('edit-comment-input');
    await expect(facEditInput).toBeVisible({ timeout: 5_000 });
    await facEditInput.fill('Agreed! (edited by facilitator)');
    await facilitator.keyboard.press('Enter');
    await waitForSync(800);
    await expect(facilitator.getByText('Agreed! (edited by facilitator)')).toBeVisible({ timeout: 5_000 });

    // Close facilitator modal
    await facilitator.keyboard.press('Escape');

    // Verify badge now shows 2 on both sides
    await waitForSync();
    await expect(standupCard.getByTestId('comment-count')).toHaveText('2', { timeout: 5_000 });
    await expect(participantStandupCard.getByTestId('comment-count')).toHaveText('2', { timeout: 5_000 });

    // ================================================================
    // STEP 6c: Brainstorm - Emoji reaction (must stay visible in later phases)
    // ================================================================
    await standupCard.getByTestId('add-reaction-btn').click();
    await standupCard.getByTestId('emoji-option').filter({ hasText: '👍' }).click();
    await waitForSync(800);
    await expect(standupCard.getByTestId('ticket-reaction').filter({ hasText: '👍' })).toBeVisible({ timeout: 5_000 });
    // Participant sees the synced reaction too
    await expect(participantStandupCard.getByTestId('ticket-reaction').filter({ hasText: '👍' })).toBeVisible({ timeout: 5_000 });

    // Move to Group phase
    await facilitator.getByRole('button', { name: 'Next Phase' }).click();

    // ================================================================
    // STEP 7: Group Phase - Group tickets and verify sync
    // ================================================================
    await expect(facilitator.getByRole('heading', { name: 'Group Ideas' })).toBeVisible({ timeout: 5_000 });
    await expect(participant.getByRole('heading', { name: 'Group Ideas' })).toBeVisible({ timeout: 5_000 });

    // All tickets should be visible to both in GROUP phase
    await expect(facilitator.getByText('Keep doing daily standups')).toBeVisible({ timeout: 5_000 });
    await expect(facilitator.getByText('Start code reviews')).toBeVisible({ timeout: 5_000 });

    // Group tickets using drag and drop: drag "Start code reviews" onto "Keep doing daily standups"
    const sourceCard = facilitator.getByText('Start code reviews');
    const targetCard = facilitator.getByText('Keep doing daily standups');
    await sourceCard.dragTo(targetCard);
    await waitForSync();

    // A group should now exist - verify "Name this group..." placeholder appears
    const groupNameInput = facilitator.locator('input[placeholder="Name this group..."]').first();
    await expect(groupNameInput).toBeVisible({ timeout: 5_000 });

    // Name the group (type character by character to trigger onChange syncing)
    await groupNameInput.click();
    await groupNameInput.fill('Good Practices');
    await facilitator.keyboard.press('Enter');
    await waitForSync(3000);

    // Verify participant sees the group and its name
    // In GROUP mode, the title is in an <input> element
    await expect(participant.locator('input[value="Good Practices"]')).toBeVisible({ timeout: 10_000 });

    // Verify both tickets are visible in the group on participant side
    await expect(participant.getByText('Keep doing daily standups')).toBeVisible();
    await expect(participant.getByText('Start code reviews')).toBeVisible();

    // ================================================================
    // STEP 7b: Group Phase - Verify comments persist and work in GROUP
    // ================================================================
    // Comments from brainstorm should still be visible on the ticket
    const groupStandupCard = facilitator.locator('[data-ticket-id]').filter({ hasText: 'Keep doing daily standups' }).first();
    await expect(groupStandupCard.getByTestId('comment-count')).toHaveText('2', { timeout: 5_000 });

    // Add a comment in GROUP phase
    await groupStandupCard.getByTestId('ticket-comment-btn').click();
    await expect(facilitator.getByTestId('ticket-comments-modal')).toBeVisible({ timeout: 5_000 });
    // Previous comments should be visible
    await expect(facilitator.getByText('Great idea, definitely keep this!')).toBeVisible({ timeout: 5_000 });
    await expect(facilitator.getByText('Agreed!')).toBeVisible({ timeout: 5_000 });
    // Add new comment
    const groupCommentInput = facilitator.getByTestId('add-comment-input');
    await groupCommentInput.fill('Group phase comment');
    await facilitator.getByTestId('submit-comment-btn').click();
    await waitForSync(800);
    await expect(facilitator.getByText('Group phase comment')).toBeVisible({ timeout: 5_000 });
    await facilitator.keyboard.press('Escape');

    // Badge should now show 3
    await expect(groupStandupCard.getByTestId('comment-count')).toHaveText('3', { timeout: 5_000 });

    // Move to Vote phase
    await facilitator.getByRole('button', { name: 'Next Phase' }).click();

    // ================================================================
    // STEP 8: Vote Phase - Test voting and 1-vote-per-item
    // ================================================================
    await expect(facilitator.getByRole('heading', { name: 'Vote' })).toBeVisible({ timeout: 5_000 });
    await expect(participant.getByText('votes remaining')).toBeVisible({ timeout: 5_000 });
    // Each row of the facilitator's panel says the votes its person can still place
    // (43.0): the number their own chip shows them. Four items take a vote here: the
    // "Good Practices" group and three cards in no group.
    const ownRowOnFacilitator = facilitator.getByTestId('participant-row').filter({ hasText: '(you)' });
    await expect(votesLeftOn(participantRowOnFacilitator, 5)).toBeVisible({ timeout: 5_000 });
    await expect(votesLeftOn(ownRowOnFacilitator, 5)).toBeVisible();

    // Ensure both sides are voting on the same content
    await expect(facilitator.getByText('Good Practices')).toBeVisible({ timeout: 5_000 });
    await expect(participant.getByText('Good Practices')).toBeVisible({ timeout: 5_000 });
    await expect(participant.getByText('Stop long meetings')).toBeVisible({ timeout: 5_000 });

    // ================================================================
    // STEP 8b: Vote Phase - Verify comments accessible in VOTE
    // ================================================================
    // Comments from previous phases should be visible on the grouped ticket
    const voteStandupCard = facilitator.locator('[data-ticket-id]').filter({ hasText: 'Keep doing daily standups' }).first();
    await expect(voteStandupCard.getByTestId('comment-count')).toHaveText('3', { timeout: 5_000 });
    // The 👍 reaction added during brainstorm must remain visible while voting
    await expect(voteStandupCard.getByTestId('ticket-reaction').filter({ hasText: '👍' })).toBeVisible({ timeout: 5_000 });
    // Open and verify comments still work in vote phase
    await voteStandupCard.getByTestId('ticket-comment-btn').click();
    await expect(facilitator.getByTestId('ticket-comments-modal')).toBeVisible({ timeout: 5_000 });
    const voteCommentInput = facilitator.getByTestId('add-comment-input');
    await voteCommentInput.fill('Vote phase comment');
    await facilitator.getByTestId('submit-comment-btn').click();
    await waitForSync(800);
    await expect(facilitator.getByText('Vote phase comment')).toBeVisible({ timeout: 5_000 });
    await facilitator.keyboard.press('Escape');
    await expect(voteStandupCard.getByTestId('comment-count')).toHaveText('4', { timeout: 5_000 });

    // Enable "1 vote/item" checkbox. Five votes, four items: nobody can place more
    // than four votes now, and both counts say so before anyone votes.
    const oneVoteLabel = facilitator.locator('label').filter({ hasText: '1 vote/item' });
    await oneVoteLabel.locator('input[type="checkbox"]').check();
    await waitForSync();
    await expect(facilitator.getByText('4 votes remaining')).toBeVisible({ timeout: 5_000 });
    await expect(participant.getByText('4 votes remaining')).toBeVisible({ timeout: 5_000 });
    await expect(votesLeftOn(participantRowOnFacilitator, 4)).toBeVisible({ timeout: 5_000 });
    await expect(votesLeftOn(ownRowOnFacilitator, 4)).toBeVisible({ timeout: 5_000 });

    // Vote on the group "Good Practices" as facilitator
    // The group container carries the group-container class; find the add (vote+) button inside it
    const facilitatorGroupContainer = facilitator.locator('.group-container').filter({ hasText: 'Good Practices' }).first();
    const facilitatorGroupAddBtn = facilitatorGroupContainer.locator('button:has(span:text-is("add"))').last();
    await facilitatorGroupAddBtn.click();
    await waitForSync(800);

    // With 1-vote-per-item, the add button should now be disabled for this group
    await expect(facilitatorGroupAddBtn).toBeDisabled();

    // Participant votes on "Stop long meetings" (ungrouped ticket)
    const stopMeetingsText = participant.getByText('Stop long meetings');
    const stopMeetingsCard = stopMeetingsText.locator('xpath=ancestor::div[@data-ticket-id]').first();
    const participantTicketAdd = stopMeetingsCard.locator('button:has(span:text-is("add"))');
    await participantTicketAdd.click();
    await waitForSync(800);

    // Remaining vote counters should reflect each user's own votes: one vote each,
    // so four left of the number, and three items still without their vote.
    await expect(facilitator.getByText('3 votes remaining')).toBeVisible({ timeout: 5_000 });
    await expect(participant.getByText('3 votes remaining')).toBeVisible({ timeout: 5_000 });
    await expect(votesLeftOn(participantRowOnFacilitator, 3)).toBeVisible({ timeout: 5_000 });
    await expect(votesLeftOn(ownRowOnFacilitator, 3)).toBeVisible({ timeout: 5_000 });

    // Participant also votes on "Continue pair programming": two items left for them
    const pairProgText = participant.getByText('Continue pair programming');
    const pairProgCard = pairProgText.locator('xpath=ancestor::div[@data-ticket-id]').first();
    const pairProgAdd = pairProgCard.locator('button:has(span:text-is("add"))');
    await pairProgAdd.click();
    await waitForSync();
    await expect(participant.getByText('2 votes remaining')).toBeVisible({ timeout: 5_000 });
    await expect(votesLeftOn(participantRowOnFacilitator, 2)).toBeVisible({ timeout: 5_000 });

    // Re-allow multiple votes per item so Discuss can show votes vs distinct voters:
    // the counts go back to what is left of the number.
    await oneVoteLabel.locator('input[type="checkbox"]').uncheck();
    await waitForSync();
    await expect(participant.getByText('3 votes remaining')).toBeVisible({ timeout: 5_000 });
    await expect(votesLeftOn(participantRowOnFacilitator, 3)).toBeVisible({ timeout: 5_000 });
    await expect(facilitator.getByText('4 votes remaining')).toBeVisible({ timeout: 5_000 });
    await expect(votesLeftOn(ownRowOnFacilitator, 4)).toBeVisible({ timeout: 5_000 });

    // Participant stacks a second vote on "Stop long meetings"
    await participantTicketAdd.click();
    await waitForSync(800);
    await expect(participant.getByText('2 votes remaining')).toBeVisible({ timeout: 5_000 });
    await expect(votesLeftOn(participantRowOnFacilitator, 2)).toBeVisible({ timeout: 5_000 });

    // Facilitator votes on "Stop long meetings" too -> 3 votes from 2 distinct voters
    const facilitatorStopMeetingsCard = facilitator
      .getByText('Stop long meetings')
      .locator('xpath=ancestor::div[@data-ticket-id]')
      .first();
    await facilitatorStopMeetingsCard.locator('button:has(span:text-is("add"))').click();
    await waitForSync(800);
    await expect(facilitator.getByText('3 votes remaining')).toBeVisible({ timeout: 5_000 });
    await expect(votesLeftOn(ownRowOnFacilitator, 3)).toBeVisible({ timeout: 5_000 });

    // The participant finishes with two votes unused: the row goes back to its role
    // and today's check, at the same height.
    const rowBeforeFinish = await participantRowOnFacilitator.boundingBox();
    await participant.getByRole('button', { name: "I'm Finished" }).click();
    await expect(participantRowOnFacilitator.getByRole('img', { name: 'Finished', exact: true })).toBeVisible({ timeout: 5_000 });
    await expect(participantRowOnFacilitator.getByTestId('votes-left')).toHaveCount(0);
    expectSameBox(await participantRowOnFacilitator.boundingBox(), rowBeforeFinish);

    // Move to Discuss phase
    await facilitator.getByRole('button', { name: 'Next Phase' }).click();

    // ================================================================
    // STEP 9: Discuss Phase - Propose action, vote, accept
    // ================================================================
    await expect(facilitator.getByText('Discuss & Propose Actions')).toBeVisible({ timeout: 5_000 });
    await expect(participant.getByText('Discuss & Propose Actions')).toBeVisible({ timeout: 5_000 });

    // Multi-vote enabled: topics show total votes and the number of distinct
    // voters. Scoped to the topic card: the personal vote recap at the top of
    // the list quotes the same totals for the topics the reader voted for.
    const topTopicVotes = facilitator.getByTestId('topic-total-votes').first();
    await expect(topTopicVotes).toBeVisible({ timeout: 5_000 });
    await expect(topTopicVotes).toContainText('3 votes');
    await expect(facilitator.getByTestId('topic-unique-voters').first()).toContainText('2 voters');
    await expect(participant.getByTestId('topic-unique-voters').first()).toContainText('2 voters');

    // The first topic is auto-expanded when entering the Discuss phase (sorted by votes)
    // No need to click — "Stop long meetings" (3 votes) is already expanded.
    // The facilitator's way to a topic is the button on its words, which says
    // which topic is open; a participant reads the words as plain text.
    await expect(facilitator.getByRole('button', { name: 'Stop long meetings', exact: true })).toHaveAttribute('aria-expanded', 'true');
    await expect(participant.getByRole('button', { name: 'Stop long meetings', exact: true })).toHaveCount(0);

    // The participant drafts a proposal: the line above the facilitator's list names
    // who is proposing an action, and goes back to nobody once the draft is gone.
    await expect(typingNow).toHaveText('Nobody is proposing an action', { timeout: 5_000 });
    const participantProposalInput = participant.locator('input[placeholder="Propose an action..."]').first();
    await expect(participantProposalInput).toBeVisible({ timeout: 10_000 });
    await participantProposalInput.click();
    await participantProposalInput.pressSequentially('Maybe a checklist', { delay: 40 });
    await expect(typingNow).toHaveText(`Proposing an action (1): ${PARTICIPANT_NAME}`, { timeout: 5_000 });
    await participantProposalInput.fill('');
    await participantProposalInput.blur();
    await expect(typingNow).toHaveText('Nobody is proposing an action', { timeout: 7_000 });

    // The participant wants to move on from the topic in focus: their row on
    // the facilitator's panel says so in place of their role, and the footer
    // counts it (the topic's own count sits in its header, out of view once
    // the room reads its proposals). Taken back, the row reads its role again,
    // at the same height.
    await expect(facilitator.getByText('0 / 2 want to move on to the next topic')).toBeVisible({ timeout: 5_000 });
    const participantMoveOn = participant.getByRole('button', { name: /^Move On/ }).first();
    await participantMoveOn.click();
    await expect(participantMoveOn).toHaveAttribute('aria-pressed', 'true');
    await expect(participantRowOnFacilitator.getByTestId('moving-on')).toHaveText(/Wants to move on/, { timeout: 5_000 });
    await expect(facilitator.getByText('1 / 2 wants to move on to the next topic')).toBeVisible({ timeout: 5_000 });
    const rowWhileMovingOn = await participantRowOnFacilitator.boundingBox();
    await participantMoveOn.click();
    await expect(participantMoveOn).toHaveAttribute('aria-pressed', 'false');
    await expect(participantRowOnFacilitator.getByTestId('moving-on')).toHaveCount(0, { timeout: 5_000 });
    await expect(facilitator.getByText('0 / 2 want to move on to the next topic')).toBeVisible({ timeout: 5_000 });
    expectSameBox(await participantRowOnFacilitator.boundingBox(), rowWhileMovingOn);

    // Propose an action
    const proposalInput = facilitator.locator('input[placeholder="Propose an action..."]').first();
    await expect(proposalInput).toBeVisible({ timeout: 10_000 });
    await proposalInput.fill('Schedule weekly code reviews');
    await facilitator.locator('button').filter({ hasText: 'Propose' }).first().click();
    await waitForSync();

    // Verify the proposal is visible on both sides
    await expect(facilitator.getByText('Schedule weekly code reviews')).toBeVisible({ timeout: 5_000 });
    await expect(participant.getByText('Schedule weekly code reviews')).toBeVisible({ timeout: 5_000 });

    // Each proposal carries its number, so the room can say "about proposal 1"
    await expect(facilitator.locator('[data-proposal-number="1"]')).toBeVisible({ timeout: 5_000 });
    await expect(participant.locator('[data-proposal-number="1"]')).toBeVisible({ timeout: 5_000 });

    // Before voting, the proposal shows a clear "Vote needed" reminder
    await expect(participant.getByText('Vote needed').first()).toBeVisible({ timeout: 5_000 });

    // Participant votes thumb_up on the proposal
    // Find the proposal vote container (bg-slate-100 rounded-lg) near the proposal text
    const participantThumbUp = participant.locator('button').filter({ has: participant.locator('span.material-symbols-outlined:text("thumb_up")') }).first();
    await participantThumbUp.click();
    await waitForSync(800);

    // After voting, the reminder is replaced by a "Voted" confirmation
    await expect(participant.getByText('Voted').first()).toBeVisible({ timeout: 5_000 });

    // Every non-facilitator participant voted -> the progress badge turns complete
    await expect(facilitator.locator('[data-vote-progress="complete"]').first()).toBeVisible({ timeout: 5_000 });
    await expect(facilitator.getByText('1/1 voted')).toBeVisible({ timeout: 5_000 });

    // Who voted, from the keyboard: the count is a button that opens the list
    // (it opened on a mouse hover only), and Escape closes it, the focus back
    // on the count.
    const voterButton = facilitator.getByRole('button', { name: '1/1 voted, show who voted' });
    await voterButton.focus();
    await facilitator.keyboard.press('Enter');
    const voterList = facilitator.getByRole('group', { name: 'Who voted' });
    await expect(voterList).toContainText(PARTICIPANT_NAME, { timeout: 5_000 });
    await expect(voterButton).toHaveAttribute('aria-expanded', 'true');
    // The proposal with its list open, audited: the list joined the audit with its keyboard path.
    await audit(facilitator, test.info(), 'retro-discuss-voter-list', { scope: facilitator.locator('[data-proposal-row]').first() });
    await facilitator.keyboard.press('Escape');
    await expect(voterList).toHaveCount(0);
    await expect(voterButton).toBeFocused();
    // Drawn over the page, the list closes once the focus moves on past it, so
    // it never hides the control the focus reached; the list itself is a tab
    // stop on the way, which a long list needs to scroll.
    await facilitator.keyboard.press('Enter');
    await expect(voterList).toBeVisible();
    await facilitator.keyboard.press('Tab');
    await expect(voterList).toBeFocused();
    await facilitator.keyboard.press('Tab');
    await expect(voterList).toHaveCount(0);
    await expect(voterButton).toHaveAttribute('aria-expanded', 'false');

    // The proposal's words, from the keyboard: Enter opens its field, Escape
    // closes it and gives the focus back to the words.
    const proposalWords = facilitator.getByRole('button', { name: 'Schedule weekly code reviews, edit the proposal' });
    await proposalWords.focus();
    await facilitator.keyboard.press('Enter');
    const proposalField = facilitator.locator('[data-proposal-row] input[type="text"]').first();
    await expect(proposalField).toBeFocused();
    await expect(proposalField).toHaveValue('Schedule weekly code reviews');
    await facilitator.keyboard.press('Escape');
    await expect(proposalField).toHaveCount(0);
    await expect(proposalWords).toBeFocused();

    // Facilitator also votes thumb_up on the proposal
    const facilitatorThumbUp = facilitator.locator('.bg-slate-100.rounded-lg').locator('button').filter({ has: facilitator.locator('span:text("thumb_up")') }).first();
    await facilitatorThumbUp.click();
    await waitForSync();

    // Keep proposal visible on both sides after voting
    await expect(facilitator.getByText('Schedule weekly code reviews')).toBeVisible({ timeout: 5_000 });
    await expect(participant.getByText('Schedule weekly code reviews')).toBeVisible({ timeout: 5_000 });

    // Facilitator accepts the proposal
    await facilitator.getByRole('button', { name: 'Accept', exact: true }).first().click();
    await waitForSync();

    // Verify the accepted action is shown with "Accepted:" prefix on both clients
    await expect(facilitator.getByText('Accepted:')).toBeVisible({ timeout: 5_000 });
    await expect(participant.getByText('Accepted:')).toBeVisible({ timeout: 5_000 });
    // Accepting keeps the number the proposal was discussed under
    await expect(participant.locator('[data-proposal-state="accepted"] [data-proposal-number="1"]')).toBeVisible({ timeout: 5_000 });

    // Facilitator undoes the acceptance — the action goes back to being a proposal
    await facilitator.getByTitle('Undo accept (back to proposals)').click();
    await waitForSync();
    await expect(facilitator.getByText('Accepted:')).toHaveCount(0);
    await expect(participant.getByText('Accepted:')).toHaveCount(0, { timeout: 5_000 });

    // Facilitator rejects the proposal — shown struck through on both clients
    await facilitator.getByTitle('Reject proposal (can be undone)').click();
    await waitForSync();
    await expect(facilitator.getByText('Rejected:')).toBeVisible({ timeout: 5_000 });
    await expect(participant.getByText('Rejected:')).toBeVisible({ timeout: 5_000 });

    // Facilitator undoes the rejection — the proposal becomes active again
    await facilitator.getByTitle('Undo reject (back to proposals)').click();
    await waitForSync();
    await expect(facilitator.getByText('Rejected:')).toHaveCount(0);
    await expect(participant.getByText('Rejected:')).toHaveCount(0, { timeout: 5_000 });

    // Accept it again for the rest of the flow
    await facilitator.getByRole('button', { name: 'Accept', exact: true }).first().click();
    await waitForSync();
    await expect(facilitator.getByText('Accepted:')).toBeVisible({ timeout: 5_000 });
    await expect(participant.getByText('Accepted:')).toBeVisible({ timeout: 5_000 });

    // Move to Review phase
    await facilitator.getByRole('button', { name: 'Next Phase' }).click();

    // ================================================================
    // STEP 10: Review Phase - Verify action and assign
    // ================================================================
    await expect(facilitator.getByText('Review Actions')).toBeVisible({ timeout: 5_000 });
    await expect(participant.getByText('Review Actions')).toBeVisible({ timeout: 5_000 });

    // Facilitator adds a retro report summary and participant sees it in read-only mode
    const retroSummary = `Retro summary ${Date.now()}: keep a tighter meeting agenda and preserve review time.`;
    const reviewSummaryTextarea = facilitator.getByPlaceholder('Write the retrospective report summary here...');
    await expect(reviewSummaryTextarea).toBeVisible({ timeout: 5_000 });
    await reviewSummaryTextarea.fill(retroSummary);
    await waitForSync();

    await expect(participant.getByText(retroSummary)).toBeVisible({ timeout: 5_000 });
    await expect(participant.getByPlaceholder('Write the retrospective report summary here...')).toHaveCount(0);

    // Verify the accepted action is listed (as a textarea value in Review phase)
    await expect(facilitator.locator('textarea').filter({ hasText: 'Schedule weekly code reviews' })).toBeVisible({ timeout: 5_000 });

    // Assign the action to the participant
    const assigneeSelect = facilitator.locator('select').filter({ hasText: 'Unassigned' }).first();
    await assigneeSelect.selectOption({ label: PARTICIPANT_NAME });
    await waitForSync();

    // Participant should see assignment synced in their own Review view
    await expect(participant.locator('select').first()).toHaveValue(await assigneeSelect.inputValue());

    // Move to Close phase
    await facilitator.getByRole('button', { name: 'Next: Close Retro' }).click();

    // ================================================================
    // STEP 11: Close Phase - Both vote ROTI, reveal results
    // ================================================================
    await expect(facilitator.getByText('Session Closed')).toBeVisible({ timeout: 5_000 });
    await expect(participant.getByText('Session Closed')).toBeVisible({ timeout: 5_000 });

    // Both should see ROTI section
    await expect(facilitator.getByText('ROTI (Return on Time Invested)')).toBeVisible();
    await expect(participant.getByText('ROTI (Return on Time Invested)')).toBeVisible();

    // Facilitator votes ROTI score 4
    // ROTI buttons are .w-10.h-10.rounded-full containing the score number
    await facilitator.locator('button.rounded-full').filter({ hasText: /^4$/ }).click();
    await waitForSync(800);

    // Participant votes ROTI score 2 so Close follow-up actions target a low score participant
    await participant.locator('button.rounded-full').filter({ hasText: /^2$/ }).click();
    await waitForSync();

    // Verify vote count shows both voted
    await expect(facilitator.getByText('2 / 2 members have voted')).toBeVisible({ timeout: 5_000 });

    // Facilitator reveals ROTI results
    await facilitator.getByText('Reveal Results').click();
    await waitForSync();

    // Both should see the average score (4 and 2 => 3.0 / 5)
    await expect(facilitator.getByText('3.0 / 5')).toBeVisible({ timeout: 5_000 });
    await expect(participant.getByText('3.0 / 5')).toBeVisible({ timeout: 5_000 });

    // Close follow-up section should appear after ROTI reveal
    await expect(facilitator.getByText('ROTI Follow-up Actions')).toBeVisible({ timeout: 5_000 });
    await expect(participant.getByText('ROTI Follow-up Actions')).toBeVisible({ timeout: 5_000 });
    // Participant proposes a new ROTI follow-up action
    const rotiProposalText = `Capture low ROTI concerns ${Date.now()}`;
    const rotiProposalInput = participant.getByPlaceholder('Propose a follow-up action from ROTI feedback...');
    await expect(rotiProposalInput).toBeVisible({ timeout: 5_000 });
    await rotiProposalInput.fill(rotiProposalText);
    await participant.getByRole('button', { name: 'Propose' }).click();
    await waitForSync();

    await expect(facilitator.getByText(rotiProposalText)).toBeVisible({ timeout: 5_000 });
    await expect(participant.getByText(rotiProposalText)).toBeVisible({ timeout: 5_000 });

    // Both vote positively on the ROTI follow-up proposal
    const participantRotiProposalRow = participant.locator('div').filter({ hasText: rotiProposalText }).first();
    await participantRotiProposalRow.locator('button:has(span:text("thumb_up"))').first().click();
    await waitForSync(800);

    const facilitatorRotiProposalRow = facilitator.locator('div').filter({ hasText: rotiProposalText }).first();
    await facilitatorRotiProposalRow.locator('button:has(span:text("thumb_up"))').first().click();
    await waitForSync();

    // Facilitator accepts and assigns the follow-up action
    await facilitatorRotiProposalRow.getByRole('button', { name: 'Accept', exact: true }).click();
    await waitForSync();

    const rotiAssigneeSelect = facilitator.getByRole('combobox').first();
    await rotiAssigneeSelect.selectOption({ label: PARTICIPANT_NAME });
    await waitForSync();

    await expect(participant.getByText(`Owner: ${PARTICIPANT_NAME}`)).toBeVisible({ timeout: 5_000 });

    // Facilitator can return to dashboard and distinguish ROTI follow-up actions there
    const returnToDashboardButton = facilitator.getByRole('button', { name: 'Return to Dashboard' });
    await expect(returnToDashboardButton).toBeVisible();
    await returnToDashboardButton.click();
    await expect(facilitator.getByText(`${TEAM_NAME} Dashboard`)).toBeVisible({ timeout: 10_000 });
    await facilitator.getByRole('button', { name: 'Actions' }).click();
    await waitForSync();
    await expect(facilitator.getByText('Retro improvement')).toBeVisible({ timeout: 5_000 });
    await expect(facilitator.locator(`input[value="${rotiProposalText}"]`)).toBeVisible({ timeout: 5_000 });

    // Participant can leave
    await expect(participant.getByRole('button', { name: 'Leave Retrospective' })).toBeVisible();
  });
});
