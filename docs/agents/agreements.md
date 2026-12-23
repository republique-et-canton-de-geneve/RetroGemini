# Team agreements

> Part of the agent guide, moved out of `AGENTS.md` so that it is read when its area is touched, not loaded into every session. A section named in italics elsewhere (*Avatars*, *The look*, *Jira*…) is a file of this folder: the index in `AGENTS.md` says which.

A team keeps its working norms as **team agreements**: added on the Dashboard
or during a retrospective or a health check, proposed there by anyone with a
straw vote, accepted or rejected by the facilitator, and put in front of the
team again by every later session.

| Piece | Where |
|---|---|
| The rules both sides share (text, ids, votes, numbers, what a session shows) | `utils/agreements.js` |
| The routes, the only writers of the team's list | `server/routes/teamAgreementRoutes.js` (registered from `registerTeamRoutes`) |
| The client calls | `services/agreementsApi.ts`, through `dataService.writeAgreements` |
| The Dashboard's Agreements tab (after Actions) | `components/dashboard/agreements/` |
| The panel and the lists in the steps; the tool's writes (`useAgreementsTool`) | `components/session/agreements/` |
| An agreement's number, on every screen, the Dashboard's included | `components/session/agreements/AgreementNumber.tsx` |
| The side panel's rail and drawer, the header's button and the dialog, shared with polls and kudos | `components/session/tools/`, `components/session/SessionPanelRail.tsx` (see *Session tools*) |
| The straw vote: the action proposals' own vote control | `components/session/ProposalVoteButtons.tsx` |
| The own-change ledger slices | `components/session/agreements/agreementLedger.ts`, called from `mergeRemoteSession.ts` |
| The types | the end of `types.ts` (`TeamAgreement`, `AgreementProposal`, `SessionAgreementFields`) |
| The strings | `i18n/locales/{en,fr}/agreements.ts` |

## The data

- **The team record's `agreements` list is the truth** for accepted agreements:
  `{ id, text, createdAt, updatedAt?, archivedAt?, source?, requestId? }`, where `source`
  is `{ kind: 'retrospective' | 'healthcheck', id?, name, proposalId? }`, the
  session it came from as it was named then (and the proposal, when it was
  one), and `requestId` the id of the add that made it (below). A text is one
  line of at most 280 characters (`cleanAgreementText`);
  a source's name one line of at most 200 (`cleanAgreementSourceName`), cut
  whole: half an emoji, a lone surrogate or a control character would make
  PostgreSQL's `::jsonb` refuse the whole team record, and a session id holding
  one is refused (`400 invalid_request`), since it is stored as the source's id;
  at most 50 agreements are in force and 200 stored, because every session in
  progress carries a copy of the ones in force.
- **A session holds three optional fields**, the same in a retrospective and a
  health check (`SessionAgreementFields`):
  - `agreementProposals` — `{ id, text, authorId, createdAt, votes? }`, the
    proposals made in it, each person's straw vote (`up`, `neutral`, `down`,
    the action proposals' three) keyed by their id. **Anyone** writes their own
    proposal and their own vote, through the session as they write a card.
  - `agreementDecisions` — `{ [proposalId]: { status: 'accepted', agreementId } | { status: 'rejected' } }`.
    **Facilitator-only** (`sessionGuard.js`). A rejected proposal stays in the
    list, struck through and said in words ("Rejected"); the facilitator can
    reconsider it (the decision is removed).
  - `teamAgreements` — the session's copy of the team's list: the agreements
    in force and the archived ones that session produced
    (`sessionAgreementMirror`). **Facilitator-only**, and written by the
    server.
- **Where a session reads them** (`shownAgreements`): its copy when it has one,
  else the viewer's copy of the team (loaded when they joined). A session that
  no agreement was written during has no copy, so each person sees the list as
  their team copy holds it — fresh at join, since the facilitator's Dashboard
  writes through the routes and a participant loads the team when joining.
- A proposal is **accepted** when its decision says so or when an agreement in
  the list names it (`proposalDecision`): the team list is the truth, the
  decision only says it sooner.

