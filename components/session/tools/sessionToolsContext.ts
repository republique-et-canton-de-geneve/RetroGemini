import { createContext } from 'react';
import type { Language } from '../../../i18n/languages';
import type { KudosKind, PollPlace, PollPreset, SessionToolFields } from '../../../types';
import type { KudosRecipientGroup } from '../kudos/kudosRecipients';
import type { PollView } from '../polls/PollsPanel';
import type { CardExtra, Refusal } from './cardExtras';
import type { CardContext } from './cardTools';
import type { SessionTool } from './SessionToolsDialog';
import type { ToolId } from './sessionToolsNews';

/**
 * The session tools of one session screen (docs/agents/session-tools.md),
 * held once by `useSessionTools` in each session type (Session.tsx,
 * HealthCheckSession.tsx) and read here by what draws them: the side panel's
 * rail and drawer, the header's button below lg, each card's tools button,
 * the polls drawn on a card (CardPolls), and what a new card can be written
 * with (CardComposer). Without it (a panel drawn alone, as in its tests) the
 * side panel shows the participants only, and no card draws a tools button or
 * a poll.
 */

/** What the side panel's drawer shows: the participants, or one tool. */
export type PanelSection = 'participants' | ToolId;

export interface SessionToolView extends SessionTool {
  id: ToolId;
  /** What changed in it that the viewer has not seen (*News*). */
  news: number;
}

/**
 * The polls asked from a card, or a Discuss topic's group, as that card draws
 * them (CardPolls): the Polls section's own views and writes (usePollsTool),
 * never a second copy of their rules.
 */
export interface CardPollsController {
  /** The polls of one card or group, in the order the Polls section lists them. */
  of: (place: PollPlace) => PollView[];
  /** The participants still in the session: the "m" of "n of m answered". */
  total: number;
  /** Connected and admitted: nothing is answered or shown otherwise. */
  isLive: boolean;
  /** The viewer's own answer to an open poll. */
  answer: (pollId: string, optionId: string) => void;
  /** Its results shown or hidden: its author and the facilitator only (`PollView.mayControl`). */
  reveal: (pollId: string, revealed: boolean) => void;
}

/** The kudos a card gives, as the card draws it (KudosBubble). */
export interface CardKudosView {
  kind: KudosKind;
  /** To whom: a name, or "you". */
  recipient: string;
}

/**
 * What a new card can be written with, beside its words (CardComposer, *Written
 * with the card*): the polls tool's and the kudos tool's own rules.
 */
export interface CardComposerController {
  /** Whom the viewer may thank; null once the facilitator turned kudos off. */
  recipients: KudosRecipientGroup[] | null;
  /** Why this person may not be thanked now, said as they are chosen; null when they may. */
  kudosRefusal: (toId: string) => Refusal | null;
  /** The name of a person thanked, or "someone" for one nobody knows. */
  nameOf: (userId: string) => string;
  /** The answers a preset writes, in `contentLanguage`. */
  pollAnswers: (preset: PollPreset) => string[];
  contentLanguage: Language;
  /**
   * What the card and what it carries are written as: the card's text, and
   * the change that adds the poll or the kudos to the same session write
   * (false when that state may not take it); or what to say of what is wrong.
   */
  prepare: (words: string, extra: CardExtra, ticketId: string) => { refusal: Refusal } | { text: string; add: (draft: CardDraft) => boolean };
}

/** What a write of a card changes beside the card: the slices the tools hold. */
export type CardDraft = SessionToolFields & { settings?: { readonly isAnonymous?: boolean; kudosDisabled?: boolean } | null };

export interface SessionToolsController {
  /** Agreements, polls and kudos, in that order. */
  tools: SessionToolView[];
  /** Every tool's news together: the header button's badge. */
  totalNews: number;
  /** The section the drawer shows, or null while it is closed. */
  section: PanelSection | null;
  /** A rail button: shows its section, or closes the drawer when it is the one shown. */
  chooseSection: (section: PanelSection) => void;
  /** "Collapse panel": closes the drawer, the rail staying. */
  collapsePanel: () => void;
  /** "Expand panel": opens the drawer on the section it showed last. */
  expandPanel: () => void;
  /**
   * Opens the tools dialog: on `toolId`, or on the tool with news (polls
   * awaiting the viewer first), else the tool viewed last. With a card, in
   * card mode: the card's words quoted and prefilled, its author chosen for
   * kudos where they may receive one.
   */
  openTool: (toolId?: ToolId, card?: CardContext) => void;
  /** Whether a card by this author offers kudos to the viewer (the card button's title). */
  cardOffersKudos: (authorId: string | null | undefined) => boolean;
  /** The polls each card, or Discuss topic, draws (CardPolls). */
  cardPolls: CardPollsController;
  /** The kudos each card gives, by the card's id. */
  cardKudos: ReadonlyMap<string, CardKudosView>;
  /** What a new card can be written with, beside its words. */
  cardComposer: CardComposerController;
  isFacilitator: boolean;
  /** Where a tool's ring plays when its news grows: its rail button, and the header's button. */
  ringRef: (target: ToolId | 'header') => (element: HTMLElement | null) => void;
}

export const SessionToolsContext = createContext<SessionToolsController | null>(null);
