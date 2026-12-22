import React, { useId } from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import { PANEL_TOGGLE } from '../SessionPanelRail';
import type { SessionToolView } from './sessionToolsContext';

/**
 * A session tool in the side panel's drawer (docs/agents/session-tools.md):
 * its header (icon, title, "Collapse panel", as the participants' header) and
 * the tool's panel, scrolling inside. Wider than the participants' drawer
 * (20rem against 16rem): a poll's answers and a kudos' kinds need the room.
 * Its body is a size container, so the tool lays itself out by the drawer's
 * width (one column of kudos kinds, a poll card's narrow padding), as it does
 * by the dialog's.
 */

interface Props {
  tool: SessionToolView;
  onCollapse: () => void;
  /** "Collapse panel": the panel focuses it once the drawer is expanded. */
  collapseRef?: React.Ref<HTMLButtonElement>;
}

const SessionToolDrawer: React.FC<Props> = ({ tool, onCollapse, collapseRef }) => {
  const { t } = useTranslation();
  const headingId = `${useId().replace(/:/g, '')}-heading`;
  const collapse = t('phases.participants.collapse');
  return (
    <section
      aria-labelledby={headingId}
      data-testid="session-tool-drawer"
      data-tool={tool.id}
      className="w-80 min-h-0 flex flex-col bg-white border-l border-slate-200"
    >
      <div className="shrink-0 border-b border-slate-200 flex items-center justify-between gap-2 py-3 pl-4 pr-2.5">
        <h3 id={headingId} className="min-w-0 text-sm font-semibold leading-5 text-slate-900 flex items-center gap-2">
          <span className="material-symbols-outlined shrink-0 text-xl! leading-none text-slate-600" aria-hidden="true">{tool.icon}</span>
          {tool.label}
        </h3>
        <button ref={collapseRef} type="button" onClick={onCollapse} className={PANEL_TOGGLE} title={collapse} aria-label={collapse}>
          <span className="material-symbols-outlined text-xl! leading-none" aria-hidden="true">chevron_right</span>
        </button>
      </div>
      <div className="@container grow min-h-0 overflow-y-auto p-4">
        {tool.render()}
      </div>
    </section>
  );
};

export default SessionToolDrawer;
