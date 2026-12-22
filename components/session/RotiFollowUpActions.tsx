import React from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import { ActionItem, JiraLink, User } from '../../types';
import JiraActionControl from '../jira/JiraActionControl';
import type { JiraActionKind } from '../jira/jiraAvailability';
import type { PreviewSession, PreviewTeam } from '../jira/jiraIssuePreview';
import { useJiraStatus } from '../jira/useJiraStatus';
import ProposalActionRow from './ProposalActionRow';
import ProposalCheck from './ProposalCheck';
import { ROTI_FOLLOW_UP_LINK_ID } from './retroConstants';

/**
 * What the Jira control of an accepted follow-up action needs (54.0). An
 * action accepted here comes after the Review step, where the session's
 * actions were sent to Jira: without a control of its own it stayed out of
 * Jira, unless the facilitator went back to Review for it. Both screens pass
 * it; without it the rows draw no Jira control.
 */
export interface RotiFollowUpJira {
  teamId: string;
  sessionId: string;
  kind: Exclude<JiraActionKind, 'backlog'>;
  /** Who clicked, named in the issue's description. */
  requestedBy: string;
  /** The team record the dialog previews from (the sub-task modes open it). */
  team: PreviewTeam;
  /** The retrospective or health check on screen. */
  session: PreviewSession;
  /** Whether the session is connected: each change reads the team's Jira status again (finding U-9). */
  isLive: boolean;
  /**
   * The action's link as this screen knows it, from whichever copy knows it
   * (jiraLinkMerge.ts): the browser that clicked learns a key in its cache
   * before the server's patch of the live session reaches it.
   */
  linkOf?: (action: ActionItem) => JiraLink | undefined;
  /** After an answer that changed an action or its session's parent issue: refresh the screen. */
  onCreated: () => void;
}

interface Props {
  actions: ActionItem[];
  participants: User[];
  /** Participants marked as having left the retro — excluded from expected voters */
  leftUserIds?: string[];
  currentUserId: string;
  isFacilitator: boolean;
  assignableMembers: User[];
  showVoteTypes: boolean;
  /** An anonymous session (`isAnonymousSession`): the vote's progress names no one. */
  anonymous: boolean;
  proposalText: string;
  onProposalTextChange: (value: string) => void;
  onVoteProposal: (actionId: string, vote: 'up' | 'down' | 'neutral') => void;
  onAcceptProposal: (actionId: string, assigneeId?: string | null) => void;
  onDeleteProposal: (actionId: string) => void;
  onAddProposal: (topicId: string, proposalText?: string) => void;
  onDirectAddAction: (topicId: string, proposalText?: string) => void;
  onAssignAction: (actionId: string, assigneeId: string | null) => void;
  jira?: RotiFollowUpJira;
}

// The action with the link the screen knows, the very object when that
// changes nothing.
const withJiraLink = (action: ActionItem, link: JiraLink | undefined): ActionItem =>
  link === undefined || link === action.jira ? action : { ...action, jira: link };

