import React, { useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from '../../../i18n/I18nContext';
import ModalDialog from '../../common/ModalDialog';
import { DIALOG_PANEL, DIALOG_TITLE, ICON_BUTTON } from '../../dashboard/dashboardLook';

/**
 * The dialog a session's tools open in (docs/agents/agreements.md): team
 * agreements today, a parking lot, polls and kudos later. Each tool is a tab;
 * with one tool there is no tab strip, and the dialog is named after it.
 * Portalled to the body: the headers that open it are stacking contexts of
 * their own, which would hold the overlay under the board.
 */

export interface SessionTool {
  id: string;
  label: string;
  icon: string;
  render: () => React.ReactNode;
}

interface Props {
  tools: SessionTool[];
  initialToolId?: string;
  onClose: () => void;
}

const TAB = 'flex items-center gap-1.5 rounded-t-lg px-3 py-2 text-sm font-semibold transition';
const TAB_ON = 'bg-white text-indigo-700 border border-b-white border-slate-200 -mb-px';
const TAB_OFF = 'text-slate-600 hover:text-slate-900 hover:bg-slate-100';

const SessionToolsDialog: React.FC<Props> = ({ tools, initialToolId, onClose }) => {
  const { t } = useTranslation();
  const baseId = useId().replace(/:/g, '');
  const [activeId, setActiveId] = useState(initialToolId ?? tools[0]?.id);
  const active = tools.find((tool) => tool.id === activeId) ?? tools[0];
  if (!active) return null;
  const tabbed = tools.length > 1;
  const titleId = `${baseId}-title`;

  // Arrow keys move between tabs, as a tab list does (WAI-ARIA tabs pattern).
  const onTabKey = (event: React.KeyboardEvent, index: number) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const next = tools[(index + (event.key === 'ArrowRight' ? 1 : tools.length - 1)) % tools.length];
    setActiveId(next.id);
    document.getElementById(`${baseId}-tab-${next.id}`)?.focus();
  };

  return createPortal(
    <ModalDialog labelledBy={titleId} onClose={onClose} panelClassName={`${DIALOG_PANEL} max-w-2xl max-h-[90vh] flex flex-col`}>
      <div className="flex items-start justify-between gap-4 px-5 sm:px-6 pt-5 pb-3">
        <h2 id={titleId} className={`${DIALOG_TITLE} flex items-center gap-2`}>
          <span className="material-symbols-outlined text-indigo-700" aria-hidden="true">{tabbed ? 'construction' : active.icon}</span>
          {tabbed ? t('agreements.tools.title') : active.label}
        </h2>
        <button type="button" onClick={onClose} className={ICON_BUTTON} aria-label={t('agreements.session.close')}>
          <span className="material-symbols-outlined" aria-hidden="true">close</span>
        </button>
      </div>
      {tabbed && (
        <div role="tablist" aria-labelledby={titleId} className="flex gap-1 border-b border-slate-200 px-5 sm:px-6">
          {tools.map((tool, index) => (
            <button
              key={tool.id}
              id={`${baseId}-tab-${tool.id}`}
              type="button"
              role="tab"
              aria-selected={tool.id === active.id}
              aria-controls={`${baseId}-panel`}
              tabIndex={tool.id === active.id ? 0 : -1}
              onClick={() => setActiveId(tool.id)}
              onKeyDown={(event) => onTabKey(event, index)}
              className={`${TAB} ${tool.id === active.id ? TAB_ON : TAB_OFF}`}
            >
              <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">{tool.icon}</span>
              {tool.label}
            </button>
          ))}
        </div>
      )}
      <div
        id={`${baseId}-panel`}
        className="overflow-y-auto px-5 sm:px-6 pb-6 pt-2"
        {...(tabbed ? { role: 'tabpanel', 'aria-labelledby': `${baseId}-tab-${active.id}` } : {})}
      >
        {active.render()}
      </div>
    </ModalDialog>,
    document.body
  );
};

export default SessionToolsDialog;