## The numbers

Each agreement in force carries a **number** (56.0, asked by the product
owner), so the team says "agreement 3" instead of reading it aloud. It is the
agreement's place among those in force, in the list's order
(`agreementNumbers`, `utils/agreements.js`): **derived, never stored**, so
there is nothing to sync, to migrate or to merge.

- **The same number on every screen**: the Dashboard's tab, a session's
  agreements, the Open Actions reminder, and the agreements a session
  accepted, which carry the team's number, never their own count. A session's
  copy leaves out only archived agreements (`sessionAgreementMirror`), so it
  numbers the others alike. The Dashboard draws a copy of the team, and its tab
  asks for a fresh one after each write (`onRefresh`): without it, the tab
  opened again listed and numbered the agreements as they were before.
- **An archived agreement has none**: the agreements' icon takes the number's
  room, on the Dashboard and among the agreements a session accepted. A
  proposal has none until it is accepted.
- **No gap is kept.** Archiving or deleting an agreement moves the next ones
  up; restoring it gives it its place back. A number names an agreement while
  the team talks, not for good: nothing refers to an agreement by its number.
- `AgreementNumber` draws it: a pale rounded square, told apart from a Discuss
  topic's solid one and a proposal's round black chip, kept beside the text
  while it is edited. A screen reader hears "Agreement 3", the digit alone
  hidden from it, and the same words are its tooltip.

## Who writes what

- **The routes** (*API*) are the only writers of the team's list: add, edit
  the text, archive, restore, delete, one `atomicTeamUpdate` each, decided
  against the record under the lock. `/update` ignores the list
  (`OWNED_LIST_FIELDS`); the routes that persist a whole session never touch
  team-level fields; the team merge and the one-team restore handle it
  explicitly (below).
- **Who may call them** (`mayWriteAgreements`). The facilitator seat takes
  every action: the team password, or a session token minted by the password
  or by a facilitator's single sign-on link (`via` `team-password`, or `sso`
  whose `role` claim is not `participant`; *Single sign-on*). With an
  invitation link or a participant's single sign-on link (read as
  `sso-participant`), the member the session names as its facilitator (51.0)
  only **adds**,
  from that session (an agreement of their own or a proposal they accept): the
  request names `sessionId` and the actor, the record's entry for that session
  must name the actor as its `facilitatorId`, and the actor must be on the
  roster. Editing, archiving, restoring and deleting stay the seat's: that
  entry is written by any team token (the routes that persist a session store
  a new entry as the client sends it), so it proves less than the seat does,
  and the list it would open is the whole team's, past sessions' agreements
  included. An invitation link never acts for the team's own facilitator.
  Anyone else is answered `403 agreements_forbidden`, and the screens say
  "Only the facilitator can change the team's agreements".
- **Not a privileged action** (*Audit trail*): an agreement is team content,
  like a template, an action or a member's name. No security event.
- **After each write, best-effort**, the route gives the new list
  (`teamAgreements`) to the session the request named and to the newest ten
  in progress of each kind (`sessionsToTell`: counted together, ten
  retrospectives a record still held in progress took every place before a
  running health check), through `liveSessionPatch`; an acceptance also
  writes its decision into the session it came from. So a participant sees an
  agreement the facilitator adds on the Dashboard during a live session, and
  sees a proposal accepted the moment it is. The facilitator's own client then
  puts the answered list (and decision) into its session too, so the next write
  it sends carries them rather than an older copy.
- **The facilitator accepts through the add route** with the proposal's id: a
  proposal accepted twice (a retry, two clicks, two tabs) answers the first
  agreement and writes nothing.
- **An add is made once per request id.** The client re-sends a write whose
  answer it lost (`postAcrossRolloutFor`: a dropped connection, a 502 while a
  pod restarts), and the first one may have landed. So `writeTeamAgreements`
  gives each add a `requestId` of its own (`newAgreementRequestId`, `req_` and
  16 url-safe characters), which every re-send of it carries; the route answers
  the agreement already made with that id and writes nothing, even at the limit.
  A delete of an agreement already gone answers the list, for the same reason;
  edit, archive and restore change nothing when sent twice.
