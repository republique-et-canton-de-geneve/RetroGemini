import type { Language } from './i18n/languages';


export type Role = 'facilitator' | 'participant';

// Ephemeral "is typing" signal broadcast between session participants.
// 'brainstorm' = writing a ticket, 'proposal' = proposing an action in Discuss.
// Never persisted: it is a transient presence cue that auto-expires.
// Checked on both sides of the wire by utils/participantActivity.js
// (toParticipantActivity), which must accept the same kinds: `npm run
// type-check` fails on __tests__/participantActivity.test.ts when the type names
// a kind the rule refuses (vitest strips the types, so `npm run test` alone stays
// green). A kind the rule accepts and the type does not name is caught by
// nothing: widen the type first.
export type ParticipantActivity = 'brainstorm' | 'proposal';

export interface User {
  id: string;
  name: string;
  color: string;
  role: Role;
  email?: string;
  inviteToken?: string;
  joinedBefore?: boolean;
  // Only on a session's participant copies (`participants[i]`), never on a
  // team's `members` or `archivedMembers` rows, which `/members` replaces
  // wholesale: the avatar the person chose (`null` for their initials) and the
  // server's time of that choice in ms, the newer of which wins. Absent means
  // never stated in this session; the truth is `Team.memberAvatars`. Data any
  // client can write: read through `toAvatarId` (utils/avatars.js) to draw.
  avatar?: string | null;
  avatarAt?: number;
  // When the person last renamed themselves, by the server's clock in ms
  // (`/member/name`, AGENTS.md *Avatars*, "Your own name"). On a member row,
  // `/members` keeps a dated name over a copy whose date is older; on a
  // session's participant copy, the roster merge and the retrospective's
  // first-state reconcile keep a name dated later than the cached team
  // record's (utils/memberName.js → reconciledNameAndDate), and the server
  // keeps a copy's date only when the stored session or the team record holds
  // that name and date (server/services/participantNameGuard.js). Absent
  // means never renamed there.
  nameAt?: number;
}

/** One member's avatar choice: the id or `null` for initials, and its server time in ms. */
export interface MemberAvatarChoice {
  id: string | null;
  at: number;
}

export interface Column {
  id: string;
  title: string;
  color: string;
  border: string;
  icon: string;
  text: string;
  ring: string;
  customColor?: string; // Optional hex color (e.g., '#6366F1') - overrides Tailwind classes
}

export interface TicketComment {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  createdAt: string; // ISO date
}

export interface Ticket {
  id: string;
  colId: string;
  text: string;
  authorId: string;
  groupId: string | null;
  votes: string[]; // Array of user IDs
  reactions?: Record<string, string[]>; // Emoji -> Array of UserIDs
  comments?: TicketComment[];
  // Column the ticket was written in, stamped when grouping moves it to a
  // different column. Keeps the original sentiment visible (e.g. a "went
  // well" card grouped under a "went wrong" topic) through Group, Vote,
  // Discuss and Review. Cleared when the ticket is explicitly re-homed by
  // dropping it directly on a column.
  originColId?: string;
}

export interface Group {
  id: string;
  title: string;
  colId: string;
  votes: string[];
  // Id of the drop-target ticket captured when the group was created. Keeps
  // the group at the position where it was created (where the ticket was
  // dropped) instead of moving it to the top of the column. Optional for
  // backward compatibility and for AI-suggested clusters, which fall back to
  // the earliest member ticket.
  anchorTicketId?: string;
}

// How much an action changed things for the team, as judged collectively once
// the action is closed. Deliberately 1-3 rather than ROTI's 1-5: the two ask
// different questions (did this action help / how did this session go), and a
// different scale is what stops them being read against each other.
export type ActionImpactScore = 1 | 2 | 3;

// 'abstain' is a cast vote, not a missing one: it completes a participant's
// round while staying out of every average, which is what keeps "this action
// was not about me" from landing as a middle score.
export type ActionImpactVote = ActionImpactScore | 'abstain';

