import React from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import type { PanelSection, SessionToolView } from './tools/sessionToolsContext';
import type { ToolId } from './tools/sessionToolsNews';
import { NEWS_BADGE } from './tools/SessionToolsButton';

/**
 * The side panel's rail (docs/agents/session-tools.md, docs/agents/session-shared.md):
 * always drawn from lg at the panel's right edge, the drawer open or not. One
 * button per section (the participants, then each session tool), each its
 * icon over a short word that fits the rail in both languages
 * (e2e/i18n.spec.ts measures them), pressed (`aria-pressed`) for the section
 * the drawer shows, with a mark beside it so the state is never colour alone.
 * A tool's news is a badge on its corner, hidden from assistive technology,
 * and said in words in its name ("Agreements, 2 new"). While the drawer is
 * closed the rail's top carries "Expand panel", and while the participants
 * are not shown, the count of who is typing.
 */

interface Props {
  section: PanelSection | null;
  /** The session tools, absent for a panel drawn alone. */
  tools: SessionToolView[];
  onChoose: (section: PanelSection) => void;
  onExpand: () => void;
  /** "Expand panel": the panel focuses it once its drawer is collapsed. */
  expandRef?: React.Ref<HTMLButtonElement>;
  ringRef?: (target: ToolId) => (element: HTMLElement | null) => void;
  /** Who is typing, counted: drawn while the participants are not shown. */
  typing: { label: string; icon: string; count: number } | null;
}

const FOCUS_RING = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600';
// The participants' collapse button, the same size and look.
export const PANEL_TOGGLE = `shrink-0 w-8 h-8 grid place-items-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors ${FOCUS_RING}`;
// 80px: the widest word, "Agreements", is 67px in the wide fallback font at
// this size (DejaVu Sans, 11px medium) and 63px in Geist.
const ITEM = `relative w-full flex flex-col items-center gap-1 rounded-lg px-1 pt-2 pb-1.5 transition-colors ${FOCUS_RING}`;
const ITEM_ON = 'bg-indigo-50 text-indigo-700';
const ITEM_OFF = 'text-slate-600 hover:bg-slate-100 hover:text-slate-900';

const SessionPanelRail: React.FC<Props> = ({ section, tools, onChoose, onExpand, expandRef, ringRef, typing }) => {
  const { t, tp } = useTranslation();
  const items: { id: PanelSection; label: string; icon: string; news: number }[] = [
    { id: 'participants', label: t('phases.participants.rail'), icon: 'groups', news: 0 },
    ...tools.map((tool) => ({ id: tool.id, label: tool.label, icon: tool.icon, news: tool.news }))
  ];
  const expand = t('phases.participants.expand');
  return (
    <div data-testid="session-rail" className="w-20 shrink-0 flex flex-col border-l border-slate-200 bg-white">
      {/* The header's band, as tall as the drawer's: "Expand panel" while the
          drawer is closed, so the buttons below never move. */}
      <div className="shrink-0 border-b border-slate-200 py-3 flex justify-center">
        {section === null ? (
          <button ref={expandRef} type="button" onClick={onExpand} className={PANEL_TOGGLE} title={expand} aria-label={expand}>
            <span className="material-symbols-outlined text-xl! leading-none" aria-hidden="true">chevron_left</span>
          </button>
        ) : (
          <span className="h-8" aria-hidden="true" />
        )}
      </div>
      <div role="group" aria-label={t('agreements.tools.rail')} className="flex flex-col gap-1 p-1.5">
        {items.map((item) => {
          const pressed = section === item.id;
          return (
            <button
              key={item.id}
              ref={item.id === 'participants' ? undefined : ringRef?.(item.id)}
              type="button"
              aria-pressed={pressed}
              // With news, its word then the count in words, given whole: a
              // visually hidden span after the word is a box of its own
              // (absolutely placed), and Chromium read "Polls , 1 new".
              aria-label={item.news > 0 ? `${item.label}, ${tp('agreements.tools.news', item.news)}` : undefined}
              onClick={() => onChoose(item.id)}
              className={`${ITEM} ${pressed ? ITEM_ON : ITEM_OFF}`}
              data-rail-item={item.id}
            >
              {pressed && <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-indigo-600" aria-hidden="true" />}
              <span className="material-symbols-outlined text-xl! leading-none" aria-hidden="true">{item.icon}</span>
              <span className="text-[11px] font-medium leading-tight whitespace-nowrap" data-rail-label>{item.label}</span>
              {item.news > 0 && (
                <>
                  {/* axe reads the word and the badge's figure as one run of
                      text ("Polls1", a word the name lacks): a space keeps
                      them two. A flex box draws no run of spaces alone. */}
                  {' '}
                  <span className={`${NEWS_BADGE} top-0.5 right-2.5`} aria-hidden="true" data-testid="rail-badge">{item.news}</span>
                </>
              )}
            </button>
          );
        })}
      </div>
      {/* Counts who is typing, never names them; outside the buttons, so
          their names stay their words. Last on the rail: it comes and goes
          under nothing a click aims at. */}
      {typing && typing.count > 0 && (
        <div
          data-testid="typing-now-rail"
          role="img"
          aria-label={typing.label}
          title={typing.label}
          className="flex flex-col items-center gap-0.5 py-2.5 text-indigo-700"
        >
          <span className="material-symbols-outlined text-base! leading-none" aria-hidden="true">{typing.icon}</span>
          <span className="font-mono text-xs font-semibold leading-4 tabular-nums">{typing.count}</span>
        </div>
      )}
    </div>
  );
};

export default SessionPanelRail;