const RotiFollowUpActions: React.FC<Props> = ({
  actions,
  participants,
  leftUserIds,
  currentUserId,
  isFacilitator,
  assignableMembers,
  showVoteTypes,
  anonymous,
  proposalText,
  onProposalTextChange,
  onVoteProposal,
  onAcceptProposal,
  onDeleteProposal,
  onAddProposal,
  onDirectAddAction,
  onAssignAction,
  jira
}) => {
  const { t } = useTranslation();
  // Read as the follow-up shows (the ROTI's reveal) and on every connection
  // change, as the Review step reads it; never while there is no team.
  const { status: jiraStatus, refresh: refreshJiraStatus } = useJiraStatus(jira?.teamId ?? null, { refreshKey: jira?.isLive });
  const rotiProposals = actions.filter(
    (action) => action.linkedTicketId === ROTI_FOLLOW_UP_LINK_ID && action.type === 'proposal'
  );
  const rotiAcceptedActions = actions.filter(
    (action) => action.linkedTicketId === ROTI_FOLLOW_UP_LINK_ID && action.type === 'new'
  );

  return (
    <div className="mt-8 text-left">
      <div className="mb-3">
        <h4 className="text-lg font-semibold text-white">{t('phases.rotiFollowUp.title')}</h4>
      </div>

      {rotiProposals.length > 0 && (
        <div className="mb-4">
          {rotiProposals.map((proposal) => (
            <ProposalActionRow
              key={proposal.id}
              proposal={proposal}
              participants={participants}
              leftUserIds={leftUserIds}
              currentUserId={currentUserId}
              isFacilitator={isFacilitator}
              // Nothing edits a follow-up's text: no onStartEdit, so it is
              // plain text, not a press that does nothing.
              isEditing={false}
              editText=""
              onEditTextChange={() => {}}
              onSaveEdit={() => {}}
              onCancelEdit={() => {}}
              onVote={(vote) => onVoteProposal(proposal.id, vote)}
              onAccept={() => onAcceptProposal(proposal.id, null)}
              onDelete={() => onDeleteProposal(proposal.id)}
              showVoteTypes={showVoteTypes}
              anonymous={anonymous}
              surface="dark"
            />
          ))}
        </div>
      )}

      {rotiAcceptedActions.length > 0 && (
        <div className="mb-4 space-y-2">
          {rotiAcceptedActions.map((action) => (
            <div
              key={action.id}
              data-proposal-state="accepted"
              className="bg-emerald-500/10 border border-emerald-400/40 rounded-lg p-3"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="text-sm text-emerald-100">
                  <span className="material-symbols-outlined text-sm align-middle mr-1" aria-hidden="true">check_circle</span>
                  {action.text}
                </div>
                {isFacilitator ? (
                  <select
                    aria-label={t('phases.rotiFollowUp.assignee', { text: action.text })}
                    value={action.assigneeId || ''}
                    onChange={(event) => onAssignAction(action.id, event.target.value || null)}
                    className="text-xs border border-slate-500 rounded-lg px-2 py-1.5 bg-slate-900 text-slate-100 outline-hidden focus:border-indigo-400 focus:ring-4 focus:ring-indigo-400/25"
                  >
                    <option value="">{t('phases.shared.unassigned')}</option>
                    {assignableMembers.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-xs text-slate-300">
                    {action.assigneeId
                      ? t('phases.rotiFollowUp.owner', {
                          name:
                            assignableMembers.find((member) => member.id === action.assigneeId)?.name ||
                            t('phases.rotiFollowUp.unknownOwner')
                        })
                      : t('phases.shared.unassigned')}
                  </span>
                )}
              </div>
              {/* The control the Review step draws on its rows, on this dark
                  card: "Create in Jira" for the facilitator, the issue for
                  everyone. Hidden while it renders nothing (no Jira, nothing
                  created), so the row keeps its height. */}
              {jira && (
                <div className="mt-2 empty:hidden">
                  <JiraActionControl
                    action={withJiraLink(action, jira.linkOf?.(action))}
                    status={jiraStatus}
                    teamId={jira.teamId}
                    isFacilitator={isFacilitator}
                    sessionId={jira.sessionId}
                    kind={jira.kind}
                    requestedBy={jira.requestedBy}
                    team={jira.team}
                    session={jira.session}
                    onCreated={jira.onCreated}
                    onStatusStale={() => { void refreshJiraStatus(); }}
                    surface="dark"
                  />
                </div>
              )}
              <ProposalCheck action={action} surface="dark" spacing="below" />
            </div>
          ))}
        </div>
      )}

      <div className="flex gap-2">
        <input
          type="text"
          // The placeholder is slate-400, which reads on this field's
          // slate-900 (not on the card's slate-800 around it).
          className="grow min-w-0 border border-slate-500 rounded-lg px-3 py-2 text-sm outline-hidden focus:border-indigo-400 focus:ring-4 focus:ring-indigo-400/25 bg-slate-900 text-white placeholder:text-slate-400"
          placeholder={t('phases.rotiFollowUp.placeholder')}
          value={proposalText}
          onChange={(event) => onProposalTextChange(event.target.value)}
          onKeyDown={(event) => event.key === 'Enter' && onAddProposal(ROTI_FOLLOW_UP_LINK_ID, proposalText)}
        />
        <button
          onClick={() => onAddProposal(ROTI_FOLLOW_UP_LINK_ID, proposalText)}
          className="bg-indigo-600 text-white px-4 rounded-lg font-semibold text-sm hover:bg-indigo-700 transition shrink-0"
        >
          {t('phases.shared.propose')}
        </button>
        {isFacilitator && (
          <button
            onClick={() => onDirectAddAction(ROTI_FOLLOW_UP_LINK_ID, proposalText)}
            className="bg-slate-700 text-white px-2.5 rounded-lg border border-slate-600 hover:bg-slate-600 transition shrink-0 flex items-center"
            title={t('phases.shared.directAccept')}
            aria-label={t('phases.shared.directAccept')}
          >
            <span className="material-symbols-outlined text-sm" aria-hidden="true">check</span>
          </button>
        )}
      </div>
    </div>
  );
};

export default RotiFollowUpActions;
