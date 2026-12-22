# Retrospectives and health checks — one behaviour for what they share

> Part of the agent guide, moved out of `AGENTS.md` so that it is read when its area is touched, not loaded into every session. A section named in italics elsewhere (*Avatars*, *The look*, *Jira*…) is a file of this folder: the index in `AGENTS.md` says which.


The two session types grew as two components (`Session.tsx`,
`HealthCheckSession.tsx`), and every piece one carried a private copy of
drifted. A health-check field report found three at once: health checks
stayed **IN PROGRESS** after they ended, invitations sent from a health check
were never listed as waiting to join, and a feedback image would not open.
The rule now: **a behaviour both session types have is written once, and a
change to it lands in both.**

- **A session that reached Close is finished, and stays finished** —
  `utils/sessionStatus.ts`. Opening Close writes `CLOSED` with the
  facilitator's own phase change, for a retro and a health check alike, and
  nothing reopens it as a side effect: not browsing back through the phases,
  not leaving from an earlier one. Both halves are field bugs. The health
  check used to close only when the facilitator clicked its exit button, so a
  closed tab or that one lost write left it **IN PROGRESS** for good; and the
  retro's exit wrote `IN_PROGRESS` whenever it was left away from Close, which
  is exactly where "View Summary" plus one click back leaves it. Neither is
  cosmetic: a participant who lands on the dashboard is sent into the first
  health check still in progress, before any retro, so a stuck one captured
  people for months. Every status write and every client reader goes through
  `effectiveSessionStatus` / `isSessionInProgress` (a stored `CLOSED` is
  final, and a record at Close reads as closed — that heals the health checks
  saved before the fix without a migration). The super-admin live tab still
  shows the raw server value. Do not describe the status as reaching the team
  record "with the write every participant receives": receivers never write
  the team record, and its HTTP persist drops only a strictly older `_rev`, so
  a racing write can still put an older phase back until the next write.
