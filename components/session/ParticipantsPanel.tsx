import React from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import { ParticipantActivity, RetroSession, User } from '../../types';
import {
  impactRaters,
  impactRatingProgress,
  rateableRoundActions
} from './closedActionsForRating';
import SessionParticipantsPanel, { ParticipantRowLine, ParticipantRowStatus } from './SessionParticipantsPanel';
import { moveOnVoters } from './moveOnVoters';
import { isOpenBoard } from '../../utils/openBoard';
import { typingKindForPhase } from '../../utils/typingNow';
import { votableItems, votesCastByVoter, votesLeftToPlace } from '../../utils/voteBudget';
import { moodAnswersOf, moodQuestionOf } from '../../utils/moodQuestions.js';
import { MOOD_CATALOG } from './mood/moodCatalog';

/**
 * The retrospective's participants panel: the shared SessionParticipantsPanel,
 * fed with what only a retro has — contribution dots per ticket, the typing
 * cue and who is typing above the list, the impact rating round, the Vote
 * phase's votes left, who wants to move on from Discuss's topic in focus, and
 * its phase-by-phase progress line.
 */

interface Props {
  session: RetroSession;
  participants: User[];
  connectedUsers: Set<string>;
  currentUser: User;
  isFacilitator: boolean;
  /** Without the session tools only (SessionParticipantsPanel): with them, the section shown is theirs. */
  isCollapsed?: boolean;
  /** True while the team has the closed-action impact rating switched on. */
  ratingEnabled?: boolean;
  /** userId -> live "is typing" signal, shown next to the participant's name */
  activityUsers: Record<string, ParticipantActivity>;
  /** Without the session tools only (SessionParticipantsPanel). */
  onToggleCollapse?: () => void;
  onInvite: () => void;
  /** The member the retro names as its facilitator, or null (SessionParticipantsPanel). */
  facilitatorId?: string | null;
  /** Opens "Who facilitates this session?"; omit for a viewer who may not choose. */
  onChooseFacilitator?: () => void;
  /** Facilitator marks a participant as having left the retro (or as returned) */
  onToggleLeft?: (userId: string) => void;
  // `avatarId`: the picture to draw (`sessionAvatarOf`), absent or null for initials.
  getMemberDisplay: (member: User) => { displayName: string; initials: string; avatarId?: string | null };
  /** The viewer's own connection: the panel animates nothing while it is down, nor just after (SessionParticipantsPanel). */
  isLive?: boolean;
  /** The server's first roster since the session was last live has been applied (SessionParticipantsPanel). */
  rosterReceived?: boolean;
}