export interface ActionItem {
  id: string;
  text: string;
  assigneeId: string | null;
  done: boolean;
  type: 'prev' | 'new' | 'proposal'; // 'proposal' needs validation
  rejected?: boolean; // Proposal rejected by the facilitator; reversible, never becomes a real action
  linkedTicketId?: string;
  proposalVotes: Record<string, 'up' | 'down' | 'neutral'>; // UserID -> Vote
  createdAt?: string; // ISO date; optional for backward compatibility with legacy actions
  // Display only: what a screen adds to the copy of an action it shows. The
  // team record stores neither (utils/actionState.js → withoutDisplayFields).
  originRetro?: string;
  contextText?: string;
  // ISO date of the last change of `done`, `assigneeId` or `text`: of two
  // copies, the newer state wins (utils/actionState.js). Absent on a change
  // made before it was stamped.
  stateChangedAt?: string;
  // ISO date stamped when `done` goes false -> true, cleared on re-open. Written
  // only by the granular action paths (a session blob carries no reliable
  // closing moment). Absent on every action closed before this feature shipped,
  // which is exactly what keeps the historical backlog out of the rating round.
  closedAt?: string;
  // userId -> vote. Written one key at a time by /api/team/:teamId/action/impact
  // so concurrent voters cannot overwrite each other; never removed wholesale by
  // any other write path.
  impactRatings?: Record<string, ActionImpactVote>;
  // Id of the retro whose facilitator pressed "Rate later". The action is put to
  // the team again by the retro that follows that one, and only that one.
  impactDeferredBy?: string;
  // The Jira issue created from this action, or the mark of a creation whose
  // answer was lost. Written only by the Jira route; see JiraLink.
  jira?: JiraLink;
  // The participant id of the person who added it in a session (49.0),
  // written by the adding screen as a card's author is (Ticket.authorId), in
  // anonymous sessions too, and never shown: the screen offers the rewording
  // to the facilitator and to this author. Absent on actions added before it
  // and on those the Dashboard adds.
  authorId?: string;
  // The text the action had before the first rewording chosen for it (49.0):
  // set then, and removed when the text goes back to it
  // (components/session/actionRewording.ts). Absent otherwise.
  originalText?: string;
  // The AI's check of this action (49.0): written only by the server
  // (server/services/proposalReviews.js), which keeps it as stored whoever
  // writes the session. Data until checked: a screen reads it through
  // `currentActionCheck` (utils/actionCheck.js), which answers only for the
  // text it was made for.
  aiReview?: ActionCheck;
}

/** What the AI says of an action (utils/actionCheck.js → ACTION_CHECK_VERDICTS). */
export type ActionCheckVerdict = 'concrete' | 'vague' | 'not_an_action';

/**
 * An action's AI check as `readActionCheck` returns it: in progress (a claim
 * the server holds), done (a verdict and its reason) or failed. `key` is the
 * key of the text it was made for (`actionTextKey`), `at` the time of its last
 * change, or null when the stored value was not a date.
 */
export type ActionCheck =
  | { state: 'pending'; key: string; at: string | null; claim?: string }
  | { state: 'done'; key: string; at: string | null; verdict: ActionCheckVerdict; reason: string }
  | { state: 'failed'; key: string; at: string | null };

// ==================== JIRA ====================
// The shared rules (what a key, an address and a target are) live in
// utils/jira.js; the issue content in utils/jiraIssueContent.js.

/**
 * What an action knows about its Jira issue: a key, never a URL. `actions` is
 * not a protected session field, so any participant's write can put anything
 * here; a screen builds the href from the configured base URL and a key that
 * passes `isJiraIssueKey` (`jiraBrowseUrl`), and a stored URL would be a link
 * anyone could plant. `uncertainSince` marks a creation that was sent and whose
 * answer was lost: the issue may exist, so it is never created again without
 * the facilitator confirming.
 */
export type JiraLink = { key: string; createdAt: string } | { uncertainSince: string };

/**
 * Where a team's issues are created: in a project, as sub-tasks of one parent
 * issue (whose project is read from Jira), or as sub-tasks of one parent issue
 * per retrospective or health check, created in a project the first time one
 * of its actions is sent (`sessionParent`; the team dashboard's actions share
 * one parent for the whole team). `projectKey` is present in `project` and
 * `sessionParent` modes, `parentKey` in `parent` mode only, and
 * `parentIssueTypeId` in `sessionParent` mode only; `labels` may be empty.
 * `board`, in any mode, places each created issue on the team's board.
 * Validated by `validateJiraTarget` on both sides of the wire.
 */
export interface JiraTarget {
  mode: 'project' | 'parent' | 'sessionParent';
  projectKey?: string;
  parentKey?: string;
  /** `sessionParent` only: the standard type of the parent issue created per session. */
  parentIssueTypeId?: string;
  /** The type of each action's issue: a sub-task type in `parent` and `sessionParent` modes. */
  issueTypeId: string;
  /** On every issue created, parent issues included. */
  labels: string[];
  /** Where each created issue is placed on the team's board; absent: wherever Jira puts it. */
  board?: JiraBoard;
}

/**
 * The team's board (`normalizeJiraBoard`). Scrum: each issue goes into the
 * board's active sprint, else its next one (a sub-task follows its parent,
 * so in the sub-task modes the session parents RetroGemini creates go in).
 * Kanban: each action's issue is moved to `column`, through a transition to
 * one of the statuses Jira maps to it.
 */
export interface JiraBoard {
  id: string;
  type: 'scrum' | 'kanban';
  /** The board's name when it was chosen. */
  name?: string;
  /** Kanban only. */
  column?: { name: string; statusIds: string[] };
}

/** `/api/team/:teamId/jira/board`: what the target form offers for a board id. */
export type JiraBoardLookup =
  | {
      id: string;
      name: string;
      type: 'scrum';
      /** The sprint an issue would go into now: the active one, else the next one; `null` when there is none. */
      sprint: { name: string; state: 'active' | 'future' } | null;
    }
  | { id: string; name: string; type: 'kanban'; columns: { name: string; statusIds: string[] }[] };

/**
 * The Jira user a team member's issues are assigned to (`team.jiraUsers`,
 * `jiraUserLinkOf`): by login on Data Center, by account id on Cloud, with
 * the display name Jira gave. Written only by `/api/team/:teamId/jira/users`.
 */
