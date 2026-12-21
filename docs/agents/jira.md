# Jira

> Part of the agent guide, moved out of `AGENTS.md` so that it is read when its area is touched, not loaded into every session. A section named in italics elsewhere (*Avatars*, *The look*, *Jira*…) is a file of this folder: the index in `AGENTS.md` says which.


Teams create their actions as Jira issues from the Review step (retrospective
and health check render the same Jira components), from the Close step for a
follow-up action accepted at the ROTI (54.0), and from the Dashboard's
Actions tab. In the Review step one click sends the session's new actions
(`ReviewPhase` passes `newActionsForJira`), and the previous open actions a
retrospective shows are sent one at a time, each from its own row; the
Dashboard's batch sends every open action the tab lists, and each row has its
own control too. The super administrator connects **one** Jira for the
deployment in the console (`components/admin/JiraSettingsCard.tsx`); each team
stores **one** token and a target in *Settings → Jira*
(`components/jira/JiraTeamSettings.tsx`). A target is one of three modes:
`project` (issues in a project), `parent` (sub-tasks of one issue) and
`sessionParent` (sub-tasks of one parent issue per retrospective or health
check, created in a project the first time one of its actions is sent; the
dashboard's actions share one parent for the whole team). A target may also
name the team's board (50.0): each issue created goes into the sprint of a
Scrum board or to a column of a Kanban board; and each member may have a Jira
user, to whom their actions' issues are assigned. Since 51.0 a member without
one is matched by their email address, and each assignee is checked in Jira
before anything is created (*Assignees*, below). The
browser never talks to Jira — the CSP's `connect-src 'self'` forbids it, and
Data Center sends no CORS headers — so every call goes through
`server/routes/jiraRoutes.js` → `server/services/jiraClient.js` →
`server/services/outboundHttp.js`, to the configured address only. The batch is
`server/services/jiraIssues.js`; the browser side is `services/jiraService.ts`
and `components/jira/`. The rules both sides apply — keys, addresses, targets,
what an issue holds — are pure modules in `utils/jira.js` and
`utils/jiraIssueContent.js`. Data Center is served by a personal access token
(Bearer), Cloud by an email and a classic API token (Basic): the scheme follows
the credential, never a stored "deployment" flag. `__tests__/helpers/jiraMock.ts`
is a Jira for tests — mounted under `/jira`, paginated, validating like Jira —
that the unit suites and `e2e/jira.spec.ts` both start.

Rules:

- **A link is a key, never a URL.** `ActionItem.jira` is `{ key, createdAt }`
  or `{ uncertainSince }`. The href is built when rendering, from the
  configured address and a key that passes `JIRA_ISSUE_KEY_PATTERN`
  (`jiraBrowseUrl`); with no known address the screen shows the plain text
  "Jira: KEY", never an `<a>` without href. `actions` is not a protected session
  field, so a stored URL would be a link any participant could plant on the
  facilitator's screen.
- **The token lives in a row of its own, sealed, and bound.**
  `team-secret:{teamId}` holds AES-256-GCM (16-byte tag, checked) under
  `deriveKey('jira-token/v1')` from `SESSION_TOKEN_SECRET`, with the additional
  authenticated data `team-secret:<teamId>|<canonical base URL>`: a row moved
  onto another team, or read after the console changed the address, does not
  open, so a token never travels anywhere but where it was checked
  (`secretBox.js`, `jiraCredentials.js`). Never on the team record, which
  reaches every browser, every merge and every archive. Storing is refused
  without a stable secret (`503 jira_secret_unavailable`): a per-process key
  would die with the pod and differ on every replica — and under the templates'
  example secret, whose key anyone can derive (`tokenService.canSealSecrets`,
  checked before sealing; `hasStableSecret` alone would accept it). No route
  returns it. A dump opens the tokens only together with the secret, so the two
  are kept apart; after a suspected leak of either, teams revoke their token in
  Jira and save a new one, since the old one entered again stays readable from
  every earlier dump.
  Deleting a team deletes its secret **first**; the token route re-checks
  `teamExists` after saving; a startup sweep removes rows whose team is gone.
- **The console asks before it saves another address**, since every team's
  token then stops opening. The card says so beside the field as soon as the
  address differs from the saved one (another spelling of the same address
  does not count), and Save opens a dialog of the page,
  `components/admin/ConsoleConfirmDialog.tsx` ("Change the Jira address?"),
  whose confirm button alone saves; Cancel takes the keyboard, and Escape and
  the backdrop cancel. It was the browser's `confirm()` until 2026-12-20: a
  prompt in the browser's language with "OK" for a button, out of the axe
  audit, and silenced for the visit by its "prevent additional dialogs" box,
  after which it answered "no" unseen and Save did nothing, saying nothing.
  Guarded by
  `__tests__/jiraSettingsCard.test.tsx` (asked once, Cancel and Escape send
  nothing, Save pressed again while it saves asks nothing) and audited by
  `e2e/admin-console-accessibility.spec.ts` → `admin-console-jira-address-confirm`.
  `e2e/jira.spec.ts` saves another address before each test, as a run that
  died before its `afterAll` leaves one behind (the mock takes a new port every
  run), so each test, run alone or after the others, confirms that dialog on
  its way through the console (`saveJiraSettings`): only the first test went
  through it once the browser's `confirm()` handler was gone, and the three
  that must stand on their own waited for "Jira settings saved" behind it.
- **The connection is a key of its own, read strictly.** `jira-settings`, not
  `global-settings`: that blob's writers used to read-modify-write it with a
  read that answers `{}` on error, so one database hiccup would have erased
  Jira. They now go through the strict, locked `updateGlobalSettings` (see
  *Key Design Principles*), and the connection keeps its own key anyway: the
  console writes it whole, and a row nobody else writes cannot lose a
  neighbour's change. A failed
  `loadJiraSettings` answers `500`, never "Jira is off" — which would make every
  team's buttons vanish. Neither key is ever in an archive
  (`__tests__/archiveContract.test.ts`).
- **A stored link always wins, on every path that writes an action.** Only
  `/jira/issues` writes `jira`. `reconcileStoredActions` and
  `mergeActionImpactState` keep the stored value; the retrospective and
  health-check persist handlers drop a link the record does not hold, on new
  actions too (`withoutUnstoredJiraLinks`); `/action` takes it from the record
  (`withRecordedJiraLink`); the client keeps one it knows (`mergeJiraLink`, used
  by `Session.tsx` — the Review-entry snapshot rebuild included — `ReviewPhase`
  and `HealthCheckSession`), and `dataService.updateGlobalAction` never takes
  one from its caller. Both restores carry the current links onto the archived
  copies (`carryJiraLinks`; a current key also replaces an archived uncertain
  mark): the token is not rolled back, so an action restored unlinked would be
  created again. A merge treats `jira` as record-owned. `jiraTarget` and
  `jiraClaims` are kept from the current record in a single-team restore
  (`KEPT_FROM_CURRENT`); `jiraClaims` is server-only (stripped from every
  response, ignored by `/update`, never carried by a merge) and `/update`
  ignores `jiraTarget` too. The session parents follow the same line:
  `jiraParents` (sent to clients) and `jiraParentClaims` (server-only, stripped
  like `jiraClaims`) are on the team record only — never on a retro entry,
  whose persist replaces the whole entry, nor on a session row — written by
  `/jira/issues` alone and ignored by `/update`. The single-team restore keeps
  the current claims and carries the parents, the whole-store restore carries
  them too (`carryJiraParents`), and a merge re-keys them (see *Merging
  teams*).
- **Claim, then call — and a lost answer is "uncertain", never a retry.** Each
  action is claimed inside `atomicTeamUpdate` — the row lock, so the claim is
  exclusive across pods — in `team.jiraClaims[actionId] = { at, requestId }`,
  and that same write links the previous action. Under the lock: a key answers
  `already_linked`, a done action `closed`, a claim younger than
  `JIRA_CLAIM_TTL_MS` (60 s) `in_progress`, and an older claim turns the action
  into `{ uncertainSince }` — its request died mid-creation, and the issue may
  exist. A `201` writes the key on every copy of the action (two retries, then
  `created_not_saved` and the stop `link_not_saved`); when another request
  linked it meanwhile, the key already there wins and the duplicate is logged.
  A definite refusal clears the claim. A `400` belongs to its action and the
  batch goes on — unless Jira named a field the target sets (`labels`,
  `issuetype`, `project`, `parent`): every action would be refused the same
  way, so the batch stops after that one (`jira_target_refused`), and a refusal
  of the labels says where to remove them (plan J-5). A 5xx, or an answer lost once the
  request was sent, marks every copy uncertain, and the screen says "May
  already be in Jira: check it, then create anyway" with a search link; only
  that confirmation sends `force`. An issue is created on a connection of its
  own (`keepAlive: false`): a pooled socket Jira closed at the wrong moment
  would otherwise fake a lost answer.
- **One parent per session, claimed like an action** (`sessionParent` mode).
  An action's scope comes from the very `issueSource` its content is written
  from (`jiraParentScope`): `retro:<id>`, `healthcheck:<id>`, or `backlog` for
  an action no session holds — so an earlier action sent from a later retro's
  Review goes under its own retro's parent. A parent is claimed only for an
  action about to be sent (every skip and refusal is decided first), in
  `team.jiraParentClaims[scope]`, under the same row lock; the action is not
  claimed in that write. The parent's `201` lands in one write that stores
  `jiraParents[scope] = { key, createdAt, subtaskTypeId }`, drops the parent
  claim and claims the action under the key — so each claim spans exactly one
  Jira call, and a key another request stored meanwhile wins (the duplicate is
  logged). Every later send of the scope reuses the key, with no parent call.
  A live foreign claim answers `parent_in_progress`; an expired one marks the
  **scope** `{ uncertainSince }`, dated by the claim, and the action
  `parent_uncertain`. A lost answer marks the scope, never the action (it was
  not sent), keeps an earlier mark, and stops the batch; a marked scope is
  skipped until the facilitator confirms **that scope**
  (`forceParentScopes`), which lifts that skip and nothing else (`force` is
  the action's). A confirmation is for the doubt the dialog showed, never the
  request's: a doubt the server finds during the send — an expired claim,
  which no screen can see, so the dialog previewed that session as "new" — is
  never lifted by it, for the rest of that request (`doubtsFound`), and the
  client stops confirming a scope once an answer reported it in doubt, so the
  next requests of the batch do not lift it either [review F2-1]. The client
  sends with each request only the confirmed scopes of that request's own
  actions, which is what bounds the list to one per action. Any Jira refusal
  of a parent stops the batch (`jira_parent_refused`): the same type, project
  and labels go on every parent — Data Center's required Epic Name is the
  typical case. A parent key that cannot be stored is answered `not_saved` with the key, stops
  `link_not_saved`, and its claim expires into a mark. The sub-task goes in the
  parent's project (`jiraProjectKeyOf`), with the target's sub-task type when
  that is the target's project, else the type recorded with the parent. The
  parent's summary and description are `parentIssueFields`, in the scope's
  content language, labels included; its title is fixed at creation.
- **A parent named at send time is adopted only once Jira took a sub-task
  under it** [R1]. A `parent`-mode one-time target with `adoptParent` sends
  every action under the parent named, and makes it the stored parent of each
  scope with no key (or only a mark, or only an expired claim; with
  `replaceParents`, one with a key too) **in the write that lands the key of a
  sub-task Jira created under it** (`adoptParent` in `jiraIssues.js`) — even
  when that action's copy no longer takes the key (deleted, or a rival key
  kept), and never in the claim write. A refused sub-task, a lost answer or a key that cannot be saved
  changes no scope; a live foreign parent claim is left alone. The adopted key
  is the one Jira's lookup answered, and a parent that cannot hold sub-tasks — a
  sub-task, or on Cloud a type above level 0 (an epic) — is refused once,
  before anything is created (`jira_parent_invalid`, `cannotHoldSubtasks`).
- **A request is short.** At most `JIRA_MAX_ACTIONS_PER_REQUEST` (10) ids; no new
  creation after 10 s (the first always starts, or a slow Jira would answer
  every request with nothing done and the client would loop); no follow-up
  call (an assignment, a placement: see below) after 12 s; 15 s idle and
  15 s wall-clock per Jira call (`outboundHttp`'s `deadlineMs`, not a socket
  idle timeout); nothing new once the caller has gone (`client_gone`) or the pod
  is draining (`server_restarting`, `isShuttingDown`). What was not attempted is
  `remaining`, which the client sends next. In project mode that keeps a batch
  inside an OpenShift Route's 30 s default, where a user would otherwise see an
  error while the server went on creating. With a parent (sub-task) target it
  does not: the parent lookup (up to 15 s) runs inside the budget and the first
  creation always starts, so a slow Jira can push one request past 30 s; the
  Route then answers 504 while the server finishes the call in flight and then
  stops (`client_gone`), and the client reads it as `outcome_unknown`. A
  session's parent counts as one creation: the budget, the caller and the
  drain are read again before the parent's write, to decide whether the
  sub-task that follows a fresh parent may start, and only the caller and the
  drain (not the budget) are read once more after that write [R6], so a
  `SIGTERM` during that write releases the action's claim and starts no call;
  a parent created past the budget is stored and its action waits in
  `remaining`. A Dashboard request of
  ten actions from ten sessions can need twenty calls: the budget cuts it. A
  draining pod is forced out `DEFAULT_SHUTDOWN_TIMEOUT_MS` (20 s) after
  `SIGTERM`: one Jira call (`JIRA_CALL_DEADLINE_MS`) and the write of its key,
  inside the 25 s the manifest's grace period leaves after `preStop`
  (`__tests__/shutdown.test.ts` holds both bounds, and that a claim outlives
  the one call and write it spans).
- **One live-session patch per session per request.** After the loop, each
  session holding an affected action — and the request's `sessionId`, once its
  row's `teamId` matches — is patched once through `createLiveSessionPatch`
  (the rename's compare-and-swap, generalised in `liveSessionRename.js`),
  stamping `jira` on `actions`, `openActionsSnapshot` and
  `historyActionsSnapshot`; a patch with nothing to change writes nothing, and
  a parent, never on a session row, adds nothing to patch. That
  patch is how a participant learns a key: receivers never read the team record
  again, and the previous actions a retro shows exist only in its history
  snapshot. One per issue would move the revision N times and refuse N of the
  facilitator's summary keystrokes; the `reviewSummary` slice of the own-change
  ledger takes care of the one race left.
- **One rule decides what Jira receives, and the dialog previews it.**
  `issueSource` (which copy of an action, in which session) and `issueFields`
  build the summary — one line, at most 255 code points, never half a surrogate
  pair — and the description: session, date, context, requester, every
  interpolated value through `wikiText()` so user text cannot form Jira wiki
  markup. The content language is the session's template language (a retro
  with none reads English), else the team's latest retro's, else the clicker's,
  else English. The server creates with them and the batch dialog previews with
  them, so what the facilitator confirms is what is sent. The context is quoted
  in anonymous sessions too (maintainer decision D2). The description quotes
  the linked card in full, or for an action on a group names the group and
  lists the full text of each of its cards, one `* ` item each, in board order
  (`retro.tickets` order), never an author (maintainer decision 2026-10-22,
  "never abbreviate"; `actionGroupCards`). It derives the card from the
  record, and uses a stored `contextText` only when the card or group no
  longer exists — that value is whatever a screen stored before the display
  fields stopped being stored (*Copies of an action* in *Data Persistence*:
  no write stores one now, and the next write of an action drops one an
  earlier release stored), which may be cut at 50 characters or written in
  the reader's language. Jira's limits are the
  only cuts to what the action and its cards say: the summary at 255, and the
  description at 32,767 (`DESCRIPTION_MAX_LENGTH`, line breaks counted
  twice), where whole cards are dropped from the end and counted in a closing
  line (a first paragraph that nearly fills the limit leaves them
  unmentioned), and a quote too long to fit is replaced by a sentence saying
  so — only when that sentence fits: a session name close to the limit keeps
  the real quote, overflows, and Jira refuses that one action. The requester's
  display name is cut at 80 (`REQUESTED_BY_MAX_LENGTH`), RetroGemini's own
  limit. `wikiText` escapes each item, and
  the list is the one construct the template writes (nothing interpolated can
  start a line). The guard is linear, because it runs under the team's row
  lock (the claim step) and in the dialog on every live update. The dialog
  renders the description with its line breaks and the list's bullets
  (`descriptionAsJiraShowsIt`, `whitespace-pre-wrap`). The dialog sends the
  target it shows — the stored one as last read, or the one-time change — with
  every request of the batch, never "whatever is stored now": any team session
  may save another target meanwhile (D1), and a batch longer than one request
  would otherwise land in two places. It names the stored target's issue type,
  read once when it opens (its id until Jira answers, or when it cannot) — and
  in `sessionParent` mode the parent issue's type too, from the same read.
  In `sessionParent` mode it also lists the parent issue of each session the
  send touches (`jiraParentPreviews`, built from the same `issueSource` →
  `jiraParentScope` → `parentIssueFields` as the server): the existing key, the
  new parent's title (in its own language, marked with `lang`), or a parent in
  doubt with a search for its title and the one box that confirms the rows it
  shows in doubt — those scopes, with the actions listed under each
  (`forceParents` → `forceParentScopes`), never a row it shows as new.
  It reads this browser's copy of the team, so a row can say "new" where the
  server reuses a parent created meanwhile — never the reverse — and the
  confirm button counts the actions plus the new parents [R9]: high by one
  for each session whose parent another window created since this browser read
  the team (several on a Dashboard batch, which spans sessions), never low. A parent a one-time `sessionParent` change creates is stored for its
  session like any other [R3], and the dialog says so whenever a row is new.
- **The parent issue can always be named, and only through the dialog.** In
  both sub-task modes the dialog shows "Parent issue (optional)"
  (`JiraParentField`), never behind "Change the target": checked with Jira on
  leaving the field (`/jira/issue-types {parentKey}`, which refuses a sub-task
  or a Cloud epic), with a required "Sub-task type in …" list when the
  parent's project does not offer the target's type; Create sends nothing for
  a key not checked or without a type, and says so on the field — an error
  that goes once the check it asked for answers, or when the field is left or
  Enter pressed, since a click on Create leaves the field first and can land
  while that check runs [review F2-2]. It is sent as
  the one-time `parent`-mode target, plus `adoptParent` in `sessionParent`
  mode (and `replaceParents` when "Also use … for their later actions" is
  ticked, offered only when a session of the send already has a parent). So in
  the sub-task modes one action's control is "Create in Jira…"
  (`aria-haspopup="dialog"`) and opens the dialog with that one action — "Create
  anyway" too, with `force` — and when it closes after a key landed the
  keyboard goes to the new link. Project mode keeps the one click, and that
  click sends the target its status shows [R2], as the dialog does: a screen
  whose status went stale while someone saved another target creates where it
  said it would, never a session parent with no chance to name it.
- **The board is Jira's to describe, and read before it is stored.** A target
  may carry `board` (`normalizeJiraBoard`): `{ id, type: 'scrum' }`, or
  `{ id, type: 'kanban', column: { name, statusIds } }`, each with the board's
  name to show it. The form reads it through `/jira/board` when its id field
  is left, and on opening for a stored board (`JiraBoardField`): Jira says
  whether it is Scrum or Kanban (a team-managed board, Jira's `simple`, is
  Scrum when Jira answers its sprints and Kanban when it refuses them), the
  sprint an issue would go into now, or the columns with the statuses each
  maps — a column that maps none is never offered, since nothing can be moved
  there. The draft keeps the board with the id it was read for: another id
  forgets it at once, and `targetFromDraft` refuses an id typed and not read,
  or a Kanban board without its column (`invalid_jira_board`, the form's own
  code), so a Save straight after typing never stores another board's kind or
  column. A stored column is matched by its name when the board is read again
  and takes the statuses Jira maps to it now; one the board no longer has is
  said on the field, and another is asked for before the target can be saved.
  The dialog names the stored board under the target, and keeps it in a
  one-time target (a change for this creation, or a parent named for one
  send): on Kanban the sub-tasks still go to its column.
- **Each member's Jira user is found in Jira, then stored on the team record.**
  `team.jiraUsers[memberId]` is `{ name, displayName }` (Data Center's login)
  or `{ accountId, displayName }` (Cloud), never an email (`jiraUserLinkOf`).
  Only `/jira/users` writes it: it searches Jira with the team's token for what
  the facilitator typed — a login, an email or a name — and keeps the user
  whose login or email it is, else the only one found (`chosenJiraUser`); none
  answers `jira_user_not_found`, several `jira_user_ambiguous`, and a blank
  login removes the entry without calling Jira. `/update` ignores the field;
  the map is bounded (`JIRA_USERS_MAX`: ids on neither roster list go first,
  then the oldest), stays in client answers, is kept from the current record
  by a single-team restore and re-keyed by a merge like `memberAvatars` (see
  *Merging teams*, *Restoring one team*). Settings → Jira lists the members
  to the facilitator once the token works (`JiraMemberUsers`, each button
  named after its member); the dialog says on each issue whom Jira will
  assign it to, as Jira answered a check of it (*Assignees*, below).
- **What follows a creation never costs the issue.** Once an issue's key is
  stored, in a write of its own, the batch assigns it to its action's
  assignee in Jira (*Assignees*: the Jira user stored for them, read under the
  row lock with the content, else the account with their address, looked up
  then) and places it on the board: on Scrum, into the board's active sprint, else
  its next one, read once per request (`currentSprintOf`, which the form's
  `/jira/board` names too: Jira also lists on a board another board's sprint
  that holds issues the board shows, a project several teams share, so the
  sprints created on the board itself, by `originBoardId`, come first, and
  another board's only when it has none) — a sub-task is never moved, it follows
  its parent, so in the sub-task modes a Scrum board takes only the session
  parents this request created, at its end, in one call; on Kanban, through a
  transition to the first of the column's statuses its workflow reaches, and
  none when the issue already is in one. What Jira answers is reported on the
  result (`assignment`, `placement`, and `placement` on a created parent),
  never as a refusal of the action or a stop: `refused` with Jira's words,
  `failed`, `not_attempted`, `no_sprint`, `no_transition`, and since 51.0
  `no_jira_user` and `ambiguous_jira_user` (no account has the assignee's
  address, or several do). A follow-up call
  starts only while the caller is there, the pod is not draining, the request
  has not stopped on a Jira in trouble (`token_refused`, `jira_rate_limited`,
  `jira_unreachable`, `jira_unavailable`: `JIRA_TROUBLE_STOPS`) and the request
  is younger than `finishBudgetMs` (12 s): with one call of at most 15 s after
  it, the request still answers inside a Route's 30 s. Nothing retries a
  follow-up: the screens say what was done and what is left to do in Jira,
  beside each key (`JiraFollowUpNotes`, in the dialog's results, the parents'
  results and the action's control), and the dialog's status counts the
  issues not assigned and not placed (`followUpProblems`). The client reads
  each `assignment` and `placement` as data (`jiraService`): what it cannot
  say, a later release's words included, is dropped, never said wrong.
- **Assignees: one way to decide whom an issue goes to, said before it is
  created (51.0).** `server/services/jiraAssignees.js` decides it for the
  batch and for the check alike (`assigneeSourceOf`): the Jira user stored for
  the action's assignee (`link`); else the address on their roster row
  (members, then archived members; `parseEmailInput`), matched in Jira's user
  search by the address itself (`jiraUserByAddress`: case aside, and Data
  Center's masked `x at y dot z` read back), or, when Jira shows nobody's
  address (Cloud's privacy settings), the single user the search found for
  it; several are `ambiguous`; never matched by a name, which is not an
  identity; nobody otherwise (`no_account`). A search that shows an address
  that is another matched more than the whole address: a user whose address
  it hides beside it may be anyone, so the address finds nobody
  (`not_found`). The address is looked up at each
  send, once per address per request (`createAddressLookup`), and never
  stored: `/jira/users` alone writes `team.jiraUsers`.
  `POST /api/team/:teamId/jira/assignees` `{ memberIds, scope? }` checks up to
  50 distinct members (`JIRA_ASSIGNEE_CHECK_MAX_MEMBERS`) where the issues go
  — `scope` is `{ projectKey }` or `{ issueKey }`, else the stored target's
  (the parent issue in `parent` mode, the project otherwise) — and answers
  `{ assignees: { [memberId]: check } }`, `no-store`: `assignable` or
  `not_assignable` with Jira's `displayName` and `match` (`link`, or `email`
  with the address), `not_found` and `ambiguous` with the address,
  `no_account`, `unchecked`. The check reads the roster and the stored Jira
  users from the team's summary (`withArchivedMembers`, `withJiraUsers`), never
  the record and its history — the one click checks before each creation —
  and reads the record only on a row PostgreSQL's jsonb refuses (*Data
  persistence*). Whether one can be assigned is Jira's own answer,
  `user/assignable/search` with `project=` or `issueKey=`
  (`jiraClient.isAssignable`: Cloud by `accountId`, Data Center by the login
  among at most 1,000 users its `username` search finds). The members are
  checked one after another within 12 s (`ASSIGNEE_CHECK_BUDGET_MS`); past it,
  and on any Jira error but a refused token, a member is `unchecked`. After a
  rate limit, no answer, a failure or a redirect (any error but a refusal Jira
  explained: 400, 403, 404), nobody after is asked about and every one is
  `unchecked`: each further call would meet the same answer and keep the
  token throttled for the creation that follows. A
  refused token answers `jira_auth_failed` and is marked, as on every route.
  The dialog asks on opening (`useJiraAssigneeChecks`), and again 400 ms after
  a change of where the issues go (a parent named for one send, a target
  changed for this creation); each issue's line under "Assignee in Jira" says
  the Jira user's name, "…, found in Jira by the address …", or why nobody,
  in words — "Checking in Jira…" until the answer, "checked once the target
  is complete" while one is being typed, "not checked, Jira did not answer"
  for `unchecked` and for a check that failed (the creation goes on). The
  issues left without an assignee (`not_found`, `ambiguous`, `not_assignable`,
  `no_account`) are counted in a box above the list that describes Create
  (`aria-describedby`), and said by the dialog's one status region. Create
  waits for the check of what the dialog shows (`settle()`, which drops an
  answer for a parent changed meanwhile): a click that had to wait stops on
  what it finds, now on screen, and the next click creates; a click after the
  answer creates at once, the count having been there. While a click waits,
  what decides its request is off as while it sends (`locked`: "Change the
  target", the target changed for this creation, the parent and its choices):
  the click sends what it saw, so nothing changed meanwhile could be dropped
  unseen. They are back on screen before it sends (`flushSync`): a refusal of
  that click (a parent key it saw unchecked) moves the keyboard to the field to
  fix, which `focus()` cannot do on a field still off. The one-click control
  of project mode asks first, for its action's assignee: an issue Jira would
  leave without one opens the batch dialog with that action instead, seeded
  with the answer (`initialAssignees`), so nothing is asked twice; a check
  that cannot answer creates as before.
- **The discovery note shows once per browser and person, and only where Jira
  exists.** `JiraDiscoveryNote` remembers who dismissed it in `localStorage`
  (`retro-jira-note-seen`, a list of user ids, every access in try/catch) and
  renders nothing until the status says Jira is on: a deployment without Jira
  must never advertise it. That list is the one-time notes' shared seen list
  (`components/common/seenOnce.ts`, the avatar hint's too: the fifty most
  recent people, and where the keyboard goes when a key dismisses a note,
  the next control drawn after it, nowhere after a pointer), pinned by
  `__tests__/seenOnce.test.ts`. The Jira note has no place of its own to fall
  back on, as the avatar hint has its opener: with no drawn control after
  it, a key's dismissal leaves the keyboard to the page. Its last sentence
  follows the reader's role and the token's state. The Settings card follows
  the same rule (nothing where Jira is off, unless a token is still stored,
  which it then offers to remove).
- **The client sends again only what proves nothing ran.**
  `jiraService.createIssues` retries a `404` whose body is not JSON — an older
  pod during a rollout — with the rollout backoff (about 7 s), and nothing
  else: any 5xx or 408 (even with a JSON code), a gateway's page or a network
  error ends the batch as `outcome_unknown`. Whenever an outcome is unknown the
  service then reads the team once (`settleUnknown`, after `whenPersisted`):
  an action the record shows linked comes back `already_linked` with its key,
  and the links go into the cache with `applyJiraLinks` — never the whole
  record — so only what the record cannot explain is left for the facilitator
  to check in Jira. It waits for `dataService.whenPersisted()` first
  (an action typed a moment ago must have reached the record), follows
  `remaining` chunk by chunk, with the same target and flags, and writes what
  came back into every cached copy with `applyJiraLinks` (no persist). The
  parents of `sessionParent` mode follow the same path: each answer's
  `parents` is read (an entry whose scope or key is not one is dropped) and
  kept with its last status per scope; a request that only created a parent
  is progress, never an idle round; `applyJiraParents` caches each `created`
  or `adopted` key and each dated mark — a reported key replaces the cached
  one (a scope's parent can be replaced, unlike an action's issue), a mark
  never replaces a key or an earlier mark, and a `not_saved` key is not cached
  — and `settleUnknown` caches the record's `jiraParents` too. The status is
  read on Review entry, when the Close step's ROTI follow-up shows (54.0), on
  each reconnect and after a settings save — never from `dataService` while
  rendering (`useJiraStatus`).
- **Who may press is the screens' rule.** The controls show to facilitators,
  on open actions only (the server answers `closed` anyway); a reason note tied
  to an `aria-disabled` control says why a facilitator cannot create (no token,
  enter it again, refused by Jira, no target). At all three sites (the
  Dashboard's Actions tab, where the batch button shares the filters' row, and
  both Review steps) the button is docked to the right edge from `sm` up and
  the note hangs under it as a small bordered amber note, right-aligned with it
  and at most 24rem wide, so it never moves the button (`JiraBatchButton`,
  `JiraReasonLine`; a left-aligned stack on a phone). With nothing to send the
  note stands alone in the button's place: per-action controls render nothing
  while creation is blocked. The health-check Review closes
  and assigns actions through `toggleGlobalAction` / `updateGlobalAction`, as
  the retro's does: it used to write only the session row, so the Dashboard —
  and the batch — saw closed actions as open. In `sessionParent` mode both
  Review steps show the facilitator the session's parent ("Parent issue in
  Jira:" and its key-only link, or the doubt and a search, `JiraParentLine`);
  never a participant, whose cache never learns a parent created after their
  login. A row's dialog that reported a parent refreshes the step even when
  the action itself is unchanged — a fresh parent whose first sub-task Jira
  refused, a parent left in doubt [review F2-3]. An action held back by its
  parent (`parent_uncertain`, `parent_in_progress`, `parent_refused`) is said as "not sent", in its own
  words, and never as "may already be in Jira" (`jiraBatchResults`,
  `JiraActionControl`): it was not sent.
- **An action accepted at the ROTI goes to Jira from the Close step** (54.0).
  The Review step's batch sends the actions that exist when it is pressed, so
  a follow-up action the team accepted at the ROTI, later, stayed out of Jira
  unless the facilitator went back to Review. `RotiFollowUpActions`, which
  both session types render at Close (`ClosePhase` in a retrospective, its own
  `renderClose` in a health check), puts a `JiraActionControl` under each
  accepted action: the Review row's control, one click in `project` mode, the
  dialog in the sub-task modes, under the same rule of who may press. Each
  screen hands it a `RotiFollowUpJira` — the team and session the dialog
  previews from, and `linkOf`, which merges the link the record holds into the
  session's copy (`mergeJiraLink`), so a key created a moment ago shows before
  the live session carries it. The issue says where the action came from as a
  Review row would: its content reads "Re: ROTI follow-up"
  (`ROTI_FOLLOW_UP_LINK_ID`, `utils/jiraIssueContent.js`). The card is dark
  (`bg-slate-800`), so the control takes `surface="dark"`: its status, the
  "Check in Jira" link, the confirm question, its Cancel button and the
  follow-up notes (`JiraFollowUpNotes`) switch to light inks measured on that
  card; the buttons keep their own fills (`rotiFollowUpJira.test.tsx`). The
  control's status region is `sr-only` while it says nothing, so the Close
  step's box, which scrolls on its own, is `relative` in both session types
  (54.1, *The look*): without it, the region below the fold scrolled the page
  too, two scrollbars side by side (`phaseScrollBoxes.test.ts`).
- **An invalid field is rose on every Jira screen.** The team-side forms
  (`JiraTeamSettings`, `JiraTargetFields`, `JiraParentField`) and the batch
  dialog's line under its target fields mark an invalid field and say what is
  wrong with it as the console's card does: `aria-invalid:border-rose-600`
  (4.51:1 on the white field) and `text-rose-700` on the white card or dialog.
  They drew it in red until 45.3, beside the console's rose
  (`__tests__/jiraInvalidState.test.ts`, which reads every string of those
  files with the TypeScript parser and measures both colours). The batch
  dialog's results keep their own colours: a refused or not-saved outcome is
  not an invalid field.

Residuals, stated on purpose:

- **Facilitator-only is a UI rule** (D1). Any team credential — an
  invitation-link login included — can set, replace and remove the token and
  the team's target, create issues through the routes in any project its
  account reaches, with any requester name in the description (the browser's,
  unverified), and look up through `/jira/issue-types` whether a project or an
  issue key exists, an issue's project and a project's issue types — metadata
  of anything the account can see, never issue content. It can also create one parent issue per session or for the dashboard, send
  under a parent of its choosing anywhere the account reaches, and re-point a
  session's later actions (`adoptParent` with `replaceParents`). Since 50.0 it
  can also set the team's board and each member's Jira user — and so read a
  board's name, sprints and columns through `/jira/board`, and search Jira's
  users through `/jira/users` (a match's display name and login or account id
  are stored; no email is kept or answered), and have the issues assigned to
  any user the account can assign. Since 51.0 it can ask, through
  `/jira/assignees`, whether the address a member has on the roster names a
  Jira account (its display name, never the address Jira holds) and whether
  that account can be assigned issues in a project or under an issue.
  `SECURITY.md` says so; a technical account limited to the team's projects is
  the mitigation.
- **A Jira request already past authentication finishes when the team's
  password is changed** (decision D3b revokes every session token, the Jira
  routes included): a batch chunk in flight completes, and its next chunk is
  answered `401 session_revoked`.
- **Merge sources keep their unlinked action ids** (see *Merging teams*): until
  the sources are deleted, a source and the merged team can each create an
  issue for the same action.
- **A team deleted since the backup, brought back by either restore, loses its
  token for good**: the secret went with the deletion, the replace keeps a
  secret only for a team in the archive that existed before it, and the
  single-team restore removes any leftover row.
- **A restore to an older state can bring an action back unlinked.**
  `carryJiraLinks` needs a current record that holds the link, and only covers
  the actions the archive holds. An application archive restored into a new
  database, a team deleted since the backup, a `pg_dump` of an older state, or
  a restore that removed the action while a client still holding it (a
  participant in a retro created after the backup, a client connected during a
  whole-store restore, a stale tab) saves it again: the action reads as not in
  Jira, and its next creation makes a second issue — at once after a `pg_dump`
  restored with the same secret. The runbooks say to check Jira first, and a
  team deleted from the console has its "Pre-delete snapshot", which holds
  every link. A server-side ledger of created keys would close this; it is not
  built.
- **A base URL change means the same Jira at a new address.** Links are
  key-only and re-point; tokens are bound to the address and are entered again.
  Switching to an unrelated Jira is "several instances", out of scope.
- **Older pods during the rollout** answer the Jira routes with an HTML 404
  (retried), do not guard `jira` in their persist handlers — a stale
  whole-session write through one can drop a link written meanwhile; the issue
  still exists and a second click would create another — delete a team without
  its secret (the startup sweep removes it), and restore without links or
  secrets: do not restore while they run.
- **Data Center can lock Basic logins behind a CAPTCHA** after repeated
  failures and then answer `403` (`X-Seraph-LoginReason:
  AUTHENTICATION_DENIED`), which reads as `jira_forbidden`, not as a refused
  token. A personal access token (Bearer) and Cloud are not affected.
- **A key planted on a live session's action** (a participant's write can set
  it: `actions` is not a protected field) shows as that action's link in the
  Review step, and on the Close step for an accepted ROTI follow-up, and hides
  its button there. No write path stores it on the record, the Dashboard still
  offers the action, and a value that is not a key renders nothing.
- **Pods from before 41.0 and `sessionParent`.** They refuse the mode
  everywhere and create nothing (`/jira/target` and an override answer
  `invalid_jira_target`, the stored target reads as `jira_target_missing`,
  the status as no target); they ignore `adoptParent`, so a session sent
  under a named parent through one creates its own parent next time; their
  `/update` accepts `jiraParents` and `jiraParentClaims` (no client sends
  them); their merge carries the primary's parents with stale ids and their
  restores do not carry the current ones, so a second parent follows — do
  not merge or restore during the rollout; their `/jira/issue-types` answers
  no sub-task type for a project and no `subtasksIncluded` (the form then says
  the sub-task types cannot be read yet). A screen of that release whose
  status went stale before a `sessionParent` target was saved still offers its
  one-click, which sends no target: on a new pod it runs the stored target and
  creates the session's parent with no dialog (or reads a `parent_*` status as
  "may already be in Jira"). Nothing is created twice, and a screen of this
  release cannot do it: its one-click sends the target it shows [R2].
- **A follow-up not done stays undone.** `not_attempted` and `failed` are said
  once, in the results, and recorded nowhere: a slow Jira, or a batch near the
  12 s budget, leaves issues unassigned or outside the sprint or the column,
  for the facilitator to finish in Jira. A placement whose answer was lost
  (`failed`) may have happened.
- **A board changed in Jira after it was saved** — a column renamed or
  re-mapped, a sprint-less board — is used as it was saved until the form
  reads it again (opening Settings → Jira does) and the target is saved: until
  then Jira's refusal, or `no_transition`, says so on each issue.
- **Some issues are never placed:** a parent issue the team named, and on a
  Kanban board every parent issue (only the actions' issues move to the
  column). A member whose Jira user cannot be assigned issues is said so on
  the issue's line before it is created (51.0) and on each issue after it
  (`refused`, with Jira's words), never in Settings.
- **The assignee check is advice, not a lock** (51.0). Between it and the
  send the roster, a stored Jira user or Jira itself can change: the batch
  decides again when it assigns, and its result says what came of it. A check
  past its 12 s budget leaves the members it did not reach unchecked.
- **An address is the roster's** (51.0): an invitation by email sets it, the
  Members tab changes it, and a sign-in with single sign-on does not write it.
  A member without one is assigned only through a stored Jira user; two
  members with the same address go to the same account; on a Jira that shows
  no address, an address is matched only when its search finds one user.
- **Pods from before 51.0** assign stored Jira users only, never by address,
  and answer `/jira/assignees` with the HTML 404 of a missing route, which a
  dialog reads as every assignee unchecked, and the one click as a check that
  cannot answer: both create as before.
- **Pods from before 50.0** drop `board` from a target they save or receive,
  assign and place nothing and say nothing about it (their answers carry no
  `assignment` or `placement`, which the screens then leave unsaid); their
  `/update` accepts `jiraUsers` (no client sends it); their merge keeps the
  primary's map as it is and drops the sources', and their single-team restore
  puts the archive's map back. Save the target again once the rollout is done
  if it was saved during it.
- **Empty parent issues can stay in Jira**, always logged with their key: a
  fresh parent whose first sub-task Jira refuses (a type that cannot hold
  sub-tasks, on a Jira that gives no hierarchy level), one whose key could not
  be stored (`not_saved`, also answered), one created by two requests on pods
  whose clocks disagree by more than the claim lifetime (the scope keeps the
  first key), one the facilitator confirmed with `forceParentScopes`.
- **A stored parent deleted or moved in Jira** has every default send of its
  session refused (`jira_target_refused`, Jira names `parent`): the remedy is to
  name a parent and replace (`replaceParents`). A parent Jira refuses
  sub-tasks under never becomes a stored parent in the first place.
- **A deleted session's parent stays on the record**: its unsent actions become
  backlog actions and go under the team's parent, and a single-team restore
  that brings the session back finds its parent again. A merge source keeps
  its parents: a parent a source creates after the merge is not in the merged
  team, which creates its own for that session.

The guards: `__tests__/jiraRouteAuth.test.ts` (every team Jira route, derived
from the router: a forged or foreign credential gets `401`, Jira untouched, no
secret read, no audit row), `jiraIssues.test.ts` and `jiraRoutes.test.ts` (the
batch and the routes against the mock), `secretBox.test.ts` and
`teamSecretStore.test.ts`, `jiraTeamRecordGuards.test.ts` and
`actionJiraLinks.test.ts` (every write path, the session parents included),
`jiraParentsCarry.test.ts` (the parents' carry rule), the `sessionParent`
cases of `jiraUtils.test.ts`, `jiraIssueContent.test.ts`, `jiraIssues.test.ts`
(one parent per session, claimed like an action, adopted only once a sub-task
landed under it), `teamMerge.test.ts` / `superAdminTeamMergeRoutes.test.ts`
(re-keyed parents) and `teamRestore.test.ts` / `superAdminTeamRestoreRoutes.test.ts`
(carried parents), `archiveContract.test.ts`, on the screens
`jiraBatchDialogParents.test.tsx` (the parent field, the parents preview and
their results, the request bodies), `jiraActionControl.test.tsx` (the
one-click's target, the dialog of the sub-task modes, the `parent_*`
outcomes), `jiraTargetFields.test.tsx` (the third mode, and a project form
that never offers a sub-task type from the route's full list),
`jiraService.test.ts` / `dataServiceJira.test.ts` (parents read, cached and
counted as progress), `jiraIssueContent.test.ts` (the full quote, a group's
cards, each escaped, and the 32,767 guard: whole cards only, linear),
`jiraMock.test.ts` (the mock refuses a description over 32,767 as Jira does),
`rotiFollowUpJira.test.tsx` (the Close step's control in both session types,
who sees it, and each of its states measured on the dark card), with
`sessionJiraLinks.test.tsx` and `healthCheckReviewJira.test.tsx` for each
screen's `linkOf` (a key a Review row created shows on the Close step before
the live session carries it),
`jiraIssuePreview.test.ts` and `jiraIssues.test.ts` → *the preview and the
server agree* (a group's cards, a huge card over a cut stored context, an
overflowing group) and *the parent preview and the server agree*, `reviewPhaseJira.test.tsx`,
`healthCheckReviewJira.test.tsx` and `dashboardJira.test.tsx` (the reason note
docked under the button, with `jiraBatchButton.test.tsx`,
`dashboardActionsTab.test.tsx` and `jiraReasonLine.test.tsx`; the parent line
and the rows' dialog), `i18nJira.test.tsx`,
`jiraBatchSessionConvergence.test.ts`, `jiraErrorCodes.test.ts` (every code
the routes answer reads as a sentence in both languages), `shutdown.test.ts`
(the forced exit outlasts one Jira call and ends inside the grace period),
the board and the members' Jira users (50.0) in `jiraBoardRules.test.ts`
(`normalizeJiraBoard`, `jiraUserLinkOf`, the target with a board),
`jiraClient.test.ts` (the Agile and user calls, Data Center and Cloud),
`jiraBoardAndUsers.test.ts` (`/jira/board`, `/jira/users`, and the batch's
follow-ups against the mock: assignment, Scrum and Kanban placement, the
sub-task rule, the trouble stops and the 12 s bound),
`jiraTeamRecordGuards.test.ts`, `teamMerge.test.ts` and `teamRestore.test.ts`
(`jiraUsers` on every write path), `jiraTargetDraft.test.ts`,
`jiraBoardField.test.tsx`, `jiraMemberUsers.test.tsx`,
`jiraFollowUps.test.tsx` (each line, its words and contrast),
`jiraBatchDialogBoard.test.tsx`, `jiraServiceBoardAndUsers.test.ts` and
`dataServiceJira.test.ts`; the assignees (51.0) in `jiraBoardAndUsers.test.ts`
(`jiraUserByAddress`, `/jira/assignees` against the mock's
`user/assignable/search` and its stop at the first Jira trouble, and the
batch assigning by address),
`jiraErrorCodes.test.ts`, `jiraServiceBoardAndUsers.test.ts` (the check read as
data) and `jiraBatchDialogAssignees.test.tsx` (each line, the count tied to
Create, the click that waits and stops, the target and the parent off while it
waits, the keyboard on the parent field when a click that waited is refused for
it, a parent named for one send, the
one-click that opens the dialog, a check handed in not asked again, on a fake
clock past the re-check pause); and `e2e/jira.spec.ts` — the whole flow with two
browsers, one parent issue per retrospective reused for its later actions, the
dashboard's own parent and a parent named for one send, a ~300-character card
reaching Jira whole, the Dashboard's reason note measured under its button at
1280 and 320px, an issue placed in a Scrum sprint then in a Kanban column and
assigned to its action's assignee, the one click that opens the dialog for an
assignee Jira has nobody for (51.0), a follow-up action accepted at the ROTI
created from the Close step and its link seen by both browsers (54.0), and the
axe audit of the eleven Jira screens. A local PostgreSQL run of several of the suites that
read `TEST_DATABASE_URL` shares global rows between files: run it with
`--no-file-parallelism`.
