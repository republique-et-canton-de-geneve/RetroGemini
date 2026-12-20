import React from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import { createTranslator } from '../../i18n/translate';
import { toLanguage } from '../../i18n/languages';
import { ActionImpactVote, ActionItem, RetroSession, Team, User } from '../../types';
import { dataService } from '../../services/dataService';
import { ticketQuote } from '../../utils/textCut';
import ClosedActionsRating from './ClosedActionsRating';
import { AgreementsReminder } from './agreements/SessionAgreementLists';

interface Props {
  team: Team;
  session: RetroSession;
  currentUser: User;
  participants: User[];
  isFacilitator: boolean;
  reviewActionIds: string[];
  setPhase: (phase: string) => void;
  applyActionUpdate: (actionId: string, updater: (action: ActionItem) => void, actionOverride?: ActionItem) => void;
  assignableMembers: User[];
  buildActionContext: (action: ActionItem, team: Team) => string;
  setRefreshTick: React.Dispatch<React.SetStateAction<number>>;
  /** True while the team has the impact rating switched on. */
  ratingEnabled: boolean;
  /** Facilitator only, once per team: points at the off switch in Team Settings. */
  showRatingNotice: boolean;
  onRateAction: (actionId: string, vote: ActionImpactVote | null) => void;
  /** Postpone this action to the next retrospective, or put it back. */
  onToggleDeferRating: (actionId: string) => void;
  onRateNow: (action: ActionItem) => void;
  onToggleImpactReveal: () => void;
  onDismissRatingNotice: () => void;
}

