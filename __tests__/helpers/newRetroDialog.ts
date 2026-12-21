import { fireEvent, within } from '@testing-library/react';

/**
 * Starts a retrospective from the open "Start New Retrospective" dialog: a
 * format card only selects its format, the footer's Create button starts it
 * (docs/agents/content-library.md). With no format named, the one chosen
 * already (the first quick format as the dialog opens).
 */
export const startRetroWith = (dialog: HTMLElement, format?: string): void => {
  if (format) fireEvent.click(within(dialog).getByTestId(`retro-template-${format}`));
  fireEvent.click(within(dialog).getByTestId('new-retro-create'));
};
