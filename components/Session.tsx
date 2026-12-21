import { appFetch } from '../services/publicPath';

import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { flushSync } from 'react-dom';
import { Team, User, RetroSession, Ticket, ActionItem, ActionImpactVote, Group, ParticipantActivity, MemberAvatarChoice } from '../types';
import { dataService } from '../services/dataService';
import { noteRevokedResponse } from '../services/sessionRevocation';
import { syncService } from '../services/syncService';
import InviteModal from './InviteModal';
import { cardTones } from '../utils/cardTones';
import { cardHue } from '../utils/cardHue';
import { columnHue } from '../utils/columnHue';
import { columnIconName } from './iconPickerIcons';
import { randomId } from '../utils/randomId';
import { ticketQuote } from '../utils/textCut';
import {
  addTicketToGroup,
  applySuggestedClusters,
  deleteGroup,
  deleteTicket,
  getTicketOriginColumn,
  groupTicketsTogether,
  removeColumn,
  removeTicketFromGroup,
} from '../utils/retroGrouping';
import {
  GUIDED_RETRO_PHASES,
  OPEN_BOARD_PHASE,
  allowsRegrouping,
  assistantMayReadCards,
  canDropHeldCard,
  canReadCard,
  canReadGroup,
  canSwitchBoardType,
  cardsVisibleToEveryone,
  guidedResumePhase,
  isOpenBoard,
  recordBoardTypeChange,
  type BoardDropTarget
} from '../utils/openBoard';
import {
  DEFAULT_BOARD_SORT,
  effectiveBoardSort,
  filterBoardEntries,
  normalizeForSearch,
  sortBoardEntries,
  type BoardSort
} from '../utils/boardView';
import { capVotes, keepOneVotePerItem, mayAddVote, voteBudget, votesCastByVoter, votesLeftToPlace } from '../utils/voteBudget';
import ShowAuthorsDialog from './session/ShowAuthorsDialog';
import BoardSettingsDialog from './session/BoardSettingsDialog';
import BoardViewControls from './session/BoardViewControls';
import BoardSearch from './session/BoardSearch';
import ResetVotesControl from './session/boardOptions/ResetVotesControl';
import { MUST_CAST_ALL_HINT_ID, MustCastAllVotesHint, MustCastAllVotesToggle } from './session/boardOptions/MustCastAllVotes';
import { countAllVotes, resetAllVotes, votesToPlaceBeforeFinishing } from '../utils/voteOptions';
import BoardVoteControl from './session/BoardVoteControl';
import GuidedVoteControl from './session/GuidedVoteControl';
import VoteBudget from './session/VoteBudget';
import { VOTE_BUDGET_HOOKS, shakeVoteBudget, voteFlightHome, voteFlightStart } from './session/voteControls';
import { playLandedVote, useSessionMotion, voteTargetOf } from './session/useSessionMotion';
import { FLIGHT_BACK_MS, fly } from './common/motion/flight';
import { motionAllowed, playEffect } from './common/motion/effects';
import { QUIET_AFTER_LIVE_MS } from '../utils/sessionMotion';
import TicketOriginBadge from './session/TicketOriginBadge';
import { getAssignableMembers } from './session/assignableMembers';
import { JOIN_DENIED_REVOKED, SessionConnectionBanner } from './session/SessionConnectionStatus';
import { isSessionLive, useSessionRevoked } from './session/useSessionRevoked';
import TicketGroupingBanner from './session/TicketGroupingBanner';
import { getTicketCardClassName, getTicketCardStyle, hiddenCardFiller } from './session/ticketCardAppearance';
import {
  getGroupingAriaLabel,
  getGroupingButtonText,
  isGroupingCancelKey,
  resolveGroupingActivation
} from './session/groupingKeyboard';
import {
    GroupingGesture,
    TouchPoint,
    claimGesture,
    endGesture,
    idleGesture,
    moveGesture,
    startGesture,
} from './session/groupingTouch';
import { pressesClaimedTap, useDoubleGestureGuard } from './session/doubleGestureGuard';
import {
  BrainstormSelection,
  canMoveGroupInBrainstorm,
  canMoveSelectionInBrainstorm,
  canMoveTicketInBrainstorm,
  getBrainstormMoveAriaLabel,
  getBrainstormMoveButtonText,
  resolveBrainstormMoveActivation
} from './session/brainstormMove';
import { moveGroupToColumn, moveTicketToColumn } from '../utils/brainstormColumnMove';
import { getColumnEntries, type ColumnEntry } from '../utils/retroColumnOrder';
import { useDragAutoScroll } from '../utils/useDragAutoScroll';
import ParticipantsPanel from './session/ParticipantsPanel';
import SessionHeader from './session/SessionHeader';
import RetroTipsPanel from './session/RetroTipsPanel';
import OpenActionsPhase from './session/OpenActionsPhase';
import ReviewPhase from './session/ReviewPhase';
import SessionToolsButton from './session/tools/SessionToolsButton';
import CardToolsButton from './session/tools/CardToolsButton';
import CardPolls from './session/polls/CardPolls';
import { inCardPolls } from './session/polls/cardPollsArea';
import { cardStillShown } from './session/tools/cardTools';
import { SessionToolsContext } from './session/tools/sessionToolsContext';
import { useSessionTools } from './session/tools/useSessionTools';
import ClosePhase from './session/ClosePhase';
import type { RotiFollowUpJira } from './session/RotiFollowUpActions';
import IcebreakerPhase from './session/IcebreakerPhase';
import WelcomePhase from './session/WelcomePhase';
import DiscussPhase from './session/DiscussPhase';
import { discussSelection, discussTopics } from './session/discussTopics';
import TicketCommentsModal from './session/TicketCommentsModal';
import { hasOpenModalDialog } from './common/modalDialogStack';
import AiGroupSuggestionsModal, { AiSuggestedGroup } from './session/AiGroupSuggestionsModal';
import { ROTI_FOLLOW_UP_LINK_ID } from './session/retroConstants';
import { getRetroPhaseDefaultTimerSeconds } from './session/retroTips';
import { DEFAULT_TIMER_SECONDS, phaseTimerSeconds, resetTimer } from '../utils/sessionTimer';
import { getRandomIcebreaker, type IcebreakerCategory } from '../i18n/content/icebreakers';
import { clearSpeakerDraw, drawableIds, drawNextSpeaker } from '../utils/speakerDraw';
import { isBuiltInColumnTitle } from '../i18n/content/retroTemplates';
import BoardColumnNavigator from './session/BoardColumnNavigator';
import ColumnMoveButtons from './common/ColumnMoveButtons';
import { moveColumn } from '../utils/columnOrder';
import { useBoardColumnsInView } from './session/useBoardColumnsInView';
import { useTranslation } from '../i18n/I18nContext';
import { NoticeError, noticeText, type Notice } from '../i18n/notice';
import { createTranslator } from '../i18n/translate';
import { toLanguage } from '../i18n/languages';
import {
  isActionImpactRatingEnabled,
  selectClosedActionsForRating
} from './session/closedActionsForRating';
import {
  mergeRemoteRetroSession,
  registerPendingCreation,
  registerOwnRetroChanges,
  extendOwnChanges,
  scheduleSessionResend,
  OwnChangeLedger,
  PendingCreation
} from './session/mergeRemoteSession';
import { effectiveSessionStatus } from '../utils/sessionStatus';
import { recordInvitees } from './session/sessionInvitees';
import { listedPeople, memberJoinedChange, mergeRosterIntoParticipants, sessionParticipants } from './session/sessionRoster';
import { useHoldOwnStateWhileStalled } from './session/useHoldOwnStateWhileStalled';
import SyncStalledBanner from './session/SyncStalledBanner';
import SessionFacilitation from './session/SessionFacilitation';
import { isSessionFacilitator, mayChooseSessionFacilitator, sessionFacilitatorIdOf } from '../utils/sessionFacilitator.js';
import { jiraLinkFields, mergeJiraLink, sameJiraLink } from './jira/jiraLinkMerge';
import { applyTeamActionState, stampSessionActionChanges, teamActionState, type TeamActionState } from './session/teamActionState';
import { avatarColorClasses } from '../utils/participantColors';
import Avatar from './common/Avatar';
import AvatarPicker from './common/AvatarPicker';
import AvatarDiscoveryHint from './common/AvatarDiscoveryHint';
import { useAvatarDiscoveryHint } from './common/useAvatarDiscoveryHint';
import { useOwnAvatar } from './session/useOwnAvatar';
import { fitFieldToContent, useFieldFitsContent } from './session/useFieldFitsContent';
import { useSessionJoinName } from './session/useSessionJoinName';
import { useAiEnabled } from './session/useAiEnabled';
import { applyRewording, newSessionAction, restoreOriginalText } from './session/actionRewording';
import { ActionCheckContext, type ActionCheckEnvironment } from './session/actionCheckContext';
import { reconciledNameAndDate } from '../utils/memberName.js';
import { moodForAi } from '../utils/moodQuestions.js';
import { isAnonymousSession, sessionAvatarOf, stampOwnAvatarEntry, viewerInitials } from './session/sessionAvatars';

const generateLocalId = () => randomId();

// What the team record says about an action, which a session's copy defers to
// unless its own is newer (session/teamActionState.ts).

interface Props {
  team: Team;
  currentUser: User;
  sessionId: string;
  onExit: () => void;
  onTeamUpdate?: (team: Team) => void;
  // Called when the server refuses the socket join: the credential is gone,
  // expired or belongs to another team, so the only way out is the login
  // screen (audit H12). Falls back to `onExit` when the host does not wire it.
  onSessionExpired?: () => void;
  // Shows the avatar map the viewer's pick resolved with (the server's
  // answer merged into the cached team's).
  onTeamAvatars?: (teamId: string, memberAvatars: Record<string, MemberAvatarChoice>) => void;
  // Stores the viewer's own name from their picker, told this session's id
  // by the host; resolves with the name stored. Omitted, no name is offered.
  onRename?: (name: string) => Promise<string>;
}

// The guided phases the header walks. An open board (utils/openBoard.ts) is
// none of them, and its header shows no phase bar.
const PHASES: string[] = [...GUIDED_RETRO_PHASES];

// What the column board is drawn for: one of the three guided phases that show
// it, or the open board, which carries all three activities at once.
type BoardMode = 'BRAINSTORM' | 'GROUP' | 'VOTE' | 'BOARD';
const EMOJIS = ['👍', '👎', '❤️', '🎉', '👏', '😄', '😮', '🤔', '😡', '😢'];

const isRetroSession = (session: unknown): session is RetroSession => {
  if (!session || typeof session !== 'object') return false;
  return 'columns' in (session as Record<string, unknown>) && 'tickets' in (session as Record<string, unknown>);
};


/**
 * How long a number typed in the votes field and left by a click waits for
 * that click's own write before it is written alone (commitMaxVotesInput).
 * Longer than a click takes from the press to its release.
 */
const PENDING_MAX_VOTES_MS = 400;
/**
 * The longest a press of the mouse keeps a card's editor drawn after taking
 * the focus out of it (pressRef), when neither its release nor its drag's end
 * ends it first.
 */
const PRESS_LEAVE_SAFETY_MS = 10_000;
/** A field, whose words a drag carries: never its card, or its group. */
const isFieldText = (target: EventTarget | null): target is HTMLInputElement | HTMLTextAreaElement =>
  target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;

// Lowering the number takes back the votes above it (utils/voteBudget.ts).
// With unlimited votes the number waits, unused, and caps nothing.
const applyMaxVotes = (s: RetroSession, newVal: number) => {
  s.settings.maxVotes = Math.max(1, newVal);
  if (!s.settings.unlimitedVotes) capVotes(s, s.settings.maxVotes);
};

