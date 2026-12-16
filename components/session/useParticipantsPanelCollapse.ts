import { useCallback, useState } from 'react';

/**
 * Whether this browser shows the participants panel collapsed, for both
 * session types (AGENTS.md, *Retrospectives and health checks*).
 *
 * Local to the browser: the facilitator collapsing the panel must not collapse
 * it for every participant (the health check used to sync it), and a toggle is
 * not worth a session write.
 *
 * Expanded for everyone at first (54.0). It used to open expanded for the
 * facilitator only, so a participant had to find the rail's button to see who
 * is here, who is done and who is typing — what the facilitator saw at once.
 */
export const useParticipantsPanelCollapse = (): { collapsed: boolean; toggle: () => void } => {
  const [collapsed, setCollapsed] = useState(false);
  const toggle = useCallback(() => setCollapsed((current) => !current), []);
  return { collapsed, toggle };
};
