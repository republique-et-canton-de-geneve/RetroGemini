import React, { useContext } from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import { useSyncHealth } from '../useSyncHealth';
import { SessionToolsContext } from './sessionToolsContext';

/**
 * The session tools' button in a session's header (docs/agents/session-tools.md),
 * below lg only: from lg the side panel's rail opens each tool, and the
 * header's width goes to the phase bar. It opens the tools dialog on the tool
 * with news (polls awaiting the viewer first), else on the tool viewed last.
 * Its badge counts every tool's news; its name says the count in words.
 */

// Where the session's header draws it: shared by both session types.
const BUTTON = 'relative items-center justify-center gap-1 shrink-0 h-8 sm:h-9 min-w-8 sm:min-w-9 px-1.5 sm:px-2 rounded-lg text-slate-600 transition hover:bg-slate-100 hover:text-indigo-700';
// A count of news, drawn over a button's corner (here and on the side
// panel's rail), so no layout changes with it. The primary button's pair.
export const NEWS_BADGE = 'absolute min-w-5 h-5 px-1 rounded-full bg-indigo-600 text-white text-xs font-semibold tabular-nums ring-2 ring-white flex items-center justify-center pointer-events-none';

interface Props {
  /** Connected and admitted: the sync chip says "Live". */
  isLive: boolean;
}

const SessionToolsButton: React.FC<Props> = ({ isLive }) => {
  const { t, tp } = useTranslation();
  const tools = useContext(SessionToolsContext);
  // The header's sync chip says something other than "Live" (offline, signed
  // out, not saving): it reads the same signals (SessionConnectionStatus.tsx).
  const health = useSyncHealth();
  if (!tools) return null;
  const chipNews = !isLive || health === 'stalled';
  const name = tools.totalNews > 0
    ? `${t('agreements.tools.button')}. ${tp('agreements.tools.news', tools.totalNews)}`
    : t('agreements.tools.button');
  return (
    <button
      ref={tools.ringRef('header')}
      type="button"
      onClick={() => tools.openTool()}
      // Below lg, for everyone: the facilitator accepts, rejects and adds
      // agreements from the dialog, and nothing else opens it there. In a
      // facilitator's header, which also carries invite and the timer's play,
      // their count gives way below 360px and their avatar below 440px instead
      // (SessionHeader; e2e/i18n.spec.ts opens it at 320px). From md to lg the
      // chip's label, when it says something other than "Live", takes the room
      // this button has: the button steps aside until the chip is back to
      // "Live", and nothing can be written meanwhile anyway.
      className={`${BUTTON} flex lg:hidden ${chipNews ? 'md:max-lg:hidden' : ''}`}
      aria-label={name}
      title={name}
      aria-haspopup="dialog"
      data-testid="session-agreements-button"
    >
      <span className="material-symbols-outlined text-xl! leading-none" aria-hidden="true">construction</span>
      {tools.totalNews > 0 && (
        <span className={`${NEWS_BADGE} -top-1 -right-1`} aria-hidden="true" data-testid="session-tools-badge">{tools.totalNews}</span>
      )}
    </button>
  );
};

export default SessionToolsButton;
