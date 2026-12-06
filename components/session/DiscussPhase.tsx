import React from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import { RetroSession, User } from '../../types';
import { getTicketOriginColumn } from '../../utils/retroGrouping';
import { cardHue } from '../../utils/cardHue';
import { cardTones } from '../../utils/cardTones';
import { columnHue } from '../../utils/columnHue';
import { columnIconName } from '../iconPickerIcons';
import ProposalActionRow from './ProposalActionRow';
import ProposalNumber from './ProposalNumber';
import { numberTopicProposals } from './proposalNumbering';
import { sessionParticipants } from './sessionRoster';
import TicketOriginBadge from './TicketOriginBadge';
import ProposalReview, { ProposalReviewButton } from './ProposalReview';
import { buildActionReviewRequest, isReviewable, useActionReviews } from './actionReview';

interface DiscussItem {
  id: string;
  text: string;
  votes: number;
  uniqueVotes?: number; // Number of distinct participants who voted (differs from votes when multi-voting is allowed)
  type: 'group' | 'ticket';
  ref: any;
}

interface Props {
  session: RetroSession;
  currentUser: User;
  participantsCount: number;
  isFacilitator: boolean;
  sortedItems: DiscussItem[];
  activeDiscussTicket: string | null;
  setActiveDiscussTicket: (value: string | null) => void;
  updateSession: (updater: (session: RetroSession) => void) => void;
  handleToggleNextTopicVote: (topicId: string) => void;
  discussRefs: React.MutableRefObject<Record<string, HTMLDivElement | null>>;
  editingProposalId: string | null;
  editingProposalText: string;
  setEditingProposalText: (value: string) => void;
  handleSaveProposalEdit: (proposalId: string) => void;
  handleCancelProposalEdit: () => void;
  handleStartEditProposal: (proposalId: string, currentText: string) => void;
  handleDeleteProposal: (proposalId: string) => void;
  handleVoteProposal: (proposalId: string, vote: 'up' | 'down' | 'neutral') => void;
  handleAcceptProposal: (proposalId: string) => void;
  handleUndoAcceptProposal: (proposalId: string) => void;
  handleRejectProposal: (proposalId: string) => void;
  handleUndoRejectProposal: (proposalId: string) => void;
  handleAddProposal: (topicId: string) => void;
  newProposalText: string;
  setNewProposalText: (value: string) => void;
  handleDirectAddAction: (topicId: string) => void;
  /**
   * Report the current proposal draft so the live "is typing" cue tracks it,
   * with the field that holds it: the input goes when the facilitator moves the
   * focus to another topic, and a field React removes runs no blur, so the
   * session stops the cue once that field is gone. Reported on focus too, so a
   * person back in the field with a draft is listed from the focus on.
   */
  onProposalDraftChange?: (value: string, field?: HTMLElement) => void;
  /** Signal that the current user stopped editing a proposal (e.g. on blur) */
  onProposalActivityStop?: () => void;
  setPhase: (phase: string) => void;
  /** The facilitator may ask the AI to review a proposal still to decide (`actionReview.ts`). */
  aiEnabled?: boolean;
  /** Put an AI suggestion to the vote on a topic, as a proposal; the draft in the field is kept. */
  onProposeSuggestion?: (topicId: string, text: string) => void;
}