const OpenActionsPhase: React.FC<Props> = ({
  team,
  session,
  currentUser,
  participants,
  isFacilitator,
  reviewActionIds,
  setPhase,
  applyActionUpdate,
  assignableMembers,
  buildActionContext,
  setRefreshTick,
  ratingEnabled,
  showRatingNotice,
  onRateAction,
  onToggleDeferRating,
  onRateNow,
  onToggleImpactReveal,
  onDismissRatingNotice
}) => {
  const { t } = useTranslation();
  // The "Re: …" context is content: every participant reads it in the retro's
  // template language, as Session.tsx writes it, not in their own interface
  // language — otherwise two people in one retro see two different lines.
  const contentT = createTranslator(toLanguage(session.templateLanguage, 'en'));
  const currentTeam = dataService.getTeam(team.id) || team;

  // Union of the synced snapshot and the ids captured at phase entry: a
  // degenerate snapshot (e.g. a lost write race that left it with only the
  // toggled action) must never hide the other open actions of the review.
  const snapshotIds = (session.openActionsSnapshot || []).map((action) => action.id);
  const actionIds = [...new Set([...snapshotIds, ...reviewActionIds])];

  // Build a lookup from the synced session snapshot so participants see
  // real-time changes made by the facilitator (done status, assignee).
  const snapshotMap = new Map(
    (session.openActionsSnapshot || []).map(a => [a.id, a])
  );

  const actionsFromTeam = [
    ...currentTeam.globalActions.filter((action) => actionIds.includes(action.id)),
    ...currentTeam.retrospectives.flatMap((retro) =>
      retro.actions.filter((action) => actionIds.includes(action.id) && action.type !== 'proposal')
    )
  ].map((action) => {
    const snapshot = snapshotMap.get(action.id);
    return {
      ...action,
      done: snapshot ? snapshot.done : action.done,
      assigneeId: snapshot ? snapshot.assigneeId : action.assigneeId,
      contextText: buildActionContext(action, currentTeam)
    };
  });

  const uniqueActions = Array.from(new Map(actionsFromTeam.map((item) => [item.id, item])).values());

  return (
    <div className="flex flex-col h-full bg-slate-50">
      <div className="bg-white border-b border-slate-200 px-6 py-3 flex justify-between items-center shrink-0">
        <h2 className="font-semibold tracking-tight text-slate-900 text-lg">{t('phases.openActions.title')}</h2>
        {isFacilitator && (
          <button
            onClick={() => setPhase('BRAINSTORM')}
            className="bg-indigo-600 text-white px-4 py-2 rounded-lg font-semibold text-sm hover:bg-indigo-700 btn-brand-glow transition"
          >
            {t('phases.shared.nextPhase')}
          </button>
        )}
      </div>
      <div className="p-8 max-w-4xl mx-auto w-full">
        {ratingEnabled && (session.closedActionsSnapshot?.length ?? 0) > 0 && (
          <h3 className="font-semibold text-slate-900 mb-3">{t('phases.openActions.listTitle')}</h3>
        )}
        <div className="bg-white rounded-xl shadow-xs border border-slate-200 overflow-hidden">
          {uniqueActions.length === 0 ? (
            <div className="p-8 text-center text-slate-500">{t('phases.openActions.empty')}</div>
          ) : (
            uniqueActions.map((action) => {
              let contextText = '';
              for (const retro of currentTeam.retrospectives) {
                if (action.linkedTicketId) {
                  const ticket = retro.tickets.find((item) => item.id === action.linkedTicketId);
                  if (ticket) {
                    contextText = contentT('phases.actions.contextTicket', { text: ticketQuote(ticket.text) });
                    break;
                  }
                  const group = retro.groups.find((item) => item.id === action.linkedTicketId);
                  if (group) {
                    contextText = contentT('phases.actions.contextGroup', { title: group.title });
                    break;
                  }
                }
              }

              return (
                <div
                  key={action.id}
                  data-testid="open-action-row"
                  className={`p-4 border-b border-slate-100 last:border-0 flex items-center justify-between group hover:bg-slate-50 ${action.done ? 'bg-emerald-50/60' : ''}`}
                >
                  <div className="flex items-center grow mr-4">
                    <button
                      data-testid="toggle-open-action-done"
                      disabled={!isFacilitator}
                      onClick={() => {
                        if (!isFacilitator) return;
                        dataService.toggleGlobalAction(team.id, action.id);
                        applyActionUpdate(action.id, (item) => {
                          item.done = !item.done;
                        }, action);
                        setRefreshTick((tick) => tick + 1);
                      }}
                      // A participant cannot tick it, but still reads its state:
                      // the circle keeps its measured colour rather than fading.
                      className={`mr-3 rounded-full transition disabled:cursor-not-allowed ${action.done ? 'text-emerald-600' : 'text-slate-500 enabled:hover:text-emerald-600'}`}
                      aria-label={action.done ? t('phases.actions.markNotDone') : t('phases.actions.markDone')}
                    >
                      <span className="material-symbols-outlined text-2xl" aria-hidden="true">
                        {action.done ? 'check_circle' : 'radio_button_unchecked'}
                      </span>
                    </button>
                    <div className="flex flex-col">
                      <span
                        className={`font-medium ${action.done ? 'text-emerald-800 line-through decoration-emerald-300' : 'text-slate-800'}`}
                      >
                        {action.text}
                      </span>
                      {contextText && <span className="text-xs text-indigo-600 italic mt-0.5">{contextText}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {/* An action ticked off right now belongs to the *next*
                        retro's round: its effects are not observable yet. This
                        is the override for the one that was actually finished
                        weeks ago and is only being recorded today. */}
                    {ratingEnabled && isFacilitator && action.done && (
                      <button
                        onClick={() => onRateNow(action)}
                        data-testid="rate-now"
                        className="text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 rounded-lg px-2.5 py-1 transition"
                        title={t('phases.openActions.rateNowTitle')}
                      >
                        {t('phases.openActions.rateNow')}
                      </button>
                    )}
                    <select
                      aria-label={t('phases.actions.assignee', { text: action.text })}
                      value={action.assigneeId || ''}
                      disabled={!isFacilitator}
                      onChange={(event) => {
                        const updated = { ...action, assigneeId: event.target.value || null };
                        dataService.updateGlobalAction(team.id, updated);
                        applyActionUpdate(action.id, (item) => {
                          item.assigneeId = updated.assigneeId;
                        }, action);
                        setRefreshTick((tick) => tick + 1);
                      }}
                      className="text-xs border border-slate-400 rounded-lg px-2 py-1.5 bg-white text-slate-900 outline-hidden focus:border-indigo-600 focus:ring-4 focus:ring-indigo-600/15 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600"
                    >
                      <option value="">{t('phases.shared.unassigned')}</option>
                      {assignableMembers.map((member) => (
                        <option key={member.id} value={member.id}>
                          {member.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <AgreementsReminder session={session} teamAgreements={team.agreements} />

        {ratingEnabled && (
          <ClosedActionsRating
            session={session}
            currentUser={currentUser}
            isFacilitator={isFacilitator}
            participants={participants}
            showNotice={showRatingNotice}
            onRate={onRateAction}
            onToggleDefer={onToggleDeferRating}
            onToggleReveal={onToggleImpactReveal}
            onDismissNotice={onDismissRatingNotice}
          />
        )}
      </div>
    </div>
  );
};

export default OpenActionsPhase;
