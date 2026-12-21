import React from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import { localizeDecimal } from '../../i18n/formatNumber';
import { RetroSession, User } from '../../types';
import RotiFollowUpActions, { type RotiFollowUpJira } from './RotiFollowUpActions';
import { isAnonymousSession } from './sessionAvatars';
import SessionExportPanel from '../sessionExport/SessionExportPanel';

// The average keeps its one-decimal `toFixed` rounding, so English output is
// unchanged; only the decimal mark follows the reader's locale ("3,5" in fr-CH).
const formatAverage = (value: number, locale: string): string => localizeDecimal(value.toFixed(1), locale);

interface Props {
  session: RetroSession;
  currentUser: User;
  participantsCount: number;
  isFacilitator: boolean;
  updateSession: (updater: (session: RetroSession) => void) => void;
  assignableMembers: User[];
  handleVoteProposal: (actionId: string, vote: 'up' | 'down' | 'neutral') => void;
  handleAcceptProposal: (actionId: string, assigneeId?: string | null) => void;
  handleDeleteProposal: (actionId: string) => void;
  handleAddProposal: (topicId: string, proposalText?: string) => void;
  handleDirectAddAction: (topicId: string, proposalText?: string) => void;
  handleAssignAction: (actionId: string, assigneeId: string | null) => void;
  closeProposalText: string;
  setCloseProposalText: (value: string) => void;
  handleExit: () => void;
  /** The Jira control of each accepted follow-up action (RotiFollowUpActions). */
  jira?: RotiFollowUpJira;
}

