import { createContext } from 'react';
import type { CardContext } from './cardTools';
import type { SessionTool } from './SessionToolsDialog';
import type { ToolId } from './sessionToolsNews';

/**
 * The session tools of one session screen (docs/agents/session-tools.md),
 * held once by `useSessionTools` in each session type (Session.tsx,
 * HealthCheckSession.tsx) and read here by what draws them: the side panel's
 * rail and drawer, the header's button below lg, and each card's tools
 * button. Without it (a panel drawn alone, as in its tests) the side panel
 * shows the participants only, and no card draws a tools button.
 */

/** What the side panel's drawer shows: the participants, or one tool. */
export type PanelSection = 'participants' | ToolId;

export interface SessionToolView extends SessionTool {
  id: ToolId;
  /** What changed in it that the viewer has not seen (*News*). */
  news: number;
}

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
  isFacilitator: boolean;
  /** Where a tool's ring plays when its news grows: its rail button, and the header's button. */
  ringRef: (target: ToolId | 'header') => (element: HTMLElement | null) => void;
}

export const SessionToolsContext = createContext<SessionToolsController | null>(null);
