import { test, expect, type Locator } from '@playwright/test';
import { dismissAnnouncementsIfPresent } from './helpers/announcements';
import { audit } from './helpers/axe';
import { createRetroFromDialog } from './helpers/newRetro';

/**
 * A card's editor is as tall as its text (54.0). It was a field of two rows
 * with a scrollbar, so a card of a few sentences was fixed two lines at a
 * time, through a field its own scrollbar narrowed further (a field report
 * with a screenshot). jsdom lays nothing out (`__tests__/cardEditorFit.test.tsx`
 * stubs the boxes): the real ones are measured here.
 */

const TEAM_PASSWORD = 'cardeditor123456';
const LONG_CARD = "La mission de l'équipe plateforme (mon avis c'est que j'ai l'impression que l'équipe a oublié une partie de cette mission). "
  + "Le retour sur la rétro du futur le montre pour moi (oauth, java 21, jboss, inbox outbox, déploiement en prod). "
  + 'Je ne vois pas 0 pipeline en échec, bulletin de livraison automatisé, procédures simplifiées.';

/** What the field shows and what it holds: equal when nothing is left to scroll. */
const boxesOf = (field: Locator) => field.evaluate((element) => {
  const textarea = element as HTMLTextAreaElement;
  const style = getComputedStyle(textarea);
  return {
    clientHeight: textarea.clientHeight,
    scrollHeight: textarea.scrollHeight,
    clientWidth: textarea.clientWidth,
    offsetWidth: textarea.offsetWidth,
    lineHeight: parseFloat(style.lineHeight)
  };
});

test('a card’s editor shows the whole card, and grows and shrinks with its text', async ({ page }, testInfo) => {
  const teamName = `Card-Editor-${Date.now()}`;
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: '+ New Team' }).click();
  await page.getByPlaceholder('e.g. Design Team').fill(teamName);
  await page.locator('input[type="password"]').fill(TEAM_PASSWORD);
  await page.getByLabel('Recovery Email').fill('facilitator@example.com');
  await page.getByRole('button', { name: 'Create & Join' }).click();
  await expect(page.getByText(`${teamName} Dashboard`)).toBeVisible({ timeout: 10_000 });
  await dismissAnnouncementsIfPresent(page);

  await page.getByRole('button', { name: 'New Retrospective' }).click();
  await createRetroFromDialog(page, 'start_stop_continue');
  await expect(page.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'BRAINSTORM', exact: true }).click();
  const idea = page.getByRole('textbox', { name: 'Add an idea...' }).first();
  await expect(idea).toBeVisible({ timeout: 15_000 });
  await idea.fill(LONG_CARD);
  await idea.press('Enter');
  const card = page.locator('[data-ticket-id]').filter({ hasText: 'La mission' });
  await expect(card).toBeVisible({ timeout: 10_000 });

  await card.hover();
  await card.getByRole('button', { name: 'Edit ticket' }).click();
  const field = card.getByRole('textbox', { name: 'Ticket text' });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(LONG_CARD);

  // The whole card, with nothing to scroll and no scrollbar of its own:
  // several lines, where two showed.
  const opened = await boxesOf(field);
  expect(opened.scrollHeight - opened.clientHeight).toBeLessThanOrEqual(1);
  expect(opened.clientHeight).toBeGreaterThan(4 * opened.lineHeight);
  expect(opened.offsetWidth - opened.clientWidth).toBeLessThanOrEqual(2);
  await audit(page, testInfo, 'retro-card-editor', { scope: card });

  // Typed in: it grows with the text, then shrinks back when text goes.
  await field.press('Control+End');
  await field.pressSequentially(' Et une phrase de plus pour voir le champ grandir avec le texte.');
  const grown = await boxesOf(field);
  expect(grown.clientHeight).toBeGreaterThan(opened.clientHeight);
  expect(grown.scrollHeight - grown.clientHeight).toBeLessThanOrEqual(1);

  await field.fill('Court');
  const shrunk = await boxesOf(field);
  expect(shrunk.clientHeight).toBeLessThan(opened.clientHeight);
  // Never below its two rows.
  expect(shrunk.clientHeight).toBeGreaterThanOrEqual(2 * shrunk.lineHeight);

  // Its width changes (the window made narrower, the columns with it): its
  // text wraps on more lines, and it fits them again, still typed in.
  await field.fill(LONG_CARD);
  const before = await boxesOf(field);
  await page.setViewportSize({ width: 1100, height: 900 });
  await expect.poll(async () => (await boxesOf(field)).clientWidth).toBeLessThan(before.clientWidth);
  await expect.poll(async () => {
    const after = await boxesOf(field);
    return after.scrollHeight - after.clientHeight;
  }).toBeLessThanOrEqual(1);
  expect((await boxesOf(field)).clientHeight).toBeGreaterThanOrEqual(before.clientHeight);
  await expect(field).toBeFocused();

  // Enter keeps the text.
  await field.focus();
  await field.press('Enter');
  await expect(card.getByRole('textbox', { name: 'Ticket text' })).toHaveCount(0);
  await expect(card).toContainText('déploiement en prod');
});