export type JiraUserLink = { name: string; displayName: string } | { accountId: string; displayName: string };

/**
 * Why a step after a creation (an assignment, a placement) was not done: Jira
 * refused it (with its words), it got no usable answer (it may or may not
 * have happened), or it was not tried (the request ran out of time, or the
 * server was restarting). The issue was created either way.
 */
export type JiraFollowUpFailure = 'refused' | 'failed' | 'not_attempted';

/**
 * What became of assigning a created issue to its action's assignee in Jira.
 * Since 51.0 an assignee with no Jira user stored is looked for by their
 * roster address: `no_jira_user` when no Jira account has it,
 * `ambiguous_jira_user` when several do.
 */
export type JiraAssignment =
  | { status: 'assigned'; displayName: string }
  | { status: 'not_assigned'; reason: JiraFollowUpFailure | 'no_jira_user' | 'ambiguous_jira_user'; jiraMessages?: string[] };

/**
 * Whom an action's issue would be assigned to in Jira, checked before it is
 * created (`/jira/assignees`, *Assignees*, 51.0): the Jira user stored for
 * the member (`match: 'link'`) or the account with their roster address
 * (`match: 'email'`), and whether Jira lets it be assigned issues where the
 * issue goes. `unchecked`: Jira did not answer, or this client could not read
 * the answer.
 */
export type JiraAssigneeCheck =
  | { status: 'assignable' | 'not_assignable'; displayName: string; match: 'link' | 'email'; email?: string }
  | { status: 'not_found'; email: string }
  | { status: 'ambiguous'; email: string; count: number }
  | { status: 'no_account' }
  | { status: 'unchecked' };

/** What became of placing a created issue (or a session parent) on the team's board. */
export type JiraPlacement =
  | { status: 'placed'; sprint?: { name: string; state: 'active' | 'future' }; column?: string }
  | {
      status: 'not_placed';
      // `no_sprint`: the Scrum board has no active or future sprint.
      // `no_transition`: the issue's workflow has no transition to the column.
      reason: JiraFollowUpFailure | 'no_sprint' | 'no_transition';
      jiraMessages?: string[];
    };

/**
 * A session's parent issue in `sessionParent` mode: its key and the sub-task
 * type recorded for it (the type its sub-tasks are created with when the
 * parent is in another project than the target's), or the mark of a parent
 * creation whose answer was lost — the parent may exist, so it is never
 * created again without the facilitator confirming that scope
 * (`forceParentScopes`). A key, never a URL, like `JiraLink`.
 */
export type JiraParentLink =
  | { key: string; createdAt: string; subtaskTypeId?: string }
  | { uncertainSince: string };

/** `retro:<id>`, `healthcheck:<id>`, or `backlog` for actions with no session (`isJiraParentScope`). */
export type JiraParentScope = string;

/** Why a stored Jira token cannot be used: the Jira address changed, or it no longer decrypts. */
export type JiraTokenReason = 'address_changed' | 'unreadable' | null;

/** `/api/team/:teamId/jira/status`. Never calls Jira, and never carries the token. */
export interface JiraStatus {
  enabled: boolean;
  /** Returned whenever an address is configured, even when `enabled` is false. */
  baseUrl: string | null;
  target: JiraTarget | null;
  token: {
    configured: boolean;
    usable: boolean;
    reason: JiraTokenReason;
    connectedAs: string | null;
    deploymentType: 'Cloud' | 'Server' | null;
    setAt: string | null;
    refusedAt: string | null;
  };
}

/** What became of one action in a `/jira/issues` request. */
export type JiraIssueStatus =
  | 'created'
  | 'already_linked'
  | 'uncertain'
  | 'in_progress'
  | 'closed'
  | 'not_found'
  | 'refused'
  | 'created_not_saved'
  // `sessionParent` mode: nothing was sent for the action, because its parent
  // issue may already be in Jira (a lost answer), is being created by another
  // request right now, or was refused by Jira (with Jira's words). Never read
  // as "may already be in Jira" for the action itself.
  | 'parent_uncertain'
  | 'parent_in_progress'
  | 'parent_refused';

export interface JiraIssueResult {
  actionId: string;
  status: JiraIssueStatus;
  key?: string;
  /**
   * On `created` and `created_not_saved` in both sub-task modes: the parent
   * issue the action's issue was created under.
   */
  parentKey?: string;
  /** Jira's own messages for a refused creation, shown as Jira wrote them. */
  jiraMessages?: string[];
  /**
   * The fields a refusal named (the keys of Jira's `errors`): `labels` says
   * the target's labels are not accepted, which the screens explain.
   */
  jiraFields?: string[];
  /**
   * Set on a `refused` the server made itself, without calling Jira:
   * `no_text`, the action has no text to make a summary of. A refusal Jira
   * gave without words (a gateway's page, an empty `errors` object) has no
   * messages and no reason, and is Jira's.
   */
  reason?: 'no_text';
  /**
   * On `created`, when the action's assignee has a Jira user (`jiraUsers`):
   * whether the issue was assigned to them. Absent from a pod of an older release.
   */
  assignment?: JiraAssignment;
  /**
   * On `created`, when the target has a board and the issue is placed there
   * (any issue on a Kanban board; one that is not a sub-task on a Scrum board).
   */
  placement?: JiraPlacement;
}

