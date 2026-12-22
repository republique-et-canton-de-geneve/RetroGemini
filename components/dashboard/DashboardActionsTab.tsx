import React from 'react';
import { ActionItem, JiraStatus, Team, User } from '../../types';
import { actionImpactScore, actionImpactVoteCount } from '../../utils/actionImpact.js';
import StarRating from '../common/StarRating';
import { useTranslation } from '../../i18n/I18nContext';
import { localizeDecimal } from '../../i18n/formatNumber';
import { isActionImpactRatingEnabled } from '../session/closedActionsForRating';
import { ROTI_FOLLOW_UP_LINK_ID } from '../session/retroConstants';
import JiraActionControl from '../jira/JiraActionControl';
import JiraBatchButton from '../jira/JiraBatchButton';
import TeamActionsCsvButton from '../sessionExport/TeamActionsCsvButton';
import type { JiraActionKind } from '../jira/jiraAvailability';
import { entriesOf } from './storedEntries';
import {
  CARD,
  CHIP,
  FIELD_BOX,
  FILTER_PILL,
  FILTER_PILL_OFF,
  FILTER_PILL_ON,
  PRIMARY_BUTTON,
  SECTION_LABEL
} from './dashboardLook';

interface DashboardAction extends ActionItem {
  originRetro: string;
  contextText: string;
}

interface Props {
  team: Team;
  knownMembers: User[];
  actionFilter: 'OPEN' | 'CLOSED' | 'ALL';
  onActionFilterChange: (filter: 'OPEN' | 'CLOSED' | 'ALL') => void;
  newActionText: string;
  onNewActionTextChange: (value: string) => void;
  newActionAssignee: string;
  onNewActionAssigneeChange: (value: string) => void;
  onCreateAction: (event: React.FormEvent<HTMLFormElement>) => void;
  filteredActions: DashboardAction[];
  onToggleAction: (actionId: string) => void;
  onUpdateActionText: (actionId: string, text: string) => void;
  onUpdateAssignee: (actionId: string, assigneeId: string | null) => void;
  /** The team's Jira status; without one the list shows nothing of Jira. */
  jiraStatus?: JiraStatus | null;
  /** Who may create issues: facilitators, a rule of the screens (decision D1). */
  isFacilitator?: boolean;
  /** Who clicked, named in each issue's description. */
  requestedBy?: string;
  /** After a creation changed actions: read the team again, so the rows show it (finding A-6). */
  onJiraChanged?: () => void;
  /** After an answer saying the status the list holds is out of date. */
  onJiraStatusStale?: () => void;
}

