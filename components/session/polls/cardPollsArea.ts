/**
 * Where the polls drawn on a card are (CardPolls, docs/agents/session-tools.md,
 * *Tools from a card*). A poll's controls are a card's controls: a tap that
 * ends in one answers the poll or shows its results, and never picks up the
 * card or its group; a press that begins in one and is dragged on moves
 * neither. The board's card and group container read this (Session.tsx), as
 * they leave a button's tap to the button.
 */
export const CARD_POLLS_SELECTOR = '[data-card-polls]';

/** Whether an event's target lies in the polls drawn on a card. */
export const inCardPolls = (target: EventTarget | null | undefined): boolean =>
  target instanceof Element && target.closest(CARD_POLLS_SELECTOR) !== null;