/** Why a `/jira/issues` request stopped before its last action. */
export type JiraStopCode =
  | 'token_refused'
  | 'jira_forbidden'
  | 'jira_not_found'
  | 'jira_rate_limited'
  | 'jira_unavailable'
  | 'jira_unreachable'
  | 'link_not_saved'
  | 'server_restarting'
  | 'client_gone'
  | 'jira_parent_invalid'
  // Jira refused a field the target sets (labels, issue type, project,
  // parent): every action would be refused the same way, so one was sent.
  | 'jira_target_refused'
  // Jira refused to create a parent issue (`sessionParent` mode): the same
  // type, project and labels go on every parent, so the batch stops there.
  | 'jira_parent_refused';

/** What became of one scope's parent issue in a `/jira/issues` request (`sessionParent` mode). */
export type JiraParentStatus =
  // The scope's parent was created: by this request, or by a rival request
  // whose key won (this request's issue is then logged as a duplicate).
  | 'created'
  // The parent named for this send became the scope's parent, in the write
  // that stored a sub-task created under it.
  | 'adopted'
  // The scope's parent may exist: this request set the mark, or found it.
  | 'uncertain'
  // Another request is creating it right now.
  | 'in_progress'
  // Jira refused to create it, with Jira's words.
  | 'refused'
  // It was created and its key could not be stored: `key` is given so the
  // facilitator can name it as the parent next time.
  | 'not_saved';

export interface JiraParentResult {
  /** `isJiraParentScope`: `retro:<id>`, `healthcheck:<id>` or `backlog`. */
  scope: JiraParentScope;
  status: JiraParentStatus;
  key?: string;
  uncertainSince?: string;
  jiraMessages?: string[];
  jiraFields?: string[];
  /** On `created` by this request, with a Scrum board: the parent's place in the sprint. */
  placement?: JiraPlacement;
}

export interface JiraIssuesResponse {
  /** One entry per action attempted, in order. */
  results: JiraIssueResult[];
  /** The actions not attempted (time budget, a stop, shutdown, client gone). */
  remaining: string[];
  stopped?: JiraStopCode;
  retryAfterSeconds?: number;
  /**
   * One entry per scope whose parent issue this request created, adopted,
   * found uncertain or in progress, or could not create or save, in the order
   * met. Absent when there is none (and from a pod of an older release).
   */
  parents?: JiraParentResult[];
}

export interface JiraIssueType {
  id: string;
  name: string;
  subtask: boolean;
  /** Jira Cloud only: −1 for a sub-task, 0 for a standard issue, 1 and above for an epic and higher. */
  hierarchyLevel?: number;
}

// The countdown both session types carry (utils/sessionTimer.ts reads and writes
// it, components/session/SessionTimer.tsx shows it). Nothing is written per
// tick: every client derives the remaining time from `timerStartedAt`, so the
// names and meanings below are a wire contract with the clients of the
// previous release during a rolling update.
export interface SessionTimerSettings {
  timerSeconds: number; // Remaining time while stopped (0 once it ran out)
  timerRunning: boolean;
  timerInitial: number; // Length of the current run (the remaining time when it was started)
  timerStartedAt?: number; // Unix timestamp when timer was started (for sync)
  timerAcknowledged?: boolean;
  // The duration the facilitator set for each phase in this session (phase id
  // -> seconds), which entering that phase again starts from instead of its
  // default. Absent until the facilitator sets one, and on every session from
  // before it; facilitator-only (sessionGuard.js). Data until checked:
  // `phaseTimerSeconds` reads it.
  timerPhaseSeconds?: Record<string, number>;
}

export interface RetroSettings extends SessionTimerSettings {
  isAnonymous: boolean;
  maxVotes: number;
  oneVotePerTicket: boolean;
  revealBrainstorm: boolean;
  revealHappiness: boolean;
  revealRoti: boolean;
  // Impact votes on closed actions stay hidden until the facilitator reveals
  // them, exactly like ROTI. Actions carry a named assignee, so an open vote
  // would be uniformly flattering and therefore worthless.
  revealActionImpact?: boolean;
  participantsPanelCollapsed?: boolean; // Whether participants panel is collapsed
  colorBy?: 'author' | 'topic'; // Color post-its by author or by topic/column
  showParticipantVotes?: boolean; // Show individual vote types in proposal vote tooltip
  // No limit on the votes one person may cast (utils/voteBudget.ts), read
  // wherever the budget is, the Vote phase included. An open board kept for
  // weeks has its votes cast once and never handed back.
  unlimitedVotes?: boolean;
  // Read on the open board only: no vote can be cast or taken back there, and
  // the totals stay shown unless hidden too.
  votingDisabled?: boolean;
  // Read on the open board only: nobody sees the totals, only their own votes,
  // and the board is not sorted by them (the Vote phase keeps its totals to
  // itself whatever this says).
  voteCountHidden?: boolean;
  // Whether each action added goes to the AI on its own (49.0): absent or true
  // is on, false is off. Facilitator-only (sessionGuard.js).
  aiActionReview?: boolean;
  // "I'm finished" waits until every vote is placed, while votes are limited
  // (utils/voteOptions.ts). Absent is off. Facilitator-only (sessionGuard.js).
  mustCastAllVotes?: boolean;
  // Which topics the Discuss step takes up (utils/discussScope.ts): every one
  // (absent, as before), the ones with votes, or the `discussTopCount` most
  // voted. The others stay listed, said to be set aside. Facilitator-only
  // (sessionGuard.js); data until `readDiscussScope` checks it.
  discussScope?: 'all' | 'voted' | 'top';
  discussTopCount?: number;
  // The Welcome step's opening question (utils/moodQuestions.js): absent, or a
  // value this release does not know, is the sprint question, which writes
  // `happiness`. Facilitator-only (sessionGuard.js).
  moodQuestion?: string;
  // Kudos turned off for this session (absent is on). Facilitator-only (sessionGuard.js).
  kudosDisabled?: boolean;
}