const ClosePhase: React.FC<Props> = ({
  session,
  currentUser,
  participantsCount,
  isFacilitator,
  updateSession,
  assignableMembers,
  handleVoteProposal,
  handleAcceptProposal,
  handleDeleteProposal,
  handleAddProposal,
  handleDirectAddAction,
  handleAssignAction,
  closeProposalText,
  setCloseProposalText,
  handleExit,
  jira
}) => {
  const { t, locale } = useTranslation();
  const myRoti = session.roti[currentUser.id];
  // Votes from participants marked as having left the retro are not counted:
  // the close-out should never wait on someone who is gone.
  const leftSet = new Set(session.leftUsers ?? []);
  const activeVotes = Object.entries(session.roti).filter(([userId]) => !leftSet.has(userId));
  const votes: number[] = activeVotes.map(([, vote]) => vote);
  const voterCount = activeVotes.length;
  const average = votes.length ? formatAverage(votes.reduce((a, b) => a + b, 0) / votes.length, locale) : '-';
  const histogram = [1, 2, 3, 4, 5].map((value) => votes.filter((vote) => vote === value).length);
  const maxVal = Math.max(...histogram, 1);
  const showVoteTypes = session.settings.showParticipantVotes ?? false;

  return (
    // Scrolls on its own, so positioned: the containing block of the Jira
    // control's `sr-only` status on an accepted follow-up action. With none,
    // theirs was the phase's own box (#phase-scroller), which then scrolled
    // too, a second scrollbar beside this one (__tests__/phaseScrollBoxes.test.ts).
    <div className="relative flex flex-col h-full p-8 bg-slate-900 text-white overflow-y-auto">
      <h1 className="text-3xl font-semibold tracking-tight mb-2 text-center">{t('phases.close.title')}</h1>
      <p className="text-slate-300 mb-8 text-center">{t('phases.close.thanks')}</p>

      <div className="bg-slate-800 p-8 rounded-2xl border border-slate-700 max-w-5xl w-full text-center mx-auto">
        <h3 className="text-xl font-semibold mb-6">{t('phases.close.rotiTitle')}</h3>
        <div className="flex justify-center space-x-2 mb-8">
          {[1, 2, 3, 4, 5].map((score) => (
            <button
              key={score}
              onClick={() => updateSession((draft) => {
                draft.roti[currentUser.id] = score;
              })}
              aria-pressed={myRoti === score}
              // The score chosen takes the brand's fill and a light ring, which
              // says it apart from the others without colour; it no longer
              // grows. `rounded-full` stays: the e2e flows find the five by it.
              className={`w-10 h-10 rounded-full font-mono font-bold transition ${myRoti === score ? 'bg-indigo-600 text-white ring-2 ring-indigo-300 ring-offset-2 ring-offset-slate-800' : 'bg-slate-700 text-slate-200 hover:bg-slate-600 hover:text-white'}`}
            >
              {score}
            </button>
          ))}
        </div>

        {!session.settings.revealRoti ? (
          <div className="mb-4">
            <div className="text-slate-300 font-semibold tabular-nums mb-4">
              {t('phases.close.membersVoted', { voted: voterCount, total: participantsCount })}
            </div>
            {isFacilitator && (
              <button
                onClick={() =>
                  updateSession((draft) => {
                    draft.settings.revealRoti = true;
                  })
                }
                className="text-indigo-300 hover:text-white font-semibold underline rounded-sm"
              >
                {t('phases.shared.revealResults')}
              </button>
            )}
          </div>
        ) : (
          <div className="mt-6">
            <div className="flex items-end justify-center h-24 space-x-3 mb-2">
              {histogram.map((count, index) => (
                <div key={index} className="flex flex-col items-center justify-end h-full">
                  {count > 0 && <span className="text-xs font-mono font-semibold mb-1">{count}</span>}
                  {/* An empty score keeps a stub in a dark token, not a fade: drawn
                      as the health check's close draws it (healthCheckLook.test.tsx). */}
                  <div
                    className={`w-8 rounded-t-md relative motion-safe:transition-all motion-safe:duration-500 ${count > 0 ? 'bg-indigo-500' : 'bg-slate-600'}`}
                    style={{ height: count > 0 ? `${(count / maxVal) * 100}%` : '4px' }}
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-center space-x-3 text-xs font-mono text-slate-300 border-t border-slate-700 pt-1">
              {[1, 2, 3, 4, 5].map((value) => (
                <div key={value} className="w-8">
                  {value}
                </div>
              ))}
            </div>
            <div className="mt-4 text-2xl font-bold tabular-nums text-indigo-300">{average} / 5</div>
          </div>
        )}

        {session.settings.revealRoti && (
          <RotiFollowUpActions
            actions={session.actions}
            participants={session.participants || []}
            leftUserIds={session.leftUsers}
            currentUserId={currentUser.id}
            isFacilitator={isFacilitator}
            assignableMembers={assignableMembers}
            showVoteTypes={showVoteTypes}
            anonymous={isAnonymousSession(session)}
            proposalText={closeProposalText}
            onProposalTextChange={setCloseProposalText}
            onVoteProposal={handleVoteProposal}
            onAcceptProposal={handleAcceptProposal}
            onDeleteProposal={handleDeleteProposal}
            onAddProposal={handleAddProposal}
            onDirectAddAction={handleDirectAddAction}
            onAssignAction={handleAssignAction}
            jira={jira}
          />
        )}
      </div>

      <SessionExportPanel kind="retrospective" session={session} currentUser={currentUser} isFacilitator={isFacilitator} tone="dark" />

      <div className="mx-auto">
        {/* Named after where the exit leads, which App decides by the team
            role: the team's facilitator seat goes back to the dashboard,
            anyone else (the member a session names included) leaves the team. */}
        {currentUser.role === 'facilitator' ? (
          <button onClick={handleExit} className="mt-8 bg-white text-slate-900 px-8 py-3 rounded-lg font-semibold hover:bg-slate-200 transition">
            {t('phases.close.returnToDashboard')}
          </button>
        ) : (
          <button onClick={handleExit} className="mt-8 bg-white text-slate-900 px-8 py-3 rounded-lg font-semibold hover:bg-slate-200 transition">
            {t('phases.close.leave')}
          </button>
        )}
      </div>
    </div>
  );
};

export default ClosePhase;