const Session: React.FC<Props> = ({ team, currentUser, sessionId, onExit, onTeamUpdate, onSessionExpired, onTeamAvatars, onRename }) => {
  // Named `tr`, not `t`: `t` is the ticket variable throughout this file.
  const { t: tr, tp } = useTranslation();
  const [session, setSession] = useState<RetroSession | undefined>(() => {
    const retro = team.retrospectives.find(r => r.id === sessionId);
    if (!retro) return undefined;
    // Reconcile action states with team data on session open so that
    // changes made from the Dashboard (done, assignee, text) are not
    // overwritten by stale session state.
    const currentTeam = dataService.getTeam(team.id) || team;
    const stateMap = new Map<string, TeamActionState>();
    currentTeam.globalActions.forEach(a => stateMap.set(a.id, teamActionState(a)));
    currentTeam.retrospectives.forEach(r => r.actions.forEach(a => stateMap.set(a.id, teamActionState(a))));
    (currentTeam.healthChecks || []).forEach(hc => hc.actions.forEach(a => stateMap.set(a.id, teamActionState(a))));
    const reconcile = (actions: ActionItem[]) => actions.map(a => {
      const ts = stateMap.get(a.id);
      return ts ? applyTeamActionState(a, ts) : a;
    });
    // Also reconcile participants with current team member data (name, email, color)
    const allMembers = [...currentTeam.members, ...(currentTeam.archivedMembers || [])];
    const memberMap = new Map(allMembers.map(m => [m.id, m]));
    // Read as data first (sessionRoster.ts → listedPeople): an entry that is
    // not a person threw here, as the screen opened, for everyone in the room.
    // A name the person changed later than this cached record stays, and
    // the winner's date goes with its name (utils/memberName.js →
    // reconciledNameAndDate).
    const reconcileParticipantsList = (participants: User[] | undefined) =>
      listedPeople(participants).map(p => {
        const member = memberMap.get(p.id);
        return member ? { ...p, ...reconciledNameAndDate(p, member), email: member.email, color: member.color } : p;
      });
    return {
      ...retro,
      actions: reconcile(retro.actions),
      openActionsSnapshot: retro.openActionsSnapshot ? reconcile(retro.openActionsSnapshot) : undefined,
      historyActionsSnapshot: retro.historyActionsSnapshot ? reconcile(retro.historyActionsSnapshot) : undefined,
      participants: reconcileParticipantsList(retro.participants),
    };
  });
  // Text this client writes *onto the session* — the "Re: …" context of an
  // action, a new column's title, a random icebreaker — is shared content: it
  // follows the retro's template language, never the writer's interface
  // language (`tr`), so every participant reads the board in one language.
  // The stored value is narrowed because another pod or a direct API write may
  // have put a language here that this build does not know.
  const contentLanguage = toLanguage(session?.templateLanguage, 'en');
  const contentT = createTranslator(contentLanguage);
  // Only text the app itself wrote in the template language is marked with it;
  // a title the facilitator typed may be in any language and inherits the page's.
  const contentTitleLanguage = (title: string) =>
    isBuiltInColumnTitle(title, contentLanguage) || title === contentT('session.column.newColumnTitle')
      ? contentLanguage
      : undefined;
  const [connectedUsers, setConnectedUsers] = useState<Set<string>>(new Set([currentUser.id]));
  // What the screen shows before the server answers is a seed: the team cache
  // when it opens, which lags the session row, and after a reconnection the
  // state from before the outage. The motion never compares it with what
  // follows, and its quiet seconds open when the server's state lands (the
  // panel's, when its roster does). Per connection: both are put down whenever
  // the session stops being live (setIsLive below), so the snapshot a
  // reconnection brings back is no news, however late a cold pod answers.
  const [serverStateApplied, setServerStateApplied] = useState(false);
  const [rosterReceived, setRosterReceived] = useState(false);
  const presenceBroadcasted = useRef(false);
  // Live connection state. When offline we pause editing so no change is made
  // on a stale, disconnected snapshot (which the server would reject anyway).
  // Optimistic by default: we only pause after a confirmed disconnect, so the
  // initial connecting window (and non-socket test setups) still allow edits.
  const [isLive, setLiveState] = useState<boolean>(true);
  const setIsLive = useCallback((live: boolean) => {
    setLiveState(live);
    if (!live) {
      setServerStateApplied(false);
      setRosterReceived(false);
    }
  }, []);
  const isLiveRef = useRef<boolean>(true);
  // Set when the server refuses the join (audit H12). Unlike a disconnection
  // this never heals on its own, so it must survive a later `connect` event and
  // read differently in the UI: the socket is connected, the credential is not.
  const [joinDeniedReason, setJoinDeniedReason] = useState<string | null>(null);
  const joinDeniedRef = useRef<string | null>(null);
  // Decision D3b: the team's password was changed under this session. Editing
  // pauses and the banner says why, in the hook shared with the health check.
  const sessionRevoked = useSessionRevoked({ isLiveRef, setIsLive, joinDeniedRef });
  const deniedReason = sessionRevoked ? JOIN_DENIED_REVOKED : joinDeniedReason;

  // Live "is typing" signals from other participants (userId -> activity kind).
  // Ephemeral and never persisted: each entry auto-expires so a missed stop
  // signal or a dropped connection can never leave a stale indicator behind.
  const [activityUsers, setActivityUsers] = useState<Record<string, ParticipantActivity>>({});
  const activityTimeoutsRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  // Current user's outgoing signal: the active kind and a keepalive interval.
  const myActivityRef = useRef<ParticipantActivity | null>(null);
  const myActivityKeepaliveRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // The field that raised it. A field React removes runs no blur (react-dom
  // ignores events during a commit): the proposal input when the facilitator
  // moves the Discuss focus, a column removed in Edit Layout while someone writes
  // in it. So the keepalive checks this field before it re-sends, and stops once
  // the field is gone or has lost the focus (a field disabled while the session
  // reconnects included, where the browser takes its focus away).
  const myActivityFieldRef = useRef<HTMLElement | null>(null);

  const clearRemoteActivity = (userId: string) => {
    const timeout = activityTimeoutsRef.current[userId];
    if (timeout) {
      clearTimeout(timeout);
      delete activityTimeoutsRef.current[userId];
    }
    setActivityUsers(prev => {
      if (!(userId in prev)) return prev;
      const next = { ...prev };
      delete next[userId];
      return next;
    });
  };

  const stopMyActivity = () => {
    myActivityFieldRef.current = null;
    if (myActivityKeepaliveRef.current) {
      clearInterval(myActivityKeepaliveRef.current);
      myActivityKeepaliveRef.current = null;
    }
    if (myActivityRef.current !== null) {
      myActivityRef.current = null;
      syncService.sendActivity(null);
    }
  };

  // Outgoing "is typing" signal: a focused field holding a draft. Stays active
  // for as long as that field keeps the focus and its draft (not just while keys
  // are pressed), so a long, continuous entry never flickers off. A keepalive
  // re-emits the signal on an interval shorter than the receiver's safety
  // expiry; the cue is cleared explicitly when the draft is emptied or submitted,
  // the field is blurred, or the phase changes, and by the keepalive itself once
  // the field that raised it is gone or no longer has the focus.
  const signalMyActivity = (kind: ParticipantActivity, field: HTMLElement | null) => {
    myActivityFieldRef.current = field;
    if (myActivityRef.current !== kind) {
      myActivityRef.current = kind;
      syncService.sendActivity(kind);
    }
    if (!myActivityKeepaliveRef.current) {
      myActivityKeepaliveRef.current = setInterval(() => {
        const typedIn = myActivityFieldRef.current;
        if (typedIn && (!typedIn.isConnected || document.activeElement !== typedIn)) {
          stopMyActivity();
          return;
        }
        if (myActivityRef.current) syncService.sendActivity(myActivityRef.current);
      }, 2000);
    }
  };

  // Drive the cue from the field's content: a non-empty draft shows it, an empty
  // field (e.g. right after submitting) clears it. Reported from the field's focus
  // too, so a person back in a field that still holds their draft is listed from
  // the focus on, not from their next keystroke.
  const reportMyDraft = (kind: ParticipantActivity, value: string, field?: HTMLElement) => {
    if (value.trim().length > 0) {
      signalMyActivity(kind, field ?? null);
    } else {
      stopMyActivity();
    }
  };

  useEffect(() => {
    presenceBroadcasted.current = false;
  }, [sessionId]);

  // Use a Ref to hold the latest session state to prevent Timer/Interaction race conditions.
  // Synced in a layout effect, which runs before every passive effect of the
  // same commit: children's effects run before their parent's, and a write a
  // child makes from its own effect (the shared timer's expiry, on mount, on
  // reconnect or after a heal) is built on this ref. Synced in a passive
  // effect, it was the previous render's session — after a heal, the very
  // write the server had just refused — and the retry was refused again.
  const sessionRef = useRef(session);
  useLayoutEffect(() => { sessionRef.current = session; }, [session]);

  // Tickets / action proposals created locally and not yet seen in an
  // authoritative server state. The merge re-injects them if a healing
  // snapshot (our write lost the optimistic-concurrency race) would otherwise
  // make them vanish. Confirmed or expired entries are pruned by the merge.
  const pendingCreationsRef = useRef<Map<string, PendingCreation>>(new Map());

  // Own-data slices (votes, happiness, ROTI, proposal votes, "finished",
  // move-on votes) this client changed and the server has not confirmed yet.
  // The merge re-applies own data only for a claimed slice, so a second
  // browser of the same participant adopts what the first one did instead of
  // undoing it (see the own-change ledger in mergeRemoteSession.ts).
  const ownChangesRef = useRef<OwnChangeLedger>(new Map());
  // When the socket dropped, so the claim clock can be paused for that span.
  const offlineSinceRef = useRef<number | null>(null);

  // One-shot timer for re-sending own data the server healed away
  // (see scheduleSessionResend in mergeRemoteSession.ts).
  const resendTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Both ledgers belong to one session. The own-change keys `happiness`,
  // `roti` and `finished` are not id-scoped, so a claim left over from the
  // previous retro would re-assert stale data into this one.
  useEffect(() => {
    ownChangesRef.current.clear();
    pendingCreationsRef.current.clear();
  }, [sessionId]);

  // Nothing unconfirmed may expire while sync is stalled (incident ISS) — and
  // only then: see the hook.
  useHoldOwnStateWhileStalled(sessionId, pendingCreationsRef, ownChangesRef);

  // Who drives this retro: the member it names as its facilitator, else the
  // team's facilitator (51.0, utils/sessionFacilitator.js, which the server
  // enforces). Read from the session on every render: the role can change
  // hands in the middle of it.
  const isFacilitator = isSessionFacilitator(session, currentUser);
  // The team's facilitator may choose again while another member facilitates.
  const mayChooseFacilitator = mayChooseSessionFacilitator(session, currentUser);
  const [choosingFacilitator, setChoosingFacilitator] = useState(false);

  const [showInvite, setShowInvite] = useState(false);
  const [draggedTicket, setDraggedTicket] = useState<Ticket | null>(null);
  const [isSelectThenDrop, setIsSelectThenDrop] = useState(false);
  // Brainstorm: the card or group being moved between columns. Deliberately a
  // separate hold from `draggedTicket` — that one means "about to be grouped",
  // and the two phases must never share a meaning they do not share a rule for.
  const [movingItem, setMovingItem] = useState<BrainstormSelection | null>(null);
  // One gesture, one drop. Held in a ref rather than in state because a touch
  // spans start/move/end inside a single frame, so a `useState` update made by
  // the move would not be visible to the end. See `groupingTouch.ts`. Shared by
  // both phases: only one of them is ever on screen, and the rule it encodes
  // (one gesture acts at most once, and only if the finger stayed put) is the
  // same one for grouping a card and for moving it.
  const groupingGestureRef = useRef<GroupingGesture>(idleGesture());

  // Drag Target State for explicit visual cues
  const [dragTarget, setDragTarget] = useState<{ type: 'COLUMN' | 'ITEM', id: string } | null>(null);

  // Auto-scroll the column scroller while a ticket is being dragged so users
  // do not have to aim at a thin sliver at the top of the viewport to scroll
  // back to a target sitting above the fold. The columns scroller is the
  // element that actually scrolls in both axes (overflow-x:auto on it makes
  // the browser treat overflow-y as auto too — `#phase-scroller`'s child
  // wrapper is h-full so nothing ever overflows phase-scroller itself).
  const getColumnsScroller = () =>
    document.querySelector<HTMLElement>('[data-group-columns-scroller]');
  useDragAutoScroll({
    active:
      (!!draggedTicket && session?.phase === 'GROUP') ||
      (!!movingItem && session?.phase === 'BRAINSTORM') ||
      ((!!draggedTicket || !!movingItem) && session?.phase === OPEN_BOARD_PHASE),
    verticalScroller: getColumnsScroller,
    horizontalScroller: getColumnsScroller,
  });

  // A hold belongs to the phase it was made in, and to a live connection.
  // Leaving Brainstorm, opening another session or losing the socket puts it
  // back down rather than leaving a selection armed that can no longer be
  // acted on — its controls are gone with it.
  useEffect(() => {
    setMovingItem(null);
  }, [session?.phase, sessionId, isLive]);

  // The card held for grouping too, by the same rule: the open board holds
  // cards the way the Group phase does, and switching the board to a guided
  // retro (or back) must not leave one armed on the next screen. Offline, the
  // card's own control (the way to cancel) is gone while the targets stay.
  useEffect(() => {
    setDraggedTicket(null);
    setIsSelectThenDrop(false);
    setDragTarget(null);
  }, [session?.phase, sessionId, isLive]);

  // And once the card itself is gone (someone deleted it), or the facilitator
  // hid the board's cards and this one is not the holder's: a hold on nothing
  // would go on offering targets for a card no one can see.
  const heldTicketId = draggedTicket?.id;
  const heldTicketExists = !heldTicketId || !!session?.tickets.some(t => t.id === heldTicketId
      && (!isOpenBoard(session) || canReadCard(session, t, currentUser.id)));
  useEffect(() => {
    if (heldTicketExists) return;
    setDraggedTicket(null);
    setIsSelectThenDrop(false);
    setDragTarget(null);
  }, [heldTicketExists]);

  // A hold that loses its permission is dropped, not left armed. The
  // facilitator can hide the cards again while someone is mid-move, and the
  // column targets must not go on offering a move the rule no longer allows —
  // the card's own control (the way to cancel) has disappeared with it.
  useEffect(() => {
    if (!session || !movingItem) return;
    const stillAllowed = canMoveSelectionInBrainstorm({
      selection: movingItem,
      tickets: session.tickets,
      currentUserId: currentUser.id,
      revealBrainstorm: cardsVisibleToEveryone(session)
    });
    if (stillAllowed) return;
    setMovingItem(null);
    setDragTarget(null);
  }, [session, movingItem, currentUser.id]);

  // Escape puts a held card back down (H42). Bound to the document rather than
  // to a card or the board, because after a pick-up focus can legitimately be
  // anywhere — and a card is only ever held while this listener is mounted.
  useEffect(() => {
    if (!draggedTicket && !movingItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isGroupingCancelKey(e.key)) return;
      // A dialog open over the board owns Escape. Both listeners are on
      // `document`, so stopping propagation there would not reach this one.
      if (hasOpenModalDialog()) return;
      e.preventDefault();
      resetDragState();
      resetBrainstormMove();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [draggedTicket, movingItem]);

  const [refreshTick, setRefreshTick] = useState(0);

  // Focus management for new groups
  const [focusGroupId, setFocusGroupId] = useState<string | null>(null);
  // Focus management for new columns
  const [focusColumnId, setFocusColumnId] = useState<string | null>(null);

  // Editing Ticket State
  const [editingTicketId, setEditingTicketId] = useState<string | null>(null);
  // The card's editor is a field React fills once, as it mounts: what is
  // typed lives in the field alone (editorDraftRef keeps a copy, null until
  // something is typed, with the selection from the moment it is focused),
  // and editorOpenedTextRef is the stored text the field shows while nothing
  // is typed. Left as it shows that text, the editor writes nothing.
  const editorFieldRef = useRef<HTMLTextAreaElement | null>(null);
  // As tall as its text, as it opens and whenever its width changes (54.0).
  const attachEditorField = useFieldFitsContent(editorFieldRef);
  const editorDraftRef = useRef<{
    ticketId: string;
    text: string | null;
    start: number;
    end: number;
    direction: 'forward' | 'backward' | 'none';
  } | null>(null);
  // The editor a press of the mouse took the focus out of, drawn until the
  // press ends (pressRef): that press can drag its card, or its group, and
  // the copy React draws again meanwhile takes no focus.
  const [leftEditorTicketId, setLeftEditorTicketId] = useState<string | null>(null);
  const editorOpenedTextRef = useRef('');
  // Enter writes the text at once: no click follows it.
  const editorCommitsNowRef = useRef(false);
  // The group title field typed in, the element itself: a field React
  // removes runs no blur, and the one it draws again (the cards shown again,
  // the group moved, the phase back) is another element, typed in by no one.
  // A field React only moves, and gives the focus back, is the same element.
  const typedGroupTitleFieldRef = useRef<HTMLInputElement | null>(null);

  // AI feature availability (components/session/useAiEnabled.ts, shared with
  // the health check).
  const aiEnabled = useAiEnabled();
  const [aiSuggestingGroupId, setAiSuggestingGroupId] = useState<string | null>(null);

  // AI ticket-group suggestions (facilitator-driven, requires validation)
  const [aiGroupSuggestionsOpen, setAiGroupSuggestionsOpen] = useState(false);
  const [aiGroupSuggestionsLoading, setAiGroupSuggestionsLoading] = useState(false);
  // What to say, worded at each render: the assistant's dialog is modal, so a
  // language chosen in another tab of the app reaches it while it shows.
  const [aiGroupSuggestionsError, setAiGroupSuggestionsError] = useState<Notice>(null);
  const [aiGroupSuggestions, setAiGroupSuggestions] = useState<AiSuggestedGroup[] | null>(null);


  // Interaction State
  const [emojiPickerOpenId, setEmojiPickerOpenId] = useState<string | null>(null);
  const emojiPickerRef = useRef<HTMLDivElement | null>(null);

  // Ticket comments modal
  const [focusedTicketId, setFocusedTicketId] = useState<string | null>(null);

  // Open Actions Phase State
  const [reviewActionIds, setReviewActionIds] = useState<string[]>([]);

  // Local state for debounced inputs to prevent sync conflicts
  const [localIcebreakerQuestion, setLocalIcebreakerQuestion] = useState<string | null>(null);
  const icebreakerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Review Phase State (History persistence)
  const [historyActionIds, setHistoryActionIds] = useState<string[]>([]);

  // Proposal State
  const [newProposalText, setNewProposalText] = useState('');
  const [newCloseProposalText, setNewCloseProposalText] = useState('');
  const [activeDiscussTicket, setActiveDiscussTicket] = useState<string | null>(null);
  const discussRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [editingProposalId, setEditingProposalId] = useState<string | null>(null);
  const [editingProposalText, setEditingProposalText] = useState('');

  // UI State
  const [isEditingColumns, setIsEditingColumns] = useState(false);

  // Which board columns are on screen (`BoardColumnNavigator`). Keyed on what
  // mounts the board or changes its width: the phase, the columns, the layout
  // editor's extra slot.
  const boardScrollerRef = useRef<HTMLDivElement | null>(null);
  const boardColumns = useBoardColumnsInView(
    boardScrollerRef,
    `${session?.phase}|${isEditingColumns}|${(session?.columns ?? []).map((col) => col.id).join(',')}`
  );

  // The board's motion: what just happened, read from two states
  // (useSessionMotion). Decoration only — every state it accompanies is
  // already on screen in words or in a count, and nothing here is written.
  const ownPendingIds = useCallback(() => pendingCreationsRef.current, []);
  // A vote of the viewer's that a token is carrying between the budget and a
  // card: the hook leaves its marks to the landing (playLandedVote). Counted,
  // so two quick votes on one card each keep it held until their own landing.
  const flyingVotesRef = useRef<Map<string, number>>(new Map());
  const heldVotes = useCallback((): ReadonlySet<string> => new Set(flyingVotesRef.current.keys()), []);
  useSessionMotion({ session, viewerId: currentUser.id, ownPendingIds, isLive, ready: serverStateApplied, root: boardScrollerRef, heldVotes });
  const holdVote = (itemId: string) => flyingVotesRef.current.set(itemId, (flyingVotesRef.current.get(itemId) ?? 0) + 1);
  const releaseVote = (itemId: string) => {
      const left = (flyingVotesRef.current.get(itemId) ?? 1) - 1;
      if (left > 0) flyingVotesRef.current.set(itemId, left);
      else flyingVotesRef.current.delete(itemId);
  };
  // The votes added whose token is still on its way to each card or group,
  // oldest first. A vote taken back meanwhile takes back the last of them —
  // the dot it removes is the one that token flies to — so that token lands
  // on nothing and plays no mark: a vote taken back flies home, and nothing
  // rings for it. (The hold above is counted per item in both directions.)
  const carriedVotesRef = useRef<Map<string, symbol[]>>(new Map());
  const carryVote = (itemId: string): symbol => {
      const vote = Symbol(itemId);
      carriedVotesRef.current.set(itemId, [...(carriedVotesRef.current.get(itemId) ?? []), vote]);
      return vote;
  };
  const takeBackCarriedVote = (itemId: string) => {
      const left = (carriedVotesRef.current.get(itemId) ?? []).slice(0, -1);
      if (left.length) carriedVotesRef.current.set(itemId, left);
      else carriedVotesRef.current.delete(itemId);
  };
  /** A token has landed: whether the vote it carried still stands. */
  const landCarriedVote = (itemId: string, vote: symbol): boolean => {
      const carried = carriedVotesRef.current.get(itemId) ?? [];
      if (!carried.includes(vote)) return false;
      const left = carried.filter(other => other !== vote);
      if (left.length) carriedVotesRef.current.set(itemId, left);
      else carriedVotesRef.current.delete(itemId);
      return true;
  };
  // Decoration a click asked for, played once its write is drawn and before
  // it is painted: an effect class put on during the click would be wiped by
  // the class React writes in that commit, and the dot a vote adds can only be
  // measured, and hidden until its token arrives, once it exists.
  const afterDrawRef = useRef<Array<() => void>>([]);
  useLayoutEffect(() => {
      for (const play of afterDrawRef.current.splice(0)) play();
  }, [session]);
  // `vote` is the vote an out token carries (carryVote); a token home carries none.
  const flyVote = (itemId: string, from: DOMRect | null, vote: symbol | null) => {
      if (!vote) {
          fly(from, voteFlightHome(), { duration: FLIGHT_BACK_MS, onArrive: () => releaseVote(itemId) });
          return;
      }
      const target = voteTargetOf(document, itemId);
      const dot = target?.dot as HTMLElement | null | undefined;
      // Its control marks the vote at once: it springs the dot in from no
      // size at all, or past the dots it draws bumps the count. Both wait for
      // the token and play where it lands (playLandedVote), once, and the dot
      // is measured at its place.
      if (dot) {
          dot.classList.remove('fx-pop');
          dot.style.visibility = 'hidden';
      } else {
          target?.count?.classList.remove('fx-bump');
      }
      fly(from, dot ?? target?.count, {
          onArrive: () => {
              if (dot) dot.style.removeProperty('visibility');
              releaseVote(itemId);
              if (landCarriedVote(itemId, vote)) playLandedVote(document, itemId);
          },
      });
  };

  // The phase title slides in when the phase changes under the viewer's
  // eyes: never on the first state, a change of session, while offline, or in
  // the seconds after the state a (re)connection brings back, which is no news
  // — nor from the seed (the cache, or the state of before the outage) to that
  // state, however late it lands.
  const shownPhaseRef = useRef<{ id: string | null; phase: string | null }>({ id: null, phase: null });
  // The board's quiet, for what plays outside the board's own hook: the phase
  // title and the vote controls' own marks (GuidedVoteControl,
  // BoardVoteControl, VoteBudget). Quiet while the session is not live, until
  // the server's first state since it was last live is drawn, and for
  // QUIET_AFTER_LIVE_MS after it: the seconds the board's hook keeps, opened
  // by the same state (its `ready`). Stamped as that state is drawn, and read
  // when a mark would play, never while rendering, so the controls' effects
  // still run only when what they draw changes.
  const liveSinceRef = useRef<number | null>(null);
  useLayoutEffect(() => {
      liveSinceRef.current = isLive && serverStateApplied ? Date.now() : null;
  }, [isLive, serverStateApplied]);
  const motionQuiet = useCallback(
      () => !isLiveRef.current || liveSinceRef.current === null || Date.now() - liveSinceRef.current < QUIET_AFTER_LIVE_MS,
      []
  );
  // A vote of the viewer's own, added or taken back (castVote), until the
  // commit that draws it is over: the budget's press. The token a vote taken
  // back refills answers it, quiet or not.
  const ownVoteDrawnRef = useRef(false);
  const budgetMotionQuiet = useCallback(() => !ownVoteDrawnRef.current && motionQuiet(), [motionQuiet]);
  useLayoutEffect(() => {
      const shown = shownPhaseRef.current;
      const next = { id: session?.id ?? null, phase: session?.phase ?? null };
      shownPhaseRef.current = serverStateApplied ? next : { id: null, phase: null };
      if (!serverStateApplied || !shown.phase || shown.id !== next.id || shown.phase === next.phase) return;
      if (motionQuiet()) return;
      playEffect(document.querySelector('[data-phase-title]'), 'fx-title-in');
  }, [session?.id, session?.phase, serverStateApplied, motionQuiet]);
  // Edit Layout belongs to Brainstorm and to the open board, the two screens
  // where cards are written. setPhase closes it for this tab; a phase changed
  // from another facilitator tab must close it too, or the move, remove and
  // title controls stay on the Group and Vote boards.
  useEffect(() => {
    if (session?.phase !== 'BRAINSTORM' && session?.phase !== OPEN_BOARD_PHASE) setIsEditingColumns(false);
  }, [session?.phase]);
  // Asking before an open board stops being anonymous (ShowAuthorsDialog).
  const [confirmingShowAuthors, setConfirmingShowAuthors] = useState(false);
  // The open board's settings, and how this person looks at the board: its
  // sort and search are theirs alone (utils/boardView.ts), never written.
  const [boardSettingsOpen, setBoardSettingsOpen] = useState(false);
  const [boardSort, setBoardSort] = useState<BoardSort>(DEFAULT_BOARD_SORT);
  const [boardSearch, setBoardSearch] = useState('');
  // The groups whose title was focused on the board during this search, kept
  // in view until the search changes (isHeldEntry), whoever made them stop
  // matching. Renamed so that it no longer matched, a group left at the
  // keystroke, taking its field away mid-word, and then, kept only while the
  // field had the focus, at the blur — the press of a click on its own vote
  // button, or the Tab to its next control, which went with it.
  const [searchKeptGroupIds, setSearchKeptGroupIds] = useState<ReadonlySet<string>>(() => new Set());
  // The same for the cards whose editor was opened on the board during the
  // search: kept only while the editor was open, a card a teammate's edit
  // took out of the search went as it was left — the Tab to its Delete, the
  // press of its own vote — with the control the focus or the click was going to.
  const [searchKeptTicketIds, setSearchKeptTicketIds] = useState<ReadonlySet<string>>(() => new Set());
  const searchBoard = (query: string) => {
    setBoardSearch(query);
    setSearchKeptGroupIds(kept => (kept.size === 0 ? kept : new Set()));
    setSearchKeptTicketIds(kept => (kept.size === 0 ? kept : new Set()));
  };
  // The search is on every board bar, the guided ones included (BoardSearch),
  // and each phase starts with none: the facilitator moves the room on to the
  // whole board, and a search carried over would hide cards there with no one
  // having asked. Before paint, so the next phase is never drawn filtered.
  useLayoutEffect(() => {
    setBoardSearch('');
    setSearchKeptGroupIds(kept => (kept.size === 0 ? kept : new Set()));
    setSearchKeptTicketIds(kept => (kept.size === 0 ? kept : new Set()));
  }, [session?.phase]);
  // A card its reader writes during a search stays in view until the search
  // changes, as one opened for editing does: not matching, it left its
  // writer's screen as it was added.
  const keepWrittenCardInSearch = (ticketId: string) => {
    if (normalizeForSearch(boardSearch) !== '') setSearchKeptTicketIds(kept => new Set([...kept, ticketId]));
  };
  // The settings belong to the board: a board turned into a guided retro from
  // another facilitator tab closes them here too, with the confirmation opened
  // over them — confirmed in the guided retro, it would name the authors there.
  useEffect(() => {
    if (session?.phase === OPEN_BOARD_PHASE) return;
    setBoardSettingsOpen(false);
    setConfirmingShowAuthors(false);
  }, [session?.phase]);
  // The assistant's suggestions close when a board's cards are hidden (from
  // another facilitator tab too): Regenerate would send the hidden cards, and
  // Accept group cards the facilitator can no longer read.
  const assistantMayRead = !session || assistantMayReadCards(session);
  useEffect(() => {
    if (!assistantMayRead) setAiGroupSuggestionsOpen(false);
  }, [assistantMayRead]);
  // A card hidden from its reader since its comments or its editor were
  // opened closes them: the card shows blurred, and both went on showing it
  // whole, the comments dialog taking new comments on it too.
  useEffect(() => {
    if (!session || (!isOpenBoard(session) && session.phase !== 'BRAINSTORM')) return;
    const hiddenFromViewer = (id: string | null) => {
      const ticket = id ? session.tickets.find(t => t.id === id) : undefined;
      return !!ticket && !canReadCard(session, ticket, currentUser.id);
    };
    if (hiddenFromViewer(focusedTicketId)) setFocusedTicketId(null);
    if (hiddenFromViewer(editingTicketId)) setEditingTicketId(null);
  }, [session, focusedTicketId, editingTicketId, currentUser.id]);
  // Nothing typed in it yet, the card's editor shows a teammate's edit of
  // the card, as a group title only focused shows a teammate's name: filled
  // once, as it mounted, it kept the old text, and typing in it then wrote
  // over an edit its typist never saw.
  const editedTicketText = editingTicketId ? session?.tickets.find(t => t.id === editingTicketId)?.text : undefined;
  useLayoutEffect(() => {
    const field = editorFieldRef.current;
    const draft = editorDraftRef.current;
    if (!field || editedTicketText === undefined || (draft?.ticketId === editingTicketId && draft.text !== null)) return;
    if (field.value !== editedTicketText) {
      // The selection stays where it was put, within the new text.
      const { selectionStart, selectionEnd, selectionDirection } = field;
      field.value = editedTicketText;
      field.setSelectionRange(Math.min(selectionStart, field.value.length), Math.min(selectionEnd, field.value.length), selectionDirection);
      fitFieldToContent(field);
    }
    editorOpenedTextRef.current = editedTicketText.trim();
  }, [editingTicketId, editedTicketText]);
  // React runs no blur for a field it removes. An editor whose card left the
  // screen — the board turned into a guided retro, a phase that draws no
  // card, the card deleted — stayed open, and came back with its card,
  // taking the focus from whatever was being typed then. It closes, and
  // stores what was typed in it, as leaving it would have.
  useLayoutEffect(() => {
    if (!editingTicketId) {
      editorDraftRef.current = null;
      return;
    }
    if (editorFieldRef.current?.isConnected) return;
    const draft = editorDraftRef.current;
    editorDraftRef.current = null;
    setEditingTicketId(null);
    // Left for a press, its text is the press's to write: with that press's
    // click, or as it ends (finishPress) — once.
    if (pressRef.current.leave?.ticketId === editingTicketId) return;
    const text = draft?.ticketId === editingTicketId ? (draft.text ?? '').trim() : '';
    // A card deleted meanwhile takes its text with it: nothing to write.
    if (!text || text === editorOpenedTextRef.current) return;
    if (!sessionRef.current?.tickets.some(t => t.id === editingTicketId)) return;
    updateSession(writeTicketText(editingTicketId, text));
  // Its card leaves the screen with a new session state, or a new search; the
  // writer is read as the commit has it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingTicketId, session, boardSearch]);
  const [maxVotesInput, setMaxVotesInput] = useState(session?.settings.maxVotes.toString() ?? '5');
  // A number typed in the votes field and left by a click on another control
  // waits for that control's own write (updateSession folds it in) or, when
  // the click writes nothing, a moment: the blur and the click were two writes
  // from one revision, and the server refused the second — a Next Phase or a
  // timer start pressed right after typing snapped back. A gesture is one write.
  const pendingMaxVotesRef = useRef<number | null>(null);
  const pendingMaxVotesTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The same number for the screen, which the vote buttons read: raised over
  // a spent budget, the button the click was aimed at was still off at the
  // release, and the click cast nothing.
  const [pendingMaxVotes, setPendingMaxVotes] = useState<number | null>(null);
  // What the field a tap leaves writes in its blur (an open card editor
  // storing its text), held for the tap's own write (actOnClaimedTap): two
  // writes from one revision, the server refused the second, and the drop or
  // the text was lost. Collected while the tap takes the focus out of the
  // field, folded into the next write by updateSession.
  const collectingTapBlurWritesRef = useRef<Array<(s: RetroSession) => void> | null>(null);
  const tapBlurWritesRef = useRef<Array<(s: RetroSession) => void>>([]);
  // A press of the mouse — or of the mouse a browser emulates for a tap on a
  // control — that takes the focus out of a card's editor. The editor stays
  // drawn until the press ends, with its click, a drag's end, or the release
  // of a press that clicks nothing: closed at the press, it grew the card
  // back by its hidden rows and pushed everything under it down, so the
  // release, and the click, landed beside the control pressed (its own vote,
  // Delete, the next card's vote, "Move selected card here"). Its text rides
  // the write of that click — or of the drop that ends its drag
  // (updateSession folds it in, only while the click or the drop is
  // dispatched, never a write nobody asked for) — or goes alone as the press
  // ends: the two were writes from one revision, and the server refused the
  // second — the move, the phase change.
  const pressRef = useRef<{
    active: boolean;
    // The press's own mousedown is still being handled: only the blur it
    // causes leaves the editor for the press. A blur of the keyboard during
    // a press writes at once.
    leaving: boolean;
    // The click, or the drop, of this press being dispatched — a label's
    // click and then its box's: a write made while one is dispatched is that
    // gesture's own (takePressLeaveWrite).
    dispatching: Event | null;
    leave: { ticketId: string; text: string | null; folded: boolean } | null;
    dragSource: EventTarget | null;
    // The drag under way is the board's own — a card's, a group's
    // (handleDragStart, handleBrainstormDragStart): only such a drag drops
    // what it carries (boardDrags).
    boardDrag: boolean;
    safety: ReturnType<typeof setTimeout> | null;
    // Which press this is: the end a press schedules ends that press only.
    seq: number;
    // What the press began on.
    target: Element | null;
  }>({ active: false, leaving: false, dispatching: null, leave: null, dragSource: null, boardDrag: false, safety: null, seq: 0, target: null });
  // The next press of a double click, or the next tap of a double tap,
  // presses nothing but what the first pressed. Mounted before the press
  // below, which it stops (components/session/doubleGestureGuard.ts, shared
  // with the health check); the taps the board claims ask it too
  // (actOnClaimedTap).
  const gestureRef = useDoubleGestureGuard();
  // A press in a group's title is the field's: the group is not dragged from
  // there while it lasts (begin).
  const [pressedTitleGroupId, setPressedTitleGroupId] = useState<string | null>(null);
  useEffect(() => () => {
    if (pendingMaxVotesTimerRef.current) clearTimeout(pendingMaxVotesTimerRef.current);
    // A session left during a press writes nothing after: the exit button
    // carries the text in its own write (handleExit), and a write sent once
    // the session was left would reach a room this screen is no longer in.
    const press = pressRef.current;
    if (press.safety) clearTimeout(press.safety);
    press.active = false;
    press.leaving = false;
    press.dispatching = null;
    press.leave = null;
  }, []);
  const [isRetroTipsOpen, setIsRetroTipsOpen] = useState(false);

  // Sync maxVotesInput with session changes
  useEffect(() => {
    if (session?.settings.maxVotes) {
      setMaxVotesInput(session.settings.maxVotes.toString());
    }
  }, [session?.settings.maxVotes]);
  // A draft belongs to the field it was typed in. Escape closes the settings
  // without leaving the field, and a phase change removes the Vote bar's, so
  // neither applies it: dropped here, it never comes back in the next field to
  // be applied by the first Tab through it.
  useEffect(() => {
    const stored = sessionRef.current?.settings.maxVotes;
    if (stored) setMaxVotesInput(String(stored));
  }, [boardSettingsOpen, session?.phase]);

  const getAnonymizedLabel = (memberId: string) => {
    if (!session?.settings.isAnonymous) return null;
    const index = participants.findIndex((m) => m.id === memberId);
    const anonNumber = index >= 0 ? index + 1 : participants.length + 1;
    return tr('session.anonymousParticipant', { number: anonNumber });
  };

  const getMemberDisplay = (member: User) => {
    const anonymous = getAnonymizedLabel(member.id);
    const displayName = anonymous || member.name;
    const initials = displayName.substring(0, 2).toUpperCase();
    // None in an anonymous session: the resolver says so.
    const avatarId = sessionAvatarOf(session, team, member.id);
    return { displayName, initials, avatarId };
  };

  // The people this screen lists, the board's authors among them: one rule
  // with the health check and the Discuss topic (sessionRoster.ts).
  const getParticipants = () => sessionParticipants(session?.participants, currentUser);

  const buildActionContext = (action: ActionItem, teamData: Team) => {
    if (action.contextText) return action.contextText;
    if (!action.linkedTicketId) return '';
    if (action.linkedTicketId === ROTI_FOLLOW_UP_LINK_ID) return contentT('session.actionContext.rotiFollowUp');

    for (const r of teamData.retrospectives) {
      const t = r.tickets.find(x => x.id === action.linkedTicketId);
      if (t) {
        // Never half of an emoji: the quote is stored (see ticketQuote).
        return contentT('session.actionContext.ticket', { text: ticketQuote(t.text) });
      }
      const g = r.groups.find(x => x.id === action.linkedTicketId);
      if (g) {
        return contentT('session.actionContext.group', { title: g.title });
      }
    }

    return '';
  };

  /**
   * Build a map of action states from team data (source of truth).
   * Team data is authoritative for action done/assigneeId since actions
   * can be toggled from the Dashboard outside of any session. It also carries
   * the Jira link, which is merged rather than imposed (TeamActionState).
   */
  const buildTeamActionStateMap = (): Map<string, TeamActionState> => {
    const currentTeam = dataService.getTeam(team.id) || team;
    const map = new Map<string, TeamActionState>();
    currentTeam.globalActions.forEach(a => map.set(a.id, teamActionState(a)));
    currentTeam.retrospectives.forEach(r => r.actions.forEach(a => map.set(a.id, teamActionState(a))));
    (currentTeam.healthChecks || []).forEach(hc => hc.actions.forEach(a => map.set(a.id, teamActionState(a))));
    return map;
  };

  /**
   * Reconcile action done/assigneeId/text states with team data.
   * Ensures stale session state does not overwrite changes made on the Dashboard,
   * and keeps a Jira link either copy knows.
   */
  const reconcileActionsWithTeamData = (actions: ActionItem[], stateMap: Map<string, TeamActionState>): ActionItem[] => {
    return actions.map(a => {
      const teamState = stateMap.get(a.id);
      return teamState ? applyTeamActionState(a, teamState) : a;
    });
  };

  /**
   * Reconcile session participants with current team member data.
   * Team members are authoritative for name/email since those can be
   * edited from the Dashboard while a session is not active — except a name
   * the person changed later than the record this screen holds: the rename
   * route dates the session's copy (utils/memberName.js →
   * reconciledNameAndDate), and a record cached before the rename would put
   * the old name back. The winner's date goes with its name, so the copy
   * agrees with the record and the next roster merge has nothing to change.
   */
  const reconcileParticipants = (participants: User[] | undefined): User[] | undefined => {
    if (!participants?.length) return participants;
    const currentTeam = dataService.getTeam(team.id) || team;
    const allMembers = [...currentTeam.members, ...(currentTeam.archivedMembers || [])];
    const memberMap = new Map(allMembers.map(m => [m.id, m]));
    return participants.map(p => {
      const member = memberMap.get(p.id);
      if (member) {
        return { ...p, ...reconciledNameAndDate(p, member), email: member.email, color: member.color };
      }
      return p;
    });
  };

  // A participant joined or reconnected: list them if they are new, and clear
  // their "has left" mark — in one write, and only if either changes anything
  // (sessionRoster.ts → memberJoinedChange). The handler is subscribed once,
  // at mount, so it reads the session through sessionRef: the session it was
  // mounted with made everyone who joined later look missing, and every one of
  // their reconnects wrote the whole session again (review finding D).
  const handleMemberJoined = (userId: string, userName: string) => {
    const members = (dataService.getTeam(team.id) || team).members;
    const joiner = { id: userId, name: userName };
    if (!memberJoinedChange(sessionRef.current, joiner, members)) return;

    updateSession(s => {
      const change = memberJoinedChange(s, joiner, members);
      if (change?.participants) s.participants = change.participants;
      if (change?.leftUsers) s.leftUsers = change.leftUsers;
    });
  };

  // Write only when the roster changes the participant list — see
  // sessionRoster.ts (incident ISS: one write of nothing per roster event).
  // The check runs on what is rendered; the write is rebuilt on the copy
  // updateSession hands the updater, so no rendered object is ever touched.
  const mergeRoster = (roster: { id: string; name: string }[]) => {
    const members = (dataService.getTeam(team.id) || team).members;
    if (!mergeRosterIntoParticipants(sessionRef.current?.participants ?? [], roster, members)) return;

    updateSession(s => {
      s.participants = mergeRosterIntoParticipants(s.participants ?? [], roster, members) ?? s.participants;
    });
  };

  // Close emoji picker when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (emojiPickerOpenId && emojiPickerRef.current && !emojiPickerRef.current.contains(event.target as Node)) {
        setEmojiPickerOpenId(null);
      }
    };

    if (emojiPickerOpenId) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => {
        document.removeEventListener('mousedown', handleClickOutside);
      };
    }
  }, [emojiPickerOpenId]);

  // The name the join below sends, kept current by joining again under a new
  // one rather than leaving the session (useSessionJoinName).
  const joinNameRef = useSessionJoinName(sessionId, currentUser.id, currentUser.name);

  // Connect to sync service on mount
  useEffect(() => {
    // Join at once, without waiting for the socket: joinSession connects by
    // itself and holds the join until the socket is up, so the join is pending
    // before anything can be written. Awaiting the connection first left a
    // window where a write could reach a socket that had joined nothing.
    syncService.joinSession(sessionId, currentUser.id, joinNameRef.current);

    // Track whether we've received the first session state from the server.
    // The first update on join carries persisted state that may have stale
    // action done/assigneeId values (Dashboard toggles update team data but
    // not the session KV entry). Reconcile snapshots with team data.
    let receivedInitialState = false;

    // Listen for session updates from other clients
    const unsubUpdate = syncService.onSessionUpdate((updatedSession) => {
      if (!isRetroSession(updatedSession)) return;
      if (syncService.getCurrentSessionId() !== sessionId || updatedSession.id !== sessionId) return;

      // The server's session record is the authority for every facilitator-only
      // field: a client never overwrites one from local data. This used to put
      // the cached team record's name on every incoming state, so after a
      // rename on the Dashboard a participant whose cache predated it sent the
      // old name with every write — a facilitator-only change the server
      // refused, cards included (incident ISS). A rename now reaches the live
      // session through the server. A shallow copy, because the first-state
      // reconcile below assigns into it. Its participant list is read as data
      // (sessionRoster.ts → listedPeople), here as in every write below.
      const normalizedSession = { ...updatedSession, participants: listedPeople(updatedSession.participants) };

      // On initial load from server, reconcile action and participant states with
      // team data so stale persisted session state doesn't override Dashboard changes.
      if (!receivedInitialState) {
        receivedInitialState = true;
        const stateMap = buildTeamActionStateMap();
        const reconcile = (actions: ActionItem[]) => reconcileActionsWithTeamData(actions, stateMap);
        if (normalizedSession.actions?.length) {
          normalizedSession.actions = reconcile(normalizedSession.actions);
        }
        if (normalizedSession.openActionsSnapshot?.length) {
          normalizedSession.openActionsSnapshot = reconcile(normalizedSession.openActionsSnapshot);
        }
        if (normalizedSession.historyActionsSnapshot?.length) {
          normalizedSession.historyActionsSnapshot = reconcile(normalizedSession.historyActionsSnapshot);
        }
        normalizedSession.participants = reconcileParticipants(normalizedSession.participants);
      }

      // Merge strategy: re-apply the current user's own data (votes,
      // happiness, ROTI, proposal votes, unconfirmed creations, editing
      // drafts) on top of the incoming authoritative state. When the server
      // does not know some of that data yet — our write lost the optimistic
      // concurrency race and was healed away — re-send the merged state so
      // the action becomes durable instead of surviving only on this screen.
      setSession(prevSession => {
        if (!prevSession) return normalizedSession;

        const { merged, divergent } = mergeRemoteRetroSession(
          normalizedSession,
          prevSession,
          {
            currentUserId: currentUser.id,
            // The question being typed is the facilitator's, of this retro.
            preserveIcebreaker: isSessionFacilitator(prevSession, currentUser) && localIcebreakerQuestion !== null,
            // Only while the very field typed in has the focus. React runs no
            // blur for a field it removes (a phase change, the cards hidden),
            // and a group left "being typed" here kept its old title over
            // every rename — also once its field, drawn again, was only
            // focused — and sent it back with this screen's next write.
            editingGroupId: typedGroupTitleFieldRef.current && document.activeElement === typedGroupTitleFieldRef.current
              ? typedGroupTitleFieldRef.current.getAttribute('data-group-title-id')
              : null,
            ownChanges: ownChangesRef.current,
            // What only the facilitator may change is re-asserted only while
            // this user still facilitates: handed on or taken back, the server
            // puts it back.
            facilitates: state => isSessionFacilitator(state, currentUser)
          },
          pendingCreationsRef.current
        );
        if (divergent) {
          // Backed off under a streak of re-sends that never land: a client
          // the server keeps refusing must not re-send several times a second
          // for ever.
          scheduleSessionResend(
            { timer: resendTimerRef, isLive: isLiveRef, session: sessionRef },
            // Marked as a re-send: syncService counts these, and only these,
            // toward the stall and the backoff. Without the flag the streak
            // never grows, so neither the backoff nor the not-saved banner
            // can ever start.
            s => syncService.updateSession(s, { resend: true }),
            syncService.getResendDelayMs()
          );
        }
        return merged;
      });

      // Update the local cache only — the client that made the change already
      // persisted it. Re-persisting on every received broadcast multiplied
      // team-record writes by the participant count.
      dataService.applyRemoteSession(team.id, normalizedSession);
      // In the same batch as the state: the commit that draws it is the motion's first.
      setServerStateApplied(true);
    });

    // Listen for member events
    const unsubJoin = syncService.onMemberJoined(({ userId, userName }) => {
      if (syncService.getCurrentSessionId() !== sessionId) return;

      setConnectedUsers(prev => new Set([...prev, userId]));
      // A participant marked as "left" who reconnects is automatically back:
      // the departed badge disappears and counters wait for them again.
      handleMemberJoined(userId, userName);
    });

    const unsubLeave = syncService.onMemberLeft(({ userId }) => {
      if (syncService.getCurrentSessionId() !== sessionId) return;

      setConnectedUsers(prev => {
        const next = new Set(prev);
        next.delete(userId);
        return next;
      });
      clearRemoteActivity(userId);
    });

    const unsubRoster = syncService.onRoster((roster) => {
      if (syncService.getCurrentSessionId() !== sessionId) return;

      setConnectedUsers(new Set(roster.map(r => r.id)));
      setRosterReceived(true);
      mergeRoster(roster);
    });

    // Live "is typing" cues from other participants. Ignore our own echo (the
    // server never echoes to the sender, but stay defensive) and auto-expire
    // each signal so a missed stop or a dropped peer cannot pin an indicator.
    const unsubActivity = syncService.onActivity(({ userId, activity }) => {
      if (syncService.getCurrentSessionId() !== sessionId) return;
      if (userId === currentUser.id) return;

      if (!activity) {
        clearRemoteActivity(userId);
        return;
      }

      if (activityTimeoutsRef.current[userId]) {
        clearTimeout(activityTimeoutsRef.current[userId]);
      }
      activityTimeoutsRef.current[userId] = setTimeout(() => clearRemoteActivity(userId), 4000);
      setActivityUsers(prev => (prev[userId] === activity ? prev : { ...prev, [userId]: activity }));
    });

    // Track live connection state to pause editing while offline. A reconnect
    // must not clear a refused join: the socket comes back, the credential does
    // not, so editing stays paused until the user logs in again (audit H12).
    const unsubConn = syncService.onConnectionChange((connected) => {
      // Own-change claims must not age out while we are offline — see
      // extendOwnChanges. Editing is paused meanwhile, so nothing new is
      // claimed; what is held is a write whose fate the reconnect will settle.
      if (!connected) {
        if (offlineSinceRef.current === null) offlineSinceRef.current = Date.now();
      } else if (offlineSinceRef.current !== null) {
        extendOwnChanges(ownChangesRef.current, Date.now() - offlineSinceRef.current);
        offlineSinceRef.current = null;
      }
      const live = isSessionLive(connected, joinDeniedRef.current);
      isLiveRef.current = live;
      setIsLive(live);
    });

    // The server refused the join (audit H1): no valid team credential for
    // this session. The socket is still connected, so without this the UI
    // would look live while nothing synced. Editing pauses like it does when
    // offline, but the banner says so in its own words and offers the way out
    // (audit H12) — reconnecting can never fix an expired or foreign token.
    const unsubDenied = syncService.onJoinDenied((data) => {
      if (data?.sessionId !== sessionId) return;
      console.error('[Session] Join denied by server:', data.reason);
      joinDeniedRef.current = data.reason ?? 'unauthenticated';
      setJoinDeniedReason(joinDeniedRef.current);
      isLiveRef.current = false;
      setIsLive(false);
    });

    // Send initial session state (facilitator sends their version). Cancelled
    // with the rest on the way out: a session left within the delay sent its
    // state after the leave.
    const initialSend = currentUser.role === 'facilitator' && session
      ? setTimeout(() => syncService.updateSession(session), 500)
      : null;

    return () => {
      if (initialSend) clearTimeout(initialSend);
      unsubUpdate();
      unsubJoin();
      unsubLeave();
      unsubRoster();
      unsubActivity();
      unsubConn();
      unsubDenied();
      syncService.leaveSession();

      // Clear pending icebreaker timer
      if (icebreakerTimerRef.current) {
        clearTimeout(icebreakerTimerRef.current);
        icebreakerTimerRef.current = null;
      }

      // Clear any scheduled own-data resend
      if (resendTimerRef.current) {
        clearTimeout(resendTimerRef.current);
        resendTimerRef.current = null;
      }

      // Stop our own outgoing typing signal and drop every pending expiry timer
      myActivityFieldRef.current = null;
      if (myActivityKeepaliveRef.current) {
        clearInterval(myActivityKeepaliveRef.current);
        myActivityKeepaliveRef.current = null;
      }
      if (myActivityRef.current !== null) {
        myActivityRef.current = null;
        syncService.sendActivity(null);
      }
      Object.values(activityTimeoutsRef.current).forEach(clearTimeout);
      activityTimeoutsRef.current = {};
    };
    // No `currentUser.name`: a rename joins again without leaving (joinNameRef).
  }, [sessionId, currentUser.id, currentUser.role, team.id]);

  // Ensure the shared roster includes the currently connected user only
  useEffect(() => {
    if (!session) return;

    const hasCurrentUser = session.participants?.some(p => p.id === currentUser.id);

    if (!hasCurrentUser || !session.participants?.length) {
      updateSession(s => {
        if (!s.participants) s.participants = [];

        if (!s.participants.some(p => p.id === currentUser.id)) {
          s.participants.push(currentUser);
        }
      });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id]);

  // Follow facilitator-selected discussion focus
  useEffect(() => {
    setActiveDiscussTicket(session?.discussionFocusId ?? null);
  }, [session?.discussionFocusId]);

  // Clear our own "is typing" signal as soon as the phase changes, so the cue
  // never lingers when the relevant input is no longer on screen.
  useEffect(() => {
    stopMyActivity();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.phase]);

  // Brings the topic in focus into view: a glide for a reader who allows
  // motion, at once for one who asked for less (a smooth scroll has no media
  // query to stop it).
  useEffect(() => {
    if (!activeDiscussTicket) return;
    const target = discussRefs.current[activeDiscussTicket];
    if (target) {
      setTimeout(() => target.scrollIntoView({ behavior: motionAllowed() ? 'smooth' : 'auto', block: 'center' }), 50);
    }
  }, [activeDiscussTicket]);

    // Force update wrapper using Ref for reliability
    const takePendingMaxVotes = (): number | null => {
    const pending = pendingMaxVotesRef.current;
    pendingMaxVotesRef.current = null;
    if (pendingMaxVotesTimerRef.current) clearTimeout(pendingMaxVotesTimerRef.current);
    pendingMaxVotesTimerRef.current = null;
    if (pending !== null) setPendingMaxVotes(null);
    return pending;
  };
  const resetMaxVotesDraft = () => {
    const stored = sessionRef.current?.settings.maxVotes;
    if (stored) setMaxVotesInput(String(stored));
  };
  // The draft is the focused editor's (its focus made it), and React sends
  // select and key events to the focused field only.
  const keepEditorSelection = (field: HTMLTextAreaElement) => {
    const draft = editorDraftRef.current;
    if (!draft) return;
    draft.start = field.selectionStart;
    draft.end = field.selectionEnd;
    draft.direction = field.selectionDirection;
  };
  // The text an editor left for a press holds, taken by the write of that
  // press's click, or of its drop: one gesture, one write. That write has its
  // target, so the editor closes with it: drawn on, a drop that put its card
  // in a new group drew it again, focused, over the title to name the group.
  const takePressLeaveWrite = (): Array<(s: RetroSession) => void> => {
    const press = pressRef.current;
    const leave = press.leave;
    if (!leave || leave.folded || !press.dispatching || press.dispatching.eventPhase === Event.NONE) return [];
    leave.folded = true;
    setEditingTicketId(current => (current === leave.ticketId ? null : current));
    // Closed, it is no longer drawn as left: opened again before the press
    // ends — the keyboard's click took the text while a popup kept the
    // release — its editor took no focus, and what was typed went nowhere.
    setLeftEditorTicketId(current => (current === leave.ticketId ? null : current));
    return leave.text === null ? [] : [writeTicketText(leave.ticketId, leave.text)];
  };
  const pressLeaveWaits = () => {
    const leave = pressRef.current.leave;
    return !!leave && leave.text !== null && !leave.folded;
  };
  // The press is over: the editor it left closes, and its text goes alone
  // when no write of the click took it. Offline it goes, as every edit made
  // offline does — and it was never shown as stored. Answers whether the
  // editor closed now.
  const finishPress = (): boolean => {
    const press = pressRef.current;
    if (!press.active) return false;
    press.active = false;
    press.leaving = false;
    press.dispatching = null;
    if (press.safety) clearTimeout(press.safety);
    press.safety = null;
    const leave = press.leave;
    press.leave = null;
    // Drawn as left from the press's start (begin), an editor the press never
    // took the focus out of is typed in again.
    setLeftEditorTicketId(null);
    setPressedTitleGroupId(null);
    if (!leave) return false;
    // Closed here, or already by the write of its click.
    const closes = !leave.folded;
    setEditingTicketId(current => (current === leave.ticketId ? null : current));
    if (leave.text !== null && closes && sessionRef.current?.tickets.some(t => t.id === leave.ticketId)) {
      updateSession(writeTicketText(leave.ticketId, leave.text));
    }
    return closes;
  };
  const finishPressRef = useRef(finishPress);
  useLayoutEffect(() => { finishPressRef.current = finishPress; });
  // What the end of the board's own drag puts down (dragStarts): a card held
  // for grouping (resetDragState), a card or a group held to move between
  // columns (resetBrainstormMove).
  const resetDragState = () => {
      pressRef.current.boardDrag = false;
      setDraggedTicket(null);
      setIsSelectThenDrop(false);
      setDragTarget(null);
  };
  const resetBrainstormMove = () => {
      pressRef.current.boardDrag = false;
      setMovingItem(null);
      setDragTarget(null);
  };
  const endBoardDragRef = useRef<() => void>(() => {});
  useLayoutEffect(() => {
      endBoardDragRef.current = () => {
          resetDragState();
          resetBrainstormMove();
      };
  });
  useEffect(() => {
    const press = pressRef.current;
    const ends = () => finishPressRef.current();
    // The end of the press under way, and of no later one.
    const endsThisPress = () => {
      const seq = press.seq;
      return () => { if (press.seq === seq) ends(); };
    };
    // The drag's source listens for its own end (dragStarts).
    let sourceEnds: (() => void) | null = null;
    // A press the double-gesture guard stopped never reaches this one: the
    // guard is mounted first, and stops it there (useDoubleGestureGuard).
    const begin = (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      // No drag is under way at a mousedown: a source whose end was never
      // heard — Firefox sends none to a field that left the page — is no
      // longer one.
      if (sourceEnds) press.dragSource?.removeEventListener('dragend', sourceEnds);
      sourceEnds = null;
      press.dragSource = null;
      press.boardDrag = false;
      // Firefox gives a select picked by pressing it, dragging onto an option
      // and releasing a mousedown of its own on that option: the same press,
      // whose change still takes the text. Ended there, the text went alone
      // and the pick after it, from the same revision.
      const pressedSelect = press.active ? press.target?.closest('select') : null;
      if (pressedSelect && target?.closest('option, optgroup') && pressedSelect.contains(target)) return;
      // Pressed in the editor an earlier press left, still drawn: it is typed
      // in again, and the text that press holds is no longer its to write.
      if (press.leave && target instanceof HTMLTextAreaElement
        && target.closest('[data-ticket-id]')?.getAttribute('data-ticket-id') === press.leave.ticketId) {
        press.leave = null;
      }
      // A press still under way, its end not reached yet, ends here: its
      // text goes before this press can leave another editor. The editor it
      // closes closes under this press, after the guard aimed it, and marks
      // it so (finishPress): Chromium keeps the release a context menu or a
      // select's list took, and the next press of a double click landed on
      // the card that grew back.
      if (press.active) ends();
      press.seq += 1;
      press.active = true;
      press.dispatching = null;
      press.leaving = true;
      press.target = target;
      // The focus a mousedown moves, it moves as that mousedown's task ends.
      setTimeout(() => { press.leaving = false; }, 0);
      if (press.safety) clearTimeout(press.safety);
      press.safety = setTimeout(ends, PRESS_LEAVE_SAFETY_MS);
      // A field takes the press itself — the editor's, a group's title — and
      // places its caret or selects its words there.
      const inField = !!target?.closest('input, textarea, select');
      // Pressed on the card being typed in, or on its group, outside a
      // field: the press can drag them, and they are draggable now. Firefox
      // chooses between a drag and a text selection at the mousedown, before
      // the blur that would make them draggable, and selected text across the
      // board.
      const field = editorFieldRef.current;
      const card = field?.closest('[data-ticket-id]');
      const ticketId = card?.getAttribute('data-ticket-id');
      const onCardOrGroup = !!target && !!card && (card.contains(target) || !!card.closest('.group-container')?.contains(target));
      if (field && target && ticketId && onCardOrGroup && document.activeElement === field && !inField) {
        flushSync(() => setLeftEditorTicketId(ticketId));
      }
      // Pressed in a group's title: its group is not draggable while the
      // press lasts. Firefox put no caret and selected nothing in a field whose
      // group was draggable at the mousedown, and both browsers dragged the
      // group where its title's words were being selected.
      const titleGroupId = target?.closest('[data-group-title-id]')?.getAttribute('data-group-title-id');
      if (titleGroupId) flushSync(() => setPressedTitleGroupId(titleGroupId));
    };
    const dispatchStarts = (e: Event) => { if (press.active) press.dispatching = e; };
    // A press ends once the task of its release is over: its click, and the
    // click a label's activation then gives its box, are dispatched first,
    // in that task. Ended at the label's click, the press left the box's
    // write to go alone after the text, from the same revision.
    const released = () => { setTimeout(endsThisPress(), 0); };
    // A drag ends with no release, at its dragend, which is sent to the
    // element dragged and heard there: a drop that moved the card removed
    // that element, and nothing on the window heard it end.
    const dragStarts = (e: Event) => {
      // The card's or the group's own handler, after this one, says whether
      // the board started this drag.
      press.boardDrag = false;
      const source = e.target;
      if (!source) return;
      if (sourceEnds) press.dragSource?.removeEventListener('dragend', sourceEnds);
      const endsDrag = endsThisPress();
      const heard = () => {
        // The end of a drag the board took (boardDrag) puts down what it
        // held: heard here, at its source, even once a teammate's write drew
        // the card or the group again elsewhere during the drag, removing
        // that element — React heard none of that end, and the hold stayed
        // (pass 15 of 42.1). The end of a drag whose start the board refused
        // is none of its own, though the element has become draggable since.
        const boardEnds = press.boardDrag && press.dragSource === source;
        if (press.dragSource === source) {
          press.dragSource = null;
          press.boardDrag = false;
        }
        endsDrag();
        if (boardEnds) endBoardDragRef.current();
      };
      sourceEnds = heard;
      press.dragSource = source;
      source.addEventListener('dragend', heard, { once: true });
    };
    window.addEventListener('mousedown', begin, true);
    window.addEventListener('click', dispatchStarts, true);
    // A select picked from its own list writes in its change, with no click,
    // and the middle button pastes on Linux, in the field it presses, with
    // none either: the paste wrote the title, the text went alone after, from
    // the same revision, and the server refused it.
    window.addEventListener('change', dispatchStarts, true);
    window.addEventListener('input', dispatchStarts, true);
    window.addEventListener('drop', dispatchStarts, true);
    window.addEventListener('dragstart', dragStarts, true);
    window.addEventListener('mouseup', released);
    return () => {
      window.removeEventListener('mousedown', begin, true);
      window.removeEventListener('click', dispatchStarts, true);
      window.removeEventListener('change', dispatchStarts, true);
      window.removeEventListener('input', dispatchStarts, true);
      window.removeEventListener('drop', dispatchStarts, true);
      window.removeEventListener('dragstart', dragStarts, true);
      window.removeEventListener('mouseup', released);
      if (sourceEnds) press.dragSource?.removeEventListener('dragend', sourceEnds);
      press.dragSource = null;
    };
    // The guard's state is a ref of its own, stable for the life of the screen.
  }, [gestureRef]);
  const writeTicketText = (ticketId: string, text: string) => (s: RetroSession) => {
    const ticket = s.tickets.find(x => x.id === ticketId);
    if (ticket) ticket.text = text;
  };

    // Answers the session it wrote, or null when it wrote nothing.
    const updateSession = (updater: (s: RetroSession) => void): RetroSession | null => {
    // Editing is paused while offline: applying a change to a stale,
    // disconnected snapshot would be lost or rejected on reconnect. Inputs are
    // disabled and a banner explains the state, so this is the final guard.
    if (!isLiveRef.current) {
      // A number left for this write goes with it. Kept, it waited unseen —
      // the field showed the stored number again — and the next write after
      // the reconnect, a teammate joining included, applied it and took the
      // votes above it back.
      if (takePendingMaxVotes() !== null) resetMaxVotesDraft();
      tapBlurWritesRef.current = [];
      return null;
    }
    if (collectingTapBlurWritesRef.current) {
      collectingTapBlurWritesRef.current.push(updater);
      return sessionRef.current;
    }
    const baseSession = sessionRef.current
      ?? dataService.getTeam(team.id)?.retrospectives.find(r => r.id === sessionId)
      ?? null;

    if(!baseSession) return null;

    const newSession = JSON.parse(JSON.stringify(baseSession));
    // The team record's copy may hold an entry that is not a person.
    newSession.participants = listedPeople(newSession.participants);

    const existingIds = new Set(newSession.participants.map(p => p.id));
    const baselineMembers = getParticipants();
    baselineMembers.forEach(m => {
      if (!existingIds.has(m.id)) {
        newSession.participants!.push(m);
        existingIds.add(m.id);
      }
    });
    if (!existingIds.has(currentUser.id)) {
      newSession.participants!.push(currentUser);
      existingIds.add(currentUser.id);
    }

    // Declare which of the current user's own slices this write changed, before
    // it goes out: the merge needs that to tell a healed write of ours from a
    // broadcast we are simply behind on.
    const claimOwnChanges = (before: RetroSession, after: RetroSession) =>
      registerOwnRetroChanges(ownChangesRef.current, before, after, currentUser.id, Date.now(), { isFacilitator });
    // A number left for this write's control is a change of its own for the
    // ledger, claimed as the field's own write would be. Folded into a phase
    // change it was claimed by nobody — a phase change claims none of the
    // settings it writes — while the votes it took back were: a lost race
    // healed the number away and kept the cut.
    const pendingMaxVotes = takePendingMaxVotes();
    // And so is what the field a tap left wrote, and the text an editor left
    // for the press of this write's click, folded in the same way.
    const tapBlurWrites = [...tapBlurWritesRef.current, ...takePressLeaveWrite()];
    tapBlurWritesRef.current = [];
    let updaterBase: RetroSession = baseSession;
    if (pendingMaxVotes !== null || tapBlurWrites.length > 0) {
      if (pendingMaxVotes !== null) applyMaxVotes(newSession, pendingMaxVotes);
      tapBlurWrites.forEach(write => write(newSession));
      claimOwnChanges(baseSession, newSession);
      updaterBase = JSON.parse(JSON.stringify(newSession));
    }
    updater(newSession);
    // The viewer's own entry carries their avatar from the write that adds
    // them: sent in a write of its own right behind, it left from the same
    // revision as this one, and the server refused one of the two.
    stampOwnAvatarEntry(newSession, team, currentUser.id);
    stampSessionActionChanges(baseSession, newSession);
    claimOwnChanges(updaterBase, newSession);
    dataService.updateSession(team.id, newSession, { actorId: currentUser.id });
    dataService.persistParticipants(team.id, newSession.participants);
    setSession(newSession);
    // Sync to other clients via WebSocket
    syncService.updateSession(newSession);
    return newSession;
  };

  // Who is drawn with which avatar (none in an anonymous session), the own
  // entry kept as new as the team's choice, and the picker.
  const ownAvatar = useOwnAvatar({
    session: session ?? null,
    team,
    currentUser,
    updateSession,
    canWrite: isLive && !deniedReason,
    onTeamAvatars,
    // The presence write below goes out once on entering, whatever the
    // session holds, and carries the entry.
    entersWithAWrite: () => !presenceBroadcasted.current,
  });

  // The one-time hint that the avatar can be changed, under the header, for
  // someone who never chose one, where a picture would be drawn and saved.
  const avatarHint = useAvatarDiscoveryHint({
    userId: currentUser.id,
    hasChoice: ownAvatar.hasChoice,
    anonymous: isAnonymousSession(session),
    blocked: !!deniedReason,
    pickerOpen: ownAvatar.pickerOpen,
    openPicker: ownAvatar.openPicker,
  });

  // A vote of the viewer's, added or taken back by `write`, and the motion
  // that follows it. The write goes first and alone decides (mayAddVote judges
  // the vote on the state it is built on); the motion only follows what the
  // state did. In the guided Vote phase, while the budget draws its tokens, a
  // token flies from the next one to the card and back home for a vote taken
  // back. A vote refused for lack of votes shakes the budget.
  const castVote = (itemId: string, add: boolean, write: () => RetroSession | null) => {
      const mine = (s: RetroSession | null) => {
          const item = s?.tickets.find(x => x.id === itemId) ?? s?.groups.find(x => x.id === itemId);
          return item ? item.votes.filter(v => v === currentUser.id).length : 0;
      };
      const before = mine(sessionRef.current);
      const flies = sessionRef.current?.phase === 'VOTE' && motionAllowed()
          && !!document.querySelector(VOTE_BUDGET_HOOKS.row);
      // Measured before the write: the token it uses turns into a cast one,
      // and the dot a vote taken back leaves is gone once it is drawn.
      const from = !flies ? null : add
          ? voteFlightStart()?.getBoundingClientRect() ?? null
          : voteTargetOf(document, itemId)?.count?.lastElementChild?.getBoundingClientRect() ?? null;
      const written = write();
      // Nothing was written (the session reconnects, and edits made offline
      // are dropped): the vote stands as it was, and nothing follows it. Read
      // as "no vote of mine left", a vote taken back queued its token's
      // flight home and held its marks, played at the next state.
      if (!written) return;
      // The budget answers this vote in the commit that draws it, and in no other.
      ownVoteDrawnRef.current = true;
      afterDrawRef.current.push(() => { ownVoteDrawnRef.current = false; });
      const after = mine(written);
      if (add ? after > before : after < before) {
          // Taken back, flying home or not: the token of the vote it takes
          // back, if one is still on its way, lands on nothing.
          if (!add) takeBackCarriedVote(itemId);
          if (!flies) return;
          holdVote(itemId);
          const vote = add ? carryVote(itemId) : null;
          afterDrawRef.current.push(() => flyVote(itemId, from, vote));
      } else if (add && voteBudget(written.settings) - (votesCastByVoter(written).get(currentUser.id) ?? 0) <= 0) {
          shakeVoteBudget();
      }
  };

  // A tap the board acts on cancels the mouse a browser emulates for it: the
  // tap lays the board out again under the finger, and the click went to
  // whatever control came there. The mousedown it cancels did more, and that
  // is done here, before the tap acts: it took the focus out of the field
  // being typed — an open card editor stored its text, a group title stopped
  // being "typed", the phone's keyboard closed — and closed the reaction
  // picker. What the field writes as it is left rides the tap's own write, or
  // goes alone when the tap writes nothing (a hold).
  const actOnClaimedTap = (e: React.TouchEvent, point: TouchPoint, perform: () => void) => {
    e.preventDefault();
    const aimedAt = e.currentTarget as Element;
    // The next tap of a double tap acts only on the card or the group the
    // first reached, never on one that came under the finger.
    if (!pressesClaimedTap(gestureRef.current, aimedAt, point, e.timeStamp)) return;
    if (emojiPickerOpenId && !emojiPickerRef.current?.contains(e.target as Node)) setEmojiPickerOpenId(null);
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body) {
      const collected: Array<(s: RetroSession) => void> = [];
      collectingTapBlurWritesRef.current = collected;
      try {
        active.blur();
      } finally {
        collectingTapBlurWritesRef.current = null;
      }
      tapBlurWritesRef.current.push(...collected);
    }
    perform();
    if (tapBlurWritesRef.current.length > 0) updateSession(() => {});
  };

  // Handle icebreaker question change with debounce to prevent sync conflicts
  const handleIcebreakerChange = (value: string) => {
    // Update local state immediately for responsive UI
    setLocalIcebreakerQuestion(value);

    // Clear existing timer
    if (icebreakerTimerRef.current) {
      clearTimeout(icebreakerTimerRef.current);
    }

    // Debounce sync to server (500ms after last keystroke)
    icebreakerTimerRef.current = setTimeout(() => {
      updateSession(s => {
        s.icebreakerQuestion = value;
      });

      // Clear local state after sync
      setLocalIcebreakerQuestion(null);
    }, 500);
  };

  // Ensure each client broadcasts their presence once so the facilitator sees them immediately
  useEffect(() => {
    if (!session || presenceBroadcasted.current) return;
    presenceBroadcasted.current = true;

    updateSession((s) => {
      if (!s.participants) s.participants = [];
      if (!s.participants.some((p) => p.id === currentUser.id)) {
        s.participants.push(currentUser);
      }
      // Re-opening the session while marked as "left" means the user is back.
      if (s.leftUsers?.includes(currentUser.id)) {
        s.leftUsers = s.leftUsers.filter((id) => id !== currentUser.id);
      }
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id, currentUser.id]);

  // The reader's votes, counted as the participants panel counts every row's
  // (utils/voteBudget.ts → votesCastByVoter): cards and groups together, a
  // grouped card's own votes included, stacked votes one by one. One count, so
  // the bar and the reader's row in the panel cannot drift apart.
  const myVotesCast = session ? (votesCastByVoter(session).get(currentUser.id) ?? 0) : 0;
  // What is left of the number. Infinite with unlimited votes: it never runs
  // out, so the Vote phase never finishes anyone on its own.
  const budgetLeft = session ? voteBudget(session.settings) - myVotesCast : 0;
  // What the reader can still place (votesLeftToPlace): in the guided Vote phase
  // with one vote per item, never more than the items still without their vote.
  // The bar's "N votes remaining", the automatic finish below, its un-finish and
  // the Finished button all read it, and the panel's own row shows the same
  // number. Unlimited votes, no number and the open board (whose phase is not
  // VOTE) keep the budget, as before.
  const votesLeft = (session?.phase === 'VOTE' ? votesLeftToPlace(session, currentUser.id, myVotesCast) : null) ?? budgetLeft;
  // The votes the reader must still place before "I'm Finished" can be
  // pressed, while the facilitator asks for every vote (utils/voteOptions.ts).
  const votesToPlaceFirst = session ? votesToPlaceBeforeFinishing(session.settings, votesLeft) : 0;
  // What the vote buttons offer: a number left in the votes field for the
  // click now leaving it counts already, as it will in that click's write
  // (updateSession folds it in, and mayAddVote judges the vote on the result).
  // The budget alone: a button refuses a second vote on its own item itself.
  const votesLeftToCast = session && pendingMaxVotes !== null
    ? voteBudget({ ...session.settings, maxVotes: pendingMaxVotes }) - myVotesCast
    : budgetLeft;
  // A vote button pressed while it cannot add: the budget shakes when the
  // reason is the budget, never "one vote per item" (castVote above).
  const refuseVote = () => {
      if (votesLeftToCast <= 0) shakeVoteBudget();
  };

  // Auto Finish / Unfinish Effect: finished once the reader can place no more
  // votes (votesLeft above), un-finished when one can be placed again (a vote
  // taken back, the number raised, one vote per item turned off).
  useEffect(() => {
      if (!session || session.phase !== 'VOTE') return;

      const wasFinished = session.finishedUsers?.includes(currentUser.id) || false;
      const wasAutoFinished = session.autoFinishedUsers?.includes(currentUser.id) || false;

      // Auto FINISH if 0 votes left
      if (votesLeft <= 0 && !wasFinished) {
          const timer = setTimeout(() => {
              updateSession(s => {
                  if (!s.finishedUsers.includes(currentUser.id)) {
                      s.finishedUsers.push(currentUser.id);
                  }
                  if (!s.autoFinishedUsers) s.autoFinishedUsers = [];
                  if (!s.autoFinishedUsers.includes(currentUser.id)) {
                      s.autoFinishedUsers.push(currentUser.id);
                  }
              });
          }, 800);
          return () => clearTimeout(timer);
      }

      // Auto UN-FINISH if votes become available (e.g. user removed a vote, or
      // maxVotes increased), and a mark "Must cast all votes" no longer allows.
      if (votesLeft > 0 && (wasAutoFinished || (wasFinished && votesToPlaceFirst > 0))) {
           updateSession(s => {
               s.finishedUsers = s.finishedUsers.filter(id => id !== currentUser.id);
               s.autoFinishedUsers = (s.autoFinishedUsers || []).filter(id => id !== currentUser.id);
           });
      }
  }, [votesLeft, votesToPlaceFirst, session?.phase, currentUser.id, session?.finishedUsers, session?.autoFinishedUsers]);


  // Initialize review actions when entering OPEN_ACTIONS phase
  useEffect(() => {
      if (session?.phase !== 'OPEN_ACTIONS') return;

      const currentTeam = dataService.getTeam(team.id) || team;
      const prevRetros = currentTeam.retrospectives.filter(r => r.id !== sessionId);
      const globalOpen = currentTeam.globalActions.filter(a => !a.done);
      // Exclude proposals - only accepted actions (type !== 'proposal') should appear
      const retroOpen = prevRetros.flatMap(r => r.actions.filter(a => !a.done && a.type !== 'proposal'));

      const snapshot = [...globalOpen, ...retroOpen].map(a => ({
          ...a,
          contextText: buildActionContext(a, currentTeam)
      }));

      const allIds = snapshot.map(a => a.id);

      if (reviewActionIds.length === 0 && allIds.length > 0) {
          setReviewActionIds([...new Set(allIds)]);
      }

      if (isFacilitator) {
            const existingSnapshot = session.openActionsSnapshot || [];
            const existingMap = new Map(existingSnapshot.map(a => [a.id, a]));

            const mergedSnapshot: ActionItem[] = snapshot.map(a => {
                const existing = existingMap.get(a.id);
                return {
                    ...a,
                  done: existing?.done ?? a.done,
                  assigneeId: existing?.assigneeId ?? a.assigneeId,
                  // A link only the snapshot holds (the server patched it) survives.
                  ...jiraLinkFields(a.jira, existing?.jira),
              };
          });

            existingSnapshot.forEach(a => {
                if (!mergedSnapshot.some(m => m.id === a.id)) mergedSnapshot.push(a);
            });

          // Block (b): the closed actions this retro puts to the team. Unioned
          // with what is already listed rather than replaced — the existing
          // entries are what "Rate now" adds, and what makes leaving the phase
          // and coming back show the same round with every vote still there.
          //
          // An action deferred during *this* round stays in the list, marked,
          // rather than being filtered out: "Rate later" is a toggle, and a row
          // the facilitator cannot see is a row they cannot un-defer.
          // `selectClosedActionsForRating` still refuses to *re-add* one, so the
          // deferral is never undone behind their back.
          let nextClosedSnapshot: ActionItem[] | null = null;
          // Hoisted beside the snapshot because the single write below needs
          // both: the rows, and which of them were just reset.
          const clearedIds = new Set<string>();
          if (isActionImpactRatingEnabled(currentTeam)) {
            const alreadyListed = session.closedActionsSnapshot ?? [];
            const listedIds = new Set(alreadyListed.map(a => a.id));
            const freshlySelected = selectClosedActionsForRating(currentTeam, {
              id: sessionId,
              openActionsSnapshot: mergedSnapshot
            }).filter(a => !listedIds.has(a.id));

            // An action a *previous* retro postponed is being put back to the
            // team, so the votes it collected then are cleared before this
            // round starts. "Rate later" promises the question is asked again,
            // and a vote left in place would be seeded straight back into the
            // row below — the person who answered early would never actually be
            // re-asked, which is the whole point of postponing.
            //
            // Here rather than at the deferral so the toggle stays lossless: a
            // mis-click is still undoable, and the votes only go when the round
            // that would have shown them really reopens. Facilitator-only, like
            // the rest of this block, so there is exactly one writer.
            const reReadied = freshlySelected.filter(
              a => a.impactDeferredBy && a.impactDeferredBy !== sessionId
            );
            reReadied.forEach(a => {
              dataService.resetActionImpactRatings(team.id, a.id);
              clearedIds.add(a.id);
            });

            const candidate = [...alreadyListed, ...freshlySelected].map(a => ({
              ...a,
              ...(clearedIds.has(a.id) ? { impactRatings: undefined } : {}),
              contextText: buildActionContext(a, currentTeam)
            }));

            const unchanged =
              candidate.length === alreadyListed.length &&
              candidate.every((a, i) => a.id === alreadyListed[i]?.id);
            if (!unchanged) nextClosedSnapshot = candidate;
          }

          // One write, so the second updater never runs against state the first
          // has not produced yet and the round cannot lose a race with its own
          // sibling write.
          updateSession(s => {
            s.openActionsSnapshot = mergedSnapshot;
            if (nextClosedSnapshot) {
              s.closedActionsSnapshot = nextClosedSnapshot;
              // Seed the live mirror from the votes the action already carries,
              // so the row's tally and the dashboard average — which read the
              // same votes from the team record — cannot disagree.
              //
              // Except for the actions this entry just cleared: those were
              // postponed by an earlier retro and are being asked again from
              // scratch, so seeding them would put back exactly the answers the
              // reset removed.
              const seeded = { ...(s.actionImpactVotes ?? {}) };
              let seededAny = false;
              for (const id of clearedIds) {
                if (seeded[id] === undefined) continue;
                delete seeded[id];
                seededAny = true;
              }
              for (const action of nextClosedSnapshot) {
                if (seeded[action.id] || clearedIds.has(action.id)) continue;
                const stored = action.impactRatings;
                if (!stored || Object.keys(stored).length === 0) continue;
                seeded[action.id] = { ...stored };
                seededAny = true;
              }
              if (seededAny) s.actionImpactVotes = seeded;
            }
          });
      } else if (!reviewActionIds.length && session.openActionsSnapshot?.length) {
          setReviewActionIds(session.openActionsSnapshot.map(a => a.id));
      }
  }, [session?.phase, refreshTick, isFacilitator]);

  // Initialize history actions when entering REVIEW phase
  useEffect(() => {
      if (session?.phase !== 'REVIEW') return;

      const currentTeam = dataService.getTeam(team.id) || team;
      const newActionIds = sessionRef.current?.actions.map(a => a.id) || [];

      const allGlobal = currentTeam.globalActions;
      // Exclude proposals - only accepted actions should appear
      const allRetroActions = currentTeam.retrospectives.filter(r => r.id !== sessionId).flatMap(r => r.actions.filter(a => a.type !== 'proposal'));

      const relevantActions = [...allGlobal, ...allRetroActions]
        .filter(a => !a.done && !newActionIds.includes(a.id))
        .map(a => ({ ...a, contextText: buildActionContext(a, currentTeam) }));

      if (historyActionIds.length === 0 && relevantActions.length > 0) {
          setHistoryActionIds(relevantActions.map(a => a.id));
      }

      if (isFacilitator) {
          const existingSnapshot = session.historyActionsSnapshot || [];
          const existingMap = new Map(existingSnapshot.map(a => [a.id, a]));

          // Merge: keep done/assigneeId from existing snapshot when available,
          // and a Jira link from whichever copy knows it: this snapshot is where
          // participants read the link of a previous action (finding A-5).
          const mergedSnapshot: ActionItem[] = relevantActions.map(a => {
              const existing = existingMap.get(a.id);
              return {
                  ...a,
                  done: existing?.done ?? a.done,
                  assigneeId: existing?.assigneeId ?? a.assigneeId,
                  ...jiraLinkFields(a.jira, existing?.jira),
              };
          });

          // Add back actions that were in the existing snapshot but filtered
          // out of relevantActions (e.g. because they were toggled done)
          existingSnapshot.forEach(a => {
              if (!mergedSnapshot.some(m => m.id === a.id)) mergedSnapshot.push(a);
          });

          const currentIds = existingSnapshot.map(a => a.id).join(',');
          const mergedIds = mergedSnapshot.map(a => a.id).join(',');
          // A link counts: after a creation from this step only the link
          // changes, and the participants would never see it.
          const statesChanged = existingSnapshot.some(a => {
              const m = mergedSnapshot.find(x => x.id === a.id);
              return m && (m.done !== a.done || m.assigneeId !== a.assigneeId || !sameJiraLink(m.jira, a.jira));
          });

          if (currentIds !== mergedIds || statesChanged) {
              updateSession(s => { s.historyActionsSnapshot = mergedSnapshot; });
          }
      } else if (!historyActionIds.length && session.historyActionsSnapshot?.length) {
          setHistoryActionIds(session.historyActionsSnapshot.map(a => a.id));
      }
  }, [session?.phase, refreshTick, isFacilitator]);

  // AI: auto-generate review summary when entering REVIEW phase
  const reviewSummaryGeneratedRef = useRef(false);
  useEffect(() => {
    if (!aiEnabled || !isFacilitator || session?.phase !== 'REVIEW') {
      if (session?.phase !== 'REVIEW') reviewSummaryGeneratedRef.current = false;
      return;
    }
    if (session.reviewSummary || reviewSummaryGeneratedRef.current) return;
    // Nothing to summarize when the brainstorm produced no tickets
    const hasTickets = session.tickets?.some(t => t.text?.trim());
    if (!hasTickets) return;
    reviewSummaryGeneratedRef.current = true;

    const sentToken = dataService.getSessionToken();
    appFetch('/api/ai/generate-retro-summary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionToken: sentToken,
        sessionData: {
          name: session.name,
          columns: session.columns,
          tickets: session.tickets,
          groups: session.groups,
          actions: session.actions,
          // The opening question asked, never leftover sprint answers (docs/agents/mood.md).
          ...moodForAi(session),
          roti: session.roti
        }
      })
    })
      // Decision D3b: a refusal because the team's password was changed is
      // reported, so the session says so instead of only lacking a summary.
      .then(r => {
        if (r.ok) return r.json();
        void noteRevokedResponse(r, sentToken);
        return null;
      })
      .then(data => {
        if (data?.summary) {
          updateSession(s => {
            if (!s.reviewSummary) s.reviewSummary = data.summary;
          });
        }
      })
      .catch(() => {});
  }, [session?.phase, aiEnabled, isFacilitator]);

  // The session tools, held once for the whole screen (docs/agents/session-tools.md):
  // the side panel's rail and drawer, the header's button below lg, the
  // cards' tools buttons, the dialog and the one live region that says what
  // arrived. The side panel's section is local to this browser, and opens on
  // the participants for everyone, as in a health check.
  const sessionTools = useSessionTools({
    session,
    sessionKind: 'retrospective',
    teamAgreements: team.agreements,
    members: team.members,
    formerMembers: team.archivedMembers,
    currentUserId: currentUser.id,
    people: getParticipants(),
    isFacilitator,
    isLive: isLive && !deniedReason,
    ready: serverStateApplied,
    cardShown: (card) => !session || cardStillShown(session, card, currentUser.id),
    updateSession
  });
  const localParticipantsPanelCollapsed = sessionTools.controller.section !== 'participants';

  if (!session) return <div>{tr('session.notFound')}</div>;
  const participants = getParticipants();
  // Participants the facilitator marked as having left mid-retro. They stay
  // listed in the panel (so everyone can see they were here) but are excluded
  // from every "waiting for X" counter so the session never waits on them.
  const leftUserIds = new Set(session.leftUsers ?? []);
  const activeParticipants = participants.filter(p => !leftUserIds.has(p.id));
  // An open board lists who is on it right now, and no one else.
  const connectedParticipants = participants.filter(p => connectedUsers.has(p.id));
  const assignableMembers = getAssignableMembers(team);
  // The Jira control of each follow-up action accepted at Close (54.0), as
  // the Review step draws it: the links this browser's cache holds for the
  // retro win over none (a creation lands there before the server's patch of
  // the live session), and a creation refreshes the screen.
  const closeJira = (): RotiFollowUpJira => {
    const currentTeam = dataService.getTeam(team.id) || team;
    const recordActions = new Map(
      (currentTeam.retrospectives.find(retro => retro.id === session.id)?.actions ?? []).map(action => [action.id, action])
    );
    return {
      teamId: team.id,
      sessionId: session.id,
      kind: 'retro',
      requestedBy: currentUser.name,
      team: currentTeam,
      session,
      isLive,
      linkOf: (action) => mergeJiraLink(recordActions.get(action.id)?.jira, action.jira),
      onCreated: () => setRefreshTick(tick => tick + 1)
    };
  };

  // --- Logic ---
  const handleExit = () => {
      // A number or a card's text just left for this button is written first,
      // through the session's own write, so the exit's save below carries it.
      const leaving = (pendingMaxVotesRef.current !== null || pressLeaveWaits()
          ? updateSession(() => {})
          : null) ?? session;
      dataService.persistParticipants(team.id, getParticipants());
      // Shared rule (utils/sessionStatus.ts): a retro that reached Close stays
      // closed. This used to reopen it whenever the facilitator left from an
      // earlier phase — which is where "View Summary" plus a click back through
      // the phases left it, putting a finished retro back in progress.
      leaving.status = effectiveSessionStatus(leaving);
      dataService.updateSession(team.id, leaving, { actorId: currentUser.id });
      onExit();
  };

  const handleRandomIcebreaker = (category: IcebreakerCategory | null = null) => {
      // The question is session content: it is drawn in the retro's template
      // language, not in the facilitator's interface language. Never the one
      // on the screen again, from the facilitator's category if they chose one.
      const random = getRandomIcebreaker(contentLanguage, Math.random, { category, except: session.icebreakerQuestion });
      updateSession(s => s.icebreakerQuestion = random);
  };

  // Who answers the icebreaker next (docs/agents/content-library.md): drawn by
  // the facilitator among those connected and not marked as having left.
  const speakerDrawIds = drawableIds(participants, session.leftUsers, connectedUsers);
  const icebreakerSpeakerDraw = {
      participants,
      eligibleIds: speakerDrawIds,
      currentUserId: currentUser.id,
      onDraw: () => updateSession(s => { s.speakerDraw = drawNextSpeaker(s.speakerDraw, speakerDrawIds) ?? undefined; }),
      onStartOver: () => updateSession(s => { s.speakerDraw = clearSpeakerDraw(s.speakerDraw); }),
  };

  // Facilitator marks a participant as having left the retro (or as returned).
  // The participant is never removed from the roster: the panel keeps showing
  // them with a "Left" badge while all counters stop waiting for them.
  const handleToggleParticipantLeft = (userId: string) => {
      updateSession(s => {
          const left = new Set(s.leftUsers ?? []);
          if (left.has(userId)) {
              left.delete(userId);
          } else {
              left.add(userId);
          }
          s.leftUsers = [...left];
      });
  };

  // Turning one vote per item on keeps each voter's one vote on every card
  // and group (utils/voteBudget.ts), the rule the merge re-applies too.
  const handleToggleOneVote = (checked: boolean) => {
      updateSession(s => {
          s.settings.oneVotePerTicket = checked;
          if (checked) keepOneVotePerItem(s);
      });
  };

  const handleMaxVotesChange = (newVal: number) => { updateSession(s => applyMaxVotes(s, newVal)); };
  // The arrows move the number the write starts from, a typed one just left
  // for them included (updateSession folds it in first).
  const stepMaxVotes = (step: number) => { updateSession(s => applyMaxVotes(s, s.settings.maxVotes + step)); };

  // Turning unlimited votes off is lowering the number to the one shown.
  const handleToggleUnlimitedVotes = (unlimited: boolean) => {
      updateSession(s => {
          s.settings.unlimitedVotes = unlimited;
          if (!unlimited) capVotes(s, s.settings.maxVotes);
      });
  };

  // The open board's other settings (BoardSettingsDialog): a hidden board is
  // the guided Brainstorm's "Reveal cards" turned off — one setting.
  const handleHideBoardCards = (hidden: boolean) => {
      updateSession(s => { s.settings.revealBrainstorm = !hidden; });
  };
  const handleDisableVoting = (disabled: boolean) => {
      updateSession(s => { s.settings.votingDisabled = disabled; });
  };
  const handleHideVoteCount = (hidden: boolean) => {
      updateSession(s => { s.settings.voteCountHidden = hidden; });
  };

  // The one phase change, and the one way between a guided retro and an open
  // board (utils/openBoard.ts): the board is a phase of its own, so switching
  // the type stops the timer, clears "finished" and closes the editors exactly
  // as moving to the next phase does.
  const setPhase = (p: string) => updateSession(s => {
      const fromBoard = isOpenBoard(s);
      recordBoardTypeChange(s, p);
      s.phase = p;
      // Shared with the health check (utils/sessionTimer.ts): entering a phase
      // stops the timer at that phase's timebox, the one the facilitator set
      // for it in this retro or else its default. An open timer editor closes
      // itself on the phase change.
      resetTimer(s.settings, phaseTimerSeconds(s.settings, p, getRetroPhaseDefaultTimerSeconds(p) ?? s.settings.timerInitial ?? DEFAULT_TIMER_SECONDS));
      s.finishedUsers = [];
      s.autoFinishedUsers = [];
      setIsEditingColumns(false);
      setEditingTicketId(null);
      // Shared with the health check: opening Close ends the session, and
      // browsing back through the phases afterwards does not reopen it.
      s.status = effectiveSessionStatus(s);

      // Auto-expand the first topic (topic 1, `discussTopics`) when entering
      // the Discuss phase. Not on the way back from an open board while the
      // topic the discussion was on is still one: turning the retro back must
      // not move it. The board may have grouped or deleted it, and a focus on
      // nothing expands nothing. Under the facilitator's choice of topics, the
      // first one it takes up — topic 1 whenever it takes one — or none when
      // it sets every topic aside (utils/discussScope.ts).
      const topics = discussTopics(s);
      const keepsFocus = fromBoard && topics.some(topic => topic.id === s.discussionFocusId);
      if (p === 'DISCUSS' && !keepsFocus && topics.length > 0) {
        s.discussionFocusId = discussSelection(s).discussed[0]?.id ?? null;
      }
  });

  // Facilitator-only, and only while the retro is going: one that reached
  // Close stays as it is (canSwitchBoardType).
  const maySwitchBoardType = isFacilitator && canSwitchBoardType(session);
  const switchToOpenBoard = () => setPhase(OPEN_BOARD_PHASE);
  const switchToGuidedRetro = () => setPhase(guidedResumePhase(session));

  // A board kept open for weeks may have to change its anonymity on the way.
  // Hiding asks nothing; showing the authors again shows them on every card,
  // the ones written while the board was anonymous too, so it asks first.
  const handleToggleAnonymous = (anonymous: boolean) => {
      if (!anonymous) {
          setConfirmingShowAuthors(true);
          return;
      }
      updateSession(s => { s.settings.isAnonymous = true; });
  };

  const showAuthors = () => {
      setConfirmingShowAuthors(false);
      updateSession(s => { s.settings.isAnonymous = false; });
  };

  const applyActionUpdate = (actionId: string, updater: (a: ActionItem) => void, fallback?: ActionItem) => {
      updateSession(s => {
          const buckets = [s.actions, s.openActionsSnapshot, s.historyActionsSnapshot];
          let updated = false;
          buckets.forEach(list => list?.forEach(a => {
              if (a.id === actionId) {
                  updater(a);
                  updated = true;
              }
          }));

          if (!updated && fallback) {
              if (!s.openActionsSnapshot) s.openActionsSnapshot = [];
              const cloned = JSON.parse(JSON.stringify(fallback));
              updater(cloned);
              s.openActionsSnapshot.push(cloned);
          }
      });
  };

  // --- Impact rating on closed actions (Open Actions, block b).
  //
  // Every vote takes the same two-step path `done` and `assigneeId` already
  // take in this phase: the team record first (durable, and for the vote it
  // goes through the narrow per-user route so concurrent voters cannot
  // overwrite each other), then the session blob so the other screens update
  // live. The blob is a view; the team record is the truth.
  const handleRateAction = (actionId: string, vote: ActionImpactVote | null) => {
      dataService.rateActionImpact(team.id, actionId, currentUser.id, vote);
      updateSession(s => {
          const all = (s.actionImpactVotes ??= {});
          const forAction = (all[actionId] = { ...(all[actionId] ?? {}) });
          if (vote === null) delete forAction[currentUser.id];
          else forAction[currentUser.id] = vote;
      });
      setRefreshTick(tick => tick + 1);
  };

  // "Rate later": stamp the deferral on the team record so the *next* retro
  // asks again. Facilitator-only, one writer, so the whole-action route is safe
  // here.
  //
  // It is a *toggle*, and the row stays on screen while it is on. Removing the
  // row was the obvious implementation and the wrong one: the only control that
  // could bring it back was "Rate now", which lives on the open-actions list
  // above and is gone once the action is closed — so a mis-click cost the round
  // that action for good, with no undo anywhere in the session.
  //
  // The votes already cast are left alone for the same reason. They are the
  // participants' answers, not the facilitator's to discard, and un-deferring
  // has to put the row back exactly as it was.
  const handleToggleDeferRating = (actionId: string) => {
      const listed = session?.closedActionsSnapshot ?? [];
      const deferred = listed.some(a => a.id === actionId && a.impactDeferredBy === sessionId);
      dataService.setActionImpactDeferral(team.id, actionId, deferred ? null : sessionId);
      updateSession(s => {
          s.closedActionsSnapshot = (s.closedActionsSnapshot ?? []).map(a =>
              a.id === actionId ? { ...a, impactDeferredBy: deferred ? undefined : sessionId } : a
          );
      });
      setRefreshTick(tick => tick + 1);
  };

  // "Rate now": pull an action the facilitator just ticked off into this
  // round, overriding the one-retro lag for the case where the work actually
  // finished weeks ago and is only being recorded today.
  const handleRateNow = (action: ActionItem) => {
      const currentTeam = dataService.getTeam(team.id) || team;
      // Clear any deferral, or the phase-entry effect would drop the row again.
      dataService.setActionImpactDeferral(team.id, action.id, null);
      updateSession(s => {
          const listed = s.closedActionsSnapshot ?? [];
          // Already in the round: the only thing left to do is lift a deferral,
          // so "Rate now" and the "Rate later" toggle agree on the state.
          if (listed.some(a => a.id === action.id)) {
              s.closedActionsSnapshot = listed.map(a =>
                  a.id === action.id ? { ...a, impactDeferredBy: undefined } : a
              );
              return;
          }
          s.closedActionsSnapshot = [
              ...listed,
              { ...action, contextText: buildActionContext(action, currentTeam) }
          ];
      });
      setRefreshTick(tick => tick + 1);
  };

  const handleToggleImpactReveal = () => {
      updateSession(s => {
          s.settings.revealActionImpact = !s.settings.revealActionImpact;
      });
  };

  const handleDismissRatingNotice = () => {
      dataService.dismissActionImpactNotice(team.id);
      setRefreshTick(tick => tick + 1);
  };

  // --- AI Group Title Suggestion ---
  const suggestGroupTitle = (groupId: string) => {
    if (!aiEnabled) return;
    const currentSession = sessionRef.current;
    // Read when the timer fires: cards hidden since the drop stay unread.
    if (!currentSession || !assistantMayReadCards(currentSession)) return;
    const ticketTexts = currentSession.tickets
      .filter(t => t.groupId === groupId)
      .map(t => t.text)
      .filter(Boolean);
    if (ticketTexts.length < 2) return;

    setAiSuggestingGroupId(groupId);
    const sentToken = dataService.getSessionToken();
    appFetch('/api/ai/suggest-group-title', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionToken: sentToken, ticketTexts })
    })
      .then(r => {
        if (r.ok) return r.json();
        void noteRevokedResponse(r, sentToken);
        return null;
      })
      .then(data => {
        if (data?.title) {
          updateSession(s => {
            const grp = s.groups.find(g => g.id === groupId);
            if (grp && !grp.title) {
              grp.title = data.title;
            }
          });
        }
      })
      .catch(() => {})
      .finally(() => setAiSuggestingGroupId(null));
  };

  // --- AI Suggest Ticket Groups (facilitator validates each suggestion) ---
  const fetchAiGroupSuggestions = () => {
    const currentSession = sessionRef.current;
    if (!currentSession || !assistantMayReadCards(currentSession)) return;
    if (!aiEnabled) return;

    const ungrouped = currentSession.tickets.filter(t => !t.groupId);
    if (ungrouped.length < 2) {
      setAiGroupSuggestions([]);
      setAiGroupSuggestionsError(null);
      setAiGroupSuggestionsLoading(false);
      return;
    }

    const payload = {
      sessionToken: dataService.getSessionToken(),
      tickets: ungrouped.map(t => {
        const col = currentSession.columns.find(c => c.id === t.colId);
        return { id: t.id, text: t.text, colId: t.colId, colTitle: col?.title };
      })
    };

    setAiGroupSuggestionsLoading(true);
    setAiGroupSuggestionsError(null);
    setAiGroupSuggestions(null);

    appFetch('/api/ai/suggest-groups', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then(r => {
        if (!r.ok) {
          void noteRevokedResponse(r, payload.sessionToken);
          // Said in the reader's words. The route sends no detail (audit
          // H21), and one read here would be the server's English sentence.
          throw new NoticeError({ key: 'session.aiGroups.analyzeFailed' });
        }
        return r.json();
      })
      .then((data: { groups?: AiSuggestedGroup[] }) => {
        setAiGroupSuggestions(Array.isArray(data?.groups) ? data.groups : []);
      })
      .catch(err => {
        // Anything else is the browser's own words ("Failed to fetch", a
        // parse error): the request failed, which the reader is told.
        setAiGroupSuggestionsError(err instanceof NoticeError ? err.notice : { key: 'session.aiGroups.requestFailed' });
        setAiGroupSuggestions([]);
      })
      .finally(() => setAiGroupSuggestionsLoading(false));
  };

  const openAiGroupSuggestions = () => {
    setAiGroupSuggestionsOpen(true);
    fetchAiGroupSuggestions();
  };

  const applyAiSuggestedGroups = (suggestions: AiSuggestedGroup[]) => {
    if (!suggestions || suggestions.length === 0) return;
    // Its groups name what the cards hold: none while a board hides them.
    if (!sessionRef.current || !assistantMayReadCards(sessionRef.current)) return;
    updateSession(s => {
      // The cards' votes go with them (retroGrouping.ts → combineVotes).
      applySuggestedClusters(s, suggestions);
    });
  };

  const handleAcceptAiSuggestion = (suggestion: AiSuggestedGroup) => {
    applyAiSuggestedGroups([suggestion]);
  };

  // Dismissal is tracked inside AiGroupSuggestionsModal. We intentionally do NOT
  // remove the suggestion from `aiGroupSuggestions` here: filtering the list
  // reshuffles its indexes and would reactivate already-accepted groups.

  const handleAcceptAllAiSuggestions = (suggestions: AiSuggestedGroup[]) => {
    applyAiSuggestedGroups(suggestions);
  };

  const closeAiGroupSuggestions = () => {
    setAiGroupSuggestionsOpen(false);
  };

  // --- Drag & Drop ---
  // (resetDragState puts a held card down: declared with the press, whose
  // drag's end calls it.)

  // Create a fully opaque drag image (browsers make the default ghost
  // semi-transparent). Shared by the Group phase's card drag and the Brainstorm
  // move, which drags whole group containers as well as single cards.
  const setOpaqueDragImage = (e: React.DragEvent) => {
      const cardEl = e.currentTarget as HTMLElement;
      const clone = cardEl.cloneNode(true) as HTMLElement;
      clone.style.opacity = '1';
      clone.style.transform = 'none';
      clone.style.position = 'absolute';
      clone.style.top = '-9999px';
      clone.style.left = '-9999px';
      clone.style.width = `${cardEl.offsetWidth}px`;
      clone.style.pointerEvents = 'none';
      clone.style.zIndex = '9999';
      document.body.appendChild(clone);
      e.dataTransfer.setDragImage(clone, cardEl.offsetWidth / 2, 20);
      // Clean up the clone after the drag starts
      requestAnimationFrame(() => {
          document.body.removeChild(clone);
      });
  };

  // Words dragged out of a field — a card's editor, a group's title — hold no
  // card and no group, and the browser drops them: moved within the field, put
  // in another field that takes them (no title does: refusesFieldText), or
  // refused anywhere else. Taken as a drag of the card, they
  // grouped the card being edited with the one they were dropped on, and the
  // board cancelled their drop in the field itself, so they moved nowhere.
  // A field that left the page drags nothing: Firefox sends it no dragend,
  // and every later drag read as its words.
  const dragsFieldText = () => {
      const source = pressRef.current.dragSource;
      return isFieldText(source) && source.isConnected;
  };
  // A card's or a group's own drag starts at that element, while it can be
  // dragged: a card inside a group is a drag of its own (its dragstart stops
  // at the card). Words selected in a card that cannot be dragged right now —
  // every card on a board while a group is held, a grouped card in
  // Brainstorm — start their drag at the words (pass 13 of 42.1), or at the
  // card itself, pressed on its padding inside the selection, and at a group
  // that cannot be moved the same way (pass 14): it went up to the card's
  // handler, or its group's, which took it for theirs, and the board dropped
  // what the keyboard held there. Their end is not the board's either: only
  // the end of a drag whose start the board took puts its hold down
  // (dragStarts).
  const dragsOwnElement = (e: React.DragEvent) =>
      e.nativeEvent.target === e.currentTarget && (e.currentTarget as HTMLElement).draggable;
  // A press in a poll drawn on a card (CardPolls) answers it, or shows its
  // results: dragged on, it moves neither the card nor its group, as a tap
  // there picks neither up (inCardPolls). Refused at its start, the browser
  // drags nothing.
  const refusesPollDrag = (e: React.DragEvent) => {
      const press = pressRef.current;
      if (!press.active || !inCardPolls(press.target) || !(e.currentTarget as HTMLElement).contains(press.target)) return false;
      e.preventDefault();
      return true;
  };
  // Only a drag the board started — a card's, a group's — drops what it
  // carries. Any other drag carries nothing the board holds: words from a
  // field, the page's own text, a file or text from another window. Taken
  // for a drop, they performed what the keyboard or a tap held — the held
  // card grouped with the card under the pointer, the held group moved, for
  // everyone — and so did words whose field a teammate's write drew again
  // during their drag.
  const boardDrags = () => pressRef.current.boardDrag;
  // Where a drag the board did not start may land: words from a field, in a
  // field — moved within it, or into another that takes them (no title does:
  // refusesFieldText). A column, a card or a group refuses everything else,
  // and no field takes a file: dropped and taken by nothing, the browser
  // opened it, and Firefox sends no dragend to a field React moved during
  // the drag of its words, whose drag then looked as if it went on.
  const fieldTakesDrag = (e: React.DragEvent) =>
      dragsFieldText() && isFieldText(e.target) && !Array.from(e.dataTransfer?.types ?? []).includes('Files');
  const refusesForeignDrag = (e: React.DragEvent) => {
      if (fieldTakesDrag(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'none';
  };
  // A title writes on every keystroke, and the browser drops words as two
  // edits — they leave where they were, then arrive — from one revision: the
  // server kept the first alone, and the words were gone for everyone, moved
  // within a title or into it. Words from a field, its own included, are
  // refused there; a drop from outside the page is the column's.
  const refusesFieldText = {
      onDragOver: (e: React.DragEvent) => {
          if (!dragsFieldText()) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'none';
      },
      onDrop: (e: React.DragEvent) => { if (dragsFieldText()) e.preventDefault(); },
  };

  const handleDragStart = (e: React.DragEvent, ticket: Ticket) => {
      pressRef.current.boardDrag = true;
      setDraggedTicket(ticket);
      setIsSelectThenDrop(false);
      e.dataTransfer.effectAllowed = 'move';
      setOpaqueDragImage(e);
      e.stopPropagation();
  };

  // Pick a card up for the pointerless select-then-drop flow, shared by touch
  // (tap the card) and the keyboard (Enter/Space on the focused card).
  const pickUpTicket = (ticket: Ticket) => {
      // Avoid replacing the currently selected card when we're already in a select-then-drop flow
      if (isSelectThenDrop && draggedTicket) {
          return;
      }

      // A hold of the keyboard or a tap is no drag: a drag's end left
      // unheard does not drop it.
      pressRef.current.boardDrag = false;
      setDraggedTicket(ticket);
      setIsSelectThenDrop(true);
      setDragTarget({ type: 'ITEM', id: ticket.id });
  };

  type GroupingTarget =
      | { kind: 'ticket'; ticket: Ticket }
      | { kind: 'group'; group: Group }
      | { kind: 'column'; colId: string };

  /**
   * The pointerless half of grouping (H42, WCAG 2.1.1), which was pointer-only.
   * Every target exposes it as an ordinary button, so this runs on `onClick` and
   * the keyboard gets native activation. `resolveGroupingActivation` holds the
   * rules; this only performs them.
   */
  const handleGroupingActivate = (
      target: GroupingTarget,
      mode: BoardMode
  ) => {
      const action = resolveGroupingActivation({
          // The open board regroups cards exactly as the Group phase does.
          isGroupPhase: (mode === 'GROUP' && session.phase === 'GROUP')
              || (mode === 'BOARD' && isOpenBoard(session)),
          hasSelection: !!draggedTicket,
          isSelected: target.kind === 'ticket' && draggedTicket?.id === target.ticket.id,
          canPickUp: target.kind === 'ticket'
      });

      switch (action) {
          case 'none':
              return;
          case 'cancel':
              resetDragState();
              return;
          case 'pick-up':
              if (target.kind === 'ticket') pickUpTicket(target.ticket);
              return;
          case 'drop':
              switch (target.kind) {
                  case 'ticket':
                      performDropOnTicket(target.ticket);
                      break;
                  case 'group':
                      performDropOnGroup(target.group);
                      break;
                  case 'column':
                      performDropOnColumn(target.colId);
                      break;
              }
      }
  };

  const handleDragOverColumn = (e: React.DragEvent, colId: string) => {
      e.preventDefault();
      // Only set drag target if we aren't already hovering a specific item
      // This is a bit tricky with event bubbling, so we rely on stopPropagation in items
      setDragTarget({ type: 'COLUMN', id: colId });
  };

  const handleDragOverItem = (e: React.DragEvent, itemId: string) => {
      e.preventDefault();
      e.stopPropagation(); // Prevent column from catching this
      setDragTarget({ type: 'ITEM', id: itemId });
  };

  // On a board a held card goes only where it can be read with, and only while
  // its holder can still read it (openBoard.ts → canDropHeldCard): never onto a
  // card, or into a group, holding a card this viewer cannot read. Every path
  // checks it here — drag, tap and keyboard — against the session as it is
  // now, not as the target was drawn: the cards may have been hidden since,
  // before the effect that puts the hold down has run.
  const boardReceives = (target: BoardDropTarget) =>
      !draggedTicket || canDropHeldCard(session, draggedTicket.id, target, currentUser.id);

  const performDropOnColumn = (colId: string) => {
      setDragTarget(null);
      if(!draggedTicket) return;
      if (!allowsRegrouping(session)) return;
      if (!boardReceives({ kind: 'column', id: colId })) {
          resetDragState();
          return;
      }
      // On a board a card goes back to its own column as often as anywhere:
      // when that changes nothing (ungrouped, already there, no "from" chip),
      // write nothing — every client would pay a broadcast for it.
      const held = session.tickets.find(t => t.id === draggedTicket.id);
      if (held && !held.groupId && held.colId === colId && !held.originColId) {
          resetDragState();
          return;
      }

      updateSession(s => {
          removeTicketFromGroup(s, draggedTicket.id, colId);
      });
      resetDragState();
  };

  const handleDropOnColumn = (e: React.DragEvent, colId: string) => {
      e.preventDefault();
      performDropOnColumn(colId);
  };

  const performDropOnTicket = (targetTicket: Ticket) => {
      setDragTarget(null);
      if(!draggedTicket) return;
      if (draggedTicket.id === targetTicket.id || !boardReceives({ kind: 'ticket', id: targetTicket.id })) {
          resetDragState();
          return;
      }
      if (!allowsRegrouping(session)) return;
      // Released over a card of its own group, it stays where it was: write
      // nothing, as a card dropped back on its own column does — the write
      // changed nothing but the revision, every client paid a broadcast, and
      // a teammate's write from the revision before lost its race (pass 16).
      const heldGroupId = session.tickets.find(t => t.id === draggedTicket.id)?.groupId;
      if (heldGroupId && heldGroupId === session.tickets.find(t => t.id === targetTicket.id)?.groupId) {
          resetDragState();
          return;
      }

      let createdGroupId: string | null = null;
      let mergedIntoUntitledGroupId: string | null = null;
      updateSession(s => {
          // The cards' votes go with them (retroGrouping.ts → combineVotes).
          const result = groupTicketsTogether(s, draggedTicket.id, targetTicket.id);
          if (result.noOp) return;
          if (result.newGroupId) {
              createdGroupId = result.newGroupId;
              return;
          }
          const draggedT = s.tickets.find(x => x.id === draggedTicket.id);
          const joined = draggedT?.groupId
              ? s.groups.find(g => g.id === draggedT.groupId)
              : null;
          if (joined && !joined.title) {
              mergedIntoUntitledGroupId = joined.id;
          }
      });

      if (createdGroupId) {
          setFocusGroupId(createdGroupId);
          setTimeout(() => suggestGroupTitle(createdGroupId!), 100);
      } else if (mergedIntoUntitledGroupId) {
          setTimeout(() => suggestGroupTitle(mergedIntoUntitledGroupId!), 100);
      }
      resetDragState();
  };

  const handleDropOnTicket = (e: React.DragEvent, targetTicket: Ticket) => {
      e.preventDefault();
      e.stopPropagation();
      performDropOnTicket(targetTicket);
  };

  const performDropOnGroup = (targetGroup: Group) => {
      setDragTarget(null);
      if(!draggedTicket) return;
      if (!boardReceives({ kind: 'group', id: targetGroup.id })) {
          resetDragState();
          return;
      }
      if (!allowsRegrouping(session)) return;
      // Released over its own group: as over a card of it (performDropOnTicket).
      if (session.tickets.find(t => t.id === draggedTicket.id)?.groupId === targetGroup.id) {
          resetDragState();
          return;
      }

      let didMove = false;
      updateSession(s => {
          didMove = addTicketToGroup(s, draggedTicket.id, targetGroup.id);
      });

      // AI: re-suggest title when adding to a group that has no title
      if (didMove && !targetGroup.title) {
        setTimeout(() => suggestGroupTitle(targetGroup.id), 100);
      }
      resetDragState();
  };

  const handleDropOnGroup = (e: React.DragEvent, targetGroup: Group) => {
      e.preventDefault();
      e.stopPropagation();
      performDropOnGroup(targetGroup);
  };

  // --- Brainstorm: move a card (or a whole group) between columns ---
  // No grouping happens here. `brainstormMove.ts` holds the rules, this
  // performs them, and `brainstormColumnMove.ts` applies them to the session.
  // The open board moves its groups the same way (a card there is held for
  // grouping instead, see renderTicketCard), a group only for someone who can
  // read every card in it (openBoard.ts → canReadGroup).

  // (resetBrainstormMove puts a held card or group down: declared with the
  // press, whose drag's end calls it.)

  /** Where the held item currently sits, so its own column offers no move. */
  const movingItemColId = movingItem
      ? (movingItem.kind === 'ticket'
          ? session.tickets.find(t => t.id === movingItem.id)?.colId
          : session.groups.find(g => g.id === movingItem.id)?.colId)
      : undefined;

  const canMoveTicket = (t: Ticket) =>
      session.phase === 'BRAINSTORM'
      && isLive
      && canMoveTicketInBrainstorm({
          ticket: t,
          currentUserId: currentUser.id,
          revealBrainstorm: session.settings.revealBrainstorm
      });

  const canMoveGroup = (g: Group) =>
      (session.phase === 'BRAINSTORM' || isOpenBoard(session))
      && isLive
      && canMoveGroupInBrainstorm({
          members: session.tickets.filter(t => t.groupId === g.id),
          currentUserId: currentUser.id,
          revealBrainstorm: cardsVisibleToEveryone(session)
      });

  const handleBrainstormDragStart = (e: React.DragEvent, item: BrainstormSelection) => {
      pressRef.current.boardDrag = true;
      setMovingItem(item);
      e.dataTransfer.effectAllowed = 'move';
      setOpaqueDragImage(e);
      e.stopPropagation();
  };

  const performBrainstormMove = (colId: string) => {
      setDragTarget(null);
      if (!movingItem) return;
      if (session.phase !== 'BRAINSTORM' && !isOpenBoard(session)) return;
      // Nothing to do when the item is already there (a drop on its own
      // column, or on a card inside it) or has been removed under us. Writing
      // anyway would cost every client a broadcast that changes nothing.
      if (!movingItemColId || movingItemColId === colId) {
          resetBrainstormMove();
          return;
      }

      const held = movingItem;
      const mayMove = (s: RetroSession) => canMoveSelectionInBrainstorm({
          selection: held,
          tickets: s.tickets,
          currentUserId: currentUser.id,
          revealBrainstorm: cardsVisibleToEveryone(s)
      });
      // Asked twice on purpose: here against what is on screen, so a refused
      // move costs no write, and again inside the updater against the state
      // the write is actually built on, which can be a beat ahead of it.
      if (!mayMove(session)) {
          resetBrainstormMove();
          return;
      }

      updateSession(s => {
          if (!mayMove(s)) return;
          if (held.kind === 'ticket') moveTicketToColumn(s, held.id, colId);
          else moveGroupToColumn(s, held.id, colId);
      });
      resetBrainstormMove();
  };

  const handleBrainstormDrop = (e: React.DragEvent, colId: string) => {
      e.preventDefault();
      e.stopPropagation();
      performBrainstormMove(colId);
  };

  /**
   * The pointerless half — the keyboard's only path, and the one the visible
   * "Move here" buttons and the touch taps share, so there is a single flow.
   */
  const handleBrainstormActivate = (
      target: { kind: 'item'; item: BrainstormSelection; canPickUp: boolean }
            | { kind: 'column'; colId: string }
  ) => {
      const isSelected = target.kind === 'item'
          && movingItem?.kind === target.item.kind
          && movingItem.id === target.item.id;

      const action = resolveBrainstormMoveActivation({
          isBrainstormPhase: session.phase === 'BRAINSTORM' || isOpenBoard(session),
          hasSelection: !!movingItem,
          isSelected,
          target: target.kind === 'item' ? 'item' : 'column',
          canPickUp: target.kind === 'item' && target.canPickUp
      });

      switch (action) {
          case 'none':
              return;
          case 'cancel':
              resetBrainstormMove();
              return;
          case 'pick-up':
              if (target.kind !== 'item') return;
              pressRef.current.boardDrag = false;
              setMovingItem(target.item);
              return;
          case 'move':
              if (target.kind === 'column') performBrainstormMove(target.colId);
      }
  };

  // --- Discuss & Proposals ---
  // A proposal put on a topic, its author the participant who puts it.
  const pushProposal = (linkedId: string, proposalText: string) => {
      const text = proposalText.trim();
      if(!text) return;
      const proposalId = generateLocalId();
      registerPendingCreation(pendingCreationsRef.current, proposalId, 'action');
      updateSession(s => {
          s.actions.push(newSessionAction({ id: proposalId, text, type: 'proposal', linkedTicketId: linkedId, authorId: currentUser.id }));
      });
  };

  const handleAddProposal = (linkedId: string, proposalText: string = newProposalText) => {
      if(!proposalText.trim()) return;
      pushProposal(linkedId, proposalText);
      if (linkedId === ROTI_FOLLOW_UP_LINK_ID) {
        setNewCloseProposalText('');
      } else {
        setNewProposalText('');
        // Draft submitted: the field is empty again, clear the typing cue
        stopMyActivity();
      }
  };

  const handleDirectAddAction = (linkedId: string, proposalText: string = newProposalText) => {
      const text = proposalText.trim();
      if(!text) return;
      const actionId = generateLocalId();
      registerPendingCreation(pendingCreationsRef.current, actionId, 'action');
      updateSession(s => {
          // Directly 'new' instead of 'proposal'.
          s.actions.push(newSessionAction({ id: actionId, text, type: 'new', linkedTicketId: linkedId, authorId: currentUser.id }));
      });
      if (linkedId === ROTI_FOLLOW_UP_LINK_ID) {
        setNewCloseProposalText('');
      } else {
        setNewProposalText('');
        // Draft submitted: the field is empty again, clear the typing cue
        stopMyActivity();
      }
  };

  const handleVoteProposal = (actionId: string, vote: 'up'|'down'|'neutral') => {
      updateSession(s => {
          const a = s.actions.find(x => x.id === actionId);
          // Only allow voting on active proposals, not accepted or rejected ones
          if(a && a.type === 'proposal' && !a.rejected) {
              if(!a.proposalVotes) a.proposalVotes = {};
              if (a.proposalVotes[currentUser.id] === vote) {
                  delete a.proposalVotes[currentUser.id];
              } else {
                  a.proposalVotes[currentUser.id] = vote;
              }
          }
      });
  };

  const handleAcceptProposal = (actionId: string, assigneeId: string | null = null) => {
      updateSession(s => {
          const a = s.actions.find(x => x.id === actionId);
          // Only accept if still an active proposal (prevents race condition)
          if(a && a.type === 'proposal' && !a.rejected) {
              a.type = 'new';
              if (assigneeId !== undefined) {
                a.assigneeId = assigneeId;
              }
          }
      });
  };

  const handleUndoAcceptProposal = (actionId: string) => {
      updateSession(s => {
          const a = s.actions.find(x => x.id === actionId);
          if(a && a.type === 'new') {
              a.type = 'proposal';
              a.assigneeId = null;
          }
      });
  };

  const handleRejectProposal = (actionId: string) => {
      updateSession(s => {
          const a = s.actions.find(x => x.id === actionId);
          if(a && a.type === 'proposal') {
              a.rejected = true;
          }
      });
  };

  const handleUndoRejectProposal = (actionId: string) => {
      updateSession(s => {
          const a = s.actions.find(x => x.id === actionId);
          if(a && a.type === 'proposal' && a.rejected) {
              a.rejected = false;
          }
      });
  };

  const handleAssignAction = (actionId: string, assigneeId: string | null) => {
      applyActionUpdate(actionId, (action) => {
          action.assigneeId = assigneeId;
      });
  };

  const handleStartEditProposal = (actionId: string, currentText: string) => {
      setEditingProposalId(actionId);
      setEditingProposalText(currentText);
  };

  const handleSaveProposalEdit = (actionId: string) => {
      if (!editingProposalText.trim()) return;
      updateSession(s => {
          const a = s.actions.find(x => x.id === actionId);
          if (a) a.text = editingProposalText.trim();
      });
      setEditingProposalId(null);
      setEditingProposalText('');
  };

  const handleCancelProposalEdit = () => {
      setEditingProposalId(null);
      setEditingProposalText('');
  };

  const handleDeleteProposal = (actionId: string) => {
      updateSession(s => {
          s.actions = s.actions.filter(a => a.id !== actionId);
      });
  };

  const handleToggleNextTopicVote = (topicId: string) => {
      updateSession(s => {
          // Initialize the structure if needed
          if (!s.discussionNextTopicVotes) {
              s.discussionNextTopicVotes = {};
          }
          if (!s.discussionNextTopicVotes[topicId]) {
              s.discussionNextTopicVotes[topicId] = [];
          }

          // Toggle vote
          const topicVotes = s.discussionNextTopicVotes[topicId];
          const userIndex = topicVotes.indexOf(currentUser.id);
          if (userIndex > -1) {
              // Remove vote
              topicVotes.splice(userIndex, 1);
          } else {
              // Add vote
              topicVotes.push(currentUser.id);
          }
      });
  };

  // --- COMMENT HANDLERS ---

  const handleAddComment = (ticketId: string, text: string) => {
      updateSession(s => {
          const tk = s.tickets.find(x => x.id === ticketId);
          if (!tk) return;
          if (!tk.comments) tk.comments = [];
          tk.comments.push({
              id: randomId(),
              authorId: currentUser.id,
              authorName: currentUser.name,
              text,
              createdAt: new Date().toISOString(),
          });
      });
  };

  const handleEditComment = (ticketId: string, commentId: string, text: string) => {
      updateSession(s => {
          const tk = s.tickets.find(x => x.id === ticketId);
          if (!tk?.comments) return;
          const comment = tk.comments.find(c => c.id === commentId);
          if (comment) comment.text = text;
      });
  };

  const handleDeleteComment = (ticketId: string, commentId: string) => {
      updateSession(s => {
          const tk = s.tickets.find(x => x.id === ticketId);
          if (!tk?.comments) return;
          tk.comments = tk.comments.filter(c => c.id !== commentId);
      });
  };

  // --- RENDERERS ---

  const renderTicketCard = (t: Ticket, mode: BoardMode, canVote: boolean, myVotesOnThis: number, isGrouped: boolean = false) => {
      const isBoard = mode === 'BOARD';
      // The open board regroups cards the way the Group phase does: a card is
      // held to be grouped with another, put in a group, or taken to a column.
      const regroupsCards = mode === 'GROUP' || isBoard;
      const isMine = t.authorId === currentUser.id;
      const author = participants.find(m => m.id === t.authorId);
      const showContent = isMine || session.settings.revealBrainstorm;
      // The Group and Vote phases show every card. Brainstorm and the open
      // board hide the others' until the facilitator shows them, and a hidden
      // card on a board is not voted on, grouped, moved or found (openBoard.ts
      // → canReadCard).
      const visible = (mode === 'GROUP' || mode === 'VOTE') ? true : showContent;
      // A card put in a group is read with its group: one hidden card in it,
      // and the group takes no card and no vote.
      const inReadableGroup = !isBoard || !t.groupId || canReadGroup(session, t.groupId, currentUser.id);
      const isPickerOpen = emojiPickerOpenId === t.id;
      const isEditing = editingTicketId === t.id;
      // An editor a press of the mouse left is drawn until the press ends, so
      // nothing moves under the pointer, and is no longer typed in.
      const isTypedIn = isEditing && leftEditorTicketId !== t.id;

      // explicit drag styling
      const isDragTarget = regroupsCards && dragTarget?.type === 'ITEM' && dragTarget.id === t.id && draggedTicket?.id !== t.id;
      // Brainstorm moves a card between columns without grouping it, so a card
      // is never a drop target there — only a column is. A card open for
      // editing is not draggable either: a draggable element competes with the
      // text selection its own textarea needs. The press that left its editor
      // can drag it: still "being edited", it selected text across the board.
      const isMovableCard = mode === 'BRAINSTORM' && !isGrouped && !isTypedIn && canMoveTicket(t);
      // On a board, never while a group is held: the column a card is dropped
      // on would take the group instead.
      const isBoardCard = isBoard && visible && !isTypedIn && isLive && !movingItem;
      // What a held card may be dropped on: on a board, only a card it can be
      // read with.
      const receivesHeldCard = regroupsCards && !movingItem && (!isBoard || (visible && inReadableGroup));
      const isSelected = regroupsCards
          ? draggedTicket?.id === t.id
          : mode === 'BRAINSTORM' && movingItem?.kind === 'ticket' && movingItem.id === t.id;
      // Tap-to-pick-up is live in Brainstorm, Group and on the board. A grouped
      // card in Brainstorm is deliberately inert: the gesture belongs to its
      // group container, which moves the group as a unit — and a card that
      // ended the gesture here would take it away from the container that
      // bubbling reaches next. On a board a grouped card is held for grouping,
      // as in the Group phase, and the container only takes a tap that ends
      // outside its cards.
      // While a card is held, a board's card is a target only where the held
      // card can go — the drag's rule (receivesHeldCard). Offered anyway, the
      // drop was refused there and the hold put down with nothing said; a
      // tap that it does not take goes on to the group, then the column.
      const offersDrop = !draggedTicket || isSelected || receivesHeldCard;
      const tapEnabled = mode === 'GROUP' || isMovableCard || (isBoardCard && offersDrop);
      const isDraggableCard = mode === 'GROUP' || isMovableCard || isBoardCard;
      // Brainstorm deletes a card of its own (or any, for the facilitator)
      // that is not grouped; a board, any of them, grouped or not.
      const canDeleteCard = (isMine || isFacilitator) && ((mode === 'BRAINSTORM' && !isGrouped) || isBoard);
      // Its Delete takes the card's bottom right corner, except on a board's
      // card outside a group (its vote row carries it) and while the card is
      // edited (it would lie over the field). The foot row leaves that corner
      // free: one condition for both.
      const drawsCornerDelete = canDeleteCard && !isEditing && !(isBoard && !isGrouped);
      // Its text is edited in Brainstorm and on the board, by its author or the
      // facilitator, once they can read it.
      const canEditText = visible && (mode === 'BRAINSTORM' || isBoard) && (isMine || isFacilitator);
      const showsAuthor = visible && !session.settings.isAnonymous && !!author;
      // Judged again on the state the write is built on: a number left in the
      // votes field for this button joins its write, and the button was
      // enabled under the old number (utils/voteBudget.ts → mayAddVote).
      const addMyVote = () => castVote(t.id, true, () => updateSession(s => { const tick = s.tickets.find(x => x.id === t.id); if(tick && mayAddVote(s, tick, currentUser.id)) tick.votes.push(currentUser.id); }));
      const removeMyVote = () => castVote(t.id, false, () => updateSession(s => { const tick = s.tickets.find(x => x.id === t.id); if(tick) { const idx = tick.votes.indexOf(currentUser.id); if(idx>-1) tick.votes.splice(idx,1); } }));
      // The guided Vote phase's pill. `aria-disabled`, not `disabled`, as on
      // the board (BoardVoteControl): the vote cast with the keyboard that used
      // the last one disabled the very button it was cast with, and the focus
      // fell to the page (2.4.3).
      const renderGuidedVote = () => (
          <GuidedVoteControl kind="ticket" mine={myVotesOnThis} canAdd={canVote} onAdd={addMyVote} onRemove={removeMyVote} onRefused={refuseVote} motionQuiet={motionQuiet} />
      );
      // On a board: voting off leaves the total alone. A card this viewer
      // cannot read takes no vote, but the votes they gave it while it was
      // shown are still theirs to take back — they count against a limit, and
      // taking one back tells nothing. Nothing is drawn when there is nothing
      // left to show: the totals hidden, and no vote of one's own to take back.
      const boardVotingOff = !!session.settings.votingDisabled;
      const boardTakeBackOnly = !boardVotingOff && !visible;
      const showsBoardVotes = !session.settings.voteCountHidden
          || (!boardVotingOff && (visible || myVotesOnThis > 0));
      const deleteCard = (e: React.MouseEvent) => {
          e.stopPropagation();
          updateSession(s => {
              deleteTicket(s, t.id);
          });
      };

      // Cross-column grouping keeps the ticket's origin visible: like a
      // physical post-it moved on a board, the card keeps the colour of the
      // column it was written in, and an explicit "from ..." chip names it.
      const originColumn = getTicketOriginColumn(t, session.columns);
      // The card takes a soft tint of its hue and keeps the look's ink for
      // its words (utils/cardTones.ts: measured for any hex); its controls
      // take the hue's own ink, which reads on the tint. The hue is its
      // topic's, or its author's tone on a board coloured by author: never in
      // an anonymous session, nor on a card hidden from its reader, where the
      // tone would name who wrote it (utils/cardHue.ts, which its Discuss
      // topic and its comments follow too). No hue gives the white card.
      const cardTonesOf = cardTones(cardHue(t, { columns: session.columns, settings: session.settings, author, readable: visible }));
      // What a control on the card is painted in: the hue's ink, inline, on a
      // tinted card; on the white card, its own classes.
      const controlInk = cardTonesOf ? { color: cardTonesOf.ink } : undefined;

      const cardAppearance = {
        isDragTarget,
        isSelected,
        tones: cardTonesOf,
        isDraggable: isDraggableCard
      };

      return (
        <div
            key={t.id}
            // Found by its id: a hidden card shows none of its words.
            data-ticket-id={t.id}
            // Where the keyboard goes when the last vote taken back from a card
            // that takes no vote removes the only control it had
            // (BoardVoteControl): focusable from script, never a tab stop.
            {...(isBoard && boardTakeBackOnly ? { 'data-vote-focus-host': '', tabIndex: -1 } : {})}
            draggable={isDraggableCard}
            onDragStart={(e) => {
                // The words of its field are not the card, nor its words
                // selected: their drag starts at the words, and went up to
                // here (dragsOwnElement).
                if (dragsFieldText() || !dragsOwnElement(e) || refusesPollDrag(e)) return;
                if (isMovableCard) {
                    handleBrainstormDragStart(e, { kind: 'ticket', id: t.id });
                    return;
                }
                handleDragStart(e, t);
            }}
            // A group held on a board is not dropped on a card: the event goes
            // on to the column, which moves the group there.
            onDragOver={(e) => (receivesHeldCard && boardDrags()) ? handleDragOverItem(e, t.id) : undefined}
            // Dropping on a card in Brainstorm means "put it in this card's
            // column" — never "group the two", which is the Group phase's job.
            // A drag the board did not start is the column's to refuse.
            onDrop={(e) => {
                if (!boardDrags()) return;
                if (mode === 'BRAINSTORM') {
                    handleBrainstormDrop(e, t.colId);
                    return;
                }
                // Released over itself: put down, nothing else — in a group
                // it shares with a hidden card too, which takes no card and
                // would hand the drop on to the column, out of the group.
                if (isBoard && draggedTicket?.id === t.id) {
                    e.preventDefault();
                    e.stopPropagation();
                    resetDragState();
                    return;
                }
                // Not on a card it cannot be read with either: the column
                // takes it instead, out of any group.
                if (isBoard && (movingItem || !receivesHeldCard)) return;
                handleDropOnTicket(e, t);
            }}
            // Tap-to-group, unchanged for the people who already use it. It is
            // bound to touch events rather than to `onClick` on purpose: a click
            // handler on a plain `div` is an interactive element with no keyboard
            // path, which is the very defect this phase was fixed for. The
            // keyboard path is the visually hidden button further down.
            onTouchStart={(e) => {
                if (!tapEnabled) return;
                const touch = e.touches[0];
                if (!touch) return;
                startGesture(groupingGestureRef.current, { x: touch.clientX, y: touch.clientY });
            }}
            onTouchMove={(e) => {
                if (!tapEnabled) return;
                const touch = e.touches[0];
                if (!touch) return;
                moveGesture(groupingGestureRef.current, { x: touch.clientX, y: touch.clientY });
            }}
            onTouchCancel={() => { if (tapEnabled) endGesture(groupingGestureRef.current); }}
            onTouchEnd={(e) => {
                if (!tapEnabled) return;
                const gesture = groupingGestureRef.current;
                // A tap on a control inside the card belongs to that control,
                // and a tap in one of its polls to the poll (CardPolls).
                const onOwnControl = !!(e.target as HTMLElement).closest('button, textarea, input') || inCardPolls(e.target);
                // Claim *before* ending: this card may sit inside a group
                // container whose own onTouchEnd receives the very same event a
                // moment later, and exactly one of them may act on it.
                const isMine = !onOwnControl && claimGesture(gesture);
                const point = gesture.origin;
                endGesture(gesture);
                if (!isMine || !point) return;
                // The tap is acted on here, so the browser emulates no mouse
                // for it (actOnClaimedTap): the board is laid out again under
                // the finger, and its click landed on whatever control came
                // there — a card's delete, a vote — and took the focus off a
                // new group's title.
                actOnClaimedTap(e, point, () => {
                    if (regroupsCards) handleGroupingActivate({ kind: 'ticket', ticket: t }, mode);
                    else handleBrainstormActivate({ kind: 'item', item: { kind: 'ticket', id: t.id }, canPickUp: true });
                });
            }}
            className={getTicketCardClassName(cardAppearance)}
            style={getTicketCardStyle(cardAppearance)}
        >
            {isDragTarget && <TicketGroupingBanner variant="drop-target" />}

            {isSelected && <TicketGroupingBanner variant="selected" />}

            {isEditing ? (
                 <textarea
                    ref={attachEditorField}
                    aria-label={tr('session.ticket.textLabel')}
                    // Drawn again during the press that left it, it takes no
                    // focus: it took it from the field pressed, and closed
                    // with it at the release, so the focus fell to the page.
                    // eslint-disable-next-line jsx-a11y/no-autofocus -- the card the user just activated becomes this editor
                    autoFocus={isTypedIn}
                    // Drawn again while it was typed in — another person's
                    // write put its card in a group, or moved it — it shows
                    // the typing again, not the stored text.
                    defaultValue={editorDraftRef.current?.ticketId === t.id ? editorDraftRef.current.text ?? t.text : t.text}
                    onFocus={(e) => {
                        const field = e.currentTarget;
                        // Back in an editor a press left — the keyboard, before
                        // that press ended: typed in again, its text is no
                        // longer the press's to write, at its end or the next
                        // press, over the newer typing.
                        const press = pressRef.current;
                        if (press.leave?.ticketId === t.id) {
                            press.leave = null;
                            setLeftEditorTicketId(null);
                        }
                        const draft = editorDraftRef.current;
                        if (draft?.ticketId === t.id) {
                            // Focused by a press on the field itself, the
                            // browser puts the caret where it presses — Firefox
                            // before this focus, so the selection put back over
                            // it moved the caret, or the start of the words
                            // being selected, away from the press.
                            if (press.leaving && press.target && field.contains(press.target)) return;
                            // The selection where it was, typed in or not: at
                            // the start or the end, the next keystrokes landed
                            // away from the word they were fixing.
                            field.setSelectionRange(Math.min(draft.start, field.value.length), Math.min(draft.end, field.value.length), draft.direction);
                            return;
                        }
                        editorOpenedTextRef.current = field.value.trim();
                        editorDraftRef.current = { ticketId: t.id, text: null, start: field.selectionStart, end: field.selectionEnd, direction: field.selectionDirection };
                    }}
                    onInput={(e) => {
                        const field = e.currentTarget;
                        editorDraftRef.current = { ticketId: t.id, text: field.value, start: field.selectionStart, end: field.selectionEnd, direction: field.selectionDirection };
                        fitFieldToContent(field);
                    }}
                    onSelect={(e) => keepEditorSelection(e.currentTarget)}
                    // React builds no select event after a drag until the next
                    // release of the mouse, and a drag sends none: the caret
                    // moved with the keyboard is kept as each key goes up.
                    onKeyUp={(e) => keepEditorSelection(e.currentTarget)}
                    onBlur={(e) => {
                        const val = e.currentTarget.value.trim();
                        const now = editorCommitsNowRef.current;
                        editorCommitsNowRef.current = false;
                        // Written only when changed: left as it was opened, the
                        // editor sent its old text back over a teammate's edit.
                        const text = val && val !== editorOpenedTextRef.current ? val : null;
                        // Left for a press of the mouse: drawn until the press
                        // ends, its text riding the click's write (pressRef),
                        // and its draft kept for a copy drawn again meanwhile.
                        const press = pressRef.current;
                        if (press.active && press.leaving && !now) {
                            press.leave = { ticketId: t.id, text, folded: false };
                            setLeftEditorTicketId(t.id);
                            return;
                        }
                        editorDraftRef.current = null;
                        setEditingTicketId(null);
                        if (text) updateSession(writeTicketText(t.id, text));
                    }}
                    onKeyDown={(e) => {
                        if(e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            editorCommitsNowRef.current = true;
                            e.currentTarget.blur();
                        }
                    }}
                    // As tall as its text from its two rows (useFieldFitsContent),
                    // up to 60% of the screen, past which it scrolls.
                    className="w-full max-h-[60vh] overflow-y-auto text-[14.5px] leading-[1.45] font-medium text-slate-900 bg-white border border-indigo-600 rounded-lg px-2 py-1 resize-none outline-hidden focus:ring-4 focus:ring-indigo-600/15"
                    rows={2}
                 />
            ) : (
                <div className="relative">
                    {/* A card its viewer cannot read shows a blurred filler of
                        the same shape (hiddenCardFiller), never its words, and
                        says it is hidden: blurred by CSS alone, a screen reader
                        read the words out and a find in page matched them. */}
                    {!visible && <span className="sr-only">{tr('session.ticket.hidden')}</span>}
                    <div
                        aria-hidden={visible ? undefined : true}
                        className={`text-[14.5px] leading-[1.45] font-medium w-full whitespace-pre-wrap wrap-break-word ${!visible ? 'ticket-blur' : 'text-slate-900'}`}
                    >
                        {/* The edit control below sits at the end of the first
                            line — in view on a phone, on hover on a computer —
                            and must never cover the text: a float of its size,
                            under it, makes that line end before it, on every
                            screen. Kept on a computer too, where the control
                            used to hide the end of the line under the pointer. */}
                        {canEditText && (
                            <span aria-hidden="true" data-testid="ticket-edit-room" className="float-right w-6 h-6 ml-1" />
                        )}
                        {visible ? t.text : hiddenCardFiller(t.text)}
                    </div>
                    {canEditText && (
                        <button
                            onClick={(e) => {
                                e.stopPropagation();
                                setEditingTicketId(t.id);
                                setSearchKeptTicketIds(kept => (kept.has(t.id) ? kept : new Set([...kept, t.id])));
                            }}
                            // The hue's ink on a tinted card, as the comment
                            // button: an icon a phone always shows must be seen
                            // (1.4.11), and slate-300 measured 1.48:1 on white.
                            // In the corner of the words, over the float and
                            // of its size (24px): the author signs at the foot
                            // of the card, so the corner is always free.
                            className={`absolute top-0 right-0 w-6 h-6 flex items-center justify-center rounded-md ${cardTonesOf ? 'hover:bg-white' : 'text-slate-500 hover:text-indigo-600 hover:bg-slate-100'} [@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus:opacity-100 transition`}
                            style={controlInk}
                            title={tr('session.ticket.editTitle')}
                            aria-label={tr('session.ticket.editAria')}
                        >
                            <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">edit</span>
                        </button>
                    )}
                </div>
            )}

            {visible && !isEditing && originColumn && (
                <div className="mt-1.5">
                    <TicketOriginBadge column={originColumn} />
                </div>
            )}

            {/* The polls asked from this card (docs/agents/session-tools.md,
                *Tools from a card*), answered here, under its words: wherever
                its foot row is drawn, never on a card its viewer cannot read
                nor on the one being edited. */}
            {visible && !isEditing && <CardPolls place={{ ticketId: t.id }} words={t.text} className="mt-2" />}

            {/* One foot row: the reactions, the control that adds one, the
                comments, the card's tools, and at its end the author's
                signature (with the Vote phase's pill after it). The corner
                Delete covers the last 24px of the card's content (right-2 and
                w-7, on its p-3), so the row stops 28px short, the row's own
                4px gap before the Delete: no reaction, no Comments, no tools
                and no signature lies under it. The
                Delete asks nothing, and a tap meant for Comments deleted the
                card. */}
            {visible && !isEditing && (
                <div className={`mt-2 flex flex-wrap items-center gap-1 relative ${drawsCornerDelete ? 'pr-7' : ''}`}>
                    {Object.entries(t.reactions || {}).map(([emoji, users]: [string, string[]]) => (
                        <button
                            key={emoji}
                            data-testid="ticket-reaction"
                            data-reaction={emoji}
                            // It toggles the viewer's own reaction: pressed is
                            // said as a state, not by the brand tint alone.
                            aria-pressed={users.includes(currentUser.id)}
                            onClick={(e) => {
                                e.stopPropagation();
                                updateSession(s => {
                                    const tk = s.tickets.find(x => x.id === t.id);
                                    if(tk) {
                                        if(!tk.reactions) tk.reactions = {};
                                        if(!tk.reactions[emoji]) tk.reactions[emoji] = [];
                                        if(tk.reactions[emoji].includes(currentUser.id)) {
                                            tk.reactions[emoji] = tk.reactions[emoji].filter(u => u !== currentUser.id);
                                            if(tk.reactions[emoji].length === 0) delete tk.reactions[emoji];
                                        } else {
                                            tk.reactions[emoji].push(currentUser.id);
                                        }
                                    }
                                });
                            }}
                            // Positioned: a change rings the chip on its own
                            // pseudo-element (useSessionMotion.ts).
                            className={`relative inline-flex items-center gap-1 h-7 px-2 rounded-full border text-sm transition-colors ${users.includes(currentUser.id) ? 'bg-indigo-50 border-indigo-300 text-indigo-800' : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'}`}
                        >
                            {emoji} <span className="text-xs font-bold tabular-nums">{users.length}</span>
                        </button>
                    ))}
                    <div className="relative">
                        <button
                            data-testid="add-reaction-btn"
                            onClick={(e) => {
                                e.stopPropagation();
                                setEmojiPickerOpenId(isPickerOpen ? null : t.id);
                            }}
                            // The hue's ink on a tinted card, as the pencil and
                            // the comment button: a fixed slate-500 measured
                            // 1.0 to 1.6:1 on the columns' saturated colours
                            // (pass 17 of 42.1). Open, it stands on the stronger
                            // tint, where the ink is measured too.
                            className={`rounded-lg w-7 h-7 flex items-center justify-center transition-colors ${
                                cardTonesOf
                                    ? (isPickerOpen ? '' : 'hover:bg-white')
                                    : isPickerOpen ? 'bg-slate-100 text-slate-700' : 'text-slate-500 hover:text-slate-700 hover:bg-slate-100'
                            }`}
                            style={cardTonesOf ? { color: cardTonesOf.ink, ...(isPickerOpen ? { backgroundColor: cardTonesOf.tintStrong } : {}) } : undefined}
                            aria-label={tr('session.ticket.addReaction')}
                        >
                            <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">add_reaction</span>
                        </button>

                        {isPickerOpen && (
                            <div ref={emojiPickerRef} className="absolute top-full left-0 bg-white border border-slate-200 shadow-xl rounded-xl p-2 grid grid-cols-5 gap-1 z-50 w-max mt-1">
                                {EMOJIS.map(e => (
                                    <button
                                        key={e}
                                        data-testid="emoji-option"
                                        className="hover:bg-slate-100 p-1.5 rounded-lg text-lg motion-safe:transition transform hover:scale-125"
                                        onClick={(evt) => {
                                            evt.stopPropagation();
                                            updateSession(s => {
                                                const tk = s.tickets.find(x => x.id === t.id);
                                                if(tk) {
                                                    if(!tk.reactions) tk.reactions = {};
                                                    if(!tk.reactions[e]) tk.reactions[e] = [];
                                                    if(!tk.reactions[e].includes(currentUser.id)) tk.reactions[e].push(currentUser.id);
                                                }
                                            });
                                            setEmojiPickerOpenId(null); // Close after select
                                        }}
                                    >
                                        {e}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                    {/* The comments, in the same row. Its first comment is
                        added from a control shown on hover, on focus, and
                        always where nothing hovers. */}
                    <div className={`flex items-center ${(t.comments?.length || 0) > 0 ? '' : '[@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus-within:opacity-100'} transition-opacity`}>
                        <button
                            onClick={(e) => { e.stopPropagation(); setFocusedTicketId(t.id); }}
                            className={`flex items-center gap-1 h-7 text-xs font-semibold px-1.5 rounded-lg transition-colors ${
                                cardTonesOf
                                    ? 'hover:bg-white'
                                    : (t.comments?.length || 0) > 0 ? 'text-indigo-600 hover:bg-slate-100' : 'text-slate-500 hover:text-slate-600 hover:bg-slate-100'
                            }`}
                            style={controlInk}
                            title={tr('session.ticket.comments')}
                            // Named in words, the count it shows first: its content is an
                            // icon and a number, and the ligature read as a name said "comment 3".
                            aria-label={(t.comments?.length || 0) > 0
                                ? tp('session.ticket.commentsCount', t.comments?.length ?? 0)
                                : tr('session.ticket.comments')}
                            data-testid="ticket-comment-btn"
                        >
                            <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">comment</span>
                            {(t.comments?.length || 0) > 0 && (
                                <span className="font-bold tabular-nums" data-testid="comment-count">{t.comments!.length}</span>
                            )}
                        </button>
                    </div>
                    {/* The card's tools (docs/agents/session-tools.md, *Tools
                        from a card*): a poll, kudos or an agreement started
                        from its words. Shown as its first comment's control is. */}
                    <CardToolsButton card={{ text: t.text, authorId: t.authorId, ticketId: t.id }} ink={cardTonesOf?.ink} />
                    {/* The row ends with the author's signature, then the
                        Vote phase's pill: one group pushed to the end, so a
                        column's pills stay lined up on its right edge whatever
                        the names' lengths, and the two go to a line of their
                        own together when the row is full. */}
                    {(showsAuthor || (mode === 'VOTE' && !isGrouped)) && (
                        <div className="ml-auto flex min-w-0 max-w-full items-center gap-2">
                            {showsAuthor && (
                                // The name is written: the picture alone sent
                                // its reader to the participants panel to learn
                                // who wrote the card. The avatar is decoration
                                // beside it (Avatar, no label); a long name is
                                // cut short and read whole on hover and by a
                                // screen reader. Small text: the hue's ink on a
                                // tinted card (4.5:1, utils/cardTones.ts), the
                                // look's slate on the white one.
                                <div data-testid="ticket-signature" className="flex min-w-0 items-center gap-1.5">
                                    <div className="flex shrink-0 rounded-full ring-2 ring-white">
                                        <Avatar colorClasses={avatarColorClasses(author.color)} initials={author.name.substring(0,2).toUpperCase()} size={28} avatarId={ownAvatar.avatarIdOf(author.id)} />
                                    </div>
                                    <span
                                        className={`min-w-0 truncate text-xs leading-4 font-semibold ${cardTonesOf ? '' : 'text-slate-600'}`}
                                        style={controlInk}
                                        title={author.name}
                                    >
                                        {author.name}
                                    </span>
                                </div>
                            )}
                            {mode === 'VOTE' && !isGrouped && (
                                <div className="shrink-0">{renderGuidedVote()}</div>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* On a board a grouped card can be deleted too: the group it
                leaves with one card is dissolved, its votes going to that card.
                An ungrouped board card carries its delete control in its vote
                row instead (below): in this corner it would lie over the vote
                button, and an invisible control still takes the click. Hidden
                until hover only where hovering exists: a phone has none, and a
                delete no one can see would be tapped by accident. Not while
                the card is edited: it would lie over the field's corner. The
                foot row leaves this corner to it (drawsCornerDelete). */}
            {drawsCornerDelete && (
                <button
                    onClick={deleteCard}
                    className="absolute bottom-2 right-2 w-7 h-7 flex items-center justify-center rounded-lg bg-white text-slate-600 hover:text-rose-700 hover:bg-rose-50 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus:opacity-100 transition"
                    aria-label={tr('session.ticket.delete')}
                >
                    <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">delete</span>
                </button>
            )}

            {/* The keyboard path, and **only** the keyboard path.
                `sr-only` until it is focused: the board must look and behave
                exactly as it did for the people already using it — a control on
                every card is clutter for them and a change they never asked for.
                Tabbing reveals it, which is how a keyboard user finds anything,
                and it is the same pattern as a skip link.

                A button inside the card rather than the card itself: the card
                holds reaction buttons and an edit control, and a `role="button"`
                around those is `nested-interactive` — a control containing
                controls, which screen readers do not reliably announce. axe
                caught exactly that on the first shape of this fix (H42).
                On a board, not while a group is held: only a column receives a
                group, so the card would offer an action that does not exist. */}
            {(mode === 'GROUP' || (isBoardCard && offersDrop)) && (
                <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); handleGroupingActivate({ kind: 'ticket', ticket: t }, mode); }}
                    aria-label={getGroupingAriaLabel({
                        name: t.text,
                        kind: 'ticket',
                        hasSelection: !!draggedTicket,
                        isSelected
                    }, tr)}
                    aria-pressed={isSelected}
                    className={`sr-only focus:not-sr-only focus:mt-2 focus:w-full focus:py-1 focus:px-2 focus:text-xs focus:font-semibold focus:rounded-lg focus:border ${
                        isSelected
                            ? 'focus:bg-indigo-600 focus:text-white focus:border-indigo-700'
                            : 'focus:bg-white focus:text-indigo-700 focus:border-indigo-600'
                    }`}
                >
                    {getGroupingButtonText({ hasSelection: !!draggedTicket, isSelected }, tr)}
                </button>
            )}

            {/* The Brainstorm move's keyboard path, same shape and same
                reasoning as the Group phase control above: `sr-only` until
                focused, because pointer users drag and touch users tap, and a
                visible control on every card is clutter they never asked for.
                Rendered only while nothing else is held — a card is not a drop
                target here, so offering one would name an action that does not
                exist. The label carries the card text, which is safe: a card
                this user cannot read is never movable by them. */}
            {mode === 'BRAINSTORM' && isMovableCard && (!movingItem || isSelected) && (
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        handleBrainstormActivate({ kind: 'item', item: { kind: 'ticket', id: t.id }, canPickUp: true });
                    }}
                    aria-label={getBrainstormMoveAriaLabel({
                        name: t.text,
                        kind: 'ticket',
                        heldKind: movingItem?.kind ?? null,
                        isSelected
                    }, tr)}
                    aria-pressed={isSelected}
                    className={`sr-only focus:not-sr-only focus:mt-2 focus:w-full focus:py-1 focus:px-2 focus:text-xs focus:font-semibold focus:rounded-lg focus:border ${
                        isSelected
                            ? 'focus:bg-indigo-600 focus:text-white focus:border-indigo-700'
                            : 'focus:bg-white focus:text-indigo-700 focus:border-indigo-600'
                    }`}
                >
                    {getBrainstormMoveButtonText({ target: 'item', isSelected }, tr)}
                </button>
            )}

            {/* A card whose foot row is not drawn still takes its vote. */}
            {mode === 'VOTE' && !isGrouped && !(visible && !isEditing) && (
                <div className="mt-2 flex items-center justify-end">{renderGuidedVote()}</div>
            )}

            {/* The Vote phase keeps its votes to itself; a board is voted on
                while it is read, so it shows what each card received from
                everyone (BoardVoteControl). A row with nothing in it is not
                drawn: voting off, the totals hidden and no delete. */}
            {isBoard && !isGrouped && (showsBoardVotes || canDeleteCard) && (
                <div className="mt-2 flex items-center justify-between gap-2">
                    {canDeleteCard ? (
                        <button
                            onClick={deleteCard}
                            className="w-7 h-7 flex items-center justify-center rounded-lg bg-white text-slate-600 hover:text-rose-700 hover:bg-rose-50 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus:opacity-100 transition"
                            aria-label={tr('session.ticket.delete')}
                        >
                            <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">delete</span>
                        </button>
                    ) : <span />}
                    <BoardVoteControl
                        kind="ticket"
                        total={t.votes.length}
                        mine={myVotesOnThis}
                        canAdd={canVote}
                        readOnly={boardVotingOff}
                        takeBackOnly={boardTakeBackOnly}
                        countHidden={!!session.settings.voteCountHidden}
                        disabled={!isLive}
                        onAdd={addMyVote}
                        onRemove={removeMyVote}
                        onRefused={refuseVote}
                        motionQuiet={motionQuiet}
                    />
                </div>
            )}
        </div>
      );
  };

  // A guided bar separates its settings with space alone, never a rule: the
  // bar wraps on a narrow screen, and a rule then opens a line on its own.
  // The board's settings dialog lists them one per line.

  // Where a setting control is drawn: a guided phase's bar, or the board's
  // settings dialog, whose labels read like its other settings.
  type SettingPlacement = 'bar' | 'dialog';

  const renderColorBySelect = (placement: SettingPlacement = 'bar') => (
      <div className={`flex items-center ${placement === 'bar' ? 'space-x-2' : 'justify-between gap-3'}`}>
        <label
          htmlFor={`color-by-${placement}`}
          className={placement === 'bar' ? 'text-sm text-slate-600 font-medium whitespace-nowrap' : 'text-sm font-medium text-slate-800'}
        >
          {tr('session.board.colorBy')}
        </label>
        {/* Author is not offered while the session is anonymous: the
            cards would name their authors by colour. Named by its label,
            the words it shows (WCAG 2.5.3). */}
        <select
          id={`color-by-${placement}`}
          // Off while reconnecting, like every other setting: the change
          // would be dropped.
          disabled={!isLive}
          value={session.settings.isAnonymous ? 'topic' : (session.settings.colorBy || 'topic')}
          onChange={(e) => updateSession(s => s.settings.colorBy = e.target.value as 'author' | 'topic')}
          className={`text-sm bg-white border border-slate-400 rounded-lg px-2 py-1 text-slate-800 font-semibold cursor-pointer hover:border-slate-500 outline-hidden focus:border-indigo-600 focus:ring-4 focus:ring-indigo-600/15 disabled:cursor-not-allowed`}
        >
          <option value="topic">{tr('session.board.colorByTopic')}</option>
          <option value="author" disabled={session.settings.isAnonymous}>{tr('session.board.colorByAuthor')}</option>
        </select>
      </div>
  );

  // A typed number is applied on Enter or when the field is left, never on
  // each keystroke: typing 10 passes through 1, which took every vote above
  // one back for good. One that is not a number puts the current one back.
  const commitMaxVotesInput = ({ leftForAClick = false } = {}) => {
      // The field is disabled as the session drops, and its blur runs then.
      // Nothing can be written, so the draft goes, like every edit made
      // offline: it is never kept to be applied after the reconnect.
      if (!isLiveRef.current) {
          resetMaxVotesDraft();
          return;
      }
      const typed = parseInt(maxVotesInput, 10);
      if (isNaN(typed) || typed < 1) {
          setMaxVotesInput(String(session.settings.maxVotes || 1));
          return;
      }
      setMaxVotesInput(String(typed));
      if (typed === session.settings.maxVotes) return;
      if (!leftForAClick) {
          handleMaxVotesChange(typed);
          return;
      }
      // Left for another control: its click, which follows, writes it with
      // its own change, or this does once the click has written nothing.
      pendingMaxVotesRef.current = typed;
      setPendingMaxVotes(typed);
      if (pendingMaxVotesTimerRef.current) clearTimeout(pendingMaxVotesTimerRef.current);
      pendingMaxVotesTimerRef.current = setTimeout(() => {
          pendingMaxVotesTimerRef.current = null;
          if (pendingMaxVotesRef.current !== null) updateSession(() => {});
      }, PENDING_MAX_VOTES_MS);
  };

  // The number of votes per person: the Vote phase's bar shows it after
  // "Max:", the board's settings after their own label. The field's name
  // carries the visible label (WCAG 2.5.3). It stays usable while votes are
  // unlimited, where it caps nothing: the number is set first, then
  // unlimited turned off, or every vote above the old number would go. The
  // field draws no outline of its own, so the stepper shows where the
  // keyboard is (2.4.7).
  const renderMaxVotesStepper = (visibleLabel: string, inputLabel: string, placement: SettingPlacement = 'bar') => {
      const off = !isLive;
      const label = (
          <label
              htmlFor={`max-votes-${placement}`}
              className={placement === 'bar' ? 'px-2 text-slate-700' : 'text-sm font-medium text-slate-800'}
          >
              {visibleLabel}
          </label>
      );
      const stepper = (
            <div className="flex items-center bg-white border border-slate-400 rounded-lg overflow-hidden text-sm focus-within:border-indigo-600 focus-within:ring-2 focus-within:ring-indigo-600">
                {placement === 'bar' && label}
                <button
                    onClick={() => stepMaxVotes(-1)}
                    disabled={off}
                    className="px-1.5 py-1 text-slate-600 hover:bg-slate-100 transition-colors flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed"
                    title={tr('session.board.decreaseMaxVotes')}
                    aria-label={tr('session.board.decreaseMaxVotes')}
                >
                    <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">keyboard_arrow_down</span>
                </button>
                <input
                    id={`max-votes-${placement}`}
                    type="text"
                    inputMode="numeric"
                    // Named whatever its label reads: the bar's "Max:" alone
                    // would be no name at all (axe `label`, critical).
                    aria-label={inputLabel}
                    disabled={off}
                    className="w-12 bg-transparent text-center font-bold tabular-nums outline-hidden text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed"
                    value={maxVotesInput}
                    onChange={(e) => {
                        const val = e.target.value;
                        // Digits only, or nothing while one is retyped.
                        if (val === '' || /^\d+$/.test(val)) setMaxVotesInput(val);
                    }}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') commitMaxVotesInput();
                    }}
                    // Back in the field, the draft is what it holds: a number
                    // left a moment ago waits no more, or it would overrule
                    // the one typed now, under the cursor.
                    onFocus={() => { takePendingMaxVotes(); }}
                    onBlur={() => commitMaxVotesInput({ leftForAClick: true })}
                />
                <button
                    onClick={() => stepMaxVotes(1)}
                    disabled={off}
                    className="px-1.5 py-1 text-slate-600 hover:bg-slate-100 transition-colors flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed"
                    title={tr('session.board.increaseMaxVotes')}
                    aria-label={tr('session.board.increaseMaxVotes')}
                >
                    <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">keyboard_arrow_up</span>
                </button>
            </div>
      );
      if (placement === 'bar') return stepper;
      return (
          <div className="flex items-center justify-between gap-3">
              {label}
              {stepper}
          </div>
      );
  };

  const renderColumns = (mode: BoardMode) => {
      const isFinished = session.finishedUsers?.includes(currentUser.id);
      const isBoard = mode === 'BOARD';
      // "Must cast all votes" holds "I'm Finished" back (utils/voteOptions.ts).
      const finishWaits = mode === 'VOTE' && !isFinished && votesToPlaceFirst > 0;

      // The entries of each column as this person looks at it: searched on
      // every board (utils/boardView.ts, BoardSearch), and sorted on the open
      // board; a guided phase keeps the order the cards were written in. What
      // a search finds is counted for the bar's status, which says it to a
      // screen reader too. The card or
      // group held right now stays in view whatever the search finds: its own
      // control is the way to put it down, and a hold on something off screen
      // would go on offering targets for it. So does a card whose editor was
      // opened during the search, or that its reader wrote during it, and its
      // group, until the search changes
      // (searchKeptTicketIds): a teammate's edit took it out of the search,
      // its field with the focus. So does a group whose title was
      // focused during the search, until the search changes, while its reader
      // can read it (searchKeptGroupIds). The Group and Vote phases show
      // every card, so every card is read there.
      const readsEveryCard = mode === 'GROUP' || mode === 'VOTE';
      const readableCard = (ticket: RetroSession['tickets'][number]) => readsEveryCard || canReadCard(session, ticket, currentUser.id);
      // Held to group (draggedTicket) or, in Brainstorm, to move (movingItem).
      const keptCard = (ticket: RetroSession['tickets'][number]) => ticket.id === draggedTicket?.id
          || (movingItem?.kind === 'ticket' && movingItem.id === ticket.id)
          || ticket.id === editingTicketId
          || (searchKeptTicketIds.has(ticket.id) && readableCard(ticket));
      const isHeldEntry = (entry: ColumnEntry) => entry.kind === 'ticket'
          ? keptCard(entry.ticket)
          : (movingItem?.kind === 'group' && movingItem.id === entry.group.id)
              || (searchKeptGroupIds.has(entry.group.id) && (readsEveryCard || canReadGroup(session, entry.group.id, currentUser.id)))
              || session.tickets.some(t => t.groupId === entry.group.id && keptCard(t));
      let boardSearchFound = 0;
      const entriesByColumn = new Map(session.columns.map(col => {
          const entries = getColumnEntries(session, col.id);
          const found = filterBoardEntries(entries, session, boardSearch, readableCard);
          boardSearchFound += found.length;
          const shown = found.length === entries.length
              ? found
              : entries.filter(entry => found.includes(entry) || isHeldEntry(entry));
          if (!isBoard) return [col.id, shown] as const;
          return [col.id, sortBoardEntries(shown, session, effectiveBoardSort(boardSort, session.settings))] as const;
      }));
      const boardSearchResults = normalizeForSearch(boardSearch) !== '' ? boardSearchFound : null;

      // The controls a guided phase bar and the open board's bar share.
      const renderSuggestGroupsButton = () => (
          <button
              type="button"
              onClick={openAiGroupSuggestions}
              disabled={aiGroupSuggestionsLoading}
              // The spinner was the only sign that the assistant is working:
              // said as a state, so the icon can be decoration.
              aria-busy={aiGroupSuggestionsLoading}
              title={tr('session.board.suggestGroupsHint')}
              className="flex items-center gap-1 text-xs font-bold text-violet-700 bg-violet-50 hover:bg-violet-100 border border-violet-200 px-3 py-1.5 rounded-full transition disabled:opacity-60 disabled:cursor-not-allowed"
          >
              <span className={`material-symbols-outlined text-sm ${aiGroupSuggestionsLoading ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true">
                  {aiGroupSuggestionsLoading ? 'progress_activity' : 'auto_awesome'}
              </span>
              <span>{tr('session.board.suggestGroups')}</span>
          </button>
      );

      // Nothing to count with unlimited votes; on a board with voting off, says
      // so instead, or nothing on screen would tell a participant why.
      const renderVotesRemaining = () => {
          if (isBoard && session.settings.votingDisabled) {
              return (
                  <div className="text-sm font-medium bg-slate-100 text-slate-700 px-3 py-1 rounded-full border border-slate-200 whitespace-nowrap">
                      {tr('session.openBoard.votingOff')}
                  </div>
              );
          }
          return <VoteBudget left={votesLeft} cast={myVotesCast} budget={voteBudget(session.settings)} unlimited={!!session.settings.unlimitedVotes} motionQuiet={budgetMotionQuiet} />;
      };

      const renderEditLayoutButton = () => (
          <button
               onClick={() => setIsEditingColumns(!isEditingColumns)}
               className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold transition-colors ${isEditingColumns ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100'}`}
          >
              <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">view_column</span>
              <span>{isEditingColumns ? tr('session.board.doneEditingLayout') : tr('session.board.editLayout')}</span>
          </button>
      );

      const renderVoteSettings = () => (
           <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm font-medium text-slate-700">
                <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" className="w-4 h-4 accent-indigo-600" disabled={!isLive} checked={session.settings.oneVotePerTicket} onChange={(e) => handleToggleOneVote(e.target.checked)} />
                    <span>{tr('session.board.oneVotePerItem')}</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" className="w-4 h-4 accent-indigo-600" disabled={!isLive} checked={!!session.settings.unlimitedVotes} onChange={(e) => handleToggleUnlimitedVotes(e.target.checked)} />
                    <span className="whitespace-nowrap">{tr('session.board.unlimitedVotes')}</span>
                </label>
                {renderMaxVotesStepper(tr('session.board.maxVotes'), tr('session.board.maxVotesInput'))}
                <MustCastAllVotesToggle
                    checked={!!session.settings.mustCastAllVotes}
                    disabled={!isLive}
                    onChange={(checked) => updateSession(s => { s.settings.mustCastAllVotes = checked; })}
                />
                <ResetVotesControl votes={countAllVotes(session)} clearsFinished disabled={!isLive} onReset={() => updateSession(resetAllVotes)} />
           </div>
      );

      // The guided board phases offer the open board; a retro that reached
      // Close offers nothing (canSwitchBoardType).
      const renderSwitchToBoardButton = () => (
          <button
              type="button"
              onClick={switchToOpenBoard}
              disabled={!isLive}
              title={tr('session.openBoard.switchToBoardHint')}
              className="flex items-center gap-1.5 px-3 py-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
              <span className="material-symbols-outlined text-base! leading-none" aria-hidden="true">view_kanban</span>
              <span>{tr('session.openBoard.switchToBoard')}</span>
          </button>
      );

      // One bar for everything an open board does, one list that wraps rather
      // than scrolls: the search and the sort everyone uses, and the
      // facilitator's controls, whose settings open in a dialog of their own
      // (BoardSettingsDialog). e2e/i18n.spec.ts measures it at every width, in
      // both languages.
      const renderBoardActionBar = () => (
          <div data-testid="phase-action-bar" className="bg-white border-b border-slate-200 px-4 md:px-6 py-3 flex flex-wrap items-center gap-x-4 gap-y-2 shrink-0 z-30 sticky top-0">
              <h2 className="font-semibold tracking-tight text-slate-900 text-lg overflow-hidden"><span data-phase-title="" className="block">{tr('session.openBoard.title')}</span></h2>
              {renderVotesRemaining()}
              <BoardViewControls
                  search={boardSearch}
                  onSearch={searchBoard}
                  sort={effectiveBoardSort(boardSort, session.settings)}
                  onSort={setBoardSort}
                  canSortByVotes={!session.settings.voteCountHidden}
                  resultCount={boardSearchResults}
              />
              {isFacilitator && (
                  <>
                      <button
                          type="button"
                          onClick={() => setBoardSettingsOpen(true)}
                          aria-haspopup="dialog"
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-100 transition-colors"
                      >
                          <span className="material-symbols-outlined text-base! leading-none" aria-hidden="true">tune</span>
                          <span>{tr('session.openBoard.settingsButton')}</span>
                      </button>
                      {renderEditLayoutButton()}
                      {/* Not while the cards are hidden: the assistant would read
                          every card, and its groups would tell what they say. */}
                      {aiEnabled && assistantMayReadCards(session) && renderSuggestGroupsButton()}
                  </>
              )}
              {maySwitchBoardType && (
                  <button
                      type="button"
                      onClick={switchToGuidedRetro}
                      disabled={!isLive}
                      title={tr('session.openBoard.switchToGuidedHint')}
                      // `ml-auto`: at the end of the line it lands on, where a
                      // guided bar keeps its phase controls. Its label may wrap:
                      // on a phone it is wider than the bar.
                      className="ml-auto flex items-center gap-1.5 px-3 py-2 text-left rounded-lg border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                      <span className="material-symbols-outlined text-base! leading-none" aria-hidden="true">event_note</span>
                      <span>{tr('session.openBoard.switchToGuided')}</span>
                  </button>
              )}
          </div>
      );

      const renderPhaseActionBar = () => isBoard ? renderBoardActionBar() : (
          <div data-testid="phase-action-bar" className="bg-white border-b border-slate-200 px-4 md:px-6 py-3 flex flex-wrap justify-between items-center gap-x-4 gap-y-2 shrink-0 z-30 sticky top-0">
               {/* Wraps within itself too: the settings of a facilitator's
                   Brainstorm bar are wider than a narrow screen's bar. Its
                   wider gap is what sets the settings apart. */}
               <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                   {mode === 'BRAINSTORM' && (
                       <h2 className="font-semibold tracking-tight text-slate-900 text-lg overflow-hidden"><span data-phase-title="" className="block">{tr('session.board.brainstormTitle')}</span></h2>
                   )}
                   {mode === 'GROUP' && (
                       <div className="flex items-center gap-3">
                           <h2 className="font-semibold tracking-tight text-slate-900 text-lg overflow-hidden"><span data-phase-title="" className="block">{tr('session.board.groupTitle')}</span></h2>
                           {isFacilitator && aiEnabled && renderSuggestGroupsButton()}
                       </div>
                   )}
                   {mode === 'VOTE' && (
                       <div className="flex items-center">
                           <h2 className="font-semibold tracking-tight text-slate-900 text-lg overflow-hidden mr-4"><span data-phase-title="" className="block">{tr('session.board.voteTitle')}</span></h2>
                           {renderVotesRemaining()}
                       </div>
                   )}
                   {/* The board's search, the viewer's own (BoardSearch). */}
                   <div className="flex flex-wrap items-center gap-2">
                       <BoardSearch search={boardSearch} onSearch={searchBoard} resultCount={boardSearchResults} />
                   </div>

                   {mode === 'BRAINSTORM' && isFacilitator && (
                       <>
                           <label className="flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer">
                               <input type="checkbox" className="w-4 h-4 accent-indigo-600" checked={session.settings.revealBrainstorm} onChange={(e) => updateSession(s => s.settings.revealBrainstorm = e.target.checked)} />
                               <span className="whitespace-nowrap">{tr('session.board.revealCards')}</span>
                           </label>
                           {renderColorBySelect()}
                           {renderEditLayoutButton()}
                       </>
                   )}

                   {mode === 'VOTE' && isFacilitator && renderVoteSettings()}
               </div>

               {/* Wraps to a line of its own, at the right, when the bar is too
                   narrow for both halves. It used to be pushed out of view
                   instead, and it holds Next Phase: the switch to an open board
                   hid it at 1024 and 1280px (e2e/i18n.spec.ts measures it). */}
               <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                   {(mode === 'BRAINSTORM' || mode === 'VOTE') && (
                       <div className="flex flex-wrap items-center justify-end gap-2">
                            {/* Why it waits, in words (utils/voteOptions.ts): its description. */}
                            {finishWaits && <MustCastAllVotesHint count={votesToPlaceFirst} />}
                            <button
                                // Kept in the tab order, and said to be off, with its reason.
                                aria-disabled={finishWaits || undefined}
                                aria-describedby={finishWaits ? MUST_CAST_ALL_HINT_ID : undefined}
                                onClick={(e) => {
                                    if (finishWaits) return;
                                    const button = e.currentTarget;
                                    const written = updateSession(s => {
                                        if(!s.finishedUsers) s.finishedUsers = [];
                                        if(!s.autoFinishedUsers) s.autoFinishedUsers = s.autoFinishedUsers ?? [];
                                        if(s.finishedUsers.includes(currentUser.id)) {
                                            s.finishedUsers = s.finishedUsers.filter(id => id !== currentUser.id);
                                            s.autoFinishedUsers = (s.autoFinishedUsers || []).filter(id => id !== currentUser.id);
                                        } else {
                                            s.finishedUsers.push(currentUser.id);
                                            s.autoFinishedUsers = (s.autoFinishedUsers || []).filter(id => id !== currentUser.id);
                                        }
                                    });
                                    // The button answers the press it wrote; the panel's tick says the rest.
                                    if (written) afterDrawRef.current.push(() => playEffect(button, 'fx-press'));
                                }}
                                disabled={mode === 'VOTE' && isFinished && votesLeft === 0}
                                // Finished: the soft green of a done state, under its
                                // dark ink (white on emerald-500 measured 2.5:1). Finished
                                // for good (every vote spent) it cannot be pressed, and its
                                // muted fill says so where no cursor shows, without fading
                                // its words below 4.5:1 as an opacity would.
                                className={`flex items-center gap-1.5 px-4 py-2 rounded-lg border font-semibold text-sm transition-colors whitespace-nowrap ${
                                    isFinished
                                        ? (mode === 'VOTE' && votesLeft === 0
                                            ? 'bg-slate-100 border-slate-200 text-slate-600 cursor-not-allowed'
                                            : 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100')
                                        : finishWaits
                                            ? 'bg-slate-100 border-slate-200 text-slate-600 cursor-not-allowed'
                                            : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                                }`}
                            >
                                {isFinished && <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">check</span>}
                                {isFinished ? tr('session.board.finished') : tr('session.board.imFinished')}
                            </button>
                       </div>
                   )}

                   {maySwitchBoardType && renderSwitchToBoardButton()}

                   {isFacilitator && (
                       <button 
                            onClick={() => {
                                if(mode === 'BRAINSTORM') setPhase('GROUP');
                                else if(mode === 'GROUP') setPhase('VOTE');
                                else if(mode === 'VOTE') setPhase('DISCUSS');
                            }} 
                            className="bg-indigo-600 text-white px-4 py-2 rounded-lg font-semibold text-sm whitespace-nowrap hover:bg-indigo-700 btn-brand-glow enabled:active:bg-indigo-800 transition"
                       >
                           {tr('session.board.nextPhase')}
                       </button>
                   )}
               </div>
          </div>
      );

      const selectThenDropActive = (mode === 'GROUP' || isBoard) && isSelectThenDrop && !!draggedTicket;

      const renderGroupContainer = (g: Group) => {
          const myVotesOnThis = g.votes.filter(v => v === currentUser.id).length;
          const canVote = votesLeftToCast > 0 && (!session.settings.oneVotePerTicket || myVotesOnThis === 0);
          // Read whole (openBoard.ts → canReadGroup): one card in it hidden
          // from this viewer, and a board's group takes no card and no vote.
          const groupReadable = !isBoard || canReadGroup(session, g.id, currentUser.id);
          // On a board the group receives a held card, as in the Group phase.
          const receivesCards = mode === 'GROUP' || (isBoard && !!draggedTicket && groupReadable);
          // As a card's (renderTicketCard): voting off leaves the total; a
          // group holding a card its viewer cannot read takes no vote, and
          // leaves them the votes they gave it to take back.
          const groupVotingOff = !!session.settings.votingDisabled;
          const groupTakeBackOnly = !groupVotingOff && !groupReadable;
          const showsGroupVotes = !session.settings.voteCountHidden
              || (!groupVotingOff && (groupReadable || myVotesOnThis > 0));
          const addGroupVote = () => castVote(g.id, true, () => updateSession(s => { const grp = s.groups.find(x => x.id === g.id); if(grp && mayAddVote(s, grp, currentUser.id)) grp.votes.push(currentUser.id); }));
          const removeGroupVote = () => castVote(g.id, false, () => updateSession(s => { const grp = s.groups.find(x => x.id === g.id); if(grp) { const idx = grp.votes.indexOf(currentUser.id); if(idx>-1) grp.votes.splice(idx,1); } }));
          const isGroupDragTarget = receivesCards && dragTarget?.type === 'ITEM' && dragTarget.id === g.id;
          // Brainstorm: the group travels as one, so the container itself is
          // what the pointer picks up — the cards inside it are inert there.
          // It stands down while one of those cards is open for editing, so
          // the draggable container never competes with a textarea. On a board
          // the cards inside are held for grouping, and the group itself is
          // picked up to move it whole — never while a card is held.
          const editingInsideGroup = editingTicketId !== null && editingTicketId !== leftEditorTicketId
              && session.tickets.some(t => t.groupId === g.id && t.id === editingTicketId);
          const isMovableGroup = (mode === 'BRAINSTORM' || (isBoard && !draggedTicket))
              && !editingInsideGroup && canMoveGroup(g);
          // Nor by the pointer from its own title, pressed to be typed in
          // (begin); its keyboard control stays — a right click's release
          // goes to the context menu, and the press lasted 10 s.
          const isDraggableGroup = isMovableGroup && pressedTitleGroupId !== g.id;
          const isGroupSelected = (mode === 'BRAINSTORM' || isBoard) && movingItem?.kind === 'group' && movingItem.id === g.id;
          // A card of this group, held and released over the group itself, is
          // put down where it was. A group that takes no card (one in it is
          // hidden from this viewer) would hand the drop on to the column,
          // which takes the card out of the group.
          const holdsOwnCard = isBoard && !!draggedTicket
              && session.tickets.some(t => t.id === draggedTicket.id && t.groupId === g.id);
          const groupTapEnabled = mode === 'GROUP' || isMovableGroup
              || (isBoard && selectThenDropActive && (receivesCards || holdsOwnCard));

          return (
                                        <div
                                            key={g.id}
                                            // Found by its id by the board's motion (a ring on
                                            // `::after`, which is why the container stays `relative`).
                                            data-group-id={g.id}
                                            // The keyboard's place once a vote is taken back
                                            // from a group that takes no vote (BoardVoteControl).
                                            {...(isBoard && groupTakeBackOnly ? { 'data-vote-focus-host': '', tabIndex: -1 } : {})}
                                            draggable={isDraggableGroup}
                                            onDragStart={(e) => {
                                                if (!isDraggableGroup || dragsFieldText() || !dragsOwnElement(e) || refusesPollDrag(e)) return;
                                                handleBrainstormDragStart(e, { kind: 'group', id: g.id });
                                            }}
                                            // The whole row of the column's grid: a group grows
                                            // with every card put in it, and beside one short
                                            // card it would leave a hole the height of the group.
                                            // A soft panel on the column's white; a drop target
                                            // and a held group are ringed, never scaled, so nothing
                                            // beside them moves.
                                            className={`col-span-full bg-slate-50 p-3 rounded-2xl border-2 relative group-container transition-[border-color,box-shadow]
                                                ${isGroupDragTarget ? 'border-indigo-600 ring-4 ring-indigo-200 z-20' : isGroupSelected ? 'border-indigo-600 ring-4 ring-indigo-200 z-10' : 'border-dashed border-slate-300'}
                                                ${isDraggableGroup ? 'cursor-grab active:cursor-grabbing' : ''}
                                            `}
                                            onDragOver={(e) => (receivesCards && boardDrags()) ? handleDragOverItem(e, g.id) : undefined}
                                            // A group held on a board is dropped on its column, not
                                            // on another group: the event goes on to the column.
                                            onDrop={(e) => {
                                                if (!boardDrags()) return;
                                                if (mode === 'BRAINSTORM') {
                                                    handleBrainstormDrop(e, g.colId);
                                                    return;
                                                }
                                                if (holdsOwnCard && !receivesCards) {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                    resetDragState();
                                                    return;
                                                }
                                                if (isBoard && (movingItem || !receivesCards)) return;
                                                handleDropOnGroup(e, g);
                                            }}
                                            // Tap-to-drop, on touch events rather than `onClick` for
                                            // the same reason as the card above. It carries the full
                                            // gesture, not just the end: this used to be a bare
                                            // `onTouchEnd`, which both let a scroll starting on the
                                            // group's blank area drop the held card, and *overrode*
                                            // the card's own threshold — touch events bubble, so a
                                            // swipe the card had correctly ignored was acted on here
                                            // (Codex, PR #436).
                                            onTouchStart={(e) => {
                                                if (!groupTapEnabled) return;
                                                const touch = e.touches[0];
                                                if (!touch) return;
                                                startGesture(groupingGestureRef.current, { x: touch.clientX, y: touch.clientY });
                                            }}
                                            onTouchMove={(e) => {
                                                if (!groupTapEnabled) return;
                                                const touch = e.touches[0];
                                                if (!touch) return;
                                                moveGesture(groupingGestureRef.current, { x: touch.clientX, y: touch.clientY });
                                            }}
                                            onTouchCancel={() => { if (groupTapEnabled) endGesture(groupingGestureRef.current); }}
                                            onTouchEnd={(e) => {
                                                if (!groupTapEnabled) return;
                                                const gesture = groupingGestureRef.current;
                                                const onOwnControl = !!(e.target as HTMLElement).closest('button, textarea, input') || inCardPolls(e.target);
                                                // A board drops a held card into the group, and
                                                // otherwise picks the group up, as Brainstorm does.
                                                if (mode === 'BRAINSTORM' || (isBoard && !selectThenDropActive)) {
                                                    const claimed = !onOwnControl && claimGesture(gesture);
                                                    const point = gesture.origin;
                                                    endGesture(gesture);
                                                    if (!claimed || !point) return;
                                                    // No emulated click, as on the card above.
                                                    actOnClaimedTap(e, point, () => handleBrainstormActivate({ kind: 'item', item: { kind: 'group', id: g.id }, canPickUp: true }));
                                                    return;
                                                }
                                                const isMine = isSelectThenDrop && !onOwnControl && claimGesture(gesture);
                                                const point = gesture.origin;
                                                endGesture(gesture);
                                                if (!isMine || !point) return;
                                                actOnClaimedTap(e, point, () => handleGroupingActivate({ kind: 'group', group: g }, mode));
                                            }}
                                        >
                                            {isGroupDragTarget && (
                                                // The group's radius less its 2px border: the overlay fills its inner curve.
                                                <div className="absolute inset-0 bg-indigo-50/80 z-20 flex items-center justify-center rounded-[calc(var(--radius-2xl)-2px)] pointer-events-none">
                                                     <div className="text-indigo-800 font-semibold bg-white px-3 py-1.5 rounded-lg shadow-sm">{tr('session.group.addToGroup')}</div>
                                                </div>
                                            )}

                                            <div className="flex items-center justify-between mb-2 pb-2 border-b border-slate-200">
                                                <div className="flex flex-col w-full">
                                                    <div className="text-xs font-semibold text-slate-600 mb-1 flex items-center gap-1">
                                                        <span className="material-symbols-outlined text-sm! leading-none" aria-hidden="true">layers</span> {tr('session.group.label')}
                                                    </div>
                                                    {/* Named by whoever can read it: a group holding a
                                                        card hidden from this viewer keeps its title, as it
                                                        keeps its cards. */}
                                                    {(mode === 'GROUP' || (isBoard && groupReadable)) ? (
                                                        <div className="flex items-center gap-1">
                                                          <input
                                                            value={g.title}
                                                            // eslint-disable-next-line jsx-a11y/no-autofocus -- conditional: only the group the user asked to name
                                                            autoFocus={focusGroupId === g.id}
                                                            data-group-title-id={g.id}
                                                            {...refusesFieldText}
                                                            // The focus is given once, to name a new group: a
                                                            // field that comes back later (cards shown again)
                                                            // must not take it from whatever is being typed.
                                                            onFocus={() => {
                                                                setFocusGroupId(null);
                                                                setSearchKeptGroupIds(kept => (kept.has(g.id) ? kept : new Set([...kept, g.id])));
                                                            }}
                                                            onBlur={() => {
                                                                setFocusGroupId(null);
                                                                typedGroupTitleFieldRef.current = null;
                                                            }}
                                                            onKeyDown={(e) => {
                                                                if(e.key === 'Enter') e.currentTarget.blur();
                                                            }}
                                                            // Being typed from the first keystroke, not from the
                                                            // focus: a new group's title takes the focus to be
                                                            // named, and a name a teammate gave it meanwhile was
                                                            // kept off this screen, then erased by its next write.
                                                            onChange={(e) => {
                                                                typedGroupTitleFieldRef.current = e.currentTarget;
                                                                updateSession(s => {const grp = s.groups.find(x => x.id === g.id); if(grp) grp.title = e.target.value;});
                                                            }}
                                                            placeholder={aiSuggestingGroupId === g.id ? tr('session.group.aiSuggestingPlaceholder') : tr('session.group.namePlaceholder')}
                                                            // Its placeholder is its only instruction: slate-500
                                                            // reads on the panel (indigo-300 measured 1.9:1). An
                                                            // outline shows where the keyboard is (2.4.7).
                                                            className="w-full text-sm font-semibold text-slate-900 border-none focus:ring-0 bg-transparent p-0 rounded-sm placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                                                          />
                                                          {aiSuggestingGroupId === g.id && (
                                                            <span className="material-symbols-outlined text-sm! leading-none text-violet-600 motion-safe:animate-spin" aria-hidden="true">progress_activity</span>
                                                          )}
                                                        </div>
                                                    ) : (
                                                        <div className="font-semibold text-slate-900 text-sm">{g.title || tr('session.group.untitled')}</div>
                                                    )}
                                                </div>
                                                {/* The cards stay, and the votes go to the group's
                                                    anchor card (retroGrouping.ts → deleteGroup). Not on a
                                                    board's group holding a card the facilitator cannot
                                                    read: its cards would be regrouped blind. */}
                                                {(mode === 'GROUP' || (isBoard && groupReadable)) && isFacilitator && (
                                                    <button onClick={() => {
                                                        updateSession(s => {
                                                            deleteGroup(s, g.id);
                                                        });
                                                    }} className="w-7 h-7 shrink-0 flex items-center justify-center rounded-lg text-slate-600 hover:text-rose-700 hover:bg-rose-50 transition-colors"
                                                    aria-label={tr('session.group.delete')}><span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">delete</span></button>
                                                )}
                                            </div>

                                            {/* The column's card grid again, inside the group. */}
                                            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-2 min-h-[20px]">
                                                {session.tickets.filter(t => t.groupId === g.id).map(t => renderTicketCard(t, mode, false, 0, true))}
                                            </div>

                                            {/* Same shape as the card's control, and the same reason
                                                it is `sr-only`: the group container holds the title
                                                input, the delete button and the cards, so it cannot
                                                itself be the control, and a visible button on every
                                                group would change a board nobody asked to change. */}
                                            {selectThenDropActive && receivesCards && (
                                                <button
                                                    type="button"
                                                    onClick={(e) => { e.stopPropagation(); handleGroupingActivate({ kind: 'group', group: g }, mode); }}
                                                    aria-label={getGroupingAriaLabel({
                                                        name: g.title,
                                                        kind: 'group',
                                                        hasSelection: true,
                                                        isSelected: false
                                                    }, tr)}
                                                    className="sr-only focus:not-sr-only focus:mt-2 focus:w-full focus:py-2 focus:px-3 focus:text-xs focus:font-semibold focus:text-indigo-700 focus:bg-white focus:border-2 focus:border-indigo-600 focus:rounded-xl"
                                                >
                                                    {tr('session.group.addSelectedCard')}
                                                </button>
                                            )}

                                            {/* Pick the whole group up, in Brainstorm and on the
                                                board. In Brainstorm the group is the only thing that
                                                moves — its composition is the Group phase's business,
                                                so no control inside it offers to take a card out. On
                                                the board its cards are held for grouping too. */}
                                            {isMovableGroup && (!movingItem || isGroupSelected) && (
                                                <button
                                                    type="button"
                                                    onClick={(e) => { e.stopPropagation(); handleBrainstormActivate({ kind: 'item', item: { kind: 'group', id: g.id }, canPickUp: true }); }}
                                                    aria-label={getBrainstormMoveAriaLabel({
                                                        name: g.title,
                                                        kind: 'group',
                                                        heldKind: movingItem?.kind ?? null,
                                                        isSelected: isGroupSelected
                                                    }, tr)}
                                                    aria-pressed={isGroupSelected}
                                                    className={`sr-only focus:not-sr-only focus:mt-2 focus:w-full focus:py-2 focus:px-3 focus:text-xs focus:font-semibold focus:rounded-xl focus:border-2 ${
                                                        isGroupSelected
                                                            ? 'focus:bg-indigo-600 focus:text-white focus:border-indigo-700'
                                                            : 'focus:bg-white focus:text-indigo-700 focus:border-indigo-600'
                                                    }`}
                                                >
                                                    {getBrainstormMoveButtonText({ target: 'item', isSelected: isGroupSelected }, tr)}
                                                </button>
                                            )}

                                            {mode === 'VOTE' && (
                                                <div className="mt-2 pt-2 border-t border-slate-200 flex items-center justify-end">
                                                    {/* `aria-disabled`, as on a card's above. */}
                                                    <GuidedVoteControl kind="group" mine={myVotesOnThis} canAdd={canVote} onAdd={addGroupVote} onRemove={removeGroupVote} onRefused={refuseVote} motionQuiet={motionQuiet} />
                                                </div>
                                            )}
                                            {isBoard && showsGroupVotes && (
                                                <div className="mt-2 pt-2 border-t border-slate-200 flex items-center justify-end">
                                                    <BoardVoteControl
                                                        kind="group"
                                                        total={g.votes.length}
                                                        mine={myVotesOnThis}
                                                        canAdd={canVote}
                                                        readOnly={groupVotingOff}
                                                        takeBackOnly={groupTakeBackOnly}
                                                        countHidden={!!session.settings.voteCountHidden}
                                                        disabled={!isLive}
                                                        onAdd={addGroupVote}
                                                        onRemove={removeGroupVote}
                                                        onRefused={refuseVote}
                                                        motionQuiet={motionQuiet}
                                                    />
                                                </div>
                                            )}
                                        </div>
          );
      };

      return (
        <div className="flex flex-col h-full overflow-hidden">
            {renderPhaseActionBar()}
            {boardColumns.overflowing && (
                <BoardColumnNavigator
                    columns={session.columns.map(col => ({ id: col.id, title: col.title, lang: contentTitleLanguage(col.title), ink: cardTones(columnHue(col))?.ink ?? null }))}
                    visibleIds={boardColumns.visibleIds}
                    canScrollLeft={boardColumns.canScrollLeft}
                    canScrollRight={boardColumns.canScrollRight}
                    onPrevious={boardColumns.previous}
                    onNext={boardColumns.next}
                    onReveal={boardColumns.reveal}
                />
            )}
            {mode === 'GROUP' && (
                // `md:hidden`, exactly as before: this is the touch affordance and
                // the wide layout never showed it. `role="status"` is the part
                // that is new — it announces the pick-up to a screen reader
                // without putting anything on screen (H42).
                <div className="px-4 pt-3 md:hidden">
                    <div
                        role="status"
                        className={`text-xs rounded-xl border p-3 ${selectThenDropActive ? 'border-indigo-300 bg-indigo-50 text-indigo-800' : 'border-slate-200 bg-white text-slate-600'}`}
                    >
                        {selectThenDropActive
                            ? tr('session.hint.groupSelected')
                            : tr('session.hint.groupIdle')}
                    </div>
                </div>
            )}
            {isBoard && (
                // The board holds both: a card for grouping (the Group phase's
                // hint), a group to move whole (Brainstorm's), and says which.
                <div className="px-4 pt-3 md:hidden">
                    <div
                        role="status"
                        className={`text-xs rounded-xl border p-3 ${selectThenDropActive || movingItem ? 'border-indigo-300 bg-indigo-50 text-indigo-800' : 'border-slate-200 bg-white text-slate-600'}`}
                    >
                        {selectThenDropActive
                            ? tr('session.hint.groupSelected')
                            : movingItem
                                ? tr('session.hint.moveSelected')
                                : cardsVisibleToEveryone(session)
                                    ? tr('session.hint.boardIdle')
                                    : tr('session.hint.boardIdleOwnCards')}
                    </div>
                </div>
            )}
            {mode === 'BRAINSTORM' && (
                // Same affordance, same reason as the Group phase's hint above:
                // on a phone nothing else says a card can travel. `md:hidden`
                // because the wide layout drags instead (H42).
                <div className="px-4 pt-3 md:hidden">
                    <div
                        role="status"
                        className={`text-xs rounded-xl border p-3 ${movingItem ? 'border-indigo-300 bg-indigo-50 text-indigo-800' : 'border-slate-200 bg-white text-slate-600'}`}
                    >
                        {movingItem
                            ? tr('session.hint.moveSelected')
                            : session.settings.revealBrainstorm
                                ? tr('session.hint.moveIdleRevealed')
                                : tr('session.hint.moveIdleOwnCards')}
                    </div>
                </div>
            )}
            <div
                ref={boardScrollerRef}
                data-group-columns-scroller
                className="grow overflow-x-auto bg-slate-50 px-4 py-4 md:px-6 md:py-5 flex gap-4 items-start h-auto min-h-0 justify-start"
                onWheel={(e) => {
                    // Allow mouse wheel scrolling during drag — including a
                    // Brainstorm move, whose whole point is reaching a column
                    // that may be off screen.
                    if ((mode === 'GROUP' && draggedTicket) || (mode === 'BRAINSTORM' && movingItem)
                        || (isBoard && (draggedTicket || movingItem))) {
                        e.currentTarget.scrollLeft += e.deltaY;
                    }
                }}
            >
                {session.columns.map((col, columnIndex) => {
                    // What the column controls call it: its title, or its place
                    // while the facilitator has cleared the title. Guarded,
                    // because a throw here blanks the whole board.
                    const columnTitle = typeof col.title === 'string' ? col.title.trim() : '';
                    const columnNumber = columnIndex + 1;
                    const columnLabels = columnTitle
                        ? {
                            moveLeft: tr('session.column.moveLeft', { title: columnTitle }),
                            moveRight: tr('session.column.moveRight', { title: columnTitle }),
                            remove: tr('session.column.remove', { title: columnTitle })
                        }
                        : {
                            moveLeft: tr('session.column.moveLeftNumbered', { number: columnNumber }),
                            moveRight: tr('session.column.moveRightNumbered', { number: columnNumber }),
                            remove: tr('dashboard.columns.remove', { number: columnNumber })
                        };
                    const tickets = session.tickets.filter(t => t.colId === col.id && !t.groupId);
                    const groups = session.groups.filter(g => g.colId === col.id);
                    // The column's accents: its icon's tile and its add field.
                    const columnTones = cardTones(columnHue(col));

                    // In Brainstorm the column is the *only* drop target: a card
                    // dropped anywhere in it lands in that column, ungrouped. A
                    // board moves a held group the same way, and takes a held
                    // card out of its group into the column, as the Group phase.
                    const isMoveDropTarget = (mode === 'BRAINSTORM' || isBoard) && isLive && !!movingItem && col.id !== movingItemColId;
                    const receivesCard = mode === 'GROUP' || (isBoard && !!draggedTicket);
                    const isColumnDragTarget = (receivesCard || isMoveDropTarget)
                        && dragTarget?.type === 'COLUMN' && dragTarget.id === col.id;

                    return (
                        <div
                            key={col.id}
                            data-column-id={col.id}
                            // From md up the columns share the board's whole
                            // width, at least 16rem each: a fifth column used to
                            // start beyond the screen, and with a 24rem cap three
                            // columns left a third of a wide screen empty. A wide
                            // column puts its cards side by side (below). Phones
                            // keep one swipeable column at a time.
                            // A drop target is ringed, never given a wider
                            // border: its content would move by a pixel.
                            className={`flex flex-col w-80 shrink-0 md:w-auto md:grow md:shrink md:basis-0 md:min-w-64 rounded-2xl border shadow-xs relative pb-1 h-fit max-h-none transition-[background-color,border-color,box-shadow]
                                ${isColumnDragTarget ? 'border-indigo-600 bg-indigo-50 ring-2 ring-indigo-600' : 'border-slate-200 bg-white'}
                            `}
                            onDragOver={(e) => {
                                // A drag the board did not start is refused
                                // here, but for words a field takes: moved
                                // within their field, or put in another.
                                if (!boardDrags()) {
                                    refusesForeignDrag(e);
                                    return;
                                }
                                if (receivesCard || isMoveDropTarget) {
                                    handleDragOverColumn(e, col.id);
                                    return;
                                }
                                e.preventDefault();
                            }}
                            onDragLeave={(e) => {
                                if (!receivesCard && !isMoveDropTarget) return;
                                const nextTarget = e.relatedTarget as Node | null;
                                if (!nextTarget || !e.currentTarget.contains(nextTarget)) {
                                    setDragTarget(null);
                                }
                            }}
                            onDrop={(e) => {
                                if (!boardDrags()) {
                                    if (!fieldTakesDrag(e)) e.preventDefault();
                                    return;
                                }
                                if (mode === 'BRAINSTORM' || (isBoard && movingItem)) handleBrainstormDrop(e, col.id);
                                else handleDropOnColumn(e, col.id);
                            }}
                        >
                            {/* Explicit Drop Overlay for Columns */}
                            {isColumnDragTarget && (
                                <div className="absolute inset-0 bg-indigo-50/60 z-20 flex items-center justify-center rounded-xl pointer-events-none border-2 border-indigo-600 border-dashed m-2">
                                     <div className="bg-white px-4 py-2 rounded-lg shadow-sm text-indigo-700 font-semibold flex items-center">
                                         <span className="material-symbols-outlined text-lg! leading-none mr-2" aria-hidden="true">move_item</span>
                                         {tr('session.column.moveTo', { title: col.title })}
                                     </div>
                                </div>
                            )}

                            <div className="px-3 pt-3 flex items-center justify-between gap-2">
                                {isEditingColumns && (
                                    <ColumnMoveButtons
                                        index={columnIndex}
                                        count={session.columns.length}
                                        orientation="horizontal"
                                        previousLabel={columnLabels.moveLeft}
                                        nextLabel={columnLabels.moveRight}
                                        // Edits are dropped while reconnecting; say so instead of
                                        // letting a click do nothing.
                                        disabled={!isLive}
                                        onMove={(direction) => {
                                            // A click at an edge changes nothing, so it sends nothing.
                                            if (moveColumn(session.columns, col.id, direction) === session.columns) return;
                                            updateSession(s => { s.columns = moveColumn(s.columns, col.id, direction); });
                                        }}
                                        className="mr-1"
                                    />
                                )}
                                {isEditingColumns ? (
                                    <input
                                        data-column-title
                                        {...refusesFieldText}
                                        value={col.title}
                                        // eslint-disable-next-line jsx-a11y/no-autofocus -- conditional: only the column the user asked to name
                                        autoFocus={focusColumnId === col.id}
                                        onFocus={(e) => e.target.select()}
                                        onChange={(e) => updateSession(s => { const c = s.columns.find(x => x.id === col.id); if(c) c.title = e.target.value; })}
                                        onKeyDown={(e) => {
                                            if(e.key === 'Enter') {
                                                e.currentTarget.blur();
                                                setFocusColumnId(null);
                                            }
                                        }}
                                        className="bg-white border border-slate-400 rounded-lg px-2 py-1 text-sm font-semibold text-slate-900 w-full mr-8 outline-hidden focus:border-indigo-600 focus:ring-4 focus:ring-indigo-600/15"
                                    />
                                ) : (
                                    // The hue moves to the icon's tile (its ink on the
                                    // stronger tint, measured for any hex); the title is
                                    // written in the look's ink.
                                    <div className="flex items-center min-w-0 text-[15px] font-semibold text-slate-900">
                                        <span
                                            className={`w-7 h-7 shrink-0 rounded-lg flex items-center justify-center mr-2 ${columnTones ? '' : 'bg-slate-100 text-slate-600'}`}
                                            style={columnTones ? { backgroundColor: columnTones.tintStrong, color: columnTones.ink } : undefined}
                                            aria-hidden="true"
                                        >
                                            <span className="material-symbols-outlined text-lg! leading-none">{columnIconName(col.icon)}</span>
                                        </span>{' '}<span data-column-title lang={contentTitleLanguage(col.title)}>{col.title}</span>
                                    </div>
                                )}
                                <span data-column-count={col.id} className="shrink-0 min-w-6 px-2 py-0.5 rounded-full bg-slate-100 text-xs font-semibold text-slate-700 tabular-nums text-center">{tickets.length + groups.length}</span>
                            </div>

                            {/* After the header in the DOM, so the tab order follows what is
                                seen (move arrows, title, then this corner button); absolute,
                                so its place in the DOM does not move it. */}
                            {/* Its cards and groups move to the column beside it
                                (retroGrouping.ts → removeColumn), so the last
                                column is not offered while something is in it. */}
                            {isEditingColumns && (session.columns.length > 1 || tickets.length + groups.length === 0) && (
                                <button
                                    onClick={() => updateSession(s => { removeColumn(s, col.id); })}
                                    className="absolute top-2 right-2 z-10 bg-white border border-slate-200 text-rose-700 w-7 h-7 rounded-lg flex items-center justify-center shadow-xs hover:bg-rose-50 hover:border-rose-300 transition-colors"
                                    aria-label={columnLabels.remove}
                                >
                                    <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">close</span>
                                </button>
                            )}
                            {/* As many cards per row as fit at 18rem each: one in a
                                narrow column, two or more in a wide one, always in
                                reading order (row by row, the DOM and tab order).
                                Cards in a row stretch to its height and a group takes
                                the whole row, so a row never leaves a hole. */}
                            <div className="p-3 grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-3 relative">
                                {(mode === 'BRAINSTORM' || isBoard) && (
                                    // The field's outline is its only edge: slate-400
                                    // reaches 3:1 on white (1.4.11). The focus is the
                                    // brand's ring, whatever the column's hue.
                                    <div className="col-span-full bg-white px-3 pt-2.5 pb-2 rounded-xl border border-slate-400 focus-within:border-indigo-600 focus-within:ring-4 focus-within:ring-indigo-600/15 transition-[border-color,box-shadow]">
                                        <textarea
                                            placeholder={isLive
                                                ? tr('session.column.addIdeaPlaceholder')
                                                // Refused (a revoked token, a denied join): no reconnection is coming.
                                                : deniedReason ? tr('session.column.pausedPlaceholder') : tr('session.column.reconnectingPlaceholder')}
                                            disabled={!isLive}
                                            className="w-full text-sm resize-none outline-hidden bg-transparent text-slate-900 placeholder:text-slate-500 auto-textarea disabled:opacity-60 disabled:cursor-not-allowed"
                                            data-brainstorm-input={col.id}
                                            rows={1}
                                            onInput={(e) => reportMyDraft('brainstorm', e.currentTarget.value, e.currentTarget)}
                                            onFocus={(e) => reportMyDraft('brainstorm', e.currentTarget.value, e.currentTarget)}
                                            onBlur={stopMyActivity}
                                            onKeyDown={(e) => {
                                                if(e.key === 'Enter' && !e.shiftKey) {
                                                    e.preventDefault();
                                                    const val = e.currentTarget.value.trim();
                                                    if(val) {
                                                        const ticketId = generateLocalId();
                                                        registerPendingCreation(pendingCreationsRef.current, ticketId, 'ticket');
                                                        keepWrittenCardInSearch(ticketId);
                                                        updateSession(s => s.tickets.push({
                                                            id: ticketId, colId: col.id, text: val, authorId: currentUser.id, groupId: null, votes: []
                                                        }));
                                                        e.currentTarget.value = '';
                                                        // Draft submitted: the field is empty again, clear the cue
                                                        stopMyActivity();
                                                    }
                                                }
                                            }}
                                        />
                                        <div className="flex items-center justify-between mt-1">
                                            <span className="text-xs text-slate-500 select-none">{tr('session.column.pressEnterToAdd')}</span>
                                            <button
                                                type="button"
                                                aria-label={tr('session.column.addIdea')}
                                                disabled={!isLive}
                                                className="w-7 h-7 shrink-0 rounded-full flex items-center justify-center bg-indigo-50 text-indigo-700 hover:bg-indigo-600 hover:text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-indigo-50 disabled:hover:text-indigo-700"
                                                onClick={(e) => {
                                                    const textarea = (e.currentTarget.parentElement!.parentElement!.querySelector('textarea') as HTMLTextAreaElement);
                                                    const val = textarea.value.trim();
                                                    if(val) {
                                                        const ticketId = generateLocalId();
                                                        registerPendingCreation(pendingCreationsRef.current, ticketId, 'ticket');
                                                        keepWrittenCardInSearch(ticketId);
                                                        updateSession(s => s.tickets.push({
                                                            id: ticketId, colId: col.id, text: val, authorId: currentUser.id, groupId: null, votes: []
                                                        }));
                                                        textarea.value = '';
                                                        // Draft submitted: the field is empty again, clear the cue
                                                        stopMyActivity();
                                                        textarea.focus();
                                                    }
                                                }}
                                            >
                                                <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">add</span>
                                            </button>
                                        </div>
                                    </div>
                                )}
                                
                                {/* All phases render groups + ungrouped tickets so grouped
                                    tickets stay visible in Brainstorm too. Grouping itself is
                                    only possible in the Group phase and on the open board
                                    (allowsRegrouping, regroupsCards): the drag handlers and
                                    renderGroupContainer's title field and delete control
                                    follow the same two modes. */}
                                {(entriesByColumn.get(col.id) ?? []).map(entry => {
                                    if (entry.kind === 'group') return renderGroupContainer(entry.group);
                                    const t = entry.ticket;
                                    const myVotesOnThis = t.votes.filter(v => v === currentUser.id).length;
                                    const canVote = votesLeftToCast > 0 && (!session.settings.oneVotePerTicket || myVotesOnThis === 0);
                                    return renderTicketCard(t, mode, canVote, myVotesOnThis, false);
                                })}

                                {(mode === 'GROUP' || isBoard) && isSelectThenDrop && draggedTicket && (
                                    <button
                                        type="button"
                                        onClick={(e) => { e.stopPropagation(); handleGroupingActivate({ kind: 'column', colId: col.id }, mode); }}
                                        aria-label={getGroupingAriaLabel({
                                            name: col.title,
                                            kind: 'column',
                                            hasSelection: true,
                                            isSelected: false
                                        }, tr)}
                                        className="col-span-full w-full py-2 px-3 text-xs font-semibold text-indigo-700 bg-indigo-50 border-2 border-dashed border-indigo-300 rounded-xl hover:border-indigo-600 transition-colors"
                                    >
                                        {tr('session.column.moveSelectedCardHere')}
                                    </button>
                                )}

                                {/* Brainstorm: the visible half of the pointerless flow, and the
                                    only affordance a touch user has once a card is held — the
                                    same shape the Group phase uses. The column holding the item
                                    shows none: moving it there would change nothing. */}
                                {isMoveDropTarget && movingItem && (
                                    <button
                                        type="button"
                                        onClick={(e) => { e.stopPropagation(); handleBrainstormActivate({ kind: 'column', colId: col.id }); }}
                                        aria-label={getBrainstormMoveAriaLabel({
                                            name: col.title,
                                            kind: 'column',
                                            heldKind: movingItem.kind,
                                            isSelected: false
                                        }, tr)}
                                        className="col-span-full w-full py-2 px-3 text-xs font-semibold text-indigo-700 bg-indigo-50 border-2 border-dashed border-indigo-300 rounded-xl hover:border-indigo-600 transition-colors"
                                    >
                                        {getBrainstormMoveButtonText({ target: 'column', isSelected: false }, tr)}
                                    </button>
                                )}
                            </div>
                        </div>
                    );
                })}
                
                {(mode === 'BRAINSTORM' || isBoard) && isFacilitator && isEditingColumns && (
                    <div className="flex flex-col w-80 shrink-0 h-full">
                        <button
                            onClick={() => {
                                const newId = randomId();
                                updateSession(s => s.columns.push({
                                    id: newId, title: contentT('session.column.newColumnTitle'), color: 'bg-slate-50', border: 'border-slate-300', icon: 'star', text: 'text-slate-700', ring: 'focus:ring-slate-200', customColor: '#64748B'
                                }));
                                setFocusColumnId(newId);
                            }}
                            className="w-full h-12 border-2 border-dashed border-slate-300 rounded-2xl flex items-center justify-center text-slate-600 font-semibold hover:border-indigo-600 hover:text-indigo-700 hover:bg-white transition-colors"
                        >
                            {tr('session.column.addColumn')}
                        </button>
                    </div>
                )}
            </div>
        </div>
      );
  };

  const renderVote = () => (
      <div className="flex flex-col h-full">
          {renderColumns('VOTE')}
      </div>
  );

  // What every row that draws an action's AI check reads (49.0,
  // components/session/actionCheckContext.ts): the rows of every phase, the
  // ROTI follow-ups included.
  const actionCheckEnvironment: ActionCheckEnvironment = {
    sessionId: session.id,
    aiEnabled,
    autoCheck: session.settings.aiActionReview !== false,
    currentUserId: currentUser.id,
    isFacilitator,
    onApplyRewording: (actionId, text) => updateSession((s) => {
      const action = s.actions.find((candidate) => candidate.id === actionId);
      if (action) applyRewording(action, text);
    }),
    onRestoreOriginal: (actionId) => updateSession((s) => {
      const action = s.actions.find((candidate) => candidate.id === actionId);
      if (action) restoreOriginalText(action);
    })
  };

  return (
    <ActionCheckContext.Provider value={actionCheckEnvironment}>
    <SessionToolsContext.Provider value={sessionTools.controller}>
    <div className="flex flex-col h-full bg-slate-50">
        <SessionHeader
          session={session}
          phases={PHASES}
          isFacilitator={isFacilitator}
          handleExit={handleExit}
          setPhase={setPhase}
          updateSession={updateSession}
          localParticipantsPanelCollapsed={localParticipantsPanelCollapsed}
          // A board counts the people on it right now; a guided retro, the
          // people it is waiting for.
          participantsCount={isOpenBoard(session) ? connectedParticipants.length : activeParticipants.length}
          currentUser={currentUser}
          onInvite={() => setShowInvite(true)}
          isRetroTipsOpen={isRetroTipsOpen}
          onToggleRetroTips={() => setIsRetroTipsOpen((open) => !open)}
          isLive={isLive}
          joinDeniedReason={deniedReason}
          viewerAvatarId={ownAvatar.avatarIdOf(currentUser.id)}
          onOpenAvatarPicker={ownAvatar.openPicker}
          viewerAvatarMarked={avatarHint.shown}
          viewerAvatarRef={avatarHint.openerRef}
          viewerOffersName={!!onRename}
          toolsButton={<SessionToolsButton isLive={isLive && !deniedReason} />}
        />
        <SessionConnectionBanner
          isLive={isLive}
          joinDeniedReason={deniedReason}
          onReturnToLogin={onSessionExpired ?? onExit}
        />
        <SyncStalledBanner />
        <SessionFacilitation
          session={session}
          participants={participants}
          roster={team.members}
          currentUser={currentUser}
          isLive={isLive}
          chooserOpen={choosingFacilitator}
          onChooserOpenChange={setChoosingFacilitator}
          onChoose={(facilitatorId) => updateSession((s) => { s.facilitatorId = facilitatorId; })}
        />
        <AvatarDiscoveryHint
          user={currentUser}
          hint={avatarHint}
          visibilityClass={isFacilitator ? 'hidden min-[440px]:flex' : 'flex'}
        />
        {isRetroTipsOpen && (
          <RetroTipsPanel
            currentPhase={session.phase}
            onClose={() => setIsRetroTipsOpen(false)}
          />
        )}
        {showInvite && (
          <InviteModal
            team={team}
            activeSession={session}
            onClose={() => setShowInvite(false)}
            // Remember who was invited on the session itself so the
            // participants panel can show who is still expected to join. A
            // board stays open for weeks and lists who is on it now, so it
            // keeps no waiting list that would only ever grow.
            onInvitesSent={isOpenBoard(session) ? undefined : (invitees) => {
              updateSession(s => {
                s.invitedUsers = recordInvitees(s.invitedUsers, invitees, new Date().toISOString());
              });
            }}
          />
        )}
        {/* Before ShowAuthorsDialog, which opens over it: a later overlay of
            the same layer is drawn on top. */}
        {boardSettingsOpen && isFacilitator && isOpenBoard(session) && (
          <BoardSettingsDialog
            settings={session.settings}
            disabled={!isLive}
            onClose={() => setBoardSettingsOpen(false)}
            onToggleAnonymous={handleToggleAnonymous}
            onHideCards={handleHideBoardCards}
            onDisableVoting={handleDisableVoting}
            onHideVoteCount={handleHideVoteCount}
            onUnlimitedVotes={handleToggleUnlimitedVotes}
            onOneVotePerItem={handleToggleOneVote}
            maxVotesControl={renderMaxVotesStepper(tr('session.openBoard.votesPerPerson'), tr('session.openBoard.votesPerPerson'), 'dialog')}
            colorByControl={renderColorBySelect('dialog')}
            resetVotesControl={<ResetVotesControl votes={countAllVotes(session)} clearsFinished={false} disabled={!isLive} onReset={() => updateSession(resetAllVotes)} />}
          />
        )}
        {confirmingShowAuthors && isFacilitator && isOpenBoard(session) && (
          <ShowAuthorsDialog
            disabled={!isLive}
            onKeepAnonymous={() => setConfirmingShowAuthors(false)}
            onShowAuthors={showAuthors}
          />
        )}
        <AiGroupSuggestionsModal
          isOpen={aiGroupSuggestionsOpen}
          loading={aiGroupSuggestionsLoading}
          error={aiGroupSuggestionsError ? noticeText(aiGroupSuggestionsError, tr) : null}
          suggestions={aiGroupSuggestions}
          tickets={session.tickets}
          columns={session.columns}
          onAccept={handleAcceptAiSuggestion}
          onAcceptAll={handleAcceptAllAiSuggestions}
          onRegenerate={fetchAiGroupSuggestions}
          onClose={closeAiGroupSuggestions}
        />

        <div className="grow flex overflow-hidden">
          <div id="phase-scroller" className="grow overflow-y-auto overflow-x-auto relative flex flex-col">
              {session.phase === 'ICEBREAKER' && (
                <IcebreakerPhase
                  session={session}
                  isFacilitator={isFacilitator}
                  localIcebreakerQuestion={localIcebreakerQuestion}
                  onQuestionChange={handleIcebreakerChange}
                  onRandom={handleRandomIcebreaker}
                  onStart={() => setPhase('WELCOME')}
                  // Where a facilitator who chose the wrong type lands first.
                  onSwitchToOpenBoard={maySwitchBoardType ? switchToOpenBoard : undefined}
                  isLive={isLive}
                  speakerDraw={icebreakerSpeakerDraw}
                />
              )}
              {session.phase === 'WELCOME' && (
                <WelcomePhase
                  session={session}
                  currentUser={currentUser}
                  participantsCount={activeParticipants.length}
                  isFacilitator={isFacilitator}
                  updateSession={updateSession}
                  onNext={() => setPhase('OPEN_ACTIONS')}
                />
              )}
              {session.phase === 'OPEN_ACTIONS' && (
                <OpenActionsPhase
                  team={team}
                  session={session}
                  currentUser={currentUser}
                  participants={participants}
                  isFacilitator={isFacilitator}
                  reviewActionIds={reviewActionIds}
                  setPhase={setPhase}
                  applyActionUpdate={applyActionUpdate}
                  assignableMembers={assignableMembers}
                  buildActionContext={buildActionContext}
                  setRefreshTick={setRefreshTick}
                  ratingEnabled={isActionImpactRatingEnabled(dataService.getTeam(team.id) || team)}
                  showRatingNotice={
                    !(dataService.getTeam(team.id) || team).actionImpactNoticeDismissedAt
                  }
                  onRateAction={handleRateAction}
                  onToggleDeferRating={handleToggleDeferRating}
                  onRateNow={handleRateNow}
                  onToggleImpactReveal={handleToggleImpactReveal}
                  onDismissRatingNotice={handleDismissRatingNotice}
                />
              )}
              {session.phase === 'BRAINSTORM' && (
                  <div className="flex flex-col h-full">
                       {renderColumns('BRAINSTORM')}
                  </div>
              )}
              {session.phase === 'GROUP' && (
                  <div className="flex flex-col h-full">
                       {renderColumns('GROUP')}
                  </div>
              )}
              {session.phase === 'VOTE' && renderVote()}
              {isOpenBoard(session) && (
                  <div className="flex flex-col h-full">
                       {renderColumns('BOARD')}
                  </div>
              )}
              {session.phase === 'DISCUSS' && (
                <DiscussPhase
                  session={session}
                  currentUser={currentUser}
                  participantsCount={activeParticipants.length}
                  isFacilitator={isFacilitator}
                  sortedItems={discussTopics(session)}
                  activeDiscussTicket={activeDiscussTicket}
                  setActiveDiscussTicket={setActiveDiscussTicket}
                  updateSession={updateSession}
                  handleToggleNextTopicVote={handleToggleNextTopicVote}
                  discussRefs={discussRefs}
                  editingProposalId={editingProposalId}
                  editingProposalText={editingProposalText}
                  setEditingProposalText={setEditingProposalText}
                  handleSaveProposalEdit={handleSaveProposalEdit}
                  handleCancelProposalEdit={handleCancelProposalEdit}
                  handleStartEditProposal={handleStartEditProposal}
                  handleDeleteProposal={handleDeleteProposal}
                  handleVoteProposal={handleVoteProposal}
                  handleAcceptProposal={handleAcceptProposal}
                  handleUndoAcceptProposal={handleUndoAcceptProposal}
                  handleRejectProposal={handleRejectProposal}
                  handleUndoRejectProposal={handleUndoRejectProposal}
                  handleAddProposal={handleAddProposal}
                  newProposalText={newProposalText}
                  setNewProposalText={setNewProposalText}
                  handleDirectAddAction={handleDirectAddAction}
                  onProposalDraftChange={(value, field) => reportMyDraft('proposal', value, field)}
                  onProposalActivityStop={stopMyActivity}
                  setPhase={setPhase}
                  aiEnabled={aiEnabled}
                />
              )}
              {session.phase === 'REVIEW' && (
                <ReviewPhase
                  session={session}
                  team={team}
                  currentUser={currentUser}
                  isFacilitator={isFacilitator}
                  historyActionIds={historyActionIds}
                  setPhase={setPhase}
                  updateSession={updateSession}
                  applyActionUpdate={applyActionUpdate}
                  buildActionContext={buildActionContext}
                  assignableMembers={assignableMembers}
                  setRefreshTick={setRefreshTick}
                  aiEnabled={aiEnabled}
                  isLive={isLive}
                />
              )}
              {session.phase === 'CLOSE' && (
                <ClosePhase
                  session={session}
                  currentUser={currentUser}
                  participantsCount={activeParticipants.length}
                  isFacilitator={isFacilitator}
                  updateSession={updateSession}
                  assignableMembers={assignableMembers}
                  handleVoteProposal={handleVoteProposal}
                  handleAcceptProposal={handleAcceptProposal}
                  handleDeleteProposal={handleDeleteProposal}
                  handleAddProposal={handleAddProposal}
                  handleDirectAddAction={handleDirectAddAction}
                  handleAssignAction={handleAssignAction}
                  closeProposalText={newCloseProposalText}
                  setCloseProposalText={setNewCloseProposalText}
                  handleExit={handleExit}
                  jira={closeJira()}
                />
              )}
          </div>
          <ParticipantsPanel
            session={session}
            participants={participants}
            connectedUsers={connectedUsers}
            currentUser={currentUser}
            isFacilitator={isFacilitator}
            ratingEnabled={isActionImpactRatingEnabled(dataService.getTeam(team.id) || team)}
            activityUsers={activityUsers}
            onInvite={() => setShowInvite(true)}
            facilitatorId={sessionFacilitatorIdOf(session)}
            onChooseFacilitator={mayChooseFacilitator ? () => setChoosingFacilitator(true) : undefined}
            onToggleLeft={handleToggleParticipantLeft}
            getMemberDisplay={getMemberDisplay}
            isLive={isLive}
            rosterReceived={rosterReceived}
          />
        </div>
        {/* Ticket Comments Modal */}
        {focusedTicketId && (() => {
            const focusedTicket = session.tickets.find(t => t.id === focusedTicketId);
            if (!focusedTicket) return null;
            // The card as the board draws it (utils/cardHue.ts): its tint,
            // under the look's ink. Its reader can read it: the dialog closes
            // when its card is hidden.
            const focusedAuthor = participants.find(m => m.id === focusedTicket.authorId);
            const modalTones = cardTones(cardHue(focusedTicket, { columns: session.columns, settings: session.settings, author: focusedAuthor, readable: true }));
            const modalBgHex = modalTones?.tint ?? null;
            return (
                <TicketCommentsModal
                    ticket={focusedTicket}
                    currentUser={currentUser}
                    participants={participants}
                    isFacilitator={isFacilitator}
                    onAddComment={handleAddComment}
                    onEditComment={handleEditComment}
                    onDeleteComment={handleDeleteComment}
                    onClose={() => setFocusedTicketId(null)}
                    cardBgHex={modalBgHex}
                    isAnonymous={session.settings.isAnonymous}
                    avatarIdOf={ownAvatar.avatarIdOf}
                />
            );
        })()}
        <AvatarPicker
            open={ownAvatar.pickerOpen}
            onClose={ownAvatar.closePicker}
            colorClasses={avatarColorClasses(currentUser.color)}
            initials={viewerInitials(currentUser)}
            name={currentUser.name}
            currentAvatarId={ownAvatar.currentChoice}
            onPick={ownAvatar.pick}
            disabled={!isLive || !!deniedReason}
            onRename={onRename}
        />
        {sessionTools.overlay}
    </div>
    </SessionToolsContext.Provider>
    </ActionCheckContext.Provider>
  );
};

export default Session;