// A teammate the facilitator invited by email while the session was open.
// Kept on the session so the participants panel can show who is still
// expected to join (and who was already invited) before everyone arrives.
export interface SessionInvitee {
  id: string; // Team member id (invites upsert the member into the team)
  name: string;
  email?: string;
  invitedAt?: string; // ISO date
}

/**
 * Optimistic-concurrency metadata the server stamps on every persisted
 * session. `update-session` compares `_rev` and rejects a write that was built
 * on a stale revision, so this field carries the session-sync CAS protocol —
 * it is not incidental bookkeeping. Keeping it on the type means a refactor
 * that drops the stamp from a spread fails `type-check` instead of silently
 * degrading the CAS into last-write-wins.
 *
 * Optional because a session exists client-side before the server has ever
 * stamped it; an absent `_rev` means revision 0.
 */
export interface RevisionStamped {
  /** Server-assigned revision. Absent means "never persisted" (0). */
  _rev?: number;
  /** ISO date of the last accepted server write. */
  _updatedAt?: string;
}

/**
 * Who the facilitator drew to answer the icebreaker (utils/speakerDraw.ts).
 * Ids of the session's participants; the screens show names, or none in an
 * anonymous retro (docs/agents/content-library.md).
 */
export interface SpeakerDraw {
  /** Who answers now; null once the facilitator starts over. */
  currentId: string | null;
  /** Everyone drawn in this round, in order, the current one included. */
  drawnIds: string[];
  /** Counts from 1; a new round, or starting over, moves it on. */
  round: number;
}

export interface RetroSession extends RevisionStamped, SessionAgreementFields, SessionToolFields {
  id: string;
  teamId: string;
  name: string;
  date: string;
  status: 'IN_PROGRESS' | 'CLOSED';
  // One of the guided phases, or `OPEN_BOARD` for an open board: every card
  // activity on one screen, no phases, never closed (utils/openBoard.ts).
  phase: string;
  // The guided phase a retro was at when the facilitator turned it into an
  // open board, and where turning it back resumes. Absent on a board created
  // open, and on every guided retro. Facilitator-only, like `phase`.
  guidedPhase?: string;
  participants?: User[];
  // Participants marked by the facilitator as having left mid-session
  // (emergency, other commitment...). They stay visible in the participants
  // panel but are excluded from every "waiting for votes" counter.
  leftUsers?: string[];
  // Teammates invited by email from this session, shown as "waiting to join"
  // in the participants panel until they actually connect.
  invitedUsers?: SessionInvitee[];
  // The member who facilitates this session alone (51.0), in place of the
  // team's facilitator; absent or null for the team's facilitator. Read
  // through utils/sessionFacilitator.js, which checks it: written by any
  // client, it is data. Facilitator-only, like `phase`, except that the
  // team's facilitator may always take it back.
  facilitatorId?: string | null;
  discussionFocusId?: string | null;
  discussionNextTopicVotes?: Record<string, string[]>; // topic ID -> array of user IDs who voted next
  icebreakerQuestion: string;
  // Who answers the icebreaker next, drawn by the facilitator
  // (utils/speakerDraw.ts, docs/agents/content-library.md). Optional and
  // additive: a retro from before it has none. Facilitator-only
  // (server/services/sessionGuard.js).
  speakerDraw?: SpeakerDraw;
  columns: Column[];
  // Language the facilitator chose for the template when starting the retro —
  // independent of anyone's interface language. Column titles and the default
  // icebreaker were created in it, and "Random" keeps drawing questions from it.
  // Absent on retros created before it existed, which were all English.
  templateLanguage?: Language;
  // Which numbers of `name` go up by one in the next retro's proposed name,
  // one entry per run of digits, in order (utils/sessionName.ts): chosen in
  // "Start New Retrospective". Absent when the name had fewer than two
  // numbers, or the retro predates 46.0. Facilitator-only.
  nameIncrements?: boolean[];
  settings: RetroSettings;
  tickets: Ticket[];
  groups: Group[];
  actions: ActionItem[];
  openActionsSnapshot?: ActionItem[];
  historyActionsSnapshot?: ActionItem[];
  // The closed actions this session put to the team for rating. Persisted with
  // the retro, which is what makes it the record of what has already been asked
  // — no stamp on the action, and nothing to lose if the facilitator moves fast.
  closedActionsSnapshot?: ActionItem[];
  // actionId -> userId -> vote. Live mirror of the team record so every screen
  // updates during the round; the action record stays authoritative.
  actionImpactVotes?: Record<string, Record<string, ActionImpactVote>>;
  reviewSummary?: string;
  happiness: Record<string, number>;
  // userId -> question id -> 1 to 5: the answers to the opening questions other
  // than the sprint one, which still writes `happiness` (utils/moodQuestions.js).
  moodAnswers?: Record<string, Record<string, number>>;
  roti: Record<string, number>;
  finishedUsers: string[]; // List of user IDs who clicked "I'm finished"
  autoFinishedUsers?: string[]; // Tracks which users were auto-finished due to using all votes
  // How many times the facilitator reset everyone's votes (utils/voteOptions.ts):
  // absent is none. A new round tells every screen that the votes were taken
  // back on purpose (boardOptions/voteResetLedger.ts). Facilitator-only
  // (sessionGuard.js); data until `voteRoundOf` checks it.
  voteRound?: number;
}