const DashboardActionsTab: React.FC<Props> = ({
  team,
  knownMembers,
  actionFilter,
  onActionFilterChange,
  newActionText,
  onNewActionTextChange,
  newActionAssignee,
  onNewActionAssigneeChange,
  onCreateAction,
  filteredActions,
  onToggleAction,
  onUpdateActionText,
  onUpdateAssignee,
  jiraStatus = null,
  isFacilitator = false,
  requestedBy = '',
  onJiraChanged,
  onJiraStatusStale
}) => {
  // Derived from the team rather than taken as a prop: the switch already
  // travels with the record every call site passes, and a prop is one more
  // thing a future call site can forget to wire.
  const ratingEnabled = isActionImpactRatingEnabled(team);
  const { t, tp, locale } = useTranslation();

  // Where each action lives, for its Jira control. The Dashboard runs no live
  // session, so none is named in the request: the server patches the rows of
  // the sessions that hold the actions on its own.
  // Read as the record holds them (storedEntries.ts).
  const retroActionIds = new Set(entriesOf(team.retrospectives).flatMap((retro) => entriesOf(retro.actions).map((a) => a.id)));
  const healthCheckActionIds = new Set(entriesOf(team.healthChecks).flatMap((hc) => entriesOf(hc.actions).map((a) => a.id)));
  const jiraKindOf = (actionId: string): JiraActionKind =>
    retroActionIds.has(actionId) ? 'retro' : healthCheckActionIds.has(actionId) ? 'healthcheck' : 'backlog';

  // What the batch sends and previews: the listed actions as the team record
  // holds them, the copies the server builds each issue from. The shared
  // builder quotes the card from the record, and a stored `contextText` only
  // for a card that is gone; the rows above are display copies whose
  // `contextText` was made for this screen (the whole card, "Group: …" in the
  // reader's language), so for such a card a preview built from them would
  // not be what Jira receives (finding U-8). First copy of each id, in the
  // order the server looks: the backlog, the retros, the health checks.
  const recordActions = new Map<string, ActionItem>();
  [
    ...entriesOf(team.globalActions),
    ...entriesOf(team.retrospectives).flatMap((retro) => entriesOf(retro.actions)),
    ...entriesOf(team.healthChecks).flatMap((hc) => entriesOf(hc.actions))
  ].forEach((action) => {
    if (!recordActions.has(action.id)) recordActions.set(action.id, action);
  });
  const listedRecordActions = filteredActions.map((action) => recordActions.get(action.id) ?? action);

  return (
  <div className="max-w-4xl mx-auto">
    <form onSubmit={onCreateAction} className={`${CARD} mb-6 p-4`}>
      <h3 className={`${SECTION_LABEL} mb-2`}>{t('dashboard.actions.createTitle')}</h3>
      <div className="flex flex-col md:flex-row gap-2">
        <input
          type="text"
          placeholder={t('dashboard.actions.newPlaceholder')}
          className={`${FIELD_BOX} grow min-w-0`}
          value={newActionText}
          onChange={(e) => onNewActionTextChange(e.target.value)}
        />
        <select
          aria-label={t('dashboard.actions.newAssignee')}
          value={newActionAssignee}
          onChange={(e) => onNewActionAssigneeChange(e.target.value)}
          className={`${FIELD_BOX} text-sm min-w-[150px]`}
        >
          <option value="">{t('dashboard.actions.unassigned')}</option>
          {team.members.map((member) => (
            <option key={member.id} value={member.id}>
              {member.name}
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={!newActionText.trim()}
          className={`${PRIMARY_BUTTON} px-5 py-2`}
        >
          {t('dashboard.actions.add')}
        </button>
      </div>
    </form>

    {/* One toolbar row: the filters on the left, "Create in Jira (N)" over
        the open actions listed on the right, its reason note under it when
        the team cannot create yet (finding U-1). The note never moves the
        button (see JiraBatchButton). When the button renders nothing, the row
        holds the filters alone, so a deployment without Jira keeps its
        layout. */}
    <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="flex flex-wrap gap-2 text-sm font-medium">
        {(['OPEN', 'CLOSED', 'ALL'] as const).map((filter) => (
          <button
            key={filter}
            onClick={() => onActionFilterChange(filter)}
            aria-pressed={actionFilter === filter}
            className={`${FILTER_PILL} ${actionFilter === filter ? FILTER_PILL_ON : FILTER_PILL_OFF}`}
          >
            {t(`dashboard.actions.filter.${filter}`)}
          </button>
        ))}
      </div>
      <JiraBatchButton
        actions={listedRecordActions}
        status={jiraStatus}
        teamId={team.id}
        isFacilitator={isFacilitator}
        kind="backlog"
        team={team}
        requestedBy={requestedBy}
        onDone={() => onJiraChanged?.()}
        onStatusStale={onJiraStatusStale}
      />
    </div>

    <div className={`${CARD} overflow-hidden`}>
      {filteredActions.length === 0 ? (
        <div className="text-center text-slate-600 py-10">{t('dashboard.actions.empty')}</div>
      ) : (
        filteredActions.map((action) => (
          <div key={action.id} className="flex flex-wrap sm:flex-nowrap items-center gap-y-2 px-4 py-3.5 border-b border-slate-200 last:border-0 hover:bg-slate-50 group">
            {/* The done toggle and the text are one item of the row, which
                never wraps, so the toggle stays on its action's line. At
                least 16rem together (12rem of text), or the row's whole width
                on a narrower screen: on a phone the assignee goes under the
                text rather than squeeze it. With 12rem on the text alone, the
                text did not fit beside the toggle below about 338px either,
                and the toggle took a line of its own above it. */}
            <div className="flex items-center flex-1 min-w-[min(16rem,100%)]">
              <button
                onClick={() => onToggleAction(action.id)}
                className={`mr-3 inline-flex items-center justify-center w-9 h-9 shrink-0 rounded-lg hover:bg-emerald-50 transition ${action.done ? 'text-emerald-700' : 'text-slate-500 hover:text-emerald-700'}`}
                aria-label={action.done ? t('dashboard.actions.markNotDone') : t('dashboard.actions.markDone')}
              >
                <span className="material-symbols-outlined text-2xl" aria-hidden="true">
                  {action.done ? 'check_circle' : 'radio_button_unchecked'}
                </span>
              </button>
              <div className="flex-1 min-w-0 mr-4">
                <input
                  // Fixed text, never the action: the value says which one.
                  aria-label={t('dashboard.actions.textLabel')}
                  defaultValue={action.text}
                  onBlur={(e) => onUpdateActionText(action.id, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                  }}
                  className={`w-full bg-transparent border border-transparent hover:border-slate-300 rounded-md px-2 py-1 focus:bg-white focus:border-indigo-600 focus:ring-4 focus:ring-indigo-600/15 outline-hidden transition font-medium ${action.done ? 'line-through text-slate-500' : 'text-slate-900'}`}
                />
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs mt-1 px-2 empty:hidden">
                  {action.linkedTicketId === ROTI_FOLLOW_UP_LINK_ID && (
                    <span className={`${CHIP} bg-amber-50 text-amber-800`}>
                      {t('dashboard.actions.retroImprovement')}
                    </span>
                  )}
                  {action.originRetro !== 'Dashboard' && (
                    // slate-700 on this slate-100 chip: 8.64:1 (slate-500 would read there too, at 4.66:1).
                    <span className={`${CHIP} bg-slate-100 text-slate-700`}>{action.originRetro}</span>
                  )}
                  {action.contextText && (
                    <span className="text-indigo-700 italic truncate max-w-[200px]" title={action.contextText}>
                      {t('dashboard.actions.context', { text: action.contextText })}
                    </span>
                  )}
                  {/* What the team said this action was worth. Only on a closed
                      action that was actually rated: an open action has not been
                      put to anyone, and a closed one with no votes must show
                      nothing rather than a zero. `role="img"` so the pill is one
                      phrase to a screen reader instead of a star row plus a loose
                      number. */}
                  {(() => {
                    if (!ratingEnabled || !action.done) return null;
                    const score = actionImpactScore(action);
                    if (score == null) return null;
                    const votes = actionImpactVoteCount(action);
                    const rounded = localizeDecimal(String(Math.round(score * 10) / 10), locale);
                    return (
                      <span
                        role="img"
                        aria-label={tp('dashboard.actions.impactAria', votes, { score: rounded })}
                        data-testid="action-impact-score"
                        title={tp('dashboard.actions.impactTitle', votes)}
                        className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5"
                      >
                        <StarRating value={score} starClassName="w-3 h-3" />
                        <span className="font-semibold tabular-nums text-slate-700">{rounded}/3</span>
                      </span>
                    );
                  })()}
                </div>
                {/* The action's issue, or "Create in Jira" for a facilitator.
                    Hidden when the control renders nothing. */}
                <div className="mt-1 px-2 empty:hidden">
                  <JiraActionControl
                    action={action}
                    status={jiraStatus}
                    teamId={team.id}
                    isFacilitator={isFacilitator}
                    kind={jiraKindOf(action.id)}
                    requestedBy={requestedBy}
                    team={team}
                    onCreated={() => onJiraChanged?.()}
                    onStatusStale={onJiraStatusStale}
                  />
                </div>
              </div>
            </div>
            <div className="flex items-center ml-12 sm:ml-0">
              {action.assigneeId && !team.members.some((member) => member.id === action.assigneeId) && (
                (() => {
                  const archived = knownMembers.find((member) => member.id === action.assigneeId);
                  if (!archived) return null;
                  return (
                    <select
                      aria-label={t('dashboard.actions.assigneeFor', { text: action.text })}
                      value={action.assigneeId || ''}
                      onChange={(e) => onUpdateAssignee(action.id, e.target.value || null)}
                      className="max-w-[12rem] text-xs font-medium border border-amber-600 rounded-lg px-2 py-1.5 bg-amber-50 text-amber-800 hover:border-amber-700 focus:border-indigo-600 focus:ring-4 focus:ring-indigo-600/15 outline-hidden transition"
                    >
                      <option value={archived.id}>{t('dashboard.actions.removedMember', { name: archived.name })}</option>
                      {team.members.map((member) => (
                        <option key={member.id} value={member.id}>
                          {member.name}
                        </option>
                      ))}
                      <option value="">{t('dashboard.actions.unassigned')}</option>
                    </select>
                  );
                })()
              )}
              {!action.assigneeId || team.members.some((member) => member.id === action.assigneeId) ? (
                <select
                  aria-label={t('dashboard.actions.assigneeFor', { text: action.text })}
                  value={action.assigneeId || ''}
                  onChange={(e) => onUpdateAssignee(action.id, e.target.value || null)}
                  className="max-w-[12rem] text-xs font-medium border border-slate-400 rounded-lg px-2 py-1.5 bg-white text-slate-700 hover:border-slate-500 focus:border-indigo-600 focus:ring-4 focus:ring-indigo-600/15 outline-hidden transition"
                >
                  <option value="">{t('dashboard.actions.unassigned')}</option>
                  {team.members.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.name}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>
          </div>
        ))
      )}
    </div>
    {/* Every action of the team, open and closed whatever the filter, as a
        CSV file (docs/agents/export-share.md). Under the list: the toolbar
        row above keeps its filters and its Jira button alone. */}
    <div className="mt-3 flex justify-end">
      <TeamActionsCsvButton team={team} />
    </div>
  </div>
  );
};

export default DashboardActionsTab;