- **Rejecting is a session write** by the facilitator (`agreementDecisions`),
  guarded by the server like the phase.

## In the session (one behaviour for both types)

- **Where the session shows them** (*Session tools*): from lg in the side
  panel's drawer, from the rail's Agreements button, for everyone; below lg
  through the **session tools button** in the header (`SessionToolsButton`,
  written once and placed by `SessionHeader` through its `toolsButton` slot
  and by the health check's header), which opens the **session tools dialog**
  (`SessionToolsDialog`, a `ModalDialog` portalled to the body: the headers
  are stacking contexts), "Session tools", whose first tab is the team
  agreements' ("Agreements", one word so that the three tabs fit a 320px
  phone), then Polls and Kudos. The dialog takes a list of tools and draws a
  tab strip (WAI-ARIA tabs, arrow keys) only when it holds more than one; with
  one it is named after it. A card's tools open it on the card's words, the
  agreement's field filled (*Session tools*, *Tools from a card*). Where the
  header's button is drawn is measured by the header-fit checks of
  `e2e/i18n.spec.ts`:
  - below lg, for everyone: the facilitator accepts, rejects and adds in its
    dialog, and below lg nothing else opens it. A facilitator's header also
    carries the invite button and the timer's play, so there their
    participants' count gives way below 360px and their own avatar below
    440px (*Avatars*; the Dashboard's top bar offers it at every width). The
    check measures 320, 360, 400 and 440px, the narrowest width of each step,
    where it has the least room (13px to spare at 360px in DejaVu Sans), and
    opens the dialog at 320px;
  - from lg it is not drawn: the rail opens the agreements, and the phase bar
    needs the header's width there (the button cost it 22px at 1280px in
    French);
  - from md to lg it steps aside while the sync chip says something other
    than "Live" (offline, signed out, not saving): the chip's label takes its
    room there (25px at 768px in French), the full-width banner under the
    header says what is going on, and nothing can be written meanwhile. It
    comes back with "Live".