export interface FeedbackComment {
  id: string;
  feedbackId: string;
  teamId: string;
  teamName: string;
  authorId: string;
  authorName: string;
  content: string;
  createdAt: string; // ISO date
  isAdmin?: boolean; // true if comment is from super admin
}

export interface TeamFeedback {
  id: string;
  teamId: string;
  teamName: string; // For display in super admin
  type: 'bug' | 'feature';
  title: string;
  description: string;
  images?: string[]; // Base64 encoded images
  submittedBy: string; // Facilitator user ID
  submittedByName: string; // Name for display
  submittedAt: string; // ISO date
  isRead: boolean; // For unread indicator
  status: 'pending' | 'in_progress' | 'resolved' | 'rejected';
  comments?: FeedbackComment[]; // Comments from teams and admins
  submissionId?: string; // One per draft, so a retry whose first answer was lost is not stored twice
}

export interface Team {
  id: string;
  name: string;
  passwordHash: string;
  facilitatorEmail?: string; // Email for password recovery (separate from participant emails)
  members: User[];
  archivedMembers?: User[];
  customTemplates: { name: string; cols: Column[] }[];
  retrospectives: RetroSession[];
  globalActions: ActionItem[];
  // Health checks
  healthChecks?: HealthCheckSession[];
  customHealthCheckTemplates?: HealthCheckTemplate[];
  // Working agreements, written by their own routes only (docs/agents/agreements.md).
  agreements?: TeamAgreement[];
  lastConnectionDate?: string;
  // No `teamFeedbacks`: the record stores them, but the server leaves them out
  // of every team answer and the Feedback Hub reads `/api/feedbacks/all`. The
  // field is absent here so no screen can start reading data that never comes.
  // Impact rating on closed actions. Absent means enabled: the feature ships on
  // for everyone, and a team that does not want it turns it off here once.
  actionImpactRatingEnabled?: boolean;
  // ISO date the facilitator dismissed the one-time explanation banner. Stored
  // on the team rather than in localStorage because the setting it points at is
  // team-scoped and facilitator-only: once per team, not once per browser.
  actionImpactNoticeDismissedAt?: string;
  // The teams a super-admin merge built this one from. Only the super-admin
  // team list carries it; the server strips it from every team-side answer.
  mergedFrom?: TeamMergeSource[];
  // How many retrospectives the team holds: closed, in progress and open
  // boards alike. Only the super-admin team list carries it, counted by the
  // server's summary projection — that list never carries `retrospectives`,
  // whatever this type says. Absent from every team-side answer, and from a pod
  // of an earlier release during a rolling update.
  retrospectiveCount?: number;
  // Where this team's Jira issues are created. A team setting written only by
  // /api/team/:teamId/jira/target; /update ignores it. (The claims the server
  // keeps on actions being created are server-only and not typed here.)
  jiraTarget?: JiraTarget;
  // The parent issue of each retrospective, health check and of the team
  // dashboard's actions in `sessionParent` mode, keyed by `JiraParentScope`.
  // Written only by /api/team/:teamId/jira/issues; /update ignores it. (The
  // claims on parents being created are server-only and not typed here.)
  jiraParents?: Record<JiraParentScope, JiraParentLink>;
  // The Jira user each member's issues are assigned to once created, keyed by
  // member id. Written only by /api/team/:teamId/jira/users; /update ignores
  // it. Read through `jiraUserOf` (utils/jira.js): an entry is data until checked.
  jiraUsers?: Record<string, JiraUserLink>;
  // Each member's avatar, keyed by member id. Written only by
  // /api/team/:teamId/member/avatar; /update ignores it. Read through
  // `memberAvatar` / `memberAvatarId` (utils/avatars.js): any team credential
  // can post anything, so an entry is data until checked.
  memberAvatars?: Record<string, MemberAvatarChoice>;
}

export interface TeamMergeSource {
  teamId: string;
  name: string;
  mergedAt?: string;
  /** The merge signed this entry; an unsigned one is shown, never trusted. */
  verified?: boolean;
}