const DiscussPhase: React.FC<Props> = ({
  session,
  currentUser,
  participantsCount,
  isFacilitator,
  sortedItems,
  activeDiscussTicket,
  setActiveDiscussTicket,
  updateSession,
  handleToggleNextTopicVote,
  discussRefs,
  editingProposalId,
  editingProposalText,
  setEditingProposalText,
  handleSaveProposalEdit,
  handleCancelProposalEdit,
  handleStartEditProposal,
  handleDeleteProposal,
  handleVoteProposal,
  handleAcceptProposal,
  handleUndoAcceptProposal,
  handleRejectProposal,
  handleUndoRejectProposal,
  handleAddProposal,
  newProposalText,
  setNewProposalText,
  handleDirectAddAction,
  onProposalDraftChange,
  onProposalActivityStop,
  setPhase,
  aiEnabled = false,
  onProposeSuggestion
}) => {
  const { t, tp, tRich } = useTranslation();
  const showVoteTypes = session.settings.showParticipantVotes ?? false;
  // Participants marked as having left are excluded from every counter:
  // they are no longer expected to vote or to weigh in "move on" totals.
  const leftSet = new Set(session.leftUsers ?? []);
  // The people the board lists, where it finds a card's author.
  const people = sessionParticipants(session.participants, currentUser);
  const actionReviews = useActionReviews();
  // Closing a proposal's review goes back to its review button, or to the
  // proposal field once the proposal offers none (decided since). Only the
  // topic in focus shows its proposals, so one proposal field at a time.
  const reviewButtonRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});
  const proposalFieldRef = React.useRef<HTMLInputElement>(null);

  return (
    <div className="flex flex-col h-full overflow-hidden bg-slate-50">
      {/* Spaced with gaps, never a rule: the bar wraps on a phone, and a rule
          before "Show votes" then opened its own line (as the board's bar). */}
      <div className="bg-white border-b border-slate-200 px-4 md:px-6 py-3 flex flex-wrap justify-between items-center gap-x-4 gap-y-2 shadow-xs z-30 shrink-0">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h2 className="font-semibold tracking-tight text-slate-900 text-lg">{t('phases.discuss.title')}</h2>
          {isFacilitator && (
            <label className="flex items-center gap-1.5 cursor-pointer text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                className="w-4 h-4 accent-indigo-600"
                checked={showVoteTypes}
                onChange={(e) => updateSession((s) => { s.settings.showParticipantVotes = e.target.checked; })}
              />
              <span>{t('phases.discuss.showVotes')}</span>
            </label>
          )}
        </div>
        {isFacilitator && (
          <button
            onClick={() => setPhase('REVIEW')}
            className="bg-indigo-600 text-white px-4 py-2 rounded-lg font-semibold text-sm whitespace-nowrap hover:bg-indigo-700 btn-brand-glow enabled:active:bg-indigo-800 transition"
          >
            {t('phases.shared.nextPhase')}
          </button>
        )}
      </div>
      <div className="grow overflow-auto p-4 sm:p-6 max-w-4xl mx-auto w-full space-y-4">
        {sortedItems.map((item) => {
          const subItems = item.type === 'group' ? session.tickets.filter((ticket) => ticket.groupId === item.id) : [];
          // For groups, also match actions linked to member tickets (created before grouping)
          const linkedIds = new Set([item.id, ...subItems.map((t) => t.id)]);
          // One number per row of the topic's proposal list, so the room can say "proposal 5".
          const proposalNumbers = numberTopicProposals(session.actions, (id) => linkedIds.has(id));
          const nextTopicVotes = (session.discussionNextTopicVotes?.[item.id] || []).filter((id) => !leftSet.has(id));
          const nextTopicVotesCount = nextTopicVotes.length;
          const hasVotedNext = nextTopicVotes.includes(currentUser.id);
          const itemColumn = session.columns.find((column) => column.id === item.ref.colId);
          const itemOriginColumn = item.type === 'ticket' ? getTicketOriginColumn(item.ref, session.columns) : null;
          const uniqueVoters = item.uniqueVotes ?? item.votes;
          // Votes the current user placed here. Read straight off the topic
          // the card already renders, so nothing is added to the session state:
          // nothing to sync, nothing to restore after a reconnect.
          const myVotes = ((item.ref?.votes ?? []) as string[]).filter((voterId) => voterId === currentUser.id).length;
          // The topic is a card of the board, painted as the board paints it:
          // a soft tint of its hue, the words in the dark ink
          // (utils/cardTones.ts). A card takes the board's hue
          // (utils/cardHue.ts): the column it was written in first, or its
          // author's tone on a board coloured by author, never in an anonymous
          // session; every topic is read here. A group has many authors and no
          // column of origin: it takes its column's hue. None gives the white
          // card.
          const tones = cardTones(item.type === 'ticket'
            ? cardHue(item.ref, {
              columns: session.columns,
              settings: session.settings,
              author: people.find((person) => person.id === item.ref.authorId),
              readable: true
            })
            : columnHue(itemColumn));
          const isActive = activeDiscussTicket === item.id;
          // The topic's proposals, decided ones included, in creation order.
          const topicProposals = session.actions.filter((action) => proposalNumbers.has(action.id));

          return (
            <div
              ref={(element) => {
                discussRefs.current[item.id] = element;
              }}
              key={item.id}
              data-topic-id={item.id}
              // The topic in focus takes the brand's edge and halo over its
              // tint; the halo is a ring, so focusing a topic moves nothing.
              className={`bg-white rounded-xl border shadow-xs transition-shadow ${
                isActive
                  ? 'border-indigo-600 ring-4 ring-indigo-600/15'
                  : `border-slate-200 ${isFacilitator ? 'hover:shadow-md' : ''}`
              }`}
              style={tones ? { backgroundColor: tones.tint, ...(isActive ? {} : { borderColor: tones.line }) } : undefined}
            >
              <div
                className={`p-4 flex items-start ${isFacilitator ? 'cursor-pointer' : 'cursor-default'}`}
                onClick={() => {
                  if (!isFacilitator) return;
                  updateSession((draft) => {
                    draft.discussionFocusId = draft.discussionFocusId === item.id ? null : item.id;
                  });
                  setActiveDiscussTicket(activeDiscussTicket === item.id ? null : item.id);
                }}
              >
                <div className="grow min-w-0">
                  <div className="text-lg text-slate-900 font-medium mb-1 wrap-break-word">{item.text}</div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-semibold text-slate-600">
                    {myVotes > 0 && (
                      <span
                        data-testid="topic-my-votes"
                        title={t('phases.discuss.myVotesTitle', { count: myVotes })}
                        // Wraps on a phone, where "2 votes de votre part" on one
                        // line pushed the topic's controls out of its card.
                        className="inline-flex items-center gap-1 sm:whitespace-nowrap rounded-lg sm:rounded-full bg-indigo-600 px-2.5 py-0.5 text-xs font-semibold text-white"
                      >
                        <span className="material-symbols-outlined text-[13px] leading-none" aria-hidden="true">how_to_vote</span>
                        {tp('phases.discuss.myVotes', myVotes)}
                      </span>
                    )}
                    <span className="flex items-center tabular-nums text-indigo-700" data-testid="topic-total-votes">
                      <span className="material-symbols-outlined text-sm mr-1" aria-hidden="true">thumb_up</span> {tp('phases.discuss.totalVotes', item.votes)}
                    </span>
                    {!session.settings.oneVotePerTicket && (
                      <span
                        className="flex items-center tabular-nums text-indigo-700"
                        title={tp('phases.discuss.uniqueVotersTitle', uniqueVoters)}
                        data-testid="topic-unique-voters"
                      >
                        <span className="material-symbols-outlined text-sm mr-1" aria-hidden="true">group</span>
                        {tp('phases.discuss.uniqueVoters', uniqueVoters)}
                      </span>
                    )}
                    {item.type === 'group' && (
                      <span className="flex items-center">
                        <span className="material-symbols-outlined text-sm mr-1" aria-hidden="true">layers</span> {t('phases.discuss.group')}
                      </span>
                    )}
                    {itemColumn && (
                      <span className="flex items-center">
                        <span className="material-symbols-outlined text-sm mr-1" aria-hidden="true">{columnIconName(itemColumn.icon)}</span>
                        <span>{itemColumn.title}</span>
                      </span>
                    )}
                    {itemOriginColumn && <TicketOriginBadge column={itemOriginColumn} />}
                  </div>

                  {/* Each card of the group is its own small white card: as
                      lines of text, a card that wrapped read as two. A list,
                      so a screen reader says how many there are. */}
                  {item.type === 'group' && subItems.length > 0 && (
                    <ul className="mt-3 space-y-1.5" aria-label={t('phases.discuss.groupCards')}>
                      {subItems.map((sub) => {
                        const subOriginColumn = getTicketOriginColumn(sub, session.columns);
                        return (
                          <li key={sub.id} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 wrap-break-word">
                            {sub.text}
                            {subOriginColumn && (
                              <div className="mt-1.5">
                                <TicketOriginBadge column={subOriginColumn} />
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
                <button
                  onClick={(event) => {
                    event.stopPropagation();
                    handleToggleNextTopicVote(item.id);
                  }}
                  className={`ml-4 flex items-center space-x-2 px-3 py-2 rounded-lg border text-xs font-semibold transition shrink-0 ${hasVotedNext ? 'bg-indigo-100 text-indigo-800 border-indigo-600 ring-1 ring-indigo-600' : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-slate-50'}`}
                  title={t('phases.discuss.moveOnTitle', { voted: nextTopicVotesCount, total: participantsCount })}
                  aria-pressed={hasVotedNext}
                >
                  <span className="material-symbols-outlined text-sm" aria-hidden="true">fast_forward</span>
                  <span>{t('phases.discuss.moveOn')}</span>
                  {nextTopicVotesCount > 0 && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-semibold tabular-nums ${hasVotedNext ? 'bg-indigo-200 text-indigo-800' : 'bg-slate-100 text-slate-700'}`}
                    >
                      {nextTopicVotesCount}/{participantsCount}
                    </span>
                  )}
                </button>
                <div className="flex flex-col items-center shrink-0 ml-2">
                  <span className="material-symbols-outlined text-slate-600" aria-hidden="true">
                    {activeDiscussTicket === item.id ? 'expand_less' : 'expand_more'}
                  </span>
                  {activeDiscussTicket !== item.id && isFacilitator && (
                    // Wraps under the chevron on a phone, where one line ran
                    // past the card's edge.
                    <span className="text-xs leading-tight text-center text-indigo-700 font-medium max-w-20 sm:max-w-none sm:whitespace-nowrap">{t('phases.discuss.clickToDiscuss')}</span>
                  )}
                </div>
              </div>

              {activeDiscussTicket === item.id && (
                <div className="bg-slate-50 border-t border-slate-200 p-4 rounded-b-xl">
                  <div className="mb-4">
                    <h4 className="text-xs font-semibold tracking-wide text-slate-600 uppercase mb-2">{t('phases.discuss.proposals')}</h4>
                    {/* Single list in creation order: accepting or rejecting keeps each row in place */}
                    {topicProposals.map((action) => {
                        const number = proposalNumbers.get(action.id);
                        // The facilitator's AI review of this proposal, drawn in its
                        // card whatever its state: rejecting "Mieux communiquer"
                        // after "Not an action" keeps its suggestions on offer.
                        const review = isFacilitator ? actionReviews.reviews[action.id] : undefined;
                        const reviewBox = review && (
                          <ProposalReview
                            proposalText={action.text}
                            review={review}
                            onPropose={(index, text) => {
                              onProposeSuggestion?.(item.id, text);
                              actionReviews.markProposed(action.id, index);
                            }}
                            onClose={() => {
                              actionReviews.close(action.id);
                              (reviewButtonRefs.current[action.id] ?? proposalFieldRef.current)?.focus();
                            }}
                          />
                        );
                        if (action.type === 'new') {
                          return (
                            <div
                              key={action.id}
                              data-proposal-state="accepted"
                              className="text-sm bg-emerald-50 p-2.5 rounded-lg border border-emerald-200 text-emerald-800 mb-2"
                            >
                              <div className="flex items-center justify-between">
                                <span className="flex items-center min-w-0 wrap-break-word">
                                  {number !== undefined && <ProposalNumber number={number} />}
                                  <span className="material-symbols-outlined text-emerald-700 mr-2 text-sm shrink-0" aria-hidden="true">check_circle</span>
                                  <span>{t('phases.discuss.accepted', { text: action.text })}</span>
                                </span>
                                {isFacilitator && (
                                  <button
                                    onClick={() => handleUndoAcceptProposal(action.id)}
                                    className="ml-3 shrink-0 flex items-center p-0.5 rounded-md text-emerald-700 hover:text-emerald-900 hover:bg-emerald-100 transition"
                                    title={t('phases.discuss.undoAcceptTitle')}
                                    aria-label={t('phases.discuss.undoAccept')}
                                  >
                                    <span className="material-symbols-outlined text-sm" aria-hidden="true">undo</span>
                                  </button>
                                )}
                              </div>
                              {reviewBox}
                            </div>
                          );
                        }

                        if (action.rejected) {
                          return (
                            <div
                              key={action.id}
                              data-proposal-state="rejected"
                              className="text-sm bg-slate-100 p-2.5 rounded-lg border border-slate-200 text-slate-600 mb-2"
                            >
                              <div className="flex items-center justify-between">
                                <span className="flex items-center min-w-0 wrap-break-word">
                                  {number !== undefined && <ProposalNumber number={number} />}
                                  <span className="material-symbols-outlined text-slate-600 mr-2 text-sm shrink-0" aria-hidden="true">block</span>
                                  <span>
                                    {tRich('phases.discuss.rejected', {
                                      text: <span className="line-through">{action.text}</span>
                                    })}
                                  </span>
                                </span>
                                {isFacilitator && (
                                  <button
                                    onClick={() => handleUndoRejectProposal(action.id)}
                                    className="ml-3 shrink-0 flex items-center p-0.5 rounded-md text-slate-600 hover:text-slate-800 hover:bg-slate-200 transition"
                                    title={t('phases.discuss.undoRejectTitle')}
                                    aria-label={t('phases.discuss.undoReject')}
                                  >
                                    <span className="material-symbols-outlined text-sm" aria-hidden="true">undo</span>
                                  </button>
                                )}
                              </div>
                              {reviewBox}
                            </div>
                          );
                        }

                        return (
                          <ProposalActionRow
                            key={action.id}
                            proposal={action}
                            participants={session.participants || []}
                            leftUserIds={session.leftUsers}
                            currentUserId={currentUser.id}
                            isFacilitator={isFacilitator}
                            isEditing={editingProposalId === action.id}
                            editText={editingProposalText}
                            onEditTextChange={setEditingProposalText}
                            onStartEdit={() => handleStartEditProposal(action.id, action.text)}
                            onSaveEdit={() => handleSaveProposalEdit(action.id)}
                            onCancelEdit={handleCancelProposalEdit}
                            onVote={(vote) => handleVoteProposal(action.id, vote)}
                            onAccept={() => handleAcceptProposal(action.id)}
                            onReject={() => handleRejectProposal(action.id)}
                            onDelete={() => handleDeleteProposal(action.id)}
                            showVoteTypes={showVoteTypes}
                            number={number}
                            facilitatorTools={isFacilitator && aiEnabled && isReviewable(action) ? (
                              <ProposalReviewButton
                                ref={(element) => { reviewButtonRefs.current[action.id] = element; }}
                                loading={review?.status === 'loading'}
                                onClick={() => {
                                  void actionReviews.run(action.id, buildActionReviewRequest(
                                    session,
                                    item,
                                    item.type === 'group' ? subItems : [item.ref],
                                    action,
                                    topicProposals,
                                    sortedItems.filter((other) => other.id !== item.id).map((other) => other.text)
                                  ));
                                }}
                              />
                            ) : undefined}
                          >
                            {reviewBox}
                          </ProposalActionRow>
                        );
                      })}
                  </div>
                  <div className="flex gap-2">
                    <input
                      ref={proposalFieldRef}
                      type="text"
                      className="grow min-w-0 border border-slate-400 rounded-lg px-3 py-2 text-sm outline-hidden focus:border-indigo-600 focus:ring-4 focus:ring-indigo-600/15 bg-white text-slate-900 placeholder:text-slate-500"
                      placeholder={t('phases.discuss.proposePlaceholder')}
                      value={newProposalText}
                      onChange={(event) => {
                        setNewProposalText(event.target.value);
                        onProposalDraftChange?.(event.target.value, event.currentTarget);
                      }}
                      onFocus={(event) => onProposalDraftChange?.(event.currentTarget.value, event.currentTarget)}
                      onBlur={() => onProposalActivityStop?.()}
                      onKeyDown={(event) => event.key === 'Enter' && handleAddProposal(item.id)}
                    />
                    <button
                      onClick={() => handleAddProposal(item.id)}
                      className="bg-indigo-600 text-white px-4 rounded-lg font-semibold text-sm hover:bg-indigo-700 btn-brand-glow transition shrink-0"
                    >
                      {t('phases.shared.propose')}
                    </button>
                    {isFacilitator && (
                      <button
                        onClick={() => handleDirectAddAction(item.id)}
                        className="bg-white text-indigo-700 px-2.5 rounded-lg border border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition shrink-0 flex items-center"
                        title={t('phases.shared.directAccept')}
                        aria-label={t('phases.shared.directAccept')}
                      >
                        <span className="material-symbols-outlined text-sm" aria-hidden="true">check</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default DiscussPhase;
