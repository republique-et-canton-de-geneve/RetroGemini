import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from '../../../i18n/I18nContext';
import type { PollPlace } from '../../../types';
import ModalDialog from '../../common/ModalDialog';
import { DIALOG_PANEL, DIALOG_TITLE, ICON_BUTTON } from '../../dashboard/dashboardLook';

/**
 * The dialog a session's tools open in (docs/agents/session-tools.md): team
 * agreements, polls and kudos, each a tab. With one tool there is no tab
 * strip, and the dialog is named after it. Opened from a card (card mode), it
 * carries the card's title and quotes its words above the tabs. Portalled to
 * the body: the headers that open it are stacking contexts of their own,
 * which would hold the overlay under the board.
 *
 * Its panel is a size container: a tool lays itself out by the room it is
 * given (`@sm:`, `@md:`), the same in this dialog and in the side panel's
 * narrower drawer, never by the window's width.
 */

/** What a card hands its tools (card mode): each tool takes its own part. */
export interface ToolDraft {
  /** The new poll's question: the form opens with it. */
  question?: string;
  /**
   * The card, or the Discuss topic's group, every poll asked here is stored
   * on, and drawn on (CardPolls). Not a draft: it stays once the words are used.
   */
  pollPlace?: PollPlace;
  /** The text of the field that adds or proposes an agreement. */
  agreement?: string;
  /** The kudos' recipient, already chosen. */
  recipientId?: string;
  /** Told once the draft went through (or was put away), so it is not offered again. */
  onUsed?: () => void;
}

export interface SessionTool {
  id: string;
  label: string;
  icon: string;
  render: (draft?: ToolDraft) => React.ReactNode;
}

interface Props {
  tools: SessionTool[];
  initialToolId?: string;
  /**
   * Told the tool on screen, as the dialog opens and each time it changes:
   * what the viewer sees, and the tool the opener comes back to.
   */
  onActiveChange?: (toolId: string) => void;
  /** The dialog's title once it holds several tools: "Session tools" unless given. */
  title?: string;
  /** The title's icon once it holds several tools. */
  icon?: string;
  /** Drawn under the title, above the tabs: the card's words, in card mode. */
  context?: React.ReactNode;
  onClose: () => void;
}

const FOCUS_RING = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600';
// The avatar picker's tabs: the selected one is underlined as well as tinted,
// so the state is never said by colour alone. Below sm the words are smaller
// and the icons step aside, so the three tabs, one word each, fit a 320px
// phone in both languages (e2e/i18n.spec.ts); the strip scrolls rather than
// overflow the dialog if a font is wider still.
const TAB = `flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm font-semibold transition ${FOCUS_RING}`;
const TAB_ON = 'bg-indigo-50 text-indigo-700 underline decoration-2 underline-offset-4';
const TAB_OFF = 'text-slate-600 hover:text-slate-900 hover:bg-slate-100';

const SessionToolsDialog: React.FC<Props> = ({ tools, initialToolId, onActiveChange, title, icon = 'construction', context, onClose }) => {
  const { t } = useTranslation();
  const baseId = useId().replace(/:/g, '');
  const [activeId, setActiveId] = useState(initialToolId ?? tools[0]?.id);
  const active = tools.find((tool) => tool.id === activeId) ?? tools[0];
  const activeToolId = active?.id;
  const onActiveChangeRef = useRef(onActiveChange);
  onActiveChangeRef.current = onActiveChange;
  useEffect(() => {
    if (activeToolId) onActiveChangeRef.current?.(activeToolId);
  }, [activeToolId]);
  if (!active) return null;
  const tabbed = tools.length > 1;
  const titleId = `${baseId}-title`;

  const choose = (toolId: string) => setActiveId(toolId);

  // Arrow keys move between tabs, as a tab list does (WAI-ARIA tabs pattern).
  const onTabKey = (event: React.KeyboardEvent, index: number) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const next = tools[(index + (event.key === 'ArrowRight' ? 1 : tools.length - 1)) % tools.length];
    choose(next.id);
    document.getElementById(`${baseId}-tab-${next.id}`)?.focus();
  };

  return createPortal(
    <ModalDialog labelledBy={titleId} onClose={onClose} panelClassName={`${DIALOG_PANEL} max-w-2xl max-h-[90vh] flex flex-col`}>
      <div className="flex items-start justify-between gap-4 px-5 sm:px-6 pt-5 pb-3">
        <h2 id={titleId} className={`${DIALOG_TITLE} flex items-center gap-2`}>
          <span className="material-symbols-outlined text-indigo-700" aria-hidden="true">{tabbed ? icon : active.icon}</span>
          {tabbed ? title ?? t('agreements.tools.title') : active.label}
        </h2>
        <button type="button" onClick={onClose} className={ICON_BUTTON} aria-label={t('agreements.session.close')}>
          <span className="material-symbols-outlined" aria-hidden="true">close</span>
        </button>
      </div>
      {context}
      {tabbed && (
        <div role="tablist" aria-labelledby={titleId} className="flex gap-1 overflow-x-auto border-b border-slate-200 px-5 sm:px-6 py-2">
          {tools.map((tool, index) => (
            <button
              key={tool.id}
              id={`${baseId}-tab-${tool.id}`}
              type="button"
              role="tab"
              aria-selected={tool.id === active.id}
              aria-controls={`${baseId}-panel`}
              tabIndex={tool.id === active.id ? 0 : -1}
              onClick={() => choose(tool.id)}
              onKeyDown={(event) => onTabKey(event, index)}
              className={`${TAB} ${tool.id === active.id ? TAB_ON : TAB_OFF}`}
            >
              {/* Important: index.css draws every icon inline-block, outside the utilities' layer. */}
              <span className="material-symbols-outlined hidden! sm:inline-block! text-lg! leading-none" aria-hidden="true">{tool.icon}</span>
              {tool.label}
            </button>
          ))}
        </div>
      )}
      <div
        id={`${baseId}-panel`}
        className="@container overflow-y-auto px-5 sm:px-6 pb-6 pt-3"
        {...(tabbed ? { role: 'tabpanel', 'aria-labelledby': `${baseId}-tab-${active.id}` } : {})}
      >
        {active.render()}
      </div>
    </ModalDialog>,
    document.body
  );
};

export default SessionToolsDialog;