export interface TeamSummary {
  id: string;
  name: string;
  memberCount: number;
  lastConnectionDate?: string;
}

export interface Template {
    name: string;
    cols: Column[];
}

// ==================== HEALTH CHECK TYPES ====================

export interface HealthCheckDimension {
  id: string;
  name: string;
  goodDescription: string;
  badDescription: string;
}

export interface HealthCheckTemplate {
  id: string;
  name: string;
  dimensions: HealthCheckDimension[];
  isDefault?: boolean;
}

// One participant's entry for one dimension: `ratings[userId][dimensionId]`.
// A comment can come without a rating, and a rating (1-5) without a comment.
export interface HealthCheckRating {
  rating?: number;
  comment?: string;
}

// The timer fields are optional: health checks stored before they had a timer
// carry none, and read as stopped at the current phase's default.
export interface HealthCheckSettings extends Partial<SessionTimerSettings> {
  isAnonymous: boolean;
  revealRoti: boolean;
  // Legacy: the panel used to be collapsed for everyone through the session.
  // It is now local to each browser, as in a retro; older clients may still
  // write this during a rolling update, and nothing reads it any more.
  participantsPanelCollapsed?: boolean;
  showParticipantVotes?: boolean; // Show individual vote types in proposal vote tooltip
  // As in a retro (RetroSettings): absent or true is on. Facilitator-only.
  aiActionReview?: boolean;
  // As in a retro: kudos turned off for this session. Facilitator-only.
  kudosDisabled?: boolean;
}

export interface HealthCheckSession extends RevisionStamped, SessionAgreementFields, SessionToolFields {
  id: string;
  teamId: string;
  name: string;
  date: string;
  status: 'IN_PROGRESS' | 'CLOSED';
  phase: 'SURVEY' | 'DISCUSS' | 'REVIEW' | 'CLOSE';
  templateId: string;
  templateName: string;
  dimensions: HealthCheckDimension[];
  participants?: User[];
  // Shared with RetroSession: participants marked by the facilitator as having
  // left mid-session, and teammates invited by email who have not joined yet.
  // The participants panel and the invite modal are the same components for
  // both session types, so both record the same state.
  leftUsers?: string[];
  invitedUsers?: SessionInvitee[];
  // Shared with RetroSession: the member who facilitates this session alone.
  facilitatorId?: string | null;
  settings: HealthCheckSettings;
  // Ratings: userId -> dimensionId -> { rating, comment }
  ratings: Record<string, Record<string, HealthCheckRating>>;
  // Actions created during this session
  actions: ActionItem[];
  // Discussion focus
  discussionFocusId?: string | null;
  // ROTI for close phase
  roti: Record<string, number>;
  // Track who has finished each phase
  finishedUsers: string[];
}

// ==================== ANNOUNCEMENT TYPES ====================

export type AnnouncementType = 'feature' | 'improvement' | 'fix' | 'security' | 'removed';

export interface AnnouncementItem {
  type: AnnouncementType;
  description: string;
}

export interface VersionAnnouncement {
  version: string;
  date: string;
  // The release notes as written in CHANGELOG.md, in English.
  items: AnnouncementItem[];
  // The same release in other interface languages (CHANGELOG.fr.md for
  // French). Absent for a release with no translation, and from a server that
  // predates translated release notes — `items` is what to show then.
  localized?: Partial<Record<Language, { items: AnnouncementItem[] }>>;
}

export interface AppVersion {
  current: string;
  announcements: VersionAnnouncement[];
}

// ==================== GLOBAL SETTINGS ====================

export interface AiSettings {
  enabled: boolean;
  apiUrl: string; // OpenAI-compatible API base URL (e.g. https://codeia.dev.etat-ge.ch/v1)
  apiKey?: string; // Optional API key for authentication
  model?: string; // Optional model name override
  allowSelfSignedCerts?: boolean; // Allow self-signed TLS certificates (for internal servers)
}

export interface GlobalSettings {
  infoMessage?: string; // Global info message displayed on team selection and dashboard
  adminEmail?: string; // Email address for admin notifications (feedback alerts)
  notifyNewTeam?: boolean; // Send email notification to admin when a new team is created
  ai?: AiSettings; // AI/LLM configuration for automatic suggestions
}

// ==================== ACTIVE SESSIONS (LIVE MONITORING) ====================

export interface ActiveSessionMember {
  id: string;
  name: string;
}

export interface ActiveSession {
  sessionId: string;
  type: 'retrospective' | 'healthcheck';
  teamId: string;
  teamName: string;
  sessionName: string;
  phase: string;
  status: 'IN_PROGRESS' | 'CLOSED';
  participants: ActiveSessionMember[];
  connectedCount: number;
  startedAt?: string;
}

// ==================== SERVER LOGS ====================

export type LogLevel = 'error' | 'warn' | 'info';
export type LogSource = 'postgres' | 'server' | 'socket' | 'email';

export interface ServerLogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  source: LogSource;
  message: string;
  details?: string;
  /**
   * The request or socket this record belongs to (audit H44). Optional because
   * a line logged at startup, or by a background task, belongs to no request.
   */
  correlationId?: string;
}

// ==================== BACKUP TYPES ====================

