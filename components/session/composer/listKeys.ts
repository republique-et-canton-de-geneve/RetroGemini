import type React from 'react';

/**
 * The arrows move between the rows of a list of buttons, as Tab does: down
 * from the field above it to the first, up from the first back to that field.
 */
export const moveInList = (
  event: React.KeyboardEvent<HTMLElement>,
  list: HTMLElement | null,
  above?: HTMLElement | null
): void => {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const rows = [...(list?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
  const next = rows.indexOf(event.currentTarget as HTMLButtonElement) + (event.key === 'ArrowDown' ? 1 : -1);
  event.preventDefault();
  (next < 0 ? above : rows[Math.min(next, rows.length - 1)])?.focus();
};
