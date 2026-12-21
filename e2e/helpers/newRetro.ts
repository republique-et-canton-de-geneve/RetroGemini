import { expect, type Locator, type Page } from '@playwright/test';

/**
 * "Start New Retrospective": choose, then create (docs/agents/content-library.md).
 * A format card only selects its format; the footer's Create button starts
 * the retrospective with it. The dialog opens on the first quick format,
 * Start, Stop, Continue.
 */

/** The open dialog, in whatever language the page is in (only one dialog is open). */
const openDialog = (page: Page): Locator => page.getByRole('dialog');

/**
 * Chooses `format` (a built-in template's id, `saved-<index>` or `custom`) in
 * the open dialog and checks it is chosen; without one, keeps the choice made.
 * Then presses Create.
 */
export const createRetroFromDialog = async (page: Page, format?: string): Promise<void> => {
  const dialog = openDialog(page);
  if (format) await chooseRetroFormat(page, format);
  await dialog.getByTestId('new-retro-create').click();
};

/** Selects a format card in the open dialog, and checks its radio took the choice. Creates nothing. */
export const chooseRetroFormat = async (page: Page, format: string): Promise<Locator> => {
  const card = openDialog(page).getByTestId(`retro-template-${format}`);
  await card.click();
  await expect(card.getByRole('radio')).toBeChecked();
  return card;
};