export type BackupType = 'auto' | 'manual' | 'startup' | 'imported';

/** Upload limits `/api/super-admin/backups/list` reports (absent from pods before 41.0). */
export interface BackupLimits {
  /** RESTORE_MAX_BODY_MB, in bytes: the largest file the server accepts. */
  maxArchiveBytes: number;
  /** RESTORE_MAX_DECOMPRESSED_MB, in bytes: the largest an archive may unpack to. */
  maxUnpackedBytes: number;
}

export interface BackupEntry {
  id: string;
  filename: string;
  type: BackupType;
  label?: string;
  createdAt: string;
  sizeBytes: number;
  teamCount: number;
  protected: boolean;
}

// --- Team agreements (docs/agents/agreements.md; rules in utils/agreements.js).

/** The session an agreement came from, as it was named then. */
export interface TeamAgreementSource {
  kind: 'retrospective' | 'healthcheck';
  /** Absent once the team no longer holds the session (a merge). */
  id?: string;
  name: string;
  /** The proposal it was accepted from, when it was one. */
  proposalId?: string;
}

/** One working agreement of a team. The team record's list is the truth. */
export interface TeamAgreement {
  id: string;
  text: string;
  createdAt: number;
  updatedAt?: number;
  /** Set when the team retired it; it is listed apart and no longer shown in sessions. */
  archivedAt?: number;
  source?: TeamAgreementSource;
  /** The id of the add that made it, which a re-send of that add carries too (the route makes an add once per id). */
  requestId?: string;
}

export type AgreementVote = 'up' | 'neutral' | 'down';

/** An agreement someone proposed in a session, with everyone's straw vote. */
export interface AgreementProposal {
  id: string;
  text: string;
  authorId: string;
  createdAt: number;
  votes?: Record<string, AgreementVote>;
}

export type AgreementDecision = { status: 'accepted'; agreementId: string } | { status: 'rejected' };

/** What a retrospective and a health check both hold about agreements. All optional: older clients and pods know none of them. */
export interface SessionAgreementFields {
  /** Anyone adds their own proposal and their own vote. */
  agreementProposals?: AgreementProposal[];
  /** Facilitator-only (sessionGuard.js): the decision on each proposal, by proposal id. */
  agreementDecisions?: Record<string, AgreementDecision>;
  /** Facilitator-only: the session's copy of the team's agreements, kept by the server. */
  teamAgreements?: TeamAgreement[];
}

// --- Kudos and quick polls (docs/agents/session-tools.md; rules in utils/kudos.js, utils/polls.js).

export type KudosKind = 'thanks' | 'greatJob' | 'proud' | 'congrats' | 'impressive' | 'happy';

/** One participant's thanks to another, given in a session. */
export interface SessionKudos {
  id: string;
  kind: KudosKind;
  fromId: string;
  toId: string;
  /** Optional, one short line (KUDOS_MESSAGE_MAX_LENGTH). */
  message?: string;
  createdAt: number;
  /**
   * The card it was written with (*Written with the card*), which draws it;
   * `kudosCardId` (utils/kudos.js) reads it. Absent on a kudos sent from the
   * side panel or a card's tools. An older client ignores it and reads the
   * same kudos in the card's words, whose first line says it.
   */
  ticketId?: string;
}

export type PollPreset = 'yesNo' | 'agreeDisagree' | 'agreement' | 'likelihood' | 'satisfaction' | 'tshirt' | 'zeroToFive' | 'custom';

/** One answer a poll offers. A preset's label is content, written in the session's language. */
export interface PollOption {
  id: string;
  label: string;
}

/** A quick poll anyone asks in a session; its author or the facilitator hides or shows its results, closes or deletes it. */
export interface SessionPoll {
  id: string;
  authorId: string;
  question: string;
  preset: PollPreset;
  options: PollOption[];
  createdAt: number;
  /**
   * The results are shown to everyone: written `true` as the poll is asked,
   * `false` once its author or the facilitator hides them. Absent reads as
   * hidden, as a poll asked by a client older than 56.0 says nothing.
   */
  revealed?: boolean;
  /** No more answers; final. */
  closed?: boolean;
  /** Person id → option id. Each person writes their own; never shown by person. */
  answers?: Record<string, string>;
  /**
   * The card it was asked from (*Tools from a card*), on which it is drawn and
   * answered too. A poll writes at most one of `ticketId` and `groupId`;
   * `pollPlace` (utils/polls.js) reads a malformed one, or both, as no place,
   * and the poll then shows in the side panel only. An older client ignores it.
   */
  ticketId?: string;
  /** The Discuss topic's group it was asked from, on whose topic it is drawn and answered. */
  groupId?: string;
}

/** Where a poll was asked from, and is drawn: a card, or a Discuss topic's group. */
export type PollPlace = { ticketId: string } | { groupId: string };

/** What a retrospective and a health check both hold about kudos and polls. All optional: older clients and pods know none of them. */
export interface SessionToolFields {
  /** Anyone adds their own kudos. */
  kudos?: SessionKudos[];
  /** Anyone adds a poll and their own answer; the author or the facilitator controls it. */
  polls?: SessionPoll[];
}