- **One participants panel** — `components/session/SessionParticipantsPanel.tsx`.
  It owns the roster, presence, the facilitator's "has left" marking
  (`leftUsers`), the invitees still expected (`invitedUsers`), the collapse
  toggle and the invite button. Each session passes only what differs: the
  row's status for the current phase and the progress line. The retro's
  `ParticipantsPanel` is that adapter plus contribution dots, the typing cue
  and the impact-rating round. `leftUsers` and `invitedUsers` are on both
  session types, and `leftUsers` reaches every counter that waits on people —
  including the proposal vote badge (`ProposalActionRow`,
  `RotiFollowUpActions` take `leftUserIds`), which the health check first
  forgot. A departed participant's avatar turns neutral grey
  (`DEPARTED_AVATAR_CLASSES`) rather than fading, which put its initials below
  4.5:1 on every colour. Only the facilitator may *add* an id to `leftUsers`,
  and the server enforces it (`sessionGuard.js`); taking one off stays open to every client,
  because every client clears the mark of a participant who reconnects. In an
  anonymous session invitees are counted, never named: a name leaving the
  waiting list as "Participant 3" comes online would say who Participant 3 is.
  Invitees are written with `recordInvitees` and survive a lost
  write race through `restoreLostInvitees`, called by **both** merges. The
  participants are one section of the **side panel** (*Session tools*): from
  lg a rail at its right edge, always drawn, offers the participants and each
  session tool, and a drawer to its left shows one. The section shown is
  local to each browser in both — the health check used to sync the panel's
  collapse, so the facilitator collapsing it collapsed it for everyone. Both
  screens hold it in their session tools (`useSessionTools`), which open the
  drawer on the participants for everyone (54.0, a field request): the panel
  used to open expanded for the facilitator only, so a participant had to
  find the rail's button to see who is here, who is done and who is typing
  (`sessionFacilitatorScreens.test.tsx` → *the participants panel*). From
  `lg`, the participants shown means no count in the header, for a
  participant as for the facilitator: the panel says it. The count steps aside by the
  panel's own breakpoint (`lg:hidden` while the panel is expanded), never by
  the window's width in pixels: `lg` is in rem, 1280px at a 20px default
  font, and from 1024 to 1279px the old `window.innerWidth < 1024` hid both
  the panel and the count (a review finding of 54.0, WCAG 1.4.4; → *steps
  aside by the panel's own breakpoint*, in both header test files).
  Add a panel behaviour to the shared component, never to one session type.
  Two retro-only lines reach it through optional props the health check never
  passes, so it looks exactly as before.

  `memberLine` puts words in place of a person's role. In the guided Vote
  phase, until they finish, it shows the votes they can still place: "3
  votes left", `utils/voteBudget.ts` → `votesLeftToPlace`. That is the stored
  number less every vote they cast on cards and groups (`votesCastByVoter`),
  never below 0, and, with one vote per item, never more than the items that
  do not hold their vote yet (`votableItems`, what the Vote phase draws with a
  vote control: `getColumnEntries` over the columns, which a test compares);
  with several votes per item, 0 when the board holds nothing to vote on
  (review of PR #608: "Must cast all votes" then held "I'm Finished" back for
  votes no item could take); nothing while votes are unlimited. The bar's
  "N votes remaining", the automatic finish and the row all read that one
  number (`Session.tsx` counts with `votesCastByVoter` too), so a person who
  voted on every item is finished on their own instead of being shown "1 vote
  left" no item will take; it is never a card's total. Once they finish, the row goes back to its
  role and the check. The check, the only sign that a person is done, is a
  disc of emerald-700 (strong) or emerald-600 (soft) holding a white tick: 3:1
  on white and on the reader's `bg-indigo-100` row (1.4.11), where -500 and
  -400 measured 1.73 to 2.46:1.

  In Discuss (52.0), the line says "Wants to move on" on the row of each
  person who pressed "Move On" on the topic in focus (`discussionFocusId`),
  and the footer counts them, in the brand's ink with the button's
  `fast_forward` icon (`moving-on-count`): "2 / 9 want to move on to the next
  topic", one person in the singular; "No topic open", plain, while none is in
  focus, when no row says it. The topic's own "Move On" and its count sit in the topic's header,
  out of view once the room reads its proposals, and the footer used to count
  people "finished", which no one is in Discuss: it stayed at 0. Both read one
  count, `components/session/moveOnVoters.ts` (the topic's votes, less the
  people marked as having left, each person once; an id the stored map does
  not hold as its own key, or an entry that is not a person's id, counts
  nobody), so the button's "6/9" and the footer agree. Nothing new
  is stored: the votes were already kept per topic. The line has the votes
  line's look, with the button's `fast_forward` icon, and wins over the typing
  cue as the votes line does: the line above the list still names who is
  proposing. A retro-only line: the health check has no "Move On".
  `participantsPanel.test.tsx` → *who wants to move on in Discuss*,
  `discussMoveOnCount.test.tsx` (the topic's own count: people who left, an id
  stored twice, an entry that is not an id),
  `avatarInitialsContrast.test.tsx` (the line at 4.5:1 on white and on the
  reader's row, and the footer's count)
  and `e2e/retro-full-flow.spec.ts` (a participant's press, seen on the
  facilitator's panel, the row the same height when taken back) hold it.

  The online dot is a badge inside the avatar's own box, at its bottom-right
  corner (`bottom-0 right-0`), ringed in the row's surface, on a picture as on
  a disc. The avatar is top-aligned (`self-start`, `data-row-avatar`): its
  36px sit beside the name and the role line, and the contribution line runs
  below it. Until 48.0 the avatar was centred on the row and a picture's dot
  sat out in the gap, so the dot fell level with the contribution dots, at
  their size, and read as the first of them (a field report with a
  screenshot). `participantsPanel.test.tsx` pins the classes,
  `avatarScreensWiring.test.tsx` the same on both screens, and
  `e2e/retro-full-flow.spec.ts` measures that the dot ends above the
  contribution line and inside the avatar.

  The viewer's own row holds no control (50.0). Its pencil, "Change my name"
  (`onRenameSelf`, 48.0), read as the viewer typing, beside the typing
  indicator's pen on the others' rows, and the header's avatar already opens
  the same dialog, name included (see *Avatars*, "Your own name"); it is gone
  from both screens and from the open board's list of who is connected. A
  rename never leaves the session: both screens' join effects read the name through
  `useSessionJoinName`, which joins the same session again under the new
  name, instead of listing `currentUser.name` among their dependencies (a
  rename ran their cleanup: the person left and came back for everyone, and
  the writes still queued were dropped). `participantsPanel.test.tsx` and
  `avatarScreensWiring.test.tsx` guard both.

  `typingKind` comes from `utils/typingNow.ts` → `typingKindForPhase`: cards in
  Brainstorm and on an open board, proposals in Discuss, nothing anywhere else.
  It limits the rows' typing cue to that kind. It also pins a line above the
  list, outside its scroll, saying who is typing (`typingMembers`):
  - in the list's order, never the reader nor anyone marked as having left
    (`leftUsers` read as data: a `null` another client wrote is nobody);
  - every name up to three, then two and the number of others, on three
    reserved lines (two cut the third first-and-last name in French);
  - counted, never named, in an anonymous session;
  - "Nobody is writing" when nobody is.

  "Typing" is a focused field holding a draft, from the moment it is focused
  (`reportMyDraft` on the field's focus, not only on its next keystroke): the
  line and the rows' cue count exactly that. A draft left in a field its
  author has left is not counted, as the rows' cue never counted it. A field
  React removes runs no blur, so the sender's keepalive stops the signal once
  the field that raised it is gone or no longer has the focus: the proposal
  input the facilitator's Discuss focus took away, a column removed in Edit
  Layout, a field disabled while the session reconnects (Chromium takes the
  focus off a disabled field; jsdom keeps it, so that test stubs the defocus
  and checks the keepalive's reaction to a field still on the page).
  `__tests__/sessionParticipantActivity.test.tsx` pins each of them, and the
  focus report of both fields.

  The rail shows the count while the participants are not shown. Neither
  line is a live region: other people's typing and votes change too often to
  be announced. The side panel, and with it the typing line, the rail and the
  Vote phase's votes left, is drawn from `lg` (64rem, 1024 CSS px at the
  default font) up (`hidden lg:flex`, as before 43.0); below it the header
  chip shows a count only (who is done in a guided phase, who is connected on
  an open board). At every width that count is a status, never a control:
  from `lg`, while the participants are not shown, the rail's Participants
  button (or "Expand panel", while the drawer is closed) shows them, and the
  focus goes from "Collapse panel" to "Expand panel" and back as the drawer
  closes and opens (`__tests__/sessionSidePanel.test.tsx`,
  `__tests__/sessionHeaderLook.test.tsx` → *the participants'
  count*, `__tests__/healthCheckLook.test.tsx` → *the participants' count in
  the header*). Below 2xl its caption ("finished", "voted", "connected",
  "participants") steps out of sight, never out of the accessibility tree
  (`sr-only 2xl:not-sr-only`, the same classes in both headers): the count is
  read in words after the number it shows, so what is read starts with what
  is seen (WCAG 2.5.3). Taken out by `display: none` until 45.3, it left a
  screen reader "3/5" alone (→ *reads in words at 1280px, starting with the
  number it shows*, in both files). A count for narrow screens is not built. In French the votes chip may be cut after its number in a wide font
  with a classic scrollbar; the count comes first and is never cut.

  **Nothing that changes while people work moves a row.** The line keeps one
  height in every state. The cue, the votes line and the role are each one
  16px line. The contribution line is one height with or without cards, and
  it is drawn from the start of Brainstorm, so the session's first card adds
  nothing to any row. The cue's 24px icon, the taller "no tickets" line and
  the line arriving with the first card each used to move every row below
  them, and the hover-revealed *Mark as left* button with them. What still
  moves rows, on purpose: entering Brainstorm draws the contribution line (the
  facilitator's own phase change), the facilitator's own *Mark as left* sends a
  row to the bottom, and presence: on an open board rows come and go with it,
  and in a guided retro someone joining is listed above the departed rows (and
  leaves the waiting list), while a participant marked as having left who
  reconnects is un-marked by every client and goes back to their place.
  `e2e/retro-full-flow.spec.ts` measures the rows.
- **One list of the people a session lists** —
  `components/session/sessionRoster.ts` → `sessionParticipants`. Both
  screens' `getParticipants` is `sessionParticipants(session?.participants,
  currentUser)`, and the Discuss phase calls it too: the session's
  participants, the viewer added when not listed, each id once and each name
  once (trimmed, case-insensitive, the first listed kept). The board finds a
  card's author in it, the health check lists its people with it, and the
  Discuss topic a card becomes finds its author there as the board does, so
  both paint the card alike (see *A card's colour*); each screen used to build
  the list inline. Every client writes the participant list, so its value is
  data: one that is not a list reads as nobody, and the viewer is listed
  alone, as the screens' former copies read `{}` (`sessionRoster.test.ts` →
  *lists the viewer alone when the session's list is not a list*). An entry
  that is not an object with a string id and a string name is not a person
  (`isPerson`), and the server stores it as it comes: it made both screens
  throw for everyone in the room. `sessionParticipants` skips it, and the
  roster merge leaves it where it is, matched against nobody (as it ignores
  such a roster entry). Both screens read every session they take in through
  `listedPeople` — the one they open with, each one the server sends, the copy
  each write starts from — so nothing they draw or write reads such an entry,
  and their next write leaves it out of the stored list
  (`__tests__/sessionParticipantsNotPeople.test.tsx`). A person's other
  fields are data too: an email that is not a string is no address, and
  `pendingInvitees` matches such a person against the invitees by id and
  name alone (it threw in both panels until 45.3; `sessionInvitees.test.ts`).
  `__tests__/sessionParticipantsShared.test.ts` reads the screens with the
  TypeScript parser and fails when a screen's `getParticipants` is anything
  but that call, when a screen keys a person by a name of its own
  (`x.name.trim().toLowerCase()`), or when Discuss stops calling it.
- **Images open inside the app** — `components/common/ImageGallery.tsx`.
  Feedback images are stored as `data:` URIs, and browsers refuse a
  script-opened top-level navigation to `data:` (Chromium opens no window at
  all), so `window.open(img)` did nothing — only the context menu's "Open
  image in new tab" worked. Never `window.open` a `data:` URL; show it in a
  dialog.
- **One "not saved" banner** — `components/session/SyncStalledBanner.tsx`.
  Both session screens render it below their header while `syncService` reports
  `stalled` (see `session-update-refused` in *Real-time Events*): "Your changes
  are not being saved." with a reload button. It takes no props and subscribes to
  `syncService` itself (`useSyncHealth`), so the two screens cannot drift apart.
  The header chip reads the same hook and says "Not saving" instead of a green
  "Live" during a stall: two opposite statuses on one screen would leave the
  user guessing which one to believe. In incident ISS a
  participant's writes were refused for over half an hour and nothing on any
  screen said so; the team typed its whole brainstorm twice. The member-roster
  merge both screens use is shared too (`components/session/sessionRoster.ts`):
  it writes only when the roster changes the participant list, because every
  client used to write the whole session on every join or leave, all from the
  same revision, so all but one lost the race. `member-joined` goes through the
  same rule (`memberJoinedChange`), read against the latest state rather than a
  mount-time closure. Names are a fallback for one person who came back under a
  new id, never a way to merge two team members whose names only differ in case.
  The roster lists one entry per socket. From 48.0 the merge reads it as one
  entry per id: the entry that agrees with the listed row wins. A name the
  rename route dated (`nameAt`) is never replaced by a socket's copy, only by
  the team record's when the record dates that member as late or later, which
  is how a health check, with no first-state reconcile, learns a rename made
  elsewhere; a row that passes to another id leaves its date behind. A change
  is a row that ends different, its date included, never one folded in and
  then undone. Without this, a member's stale tab, or the shared facilitator
  seat, made every client write on every roster event (*Avatars*, "Your own
  name").
- **When a screen fails** — `components/common/ErrorBoundary.tsx`. Nothing
  caught a render error, and React unmounts the whole tree on one: a single
  malformed record or a single bug left a blank page, with nothing said and
  no button to press. Both session screens now render inside one boundary
  each in `App.tsx`, keyed by the session's id, so opening another session
  starts afresh; the Dashboard renders inside one, below the header, which
  stays usable (leave the team, announcements); and the Dashboard's tab
  content sits in a second one keyed by the tab, below the tab bar, so the
  other tabs stay one click away and start afresh. The fallback is one card
  for all of them (`role="alert"`, the shared `CARD`, `PRIMARY_BUTTON` and
  `SECONDARY_BUTTON` recipes): "Something went wrong", that this part of the
  page could not be shown, and a "Reload the page" button, in the reader's
  language (`shared.errorBoundary.*`). Reloading is the way back: the app
  restores the open view and session from its saved state, and what the
  server holds is kept. A session screen's fallback also offers **"Leave the
  session"** (`onLeave`, the same exit as the screen's own, `leaveSession`
  in `App.tsx`: the Dashboard for the facilitator, the login screen for a
  participant): it has no header around it, and a reload reopens the
  session, so an error that happens on every render looped between the
  fallback and a reload. The Dashboard's boundaries offer no second button:
  the header is their way out. The error goes to the console with React's
  component stack (`[ErrorBoundary]`). The boundary lets the error through,
  unless its `surfaceErrors` prop says otherwise, in the unit tests
  (`import.meta.env.MODE` is `test`) and in a browser that automation drives
  (`navigator.webdriver`, which Playwright's Chromium sets:
  `components/common/surfaceRenderErrors.ts`), so no test, unit or
  end-to-end, passes on a fallback by mistake: under Playwright a caught
  error left the header and the tab bar standing, and a step that only
  looked at them passed. Give it `surfaceErrors={false}` to test the
  fallback itself (`errorBoundary.test.tsx`, which also reads `App.tsx` and
  `Dashboard.tsx` with the TypeScript parser to keep every screen inside one,
  the tab bar outside, and a way out on each session screen's;
  `errorBoundaryAutomation.test.tsx`; `e2e/insights.spec.ts` checks that the
  e2e browser says automation drives it). Residuals: a boundary catches what
  its children render, not an event handler, a timer or a promise, nor
  `App.tsx`'s own shell and header; a session screen behind the fallback has
  unmounted, so the person has left its room until they reload or leave; and
  a browser that automation drives sees a blank page on a render error, as
  every browser did before the boundaries. The readers of the stored records
  are meant to be total all the same (*Insights*, `storedDate.ts`,
  `storedEntries.ts`): the boundary is the last resort, not a licence to
  throw.
- **One reaction to a password change** — `components/session/useSessionRevoked.ts`
  (decision D3b). When the team's password is changed under a session, both
  screens pause editing and say so in the connection banner and the header chip
  (`JOIN_DENIED_REVOKED` in `SessionConnectionStatus.tsx`), with "Log in again"
  rather than an automatic redirect, so a participant halfway through a card can
  still copy it; a newer token adopted from another tab of the browser makes the
  session live again by itself. Neither screen subscribes to the revocation
  directly (`__tests__/sessionRevokedShared.test.ts`). The signal itself lives in
  `services/sessionRevocation.ts`, a module with no imports, so the suites that
  mock `dataService` keep working. **The Dashboard does the same**: App keeps it
  mounted under `components/dashboard/DashboardRevokedBanner.tsx` (an alert with
  "Log in again", drawn as the session's own band: `BANNER_CLASS`,
  `BANNER_ALERT_CLASS`, `BANNER_ICON_CLASS` and `BANNER_ACTION_CLASS` of
  `SessionConnectionStatus.tsx`, which the stalled banner takes too) instead of
  signing out at once, because a feedback being
  written there — its screenshots, every comment draft — lives only on the
  screen, and the login screen replacing it took the draft before the form could
  say "copy your text" (`__tests__/appSessionRevokedDashboard.test.tsx`). Only a
  view with nothing of the user's on it signs out at once. A request the server
  refuses as revoked while this client holds a newer token by then (another
  tab changed the password and its token was adopted) is sent once more with
  it: `apiCall` does it, and so does what posts outside it — the feedback
  create (`submitTeamFeedback`'s `getSessionToken`) and the feedback board's
  reads and writes (`TeamFeedback` → `postToFeedbackRoute`), once, never in a
  loop.
- **One facilitator per session** (51.0) — `utils/sessionFacilitator.js` (the
  rules, which the server's guard and both screens read),
  `components/session/SessionFacilitation.tsx` (the band
  `SessionFacilitatorBand.tsx` and the dialog `SessionFacilitatorDialog.tsx`),
  `components/session/sessionFacilitatorChoices.ts` (who can be chosen) and
  `components/dashboard/SessionFacilitatorField.tsx` (the creation dialogs).
  A retrospective or a health check may name a member as its facilitator in
  `facilitatorId`; absent or null, the team's facilitator facilitates it (the
  roster row whose role is `facilitator`: the seat the team password and a
  single sign-on facilitator link open), as every session did before. The
  field is data: every reader goes through `sessionFacilitatorIdOf`, and a
  value that is not a member id names nobody.
  - **What each person is to the session** (`sessionRoleOf`): the member named
    facilitates it — both screens decide every facilitator-only control with
    `isSessionFacilitator`, read from the session on every render, so the
    role changes hands mid-session at once; the team's facilitator, while
    another member is named, is `team-facilitator`, who may change who
    facilitates and nothing else (take the role back, or name someone else);
    everyone else is a participant. The choice is that session's alone: the
    team's other sessions and the roster keep theirs, and the member named
    needs no team password — they act with the access they joined with, with
    or without single sign-on.
  - **Who chooses, and where**: the session's facilitator and the team's
    facilitator (`mayChooseSessionFacilitator`), from the participants panel's
    "Choose the facilitator…" (the panel is drawn from lg), from the band under
    the header — "Hand over…" for the member named, "Take back facilitation"
    for the team's facilitator, which writes at once — and before the session
    exists, from the creation dialogs' "Facilitator" field (drawn only when the
    team has someone to name). Who can be chosen (`facilitatorChoices`): the
    session's people, then the team's members who have not joined, each id
    once, never the team's facilitator seat (the dialog's first choice, "The
    team’s facilitator") nor anyone marked as having left, and only an option
    claims a name (a member marked as having left hides nobody); the one the
    session names is always an option, so the choice in force is one of them.
    One name is one person back under another id
    (another device, a fresh link, a member removed and invited again): the
    team's member who bears it, whose id the participant list gives that
    person's row once they join (`sessionRoster.ts`), else the first one
    listed. Where the name cannot say who is who, it hides nobody: two members
    of the team are never one person, and someone who is not a member stays
    beside the members whose name two of them bear. So every member can be
    named, and namesakes read with their address
    (`phases.facilitator.nameWithAddress`), taken from the team's own row and
    shown only when it is one valid address (`utils/emailAddress.js`), in the
    dialog's radios and the creation dialogs' field alike.
  - **The dialog follows the choice in force until the viewer picks**
    (`SessionFacilitatorDialog.tsx`): someone else may change it while the
    dialog is open (the member named hands it on, another holder of the team
    password names someone), so its radios show the choice in force and
    confirming untouched writes nothing; a pick the viewer made stays theirs.
  - **The band** says who facilitates, at every width, while a member is
    named. Its status region stays mounted, empty and of no height while
    nobody is: a region that arrives with its words is not read by every
    screen reader, and a change of hands must be.
  - **The panel's role lines follow the session**: the member named reads
    "facilitator" and the seat "team facilitator" (its first letter
    capitalised by CSS, never each word). Not in an anonymous session, whose
    rows are pseudonyms: marking one would name it, so the lines stay as
    written and the band names who facilitates.
  - **The rounds' counters still leave out the seat, and count the member
    named** (`impactRaters`, the proposal votes): the seat is a driving
    identity connected on top of the people (`closedActionsForRating.ts`),
    while the member named is one of those people, who votes and rates. So
    the closed-action round draws its stars by the team role, for whoever
    it counts: the member named rates, the seat never does
    (`ClosedActionsRating.tsx`); the session role keeps the round's controls
    (the reveal, Rate later).
  - **The Close screen's way out is named after where it leads**, which App
    decides by the team role: the seat reads "Return to Dashboard", anyone
    else, the member named included, reads "Leave…" and leaves the team
    (`ClosePhase.tsx`, the health check's Close screen).
  - **The server** protects `facilitatorId` like `phase` and decides the role
    on every write from the stored session (*Real-time Events*); a value of
    another shape is put back whoever writes it, and one already stored reads
    as nobody to the guard, so the next write drops it. A retrospective's
    screen stops
    re-asserting what it changed as facilitator (the settings, the summary, the
    column order, the closed-action round) once the role has left it (*Real-time
    Events*, "The facilitator-only slices end with the role"). The REST persist of the team
    record has its revision guard only, as for every other field (D1/D2).
  - **Stated residuals.** A person's identity in a session is what their client
    says (decision D2, `HARDENING_STATUS.md`): whoever joins with the member's
    id facilitates — the trust the seat already has, since anyone with the team
    password can open it. Choosing someone in the middle of a session needs the
    participants panel, so a screen narrower than lg cannot name a member; the
    band's hand-over and take-back work at every width, and the creation
    dialogs name one ahead. Two namesakes the team holds no address for read
    alike: each can still be named. The rollout window is in *Zero downtime*.
  - Tests: `sessionFacilitator.test.ts` (the rules),
    `socketSessionAuthorization.test.ts` → *a facilitator for one session* and
    `sessionGuardRestore.test.ts` (the guard), `sessionFacilitatorUi.test.tsx`
    (the choices, their namesakes and another id of a member's name, left or
    stale, the choice in force, the dialog and a change made while it is open,
    the creation dialogs' field, the band, the panel's lines, their colours),
    `sessionFacilitatorScreens.test.tsx` (both screens; the closed-action
    stars and the Close screen's way out as the member named and as the seat),
    `dashboardSessionFacilitator.test.tsx` (the creation dialogs) and
    `e2e/session-facilitator.spec.ts` (two browsers: the hand-over, the member
    named moving the phase, the take-back; axe on both new states).
- **One set of session tools** — `components/session/tools/` (see *Session
  tools*), with the team agreements (`components/session/agreements/`, *Team
  agreements*), quick polls (`components/session/polls/`) and kudos
  (`components/session/kudos/`). Each screen holds them once
  (`useSessionTools`, read through `SessionToolsContext`): from lg the side
  panel's rail opens each in the drawer; below lg the header's button
  (`SessionToolsButton`, through `SessionHeader`'s `toolsButton` slot in the
  retro) opens the tabbed dialog, for everyone, a facilitator's count giving
  way below 360px and their avatar below 440px, and from md to lg it steps
  aside while the sync chip's label says something other than "Live". A
  retrospective's card and each Discuss topic open the dialog on their own
  words (`CardToolsButton`), and draw the polls asked there, answered on
  them (`CardPolls`); a retrospective's column writes a poll or kudos with the
  card itself (`CardComposer`). What changed that the viewer has not seen is
  news on the rail and on the header's button, and one polite live region
  says what arrived for them. The straw vote is the action proposals' own
  control (`components/session/ProposalVoteButtons.tsx`, which
  `ProposalActionRow` draws too). `AgreementsReminder` (a retrospective's
  Open Actions step) and `AgreementsAcceptedHere` (a retrospective's Review
  step, a health check's review) list them. The dialog takes a list of tools
  and becomes tabs when it holds more than one. A poll's "n of m participants
  answered" and its results leave out who the facilitator marked as having
  left. A kudos goes to any member of the team, in the session or not, and
  to a guest still in it; in an anonymous session to the team's members
  only, in one plain list, never to the live roster, as invitees are counted
  and never named.
- **One timer** — `utils/sessionTimer.ts` (the rules, pure and
  coverage-gated), `components/session/useSessionTimer.ts` (the countdown, the
  expiry write, the alarm, the editor) and `components/session/SessionTimer.tsx`
  (what both headers render). Health checks had no timer at all; they now get
  the retro's, not a copy of it, and `__tests__/sessionTimerShared.test.ts`
  fails the build if timer logic reappears in `Session.tsx`,
  `HealthCheckSession.tsx` or `SessionHeader.tsx`. Seven rules:
  - **The five `settings.timer*` fields are a wire contract.** Nothing is
    written per tick; every client derives the remaining time from
    `timerStartedAt`, and the previous release's clients read the same fields
    during a rolling update. Add an optional field if you must; never change
    what an existing one means. A sixth, optional field came with 48.0
    (`timerPhaseSeconds`, below), which a client from before it does not read.
  - **A gesture is one write, or none.** Every mutator edits a settings draft
    and says whether it changed anything; the hook dry-runs it on what the user
    is looking at first, so a click with nothing to do sends nothing. Pressing
    play on a timer that ran out used to acknowledge and start in two writes
    stamped with the same revision — the server refused the second, so the
    click only silenced the alarm.
  - **Missing fields are filled in on read, never written for a reader.**
    Health checks stored before this carry no timer fields and read as
    stopped at their phase's default. `timerInitial` is facilitator-only in
    `sessionGuard.js` (for both session types — the guard does not know the
    type), so a participant's client that "repaired" it would have every one
    of its writes refused. The fields appear the first time the facilitator
    sets the timer or changes phase.
  - **Every client writes the expiry, guarded on the run.** The facilitator's
    tab may be closed or throttled in the background, so nobody can be the
    only writer; `finishTimer` applies only to the run (`timerStartedAt`) the
    client watched, and reconnecting re-runs the countdown so an expiry missed
    offline is still written. The alarm sounds once per run, and only for a run
    this client watched with time left — never when a session is opened on a
    timer that ran out long ago.
  - **Each session type keeps its own timeboxes.** A phase change calls
    `resetTimer` with the retro's `retroTips.ts` value or the health check's
    `HEALTH_CHECK_PHASE_TIMER_SECONDS`, unless the facilitator set that
    phase's duration in the session (next rule). Three phase ids exist in both
    (DISCUSS, REVIEW, CLOSE), so a shared lookup would silently hand one
    session type the other's timeboxes.
  - **A phase keeps the duration the facilitator set for it, for the
    session** (48.0, a field request: Brainstorm set to 10:00, left and
    re-entered, came back at 7:00). The optional `settings.timerPhaseSeconds`
    (phase id → seconds) is written by the editor's save
    (`setTimerDuration`) and by +30 s / +1 min on a stopped timer showing its
    full length (`addTimerSeconds` given the phase); more time for a run, a
    paused one or one ringing at 0:00 is for that run only, and a save that
    changes nothing keeps nothing and sends nothing. Both `setPhase` start a
    phase from `phaseTimerSeconds(settings, phase, its default)`. It is
    facilitator-only in `sessionGuard.js`, like `timerInitial`, and read as
    data (an own key holding a number; anything else reads as the default).
    `__tests__/sessionTimerShared.test.ts` fails when a `setPhase` stops
    reading it, `__tests__/healthCheckTimer.test.tsx` → *brings back the
    duration the facilitator set for a phase* and `e2e/healthcheck-timer.spec.ts`
    pin the round trip.
  - **The ring is a view of the same fields.** The timer's chip draws a
    progress ring from the remaining time and the run's length:
    `useSessionTimer` also returns `initial`, `timerRingFraction` (pure) turns
    the two into the ring's fraction, and nothing is written for it. The last
    ten seconds of a run (`isTimerEnding`) add a frame to the chip: a sign that
    is not a colour alone. The time keeps the classes `font-mono font-bold
    text-lg`, which the header-fit spec finds it by.

  The timer is not in the own-change ledger, on purpose: it is shared state
  where the server wins, and a facilitator's "running" claim against a
  participant's "ran out" claim is exactly the ping-pong the ledger exists to
  prevent. Add a timer behaviour to the shared files, never to one session
  type.

- **One double-gesture guard** — `components/session/doubleGestureGuard.ts`
  (`useDoubleGestureGuard`). The presses that follow the first of a double
  click or a double tap press nothing but what the first pressed (see
  *Accessibility*, *The double-gesture guard*). It lived in `Session.tsx` alone,
  and the health check, which renders the same proposal rows, deleted the
  proposal being edited with a double click on its Cancel, and two with one on
  its Delete. Both screens mount it before anything that listens for a press;
  the retrospective's board asks it about the taps it claims
  (`pressesClaimedTap`).
- **One AI check of each action** — `components/session/ProposalCheck.tsx`
  (49.0; the check itself is the server's, see *Real-time Events*). Every row
  that lists an action draws it, in both types: a proposal
  (`ProposalActionRow`, light and dark), an action accepted or added directly
  (the retrospective's Discuss rows, the health check's dimension rows, the
  ROTI follow-up of both Close screens). It reads what it needs from
  `ActionCheckContext` (`actionCheckContext.ts`), which both session screens
  provide around their whole tree: whether AI is on (`useAiEnabled`, one read
  of `/api/ai-status` per screen), the facilitator's switch, who is looking,
  and the two writes it may ask for, `applyRewording` and `restoreOriginalText`
  (`actionRewording.ts`), so no row threads them through its props. The
  switch is `ActionCheckSwitch.tsx`, in both Discuss bars, beside "Show votes",
  for the facilitator with AI on. Every path that adds an action, in both
  types, builds it with `newSessionAction`, which names its author
  (`authorId`); the rewording is offered to that author and to the
  facilitator (`mayRewordAction`), a screen rule, as their edit of a proposal
  is. The facilitator's 48.0 "Review with AI" button lived in the
  retrospective alone: a health check's actions were never reviewed.
- **One proposal row** — `components/session/ProposalActionRow.tsx`, its
  "who voted" list in `ProposalVoterList.tsx`. Both Discuss screens and both
  ROTI follow-ups draw it, and each passes `anonymous`
  (`isAnonymousSession(session)`), a required prop so no screen forgets it.
  - **The vote count is a button that opens the list of who voted**: a click,
    a tap, Enter or Space opens it and keeps it open (`aria-expanded`,
    `aria-controls`), Escape closes it and gives the focus back to the count
    when it was inside, a press outside closes it. Hovering still previews it,
    with a short grace so the pointer can reach it. It opened on hover alone:
    a keyboard or a phone never saw it.
  - **The list is fixed to the window, its count is not**: drawn
    `position: fixed` so the phase header never clips it, it also closes when
    anything but the list itself scrolls (a capture listener on `document`),
    when the window changes size, and when the focus moves past it, and it is
    placed again after every render, so a live update that moves the row (a
    proposal made above it) keeps it beside its count. Its own scroll is
    `overscroll-contain`, so scrolling a long list never runs on into the page
    and closes it. Opened by a press, it once stayed where the count had been
    while the page scrolled, over other rows, and could hide the control a
    keyboard user tabbed on to.
  - **In an anonymous session the count is all there is**: no button, no list
    and no pseudonyms, since the names of who voted beside the tally say who
    voted what as soon as one person is left to vote. The health check named
    everyone, pseudonyms included, until this was found.
  - **The facilitator edits a proposal's words through a button**
    ("{text}, edit the proposal", the words first so the visible label is in
    the name). It keeps the double-gesture key of the field it opens, and the
    focus comes back to it when the edit ends, unless the edit ended because
    the focus went elsewhere. It was a span with a click handler. A row given
    no `onStartEdit` draws plain words: the ROTI follow-up's passed a no-op,
    which promised an edit it never made.
  - `__tests__/proposalVoterList.test.tsx` pins the list, how it closes or
    follows its count when the page moves, the anonymous count and the edit
    button; `__tests__/discussFocusButton.test.tsx` pins the anonymous count
    in both screens; `e2e/retro-full-flow.spec.ts` opens the list, tabs past
    it and edits a proposal with the keyboard (axe:
    `retro-discuss-voter-list`).
- **One Discuss focus control** — `components/session/DiscussFocusButton.tsx`.
  The facilitator opens a topic (a retrospective) or a dimension (a health
  check) for everyone by its title, a real button saying whether it is open
  (`aria-expanded`). Its press area is stretched over the whole header
  (`after:absolute after:inset-0` on a `relative` header), so a click anywhere
  on the header still opens it; the other controls of the header ("Move On",
  the dimension's details) sit above it (`relative z-10`) and keep their own
  press. A participant sees the title as words: the focus is the
  facilitator's (`sessionGuard.js` enforces it). Both headers were clickable
  `div`s that no keyboard could reach. Two residuals: the facilitator cannot
  drag-select a header's text, and the `title` tooltips under the press area
  do not show on hover for them. `__tests__/discussFocusButton.test.tsx` and
  both full-flow e2e specs (axe: `healthcheck-discuss-facilitator`).
- **Anonymous comments name no one** — the health check's comments under a
  dimension come in the order of their text in an anonymous session
  (`components/session/anonymousCommentOrder.ts`, as the export already sorts
  them in `utils/sessionSummary.js`): in the order of the participant list,
  the third comment was the third participant's. A comment is read as the
  export reads it, text only (`getDimensionStats` in `HealthCheckSession.tsx`):
  a rating is its rater's own write and nothing on the way checks its shape,
  so a number or `true` there broke the sort and with it everyone's Discuss
  step; it is left out, in a named session too
  (`__tests__/discussFocusButton.test.tsx`). The retrospective's card
  comments sign "Anonymous", or "You" for the reader's own, on a neutral disc
  (`TicketCommentsModal.tsx`; see *Avatars*).
- **One way to share the results** — `components/sessionExport/SessionExportPanel.tsx`
  (*Export and share*, `export-share.md`). "Share the results" on the Review
  and Close steps of both types: the same downloads, print view and e-mail,
  the summary built by `utils/sessionSummary.js` for either kind. Each screen
  passes its kind, its session, its team and whether the viewer facilitates;
  the Close screens pass `tone="dark"`. Its own folder rather than
  `components/session/`: the dashboard's dialog uses the same controls.

What is deliberately **not** shared yet: the session headers themselves (the
retro's carries the tips and counts different things, and both are pinned by the
header-fit e2e at five widths) and the close screens. Both headers render the
same `SessionTimer` and use the same breakpoints; bring the rest together with
that test in hand. The two ROTI histograms draw an empty score alike, a
4px stub in `bg-slate-600`, never a fade: the retrospective's faded its
indigo bar to 0.2 until 45.3 (`healthCheckLook.test.tsx` → *draws an empty
score as the retrospective's close does*).

The retrospective's Discuss topics carry a number (50.0, `TopicNumber.tsx`), so
the room says "topic 3" instead of reading a long card or group title aloud.
The number is derived, never stored: it is the topic's place in the order
`discussTopics.ts` computes, most votes first and, between equal votes, the
board's order (the loose cards, then the groups), a stable sort every client
computes the same from its own copy of the session, so it survives a
reconnection and a pod restart with nothing to sync
(`discussTopicNumber.test.tsx`; two browsers number alike in
`e2e/retro-discuss-my-votes.spec.ts`). The same function orders the list and
picks the topic Discuss opens on, so topic 1 is always the one in focus when
the phase starts (among the topics the facilitator keeps, *What gets
discussed* below: topic 1 whenever it has a vote, none when every topic is set
aside) (`sessionOpenBoard.test.tsx` pins it on the way back from an
open board that grouped the topic under discussion: *expands the most voted
topic instead when the board grouped the one under discussion*). The badge is a
rounded square in the brand colour, read "Topic N" (the digit itself is
hidden from screen readers), so it is told apart from the round black number
of a proposal inside the open topic. The health check's Discuss is
deliberately unnumbered: its rows are its template's dimensions, each named by
a word or two and drawn on the radar above, so there is no long title to name
by a number. Number them only if a team asks, and then through the same badge.

## A retrospective's board options

Three options of the retrospective's board, written once: the rules in
`utils/voteOptions.ts`, `utils/discussScope.ts` and `utils/topicSearch.ts`
(coverage-gated), the controls in `components/session/boardOptions/` and
`components/session/BoardSearch.tsx`, their strings in the `boardOptions`
namespace. A health check has no cards, no votes and no board, so none of
them applies there: its Discuss lists every dimension of its template.

### Vote options

- **"Must cast all votes"** (`settings.mustCastAllVotes`, optional, absent
  meaning off). A checkbox of the facilitator's Vote bar, beside the other vote
  settings, so it is set as they are: as the Vote step opens, before anyone
  votes, and at any moment during it. While it is on and the votes are
  limited, a participant's "I'm Finished" waits until every one of their votes
  is placed (`votesToPlaceBeforeFinishing`, from the number
  `votesLeftToPlace` already gives the bar). It stays in the tab order with
  `aria-disabled`, a press of it (pointer or keyboard) does nothing, and the
  reason is said in words beside it ("Place your 3 remaining votes to
  finish", "Place your last vote to finish"), tied to it by
  `aria-describedby`. Its muted fill is the one of a vote spent for good,
  and the axe audit of the bar measures it in this state. With unlimited votes there is no "all", so the option does
  nothing, and the checkbox stays as left for when the votes are limited
  again. The last vote placed finishes its voter on its own, as a spent budget
  always did: the option's whole effect is that nobody finishes early. A
  board with nothing to vote on asks for nothing: `votesLeftToPlace` gives 0
  there, with one vote per item or several, so everyone is finished on their
  own. A participant already finished with votes left when it is turned on is
  un-finished by their own client, as when the number is raised (the
  auto-finish effect of `Session.tsx`). Not enforced by the server: the vote
  rules (the budget, one vote per item) are the client's
  (`utils/voteBudget.ts`) and the server never judged a finished mark; the
  setting itself is facilitator-only (`sessionGuard.js`). The open board has
  no "I'm Finished", so the option is not in its settings dialog.
- **"Reset votes"** (`resetAllVotes`, `ResetVotesControl`). A command of the
  facilitator's Vote bar and of the open board's settings dialog (its votes
  fieldset), behind a `ModalDialog` confirmation that says how many votes it
  takes back; the focus starts on "Keep the votes", and Escape keeps them.
  Confirmed, one `updateSession` write takes back every vote on every card and
  group, clears `finishedUsers` and `autoFinishedUsers`, and moves
  `session.voteRound` on by one. The guided confirmation adds that nobody is
  marked finished any more; a board has no such mark to name. Only the
  facilitator is offered it, a screen rule: the server attributes no vote, so
  it cannot refuse a blob with fewer votes (*Real-time Events*). No security
  event: it is a session write over the socket, as every vote is, not a
  privileged HTTP route.
- **`voteRound`** (optional, absent meaning 0, read through `voteRoundOf`,
  facilitator-only in `sessionGuard.js`) is how every client tells a reset
  from a lost race: the facilitator's client re-applies its own reset until
  the server holds its round, keeping over it the votes and finished mark the
  facilitator placed since (*Real-time Events*); every other client, seeing the round move,
  takes the server's votes and drops its unconfirmed finished mark
  (*Real-time Events*, the ninth instance of the own-change ledger). A state
  older than the one on screen from before a reset the screen has seen (a
  broadcast another pod sent before it, arriving late) is ignored whole
  (`behindSeenVoteReset`): it neither puts the old votes and round back nor
  settles or drops a claim, so a vote cast since is still re-sent.

### What gets discussed

`settings.discussScope` (`'all'`, `'voted'` or `'top'`, absent meaning all,
the behaviour before the option) and `settings.discussTopCount` (the N of
`'top'`, kept only with it), read and written through `utils/discussScope.ts`:
`readDiscussScope` reads an unknown or broken value as all, `writeDiscussScope`
drops a count left from an earlier choice. Both are facilitator-only
(`sessionGuard.js`). A select of the facilitator's Discuss bar, "Topics to
discuss": All, With votes, The N most voted (N among 1, 2, 3, 4, 5, 10, 15,
20; a stored N outside the list is offered too, so the select shows it).

- **The selection** (`selectDiscussedTopics`, `discussSelection` in
  `discussTopics.ts`): with votes keeps every topic with a vote; the N most
  voted keeps exactly N of those, by votes, equal votes broken by the Discuss
  order, so every client keeps the same N; fewer topics with votes than N
  keeps them all. The order of the list does not change.
- **Set aside, in words, nothing hidden.** A topic left out stays on the list,
  after the discussed ones, under a heading ("2 topics set aside"), with a
  "Set aside" chip (a word and an icon, never a fading). It keeps its number
  (`TopicNumber`), so "topic 4" still names one card, and the facilitator can
  still open it: the choice orders the conversation, it forbids none. With no
  vote anywhere, with votes or the N most voted sets every topic aside, and a
  notice says why.
- **Entering Discuss** (`setPhase`) focuses the first topic kept (topic 1
  whenever it has a vote), or none when every topic is set aside; a focus
  already held on the way back from the open board is kept, as before.
- **The open board has no Discuss step**, so the option is not in its
  settings dialog; a board turned back into a guided retro honours it when the
  facilitator reaches Discuss.

### Searching a board

`BoardSearch` is the open board's search field and its status (*The open
board* → *The sort and the search*), moved out of `BoardViewControls` and
drawn by every board bar: the open board's, the guided Brainstorm, Group and
Vote bars, with the same strings ("Search the cards", "1 result"), and the
Discuss bar for its topics ("Search the topics"). It belongs to the person
looking, and nothing of it is written to the session. Escape clears it (and
does not reach the board, where it would put a held card down); its status is
always in the page, polite, and visually hidden while there is no search.

- **The guided bars filter as the open board does** (`filterBoardEntries`),
  through what the reader may read: in Brainstorm the cards their reader can
  read (`canReadCard`), in Group and Vote every card, as those phases show
  every card. The entries kept in view (a held card, a card being edited or
  written, a group whose title was focused) are the board's rules. A card is
  held to group it or, in Brainstorm, to move it to another column
  (`movingItem`): either way it stays in view with its own control, the way
  to put it down, while the columns offer it a place. The order stays the
  phase's own: the sort is the open board's alone.
- **Each phase starts with no search** (a layout effect on the phase, before
  paint): carried from Vote into Discuss, or from a board into a guided
  phase, it would hide cards there that nobody asked to hide.
- **A card written during a search stays in view**, uncounted, until the
  search changes (`keepWrittenCardInSearch`, through `searchKeptTicketIds`).
  It used to leave its writer's screen as it was added, one of the open
  board's stated residuals, which this closes on every board.
- **The Discuss step's own search** (`topicMatchesSearch`): a topic is found
  by its title or, for a group, by the text of any of its cards; the topic in
  focus stays in view, uncounted; the set-aside heading shows only when a
  topic set aside is found. Local to `DiscussPhase`, gone with the phase.

Stated residuals:

- **During a rolling update, an older client ignores the three settings**: its
  participants can finish with votes left, and its Discuss lists every topic,
  with no heading, and opens on topic 1. It keeps the fields as they are (a
  client writes back the whole session it holds), so nothing is erased. An
  older pod does not protect them: until every pod runs this release, a
  participant's blob that changes them is not put back.
- **An older client does not know `voteRound`**: a vote or a finished mark of
  its own still unconfirmed when the facilitator resets is re-sent once, as a
  lost write, and comes back after the reset, until its claim expires.
- **The reset's confirmation counts the votes the facilitator's screen
  holds**: a vote placed while the dialog is open is counted as it arrives,
  and one still in flight when "Reset the votes" is pressed is taken back by
  the reset's own re-application (it lands before the round, or is refused
  after it).

The guards: `__tests__/voteOptions.test.ts`, `discussScope.test.ts`,
`topicSearch.test.ts` (the rules), `voteResetMerge.test.ts` (the ledger:
the claim, the re-application, the confirmation, never below the server's
round, the expiry and the role handed on, the facilitator's own vote and mark
placed after their unconfirmed reset kept over it, a teammate dropping their
own vote and mark, an ordinary race still re-sent, an older state from before
a seen reset ignored whole, the settings claimed),
`sessionGuardRestore.test.ts` (*protects the board options and the round of a
vote reset*), `sessionBoardOptions.test.tsx` (the checkbox, the waiting
button and its words, the reset's dialog and its one write, the open board's
reset, the guided search in each phase, the card held to move kept in view,
its clearing at a phase change, the focus on entering Discuss),
`discussBoardOptions.test.tsx` (the select, the heading and the chips, the
numbers kept, the topic search, French),
`sessionOpenBoard.test.tsx` (the search cleared at a phase change) and
`e2e/board-options.spec.ts` (two browsers: the setting and the reset reaching
the participant, the topics set aside, both searches, and the axe audit of
the three new states).
