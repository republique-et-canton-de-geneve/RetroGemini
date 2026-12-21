import React, { useState } from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import { RetroSession, User } from '../../types';
import { getTicketOriginColumn } from '../../utils/retroGrouping';
import { normalizeForSearch } from '../../utils/boardView';
import { readDiscussScope, selectDiscussedTopics, writeDiscussScope } from '../../utils/discussScope';
import { topicMatchesSearch } from '../../utils/topicSearch';
import { cardHue } from '../../utils/cardHue';
import { cardTones } from '../../utils/cardTones';
import { columnHue } from '../../utils/columnHue';
import { columnIconName } from '../iconPickerIcons';
import ProposalActionRow from './ProposalActionRow';
import ProposalCheck from './ProposalCheck';
import ProposalNumber from './ProposalNumber';
import { numberTopicProposals } from './proposalNumbering';
import { sessionParticipants } from './sessionRoster';
import { isAnonymousSession } from './sessionAvatars';
import DiscussFocusButton from './DiscussFocusButton';
import TicketOriginBadge from './TicketOriginBadge';
import TopicNumber from './TopicNumber';
import { moveOnVoters } from './moveOnVoters';
import ActionCheckSwitch from './ActionCheckSwitch';
import BoardSearch from './BoardSearch';
import CardPolls from './polls/CardPolls';
import CardToolsButton from './tools/CardToolsButton';
import DiscussScopeSelect from './boardOptions/DiscussScopeSelect';
import { NoneVotedNotice, SetAsideBadge, SetAsideHeading } from './boardOptions/DiscussSetAside';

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
  /**
   * Whether the deployment's AI is on: the facilitator's switch of the
   * automatic AI analysis of actions shows only then (`ActionCheckSwitch`).
   */
  aiEnabled?: boolean;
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
  aiEnabled = false
}) => {
  const { t, tp, tRich } = useTranslation();
  const showVoteTypes = session.settings.showParticipantVotes ?? false;
  // The people the board lists, where it finds a card's author.
  const people = sessionParticipants(session.participants, currentUser);
  // What the facilitator's choice takes up (utils/discussScope.ts): the topics
  // it leaves out stay listed after the others, said to be set aside, and keep
  // their numbers.
  const scope = readDiscussScope(session.settings);
  const { discussed, setAside } = selectDiscussedTopics(sortedItems, scope);
  const setAsideIds = new Set(setAside.map((item) => item.id));
  // The viewer's own search of the topics (utils/topicSearch.ts), never
  // written; gone with the phase. The topic in focus stays drawn whatever it
  // finds, uncounted: the room is talking about it.
  const [topicSearch, setTopicSearch] = useState('');
  const searching = normalizeForSearch(topicSearch) !== '';
  const foundIds = new Set(searching
    ? sortedItems.filter((item) => topicMatchesSearch(item, session.tickets, topicSearch)).map((item) => item.id)
    : []);
  const isDrawn = (item: DiscussItem) => !searching || foundIds.has(item.id) || item.id === activeDiscussTicket;
  const firstDrawnSetAsideId = setAside.find(isDrawn)?.id;

  return (
    <div className="flex flex-col h-full overflow-hidden bg-slate-50">
      {/* Spaced with gaps, never a rule: the bar wraps on a phone, and a rule
          before "Show votes" then opened its own line (as the board's bar). */}
      <div className="bg-white border-b border-slate-200 px-4 md:px-6 py-3 flex flex-wrap justify-between items-center gap-x-4 gap-y-2 shadow-xs z-30 shrink-0">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h2 className="font-semibold tracking-tight text-slate-900 text-lg">{t('phases.discuss.title')}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <BoardSearch
              search={topicSearch}
              onSearch={setTopicSearch}
              resultCount={searching ? foundIds.size : null}
              label={t('boardOptions.search.topics')}
            />
          </div>
          {isFacilitator && (
            <DiscussScopeSelect
              scope={scope}
              onChange={(next) => updateSession((s) => { writeDiscussScope(s.settings, next); })}
            />
          )}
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
          {isFacilitator && aiEnabled && (
            <ActionCheckSwitch
              checked={session.settings.aiActionReview !== false}
              onChange={(on) => updateSession((s) => { s.settings.aiActionReview = on; })}
            />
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
      {/* The list scrolls under the bar, and it alone. Positioned, so that it
          is the containing block of the visually hidden words of its numbers
          (`sr-only`, absolutely positioned): with none, theirs was the phase's
          own box (#phase-scroller), which then scrolled the list's height a
          second time, and a topic brought into view scrolled both — the bar
          out of view for the whole room (e2e/no-stray-scrollbars.spec.ts). */}
      <div className="relative grow overflow-auto p-4 sm:p-6 max-w-4xl mx-auto w-full space-y-4">
        {discussed.length === 0 && setAside.length > 0 && <NoneVotedNotice />}
        {sortedItems.map((item, index) => {
          // Left out by the search: not drawn, its number kept by the others.
          if (!isDrawn(item)) return null;
          const subItems = item.type === 'group' ? session.tickets.filter((ticket) => ticket.groupId === item.id) : [];
          // For groups, also match actions linked to member tickets (created before grouping)
          const linkedIds = new Set([item.id, ...subItems.map((t) => t.id)]);
          // One number per row of the topic's proposal list, so the room can say "proposal 5".
          const proposalNumbers = numberTopicProposals(session.actions, (id) => linkedIds.has(id));
          // Participants marked as having left weigh in no "move on" total;
          // counted as the participants panel counts them (moveOnVoters).
          const nextTopicVotes = moveOnVoters(session, item.id);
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
            <React.Fragment key={item.id}>
            {item.id === firstDrawnSetAsideId && <SetAsideHeading count={setAside.length} />}
            <div
              ref={(element) => {
                discussRefs.current[item.id] = element;
              }}
              data-topic-id={item.id}
              // The topic in focus takes the brand's edge and halo over its
              // tint; the halo is a ring, so focusing a topic moves nothing.
              // A named group: its hover shows the topic's tools button.
              className={`group/topic bg-white rounded-xl border shadow-xs transition-shadow ${
                isActive
                  ? 'border-indigo-600 ring-4 ring-indigo-600/15'
                  : `border-slate-200 ${isFacilitator ? 'hover:shadow-md' : ''}`
              }`}
              style={tones ? { backgroundColor: tones.tint, ...(isActive ? {} : { borderColor: tones.line }) } : undefined}
            >
              {/* The facilitator brings a topic into focus with the button on
                  its words, stretched over this header (DiscussFocusButton);
                  "Move on" sits above it.
                  On a phone the header wraps: the number and the topic's
                  column (its words, votes, polls and cards) take the first
                  line, "Move on" and the chevron the end of the second.
                  Beside them on one line, the column kept 70 to 130px of a
                  390px screen, and a poll's answers broke letter by letter.
                  From sm, one line, as before. */}
              <div className="relative p-4 flex flex-wrap sm:flex-nowrap items-start gap-y-3">
                {/* Not positioned, so the stretched button still covers the
                    whole header, the second line included. */}
                <div className="flex items-start grow min-w-0 basis-full sm:basis-auto">
                {/* The topic's number, so the room can name it (TopicNumber):
                    its place in the order every client sorts the same way.
                    A column of its own, so the title, the votes and the
                    cards line up beside it as in a numbered list. */}
                <div className="shrink-0 mr-3">
                  <TopicNumber number={index + 1} />
                </div>
                <div className="grow min-w-0">
                  {isFacilitator ? (
                    <DiscussFocusButton
                      isOpen={isActive}
                      onToggle={() => {
                        updateSession((draft) => {
                          draft.discussionFocusId = draft.discussionFocusId === item.id ? null : item.id;
                        });
                        setActiveDiscussTicket(activeDiscussTicket === item.id ? null : item.id);
                      }}
                      className="block w-full text-lg text-slate-900 font-medium mb-1 wrap-break-word"
                    >
                      {item.text}
                    </DiscussFocusButton>
                  ) : (
                    <div className="text-lg text-slate-900 font-medium mb-1 wrap-break-word">{item.text}</div>
                  )}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-semibold text-slate-600">
                    {setAsideIds.has(item.id) && <SetAsideBadge />}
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
                    {/* The topic's tools, as on a card of the board
                        (docs/agents/session-tools.md, *Tools from a card*):
                        a group's title, or a card's words and its author,
                        closed once the card or the group is gone or hidden.
                        Above the stretched focus button, as "Move on"; its
                        negative margin keeps the row's height, shown or not. */}
                    <CardToolsButton
                      card={item.type === 'ticket'
                        ? { text: item.text, authorId: item.ref.authorId, ticketId: item.id }
                        : { text: item.text, groupId: item.id }}
                      ink={tones?.ink}
                      reveal="topic"
                      className="relative z-10 -my-1"
                    />
                  </div>

                  {/* The polls asked from the topic's card, or its group,
                      answered here (CardPolls); above the stretched focus
                      button, as the topic's other controls. */}
                  <CardPolls
                    place={item.type === 'ticket' ? { ticketId: item.id } : { groupId: item.id }}
                    words={item.text}
                    className="relative z-10 mt-3 max-w-xl"
                  />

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
                            <CardPolls place={{ ticketId: sub.id }} words={sub.text} className="relative z-10 mt-2" />
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
                </div>
                <button
                  onClick={() => handleToggleNextTopicVote(item.id)}
                  className={`relative z-10 ml-auto sm:ml-4 flex items-center space-x-2 px-3 py-2 rounded-lg border text-xs font-semibold transition shrink-0 ${hasVotedNext ? 'bg-indigo-100 text-indigo-800 border-indigo-600 ring-1 ring-indigo-600' : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-slate-50'}`}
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
                              <ProposalCheck action={action} spacing="below" />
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
                            anonymous={isAnonymousSession(session)}
                            number={number}
                          />
                        );
                      })}
                  </div>
                  <div className="flex gap-2">
                    <input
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
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};

export default DiscussPhase;