- **News** (*Session tools*, *News*): a proposal someone else makes, a
  decision the viewer has not seen and an agreement added since they first
  opened this session (never those the team already had) are counted on the rail's Agreements button and
  the header's badge until the agreements are on screen; a proposal someone
  else makes is also said in the live region ("{name} proposed an agreement:
  {text}", nobody named in an anonymous session).
- The panel (`AgreementsPanel`): the agreements in force, numbered; a field
  to **add** (the facilitator) or **propose** (anyone else); the proposals,
  each with who proposed it (never in an anonymous session, for anyone, the
  facilitator included: `isAnonymousSession`), its state in words (waiting, accepted,
  rejected), the straw vote (`ProposalVoteButtons`, the action proposals' own
  control, named as a group: its three buttons, wording and look, each named
  with its count and `aria-pressed`, the same choice again taking the vote
  back) and, for the facilitator, Accept and Reject (named after the
  proposal). Offline, proposing and voting wait, and the panel says so.
- **The steps.** A retrospective's Open Actions step shows the agreements in
  force under the actions, as a reminder to read them again
  (`AgreementsReminder`); its Review step, and a health check's review, list
  the agreements this session accepted (`AgreementsAcceptedHere`). Both draw
  nothing when there is nothing to list.

## Realtime and the own-change ledger

Each person's proposals, votes and the facilitator's decisions survive a healed
snapshot (*Realtime*): `registerOwnAgreementChanges` claims a slice per own
vote (`agreementVote:<proposalId>`), per own new proposal
(`agreementProposal:<id>`) and per decision (`agreementDecision:<id>`), from the
single `updateSession` choke point of both screens; `mergeOwnAgreementChanges`
re-applies a claimed slice over a broadcast that lacks it (a withdrawn vote
included), until the server agrees or the claim expires, and never touches
anyone else's entries. The decision claims end with the role, as
`FACILITATOR_ONLY_KEYS` do (`dropAgreementDecisionClaims`, in the merge of
both session types): the server refuses the field from a non-facilitator, so a
kept claim re-sent a refused value, and while sync is stalled the hold that
keeps a refused write's claims alive (`holdOwnStateWhileRefused`) never let it
expire. The viewer's own votes and proposals are everyone's to write and stay
claimed.

## Merge, restore, backups

- **Team merge** (*Team merge*): `agreements` is a known key and a collection
  (a value that is not a list refuses the merge, `422 source_needs_repair`).
  The merged team holds **both** teams' lists, the main team's first, each
  agreement naming its session by the merged team's new id for it
  (`mergedAgreements`, through `retroIds` and `checkIds`); one whose session
  the team no longer holds keeps the session's kind and name and loses the id;
  an id the main team already uses is minted again. A session's proposals
  follow their authors and voters through the member map, and its copy of the
  team list is dropped (it was one source's view; the merged sessions read the
  merged list). The invariant counts them; the report counts them
  (`agreements`). The content digest has an `agreements` part **only when the
  team has some**, so the digest of every team signed before this release is
  unchanged; a change is named in the console's deletion dialog as "the team
  agreements".
- **One-team restore** (*Team restore*): agreements are the team's work, so they
  come back with the backup like the templates (not in `KEPT_FROM_CURRENT`); a
  value that is not a list is refused (`TEAM_LISTS`).
- **Backups** carry the record whole, agreements included, and a whole-store
  restore puts them back (`__tests__/archiveContract.test.ts`).

## Rolling updates

All fields are new and optional; none changes meaning.

- A pod of the previous release does not serve the routes: the client retries
  an older pod's HTML 404 for about seven seconds (`postAcrossRolloutFor`), then
  the screen says the agreement could not be saved.
- Its `/update` spreads unknown fields onto the record, so an `agreements` list
  sent there would replace the stored one. This release's client never sends
  it; an older client does not know it. **Residual:** a hand-made request to an
  older pod could replace the list during the rollout.
- Its session guard does not know `teamAgreements` and `agreementDecisions`:
  **residual:** during the rollout, a participant's write through an older pod
  could change them (the next agreement write puts the copy back; a forged
  decision only changes what the session shows, never the team's list).
- An older client keeps the new session fields it does not know when it writes
  a whole session (it sends the blob it holds), and its merge takes the
  broadcast's values, so it never erases a proposal or a vote; it only does not
  show them. Its stale copy of the session can carry an older
  `teamAgreements` only if it is the facilitator's (the guard puts the field
  back for anyone else).
- An older pod's team merge carries `agreements` as an unknown key: the main
  team's list only. **Do not merge teams that both hold agreements while such a
  pod serves the console.**
- A session started by an older client has no copy of the list until the first
  agreement write; until then each person sees their own team copy.

## Stated residuals (not only during a rollout)

- Identity is self-asserted (decision D2): a participant holding an invitation
  link can claim the id of the member a session names as its facilitator, or
  name themselves in a session entry they write, and add agreements from that
  session, as they could drive the session itself; they cannot change or
  delete one. A participant who signed in with single sign-on is told apart
  by the `role` claim `/api/auth/oidc/enter` signs in their token; an `sso`
  token of the release before names no role and opens the seat until it
  expires (seven days; *Single sign-on*, *Zero downtime*). The other team
  routes do not tell the door apart at all.
- The session's copy can stay **one write behind**, its numbers with it. Two
  agreement writes close together (two facilitator seats, the Dashboard in
  another tab) each patch their own answered list into the sessions in
  progress, and the facilitator's client writes the list it was answered:
  whichever lands last wins, the older list included, and a patch that meets a
  conflict is retried after the other has landed. A reload does not put it right (the copy is part of the
  session); the next agreement write does. The team's list, which the
  Dashboard shows, is never affected. Ordering the copies needs a revision
  that increases with each write whatever pod makes it: a stamp stored on the
  team record and kept by `/update`, the team merge and the one-team restore,
  and a facilitator-only session field; a clock alone inverts under the
  skew between pods.
- A closed session keeps the copy it had when it closed: revisiting it later
  shows the agreements, and their numbers, as they were then, including one
  archived since.
- The Dashboard's tab is its eighth, with Insights: the eight French tabs take
  about 1081px since the tabs were tightened (`px-2.5`, `gap-1.5`; *Insights*),
  so the strip fits from 1152px, where the dashboard stops growing, and
  scrolls sideways below it (`e2e/no-stray-scrollbars.spec.ts`). A ninth tab
  would not fit.
- From md to lg the header's button steps aside while the sync chip says
  something other than "Live" (see *In the session*); a viewer there opens the
  agreements again once the connection is back.

## Guarding tests

- `__tests__/agreementsRules.test.ts` — the shared rules, and the numbers (the
  same from the team's list and from a session's copy of it, no gap kept).
- `__tests__/teamAgreementRoutes.test.ts` — the credential rule (password,
  `team-password` and `sso` tokens; an `sso` token whose role is `participant`
  refused like an invitation link, one without a role, from the release
  before, accepted; an invitation link refused unless it is the session's
  named facilitator, and then for adding only), validation, the
  limits, each route, the idempotent acceptance, an add made once per request
  id and a delete sent again answered with the list, a session id PostgreSQL
  could not read back refused, the source name cut whole and
  cleaned, the live patch of the sessions in progress (a running health check
  told whatever retrospectives a record still holds in progress), and
  `/update` ignoring the list.
- `__tests__/agreementSessionGuard.test.ts` — the two facilitator-only session
  fields.
- `__tests__/agreementLedger.test.ts` — own votes, proposals and decisions
  through a healed snapshot, in both session types, and the decision claims
  dropped when the role ends.
- `__tests__/teamMerge.test.ts` (*team agreements*), `__tests__/teamRestore.test.ts`,
  `__tests__/archiveContract.test.ts`.
- `__tests__/agreementsApi.test.ts` — the client: the route's refusals final,
  anything else retried across a rollout, each add's own request id carried by
  every re-send, the answered list in the cache.
- `__tests__/dashboardAgreementsTab.test.tsx`, `__tests__/sessionAgreements.test.tsx`
  (each list's numbers, read in words in both languages and measured, none on
  an archived agreement or a proposal, the Dashboard's right when its tab is
  opened again after a write; the agreements tool, proposals, votes,
  decisions, nobody named in an anonymous session of either type, the straw
  vote drawn by the action proposals'
  control, a proposal said in the live region); the header's button below lg
  and its news in `__tests__/sessionTools.test.tsx`, the rail in
  `__tests__/sessionSidePanel.test.tsx`; the facilitator's count and avatar in
  `__tests__/sessionHeaderLook.test.tsx`, `__tests__/healthCheckLook.test.tsx`
  and `__tests__/avatarScreensWiring.test.tsx`; the Dashboard's tab count in
  `__tests__/currentItemState.test.tsx` and `__tests__/dashboardLook.test.tsx`.
- `e2e/agreements.spec.ts` — the Dashboard tab, a retrospective with a
  participant (propose, vote, accept, reject, add, in the side panel's
  drawer; the Open Actions reminder, the Review list) and a health check,
  each list with the team's numbers;
  five axe states (`dashboard-agreements`, `agreements-delete-dialog`,
  `session-agreements-participant`, `session-agreements-facilitator`,
  `retro-open-actions-agreements`). The header-fit checks of `e2e/i18n.spec.ts`
  measure the headers with the button: in view at every width below lg,
  not drawn from lg (the rail's words measured there), stepped aside for the sync chip from
  md to lg, the facilitator's count from 360px and avatar from 440px, a
  participant's header at 320px, and the dialog opened by a facilitator at
  320px in both session types; `e2e/no-stray-scrollbars.spec.ts` measures the
  eight tabs' strip and the facilitator's avatar band from 440px.