const ParticipantsPanel: React.FC<Props> = ({
  session,
  participants,
  connectedUsers,
  currentUser,
  isFacilitator,
  isCollapsed,
  ratingEnabled = true,
  activityUsers,
  onToggleCollapse,
  onInvite,
  facilitatorId = null,
  onChooseFacilitator,
  onToggleLeft,
  getMemberDisplay,
  isLive,
  rosterReceived
}) => {
  const { t, tp } = useTranslation();

  // What its phase lets people type: cards in Brainstorm and on an open board,
  // proposals in Discuss, nothing anywhere else (utils/typingNow.ts).
  const typingKind = typingKindForPhase(session.phase);

  // An open board stays open for weeks, and anyone with the link may drop by:
  // its panel lists who is connected right now and no one else, and someone
  // who leaves leaves the list. No waiting list, no "has left" marking and no
  // progress to count — every one of those would only ever grow.
  if (isOpenBoard(session)) {
    const connected = participants.filter((p) => connectedUsers.has(p.id));
    return (
      <SessionParticipantsPanel
        participants={connected}
        anonymous={session.settings.isAnonymous}
        connectedUsers={connectedUsers}
        currentUser={currentUser}
        isFacilitator={isFacilitator}
        isCollapsed={isCollapsed}
        activityUsers={activityUsers}
        typingKind={typingKind}
        memberStatus={() => null}
        headingKey="phases.participants.connectedTitle"
        isLive={isLive}
        rosterReceived={rosterReceived}
        motionScope={session.phase}
        footer={t('phases.participants.footerConnected')}
        facilitatorId={facilitatorId}
        onToggleCollapse={onToggleCollapse}
        onInvite={onInvite}
        onChooseFacilitator={onChooseFacilitator}
        getMemberDisplay={getMemberDisplay}
      />
    );
  }

  // Tickets authored per participant (Brainstorm onwards). Computed here so the
  // panel updates live as cards are added. Passed for the whole of Brainstorm,
  // before the first card too, so every row draws its "no tickets" line from the
  // phase change on: passed only once the session held a card, the line came
  // with the first card anyone wrote, on every row at once, and moved every row
  // below under the facilitator's pointer.
  const ticketCounts: Record<string, number> = {};
  session.tickets.forEach((ticket) => {
    if (ticket.authorId) {
      ticketCounts[ticket.authorId] = (ticketCounts[ticket.authorId] || 0) + 1;
    }
  });
  const totalTickets = session.tickets.length;

  // Counters only count participants who have not left.
  const leftSet = new Set(session.leftUsers ?? []);
  const activeParticipants = participants.filter((p) => !leftSet.has(p.id));
  const activeIds = new Set(activeParticipants.map((p) => p.id));
  const countVotersAmongActive = (record: Record<string, number> | undefined) =>
    Object.keys(record || {}).filter((id) => activeIds.has(id)).length;
  const activeFinishedCount = (session.finishedUsers || []).filter((id) => activeIds.has(id)).length;

  // Impact rating round. Only live while the phase is actually asking about
  // something: with no closed action on the board there is nothing to report,
  // and a team that never rates must not be shown a counter stuck at 0.
  // `ratingEnabled` is passed in rather than derived: a team can switch the
  // feature off while a session that already built a round is still open, and
  // the panel must go quiet with the phase rather than keep reporting progress
  // on a block nobody can see any more.
  // Rateable, not listed: a round whose every row the facilitator postponed is
  // asking nobody for anything, and reporting "0 / 2 rated all actions" beside
  // it names people as owing an answer they cannot give.
  const ratingRoundSize = rateableRoundActions(session).length;
  const raters = impactRaters(activeParticipants, session.leftUsers);
  const ratingRoundLive =
    ratingEnabled && session.phase === 'OPEN_ACTIONS' && ratingRoundSize > 0 && raters.length > 0;
  const ratersDone = raters.filter((p) => impactRatingProgress(session, p.id).complete).length;

  // The Vote phase: in place of each person's role, the votes they can still place
  // until they finish, which is the number their own "N votes remaining" shows them
  // (utils/voteBudget.ts → votesLeftToPlace): with one vote per item, never more
  // than the items still without their vote. Never a card's total, which the Vote
  // phase keeps to itself; nothing while votes are unlimited. Finished, the row
  // goes back to its role and the check below, as in every phase.
  const votesCast = session.phase === 'VOTE' ? votesCastByVoter(session) : null;
  const items = votesCast ? votableItems(session) : [];
  // Discuss: who wants to move on from the topic in focus, said on their row
  // and counted in the footer (52.0). The topic's "Move On" and its count sit
  // in the topic's header, out of view once the room reads its proposals; and
  // no one "finishes" in Discuss, so the footer's "finished" stayed at 0.
  // Counted as the button counts them (moveOnVoters). No topic in focus, no
  // row says it.
  const focusTopicId = session.phase === 'DISCUSS' ? session.discussionFocusId ?? null : null;
  const movingOn = focusTopicId ? new Set(moveOnVoters(session, focusTopicId)) : null;
  const memberLine = (member: User): ParticipantRowLine | null => {
    if (movingOn) return movingOn.has(member.id) ? { kind: 'movingOn', label: t('phases.participants.movingOn') } : null;
    if (!votesCast || session.finishedUsers?.includes(member.id)) return null;
    const left = votesLeftToPlace(session, member.id, votesCast.get(member.id) ?? 0, items);
    return left === null ? null : { kind: 'votesLeft', label: tp('phases.participants.votesLeft', left) };
  };

  // The answers to the Welcome step's question in force (docs/agents/mood.md).
  const openingAnswers = session.phase === 'WELCOME' ? moodAnswersOf(session) : null;

  const memberStatus = (member: User): ParticipantRowStatus | null => {
    // The facilitator seat does not vote, so it shows neither the check nor
    // the progress: an empty "0/2" beside it would read as someone the round
    // is still waiting for.
    if (ratingRoundLive && member.role !== 'facilitator') {
      const rating = impactRatingProgress(session, member.id);
      return rating.complete
        ? { kind: 'check', tone: 'strong', title: t('phases.participants.ratedAll') }
        : {
            kind: 'progress',
            done: rating.rated,
            total: rating.total,
            title: t('phases.participants.ratedSome', { rated: rating.rated, total: rating.total })
          };
    }
    const hasStageVote = openingAnswers
      ? Boolean(openingAnswers[member.id])
      : session.phase === 'CLOSE'
        ? Boolean(session.roti?.[member.id])
        : false;
    if (hasStageVote) {
      return { kind: 'check', tone: 'strong', title: t('phases.participants.voteRecorded') };
    }
    if (session.finishedUsers?.includes(member.id)) {
      return { kind: 'check', tone: 'soft', title: t('phases.participants.finished') };
    }
    return null;
  };

  const footer = ratingRoundLive
    ? t('phases.participants.footerRated', { done: ratersDone, total: raters.length })
    : openingAnswers
      ? t(MOOD_CATALOG[moodQuestionOf(session)].footer, {
          done: countVotersAmongActive(openingAnswers),
          total: activeParticipants.length
        })
      : session.phase === 'CLOSE'
        ? t('phases.participants.footerRoti', {
            done: countVotersAmongActive(session.roti),
            total: activeParticipants.length
          })
        : session.phase === 'BRAINSTORM'
          ? tp('phases.participants.footerTickets', totalTickets)
          : session.phase === 'DISCUSS'
            ? movingOn
              ? (
                  // In the brand's ink, with the icon of "Move On": the count
                  // the room had to scroll back up to the topic's header for.
                  <span data-testid="moving-on-count" className="inline-flex items-center gap-1 font-semibold text-indigo-700">
                    <span className="material-symbols-outlined text-sm! leading-none" aria-hidden="true">fast_forward</span>
                    <span>{tp('phases.participants.footerMovingOn', movingOn.size, { total: activeParticipants.length })}</span>
                  </span>
                )
              : t('phases.participants.footerNoTopic')
            : t('phases.participants.footerFinished', { done: activeFinishedCount, total: activeParticipants.length });

  return (
    <SessionParticipantsPanel
      participants={participants}
      leftUserIds={session.leftUsers}
      invitedUsers={session.invitedUsers}
      anonymous={session.settings.isAnonymous}
      connectedUsers={connectedUsers}
      currentUser={currentUser}
      isFacilitator={isFacilitator}
      isCollapsed={isCollapsed}
      activityUsers={activityUsers}
      typingKind={typingKind}
      contributionCounts={session.phase === 'BRAINSTORM' || totalTickets > 0 ? ticketCounts : undefined}
      memberStatus={memberStatus}
      memberLine={memberLine}
      footer={footer}
      isLive={isLive}
      rosterReceived={rosterReceived}
      motionScope={session.phase}
      facilitatorId={facilitatorId}
      onToggleCollapse={onToggleCollapse}
      onInvite={onInvite}
      onChooseFacilitator={onChooseFacilitator}
      onToggleLeft={onToggleLeft}
      getMemberDisplay={getMemberDisplay}
    />
  );
};

export default ParticipantsPanel;
