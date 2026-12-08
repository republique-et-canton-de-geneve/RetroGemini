import { createContext } from 'react';

/**
 * What every row that draws an action's AI check needs from its session
 * screen (49.0), provided once by each session type (Session.tsx,
 * HealthCheckSession.tsx) around its phases: the rows of both, the ROTI
 * follow-ups included, read it instead of taking it through every component
 * between them. Without it (a row drawn alone, as in most of its tests), no
 * check is drawn.
 */
export interface ActionCheckEnvironment {
  /** The session the rewording route reads the action from. */
  sessionId: string;
  /** The deployment's AI is on (`/api/ai-status`). */
  aiEnabled: boolean;
  /** The facilitator's switch: `settings.aiActionReview !== false`. */
  autoCheck: boolean;
  currentUserId: string;
  isFacilitator: boolean;
  /** A rewording chosen for the action: written with `applyRewording` (actionRewording.ts). */
  onApplyRewording: (actionId: string, text: string) => void;
  /** Back to the action's first text: written with `restoreOriginalText`. */
  onRestoreOriginal: (actionId: string) => void;
}

export const ActionCheckContext = createContext<ActionCheckEnvironment | null>(null);
