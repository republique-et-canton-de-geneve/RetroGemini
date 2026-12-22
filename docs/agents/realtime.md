# Real-time Events (Socket.IO)

> Part of the agent guide, moved out of `AGENTS.md` so that it is read when its area is touched, not loaded into every session. A section named in italics elsewhere (*Avatars*, *The look*, *Jira*…) is a file of this folder: the index in `AGENTS.md` says which.


| Event | Direction | Description |
|-------|-----------|-------------|
| `join-session` | Client→Server | Join a retrospective/health check. **Authenticated**: the payload must carry the team `sessionToken` the client already holds after login, and that token must be minted for the team owning the session (checked against the persisted session's `teamId` before the socket enters the room, so a refused join leaks no state and receives no roster). A session that does not exist yet cannot be team-checked here; the first `update-session` is instead bound to the credential's team — the one the socket held when the write arrived, so a revocation landing while the write is in flight cannot unbind it — so one team's token can never seed a session claiming another team's id. `syncService` reads the token at emit time, so the automatic re-join after a reconnect (rolling update) presents the current credential. **Decision D3b:** a token a password change revoked, or one whose team was deleted, is refused (`join-denied` with a `cause`), and the socket leaves any room it was in; when the team's session epoch cannot be read (a database outage) the join is accepted on the token's signature and re-checked by the periodic sweep, but a corrupt epoch row is refused. The payload carries a `joinId` (`[A-Za-z0-9_-]{1,64}`, else ignored), echoed in a denial, so the client can tell the denial of an earlier join from its latest one; a client from before it sends none and is sent none. A client re-joins its session when its token changes (the password change made there, a token adopted from another tab), and when its person renames themself (48.0): the same session again under the new name, never a leave first, so nobody sees them go and come back and the writes still queued are kept (`useSessionJoinName`; the server takes the new name for the socket, broadcasts the roster and sends `member-joined`, see *Avatars*, "Your own name") |
| `join-denied` | Server→Client | The join was refused (`unauthenticated` — no/invalid/expired token; `forbidden` — valid token for another team). Retrying cannot help, so `syncService` surfaces it and the session components pause editing instead of leaving the UI looking live while nothing syncs. **Decision D3b:** `{ sessionId, reason, cause?, joinId? }`, with `cause` `session_revoked` (a password change revoked the token) or `team_not_found`; the server also sends it, `reason: 'unauthenticated'` and the join's `joinId`, to a joined socket it **cuts** — out of its room (the others get `member-left`), still connected, so nothing reconnects and every later write is refused `not-joined`. `syncService` ignores a denial naming an earlier `joinId`, resolves `session_revoked` like a `401 session_revoked` (re-join when its token changed since, else revoked: no join, writes held, the shared `useSessionRevoked` banner) and passes every other denial to its subscribers. An older server sends neither field and is read as before |
| `team-sessions-revoked` | Server→Server | Decision D3b. `{ teamId }`, sent with `io.serverSideEmit` by the pod that changed a team's password (when a cross-pod adapter is active) before it cuts its own sockets — the rotation has committed and every pod reads the epoch again, so the others never wait on this pod's sweep. Only a hint: every pod re-reads the team's epoch and cuts the sockets whose token it revokes, so a forged, late or duplicated event cuts nothing current. A 40.x/41.0 pod has no listener. A pod that misses it still cuts within a minute: each pod re-checks its joined sockets every 60 s (`REVOCATION_SWEEP_MS`, a constant), which also covers the joins accepted unverified during an outage, and on `sessions-invalidated`. **No join can stall a sweep.** A sweep waits only for the joins in flight to *decide* (`joinAuthInFlight`, settled once the socket's claims are set, or when the join is refused or throws), never for their roster read or last-connection write, and at most 5 s for all of them together (`JOIN_AUTH_WAIT_MS`); an undecided socket is left to the next sweep. The periodic sweep schedules its next tick before each run, so one run stuck on a query that never answers cannot stop the ones after it |
| `leave-session` | Client→Server | Leave current session |
| `update-session` | Bidirectional | Sync session state. The server runs an optimistic compare-and-swap on the session `_rev`: a write built on a stale revision is **rejected** (not persisted, not broadcast) so an out-of-date client blob cannot clobber newer state; the rejected sender is sent the authoritative state instead. `syncService` stamps outgoing writes with the revision of the state they were built on (an artificially raised stamp would let stale content overwrite newer state), and on `session-ack` it synthesizes the acked blob back to the app so the local revision stays current. When a healing snapshot lacks the user's own recent data, the session components' merge (`components/session/mergeRemoteSession.ts`) re-applies it (own votes, happiness/ROTI, proposal votes, ratings, unconfirmed ticket/proposal creations, and the add-only collections the healed state lost: open/history action snapshot entries and `invitedUsers` — those are only ever *added* to during a session, so a missing entry always means a lost write race, not a removal; without the `invitedUsers` merge a losing invite write silently erased the "waiting to join" list) and schedules a jittered re-send, so a lost optimistic-concurrency race costs a round-trip instead of losing the user's action. **Re-applying own data is gated on the own-change ledger, and that gate is load-bearing** — see *The own-change ledger* below. The server also enforces **role-based authorization** (`server/services/sessionGuard.js`): a write from a non-facilitator (role resolved server-side from the team roster and, since 51.0, from the member the session names as its facilitator: `sessionRoleOf` in `utils/sessionFacilitator.js`, decided on every write from the stored state, never cached — the socket caches only the team role) that changes facilitator-only fields — `phase`, `status`, `name`, `date`, `columns`, `icebreakerQuestion`, `speakerDraw` (who answers the icebreaker next, *Content library*), `discussionFocusId`, `reviewSummary`, template structure (including `templateLanguage`), `nameIncrements` (which numbers of the name go up in the next retro's proposed name, `utils/sessionName.ts`), `facilitatorId` (who facilitates this session, 51.0, *Session-shared*: the member it names may change every facilitator-only field, the team's facilitator only this one while it names someone else — to take the role back or hand it on — and a value that is not a member id is put back for every writer, the facilitator included, before the guard: `keepValidFacilitatorId`; one already stored reads as absent to the guard, so the next write drops it and nothing writes it back), and the reveal/vote/timer-allocation settings, plus *adding* an id to `leftUsers` (removing one stays open: every client clears a reconnecting participant's mark) — is **never applied, and never costs the rest of the write**: the server puts those fields back to their stored values (`restoreProtectedFields`), saves the rest through the same compare-and-swap, and sends the saved state to the sender *before* its `session-ack` (so the ack synthesizes nothing the server did not store). Only a write whose sole changes were facilitator-only is healed without a save. Every write, the facilitator's included, also has the date of each participant's name vouched for (48.0, `server/services/participantNameGuard.js`): a participant's `nameAt` stays only when the stored session already holds that entry with that name and date (the own-name route's patch), or the team record's row for that member does (one summary read, only for such an entry, and none of it on a read failure); any other date is dropped and the name kept, before the save and so in degraded mode too, and the sender is sent the saved state before its ack, as for a restored field (see *Avatars*, "Your own name"). Refusing the whole blob is what destroyed a participant's cards in incident ISS (2026-10-12): one drifting field — a title renamed on the Dashboard — took every card down with it, the client re-sent it about three times a second, and each unconfirmed card left the author's screen when its 60 s pending entry expired. The guard runs after a stale pre-check, so a racing write is reported as stale rather than unauthorized; that heal is built from the **freshest** state: the database row when another pod wrote past this pod's cache, the cache when degraded mode left the database behind it, compared *after* the read so a write accepted meanwhile is not lost; the cache only ever moves forward. Restoring is reserved for a sender the roster **confirms** as a participant: when the team record cannot be read to establish the role, the write is refused whole as before (reason `protected-fields`, a heal, nothing saved), so a facilitator's gesture is never split into a saved half and a dropped half. Timer runtime fields (`timerRunning`, `timerSeconds`, `timerStartedAt`, `timerAcknowledged`) and `participantsPanelCollapsed` stay writable by every client because all clients legitimately sync timer expiry, alarm acknowledgement and the panel toggle — in retrospectives and health checks alike, which share one timer (see *One timer* above). `teamId` is immutable for everyone. If persistence fails, the same compare-and-swap runs against the in-memory cache (degraded mode) so live collaboration continues through a database outage without ever letting a stale blob be broadcast. **Known residual, kept on purpose:** `loadSessionState` returns `null` on a database error, so a pod whose cache does not hold the session (a pod started during the rollout, an LRU eviction) has no baseline during an outage, and the write is then accepted unguarded, facilitator-only fields included. The same holds when the pod's only baseline is a cached copy **older than the write itself** (the database read failed): restoring from it would put stale facilitator values into a newer write and broadcast them to the room, reverting a phase change everyone had already seen, so the write is accepted as sent and the unchecked fields are logged. Refusing every write on that pod for the whole outage was judged worse (maintainer decision, 2026-10-12: continuity over the guard in that window). Before any of this, a cheap top-level shape check (`validateSessionUpdateShape` in `socketHandlers.js`) drops blobs that are not plain objects, claim a different session id, or carry a non-finite `_rev` (which would otherwise poison the revision counter through `Number()` coercion). An optional per-socket token-bucket throttle (`SOCKET_UPDATE_RATE`/`SOCKET_UPDATE_BURST`, disabled by default) caps how many writes one client can drive through the DB + broadcast path; a throttled write is healed from cache, never dropped. **No write goes out before the join on the same connection**: `syncService` holds a write queued before (or without) a `join-session` and sends it right behind the join. A fresh page load used to flush its first write on a socket that had joined nothing, which the server dropped with no heal (`update-session received but socket has no sessionId`). Refusal warnings are coalesced per socket and reason (`server/services/logCoalescer.js`): 409 identical lines flushed the 1000-entry log ring during incident ISS and erased its beginning |
| `session-ack` | Server→Client | Acknowledges an accepted `update-session` with its new authoritative `_rev`, so the sender (which does not receive its own broadcast echo) learns the revision advanced. **An ack must be answered with the blob it actually accepted.** The server stores `rev+1` only when the stamp equals the stored revision, so an ack at `R` answers the oldest write the client sent stamped `R-1`; `syncService` keeps a queue of unanswered writes to find it. Holding only the *last* outgoing blob is wrong whenever two writes are in flight — the ack for the first then synthesized the second, telling the app the server held content it had never accepted. The second write is rejected as stale moments later and healed to the first value, and because the app was told its write had landed, the own-change claim protecting it was dropped and the user's newer edit vanished with nothing reporting a problem. The queue is cleared on disconnect: a write whose ack died with the socket can never be matched, and the re-join snapshot carries whatever did land |
| `session-update-refused` | Server→Client | Sent to the writer right before every heal, and when a write arrives on a socket that has joined nothing: `{ sessionId, reason, fields?, rev? }`, `reason` one of `stale`, `protected-fields`, `immutable`, `malformed`, `not-joined`, `throttled`. Clients from before it ignore it. `syncService` reports sync health (`onSyncHealth`) from **re-sends, not refusals**: a write the merge re-sends because the user's own data is missing from the server is flagged (`updateSession(s, { resend: true })`), and health turns **`stalled` once 5 or more re-sends, the first at least 10 s ago, have gone unacknowledged while connected**, `ok` again on the next ack, on leave, on a session switch or on disconnect. Refusals alone never stall: every client writes the timer expiry and the participant upsert at the same instant, all but one lose that race harmlessly, and a refusal count turned a passive participant's screen red in review. From the fifth re-send it backs re-sends off (`getResendDelayMs`, 400 ms doubling to 5 s); on `not-joined` it re-joins (at most once per 2 s). Health is updated before the `onUpdateRefused` subscribers run. Nothing in the ISS loop told anyone that nothing was being saved; `stalled` is what drives the banner (see *One "not saved" banner*) |
| `member-joined` | Server→Client | User joined notification |
| `member-left` | Server→Client | User left notification |
| `member-roster` | Server→Client | Current participants list. Rebuilt (via a cross-pod `fetchSockets()`) and rebroadcast to the room on every join/leave, but **coalesced** behind a debounce window (`ROSTER_BROADCAST_DEBOUNCE_MS`, default 250ms) so a reconnect stampede after a rolling update cannot drive one rebuild+broadcast per client (audit R28). The roster is rebuilt at fire time, so the coalesced broadcast always reflects current membership; `member-joined`/`member-left` stay immediate for incremental UI. Set the window to `0` to broadcast synchronously |
| `participant-activity` | Bidirectional | Ephemeral "is typing" cue (Brainstorm ticket / Discuss proposal); broadcast to other clients only, never persisted, auto-expires on the receiver. Only `'brainstorm'`, `'proposal'` or `null` travels (`utils/participantActivity.js` → `toParticipantActivity`), and only from a joined socket with a user id. The server relays any other value as `null`. `syncService` reads what it receives through the same rule and drops an event that names no user, because a pod from before 43.0 relays raw payloads during a rolling update. A peer's `'__proto__'` used to blank every expanded participants panel of the room. The payload keeps its three fields; only the kind is bounded, and the name is what the join carried (`HARDENING_STATUS.md`, H55). From 43.0 the relay and the client drop an unknown kind (it reads as "stopped"): a new kind needs every pod, then every client, to accept it before any client sends it |

### The own-change ledger — one user id is not one client

**A user id identifies a person, not a browser.** Open the invite link twice —
two phones, a laptop and a phone, a duplicated tab — and one participant is two
clients writing under the same id. Every "the local value wins for my own data"
rule in `mergeRemoteSession.ts` has to survive that, and the naive form does
not.

The merge cannot tell the two readings of a difference apart from state alone:
*"the server healed my write away"* and *"another client of mine is ahead of
me"* look **identical**. Reading it only the first way is what produced the bug
this ledger was added for: during Discuss, one browser clicked "Move On", the
other browser read the incoming vote as its own lost write, removed it and
re-sent; the first browser re-added it and re-sent; and the facilitator watched
`1/5 voted to move on` flicker to `0/5` and back every few hundred milliseconds
until the participant clicked in *both* browsers. Nothing in the UI named a
problem, and nothing could: both clients were behaving exactly as designed.

So the merge takes the missing signal from this client's own history instead:
**did I make this change, and is the server still unaware of it?**
`registerOwnRetroChanges` / `registerOwnHealthCheckChanges` claim a slice when
the local `updateSession` actually changed the current user's value for it, and
the merge re-applies a slice only while its claim is live, dropping the claim as
soon as an incoming state agrees (the write landed). A client with nothing
outstanding therefore takes the server's word for its own data — which is how
the second browser learns what the first one did.

Rules when you touch it:

- **Register from `updateSession`, never from a handler.** Both session
  components diff the state the updater was built on against the state it
  produced, at their single write choke point, so no call site can forget to
  declare its own write and a new own-data field is covered the day it is
  written. Claiming at a call site is how the next slice quietly regresses.
- **A symmetric own-data rule without the gate never converges.** Add-only
  rules (`invitedUsers`, the action snapshots, pending creations) are safe
  because two clients that only ever add agree in one round. Anything where a
  local *removal* also wins — votes, move-on votes, `finished`, a cleared
  rating — is a ping-pong waiting to happen. Add the gate in the same change.
- **`ownChanges` is required in both merge contexts on purpose.** An optional
  field would let a forgotten call site keep a green suite while production
  either loops again or silently drops every healed own write. TypeScript is
  the guard.
- **Claims are per session and mostly id-scoped, but not all of them.**
  `happiness`, `moodAnswer`, `roti` and `finished` are bare keys, so both components clear
  the ledger when `sessionId` changes; without that a claim from the previous
  retro re-asserts stale data into the next one.
- **The merge runs when the state arrives, never inside a React updater.** Both
  screens hold their session through `useSessionState`
  (`components/session/useSessionState.ts`): the state drawn, and `sessionRef`,
  the newest one held. A write of the viewer's and a state received are both
  worked out on `sessionRef` as they happen, and `setSession` replaces it at
  once. The merge used to run in `setSession(prev => …)`, which React runs when
  it draws: a vote given between a state's arrival and that draw had claimed
  its slice already, and the merge, handed the votes held before it, read the
  server as agreeing and dropped the claim. The vote had lost its race too
  (built on the state still drawn, its revision was old), and the heal took it
  back on the voter's screen, the only one that had shown it: of 180 votes
  given in quick bursts on a development server, four were lost, and none
  since. Neither write nor merge goes back into an updater, and nothing fills
  `sessionRef` from an effect: a member who joins, or a roster, received in the
  same moment is compared with it, and a roster compared with the state still
  drawn wrote the whole session again
  (`__tests__/sessionStateReceivedBeforeRender.test.tsx`).
- **A claim is confirmed by the server agreeing, so the ack must not lie.**
  The whole gate rests on "an incoming state that matches my value means my
  write landed" — which is only true while `session-ack` is answered with the
  blob it actually accepted. See the `session-ack` row above; that queue is
  load-bearing for this ledger, not a detail of the transport.
- **The TTL counts connected time, not wall-clock time.** Its job is to bound
  how long an unconfirmable claim keeps re-asserting itself, and nothing is
  re-asserted while the client is receiving nothing; editing is paused for the
  whole disconnect, so no new claim is made either. `extendOwnChanges` credits
  the offline span back on reconnect. Without it a slow reconnect burned the
  claim and the re-join snapshot then silently overwrote the user's edit. It
  credits the pending creations too (56.1): a card whose write was lost with the
  connection was gone after a cut of over a minute, and the poll or the kudos it
  was written with, a claim, came back without it. The trade is deliberate and
  written at the function: a claim that survives a long reconnect can also
  re-assert a value another client of the same user has since changed — bounded
  here, where before the ledger the local value won unconditionally and forever.
- **A stall stops the clock too, an ordinary refusal does not.** While
  `syncService` reports `stalled`, every refusal (and the transition itself)
  calls `holdOwnStateWhileRefused` through the shared
  `useHoldOwnStateWhileStalled` hook, which keeps each pending creation and
  own-change claim alive for at least another 60 s. In incident ISS the server
  refused every write of one participant, and each card they wrote left their
  own screen exactly 60 s later, one by one, with nothing on screen saying why.
  Holding on *every* refusal was the first version and it was wrong: in a busy
  session lost races never stop, so no claim could ever expire and the TTL, the
  backstop against two browsers of one user fighting, was gone. A stall needs
  10 s of failing re-sends, so a card written just before it still has most of
  its TTL left when the hold starts. Health-check proposals are pending
  creations too (they were not, and a proposal that lost a race was healed away
  with its text already cleared from the input).
- **The server is the authority for every facilitator-only field.** The session
  components never overwrite a field of an incoming state from local data. They
  used to put the cached team record's title on every incoming session, so a
  participant whose cache predated a Dashboard rename re-sent the old title with
  every write — the trigger of incident ISS. A rename now reaches the live
  session through the server (see the `/name` routes).

**The impact-rating slice is the newest instance, and the third of the same
shape.** `actionImpact:<actionId>` joins `proposalVote` and the health checks'
`rating:<dimensionId>` — a per-user, id-scoped value where a local *removal*
also wins (clearing your own rating), which is exactly the ping-pong shape.
The gate is load-bearing rather than decorative: removing it makes eight
convergence tests fail with `clients never converged` after twenty server
writes, the same infinite exchange the Move On bug produced.

**Team agreements add three slices of the same shape** (see *Team agreements*):
`agreementVote:<proposalId>` (a straw vote, a removal winning too),
`agreementProposal:<id>` (an own proposal the server has not shown yet) and
`agreementDecision:<id>` (the facilitator's accept or reject). They are claimed
and re-applied by `components/session/agreements/agreementLedger.ts`, which
`registerOwnRetroChanges`, `registerOwnHealthCheckChanges` and both merges
call, and never touch anyone else's entry (`__tests__/agreementLedger.test.ts`).
The decision slices are facilitator-only, so both merges drop them when the
viewer stops facilitating (`dropAgreementDecisionClaims`), as the retro merge
drops `FACILITATOR_ONLY_KEYS`: the health check's merge learns the role through
its context's `facilitates`.
The session's copy of the team's agreements (`teamAgreements`) is not a slice:
the server writes it through `liveSessionPatch` after every agreement write.

**Kudos and quick polls add six more** (see *Session tools*): `kudos:<id>`
(an own kudos), `poll:<id>` (an own new poll), `pollAnswer:<id>` (an own
answer, a removal winning too), `pollReveal:<id>` (its results shown or hidden)
and `pollControl:<id>` (its close or deletion), both by the poll's author or
the facilitator, and `kudosSwitch` (the facilitator's switch, dropped with the
role by `dropFacilitatorToolClaims`).
`components/session/tools/sessionToolsLedger.ts` claims and re-applies them
from the same calls as the agreements' slices, and never touches anyone
else's entry. A close is final: a broadcast that closed a poll keeps it closed,
and an answer is no longer re-applied to it (`__tests__/sessionToolsLedger.test.ts`).
An answer given on a card, and results shown there (`CardPolls`), are the
same writes through the same choke point, kept by the same slices
(`__tests__/cardPollsBoard.test.tsx`). A card written with a poll or kudos is
one write: a broadcast that lost it gets the card back as a pending creation
and what it carries by its slice. **What goes with a card's deletion is claimed
no more than the deletion**: the poll deleted with its card has no
`pollControl` claim, or a refused deletion brought the card back without its
poll.

**`closedActionsSnapshot` is the one snapshot that is *not* add-only**, and it is
the fourth instance of the gated shape rather than a sibling of the open/history
snapshots. Those only ever grow; this one is edited in place by the facilitator,
so `mergeSnapshotEntries` turned every edit into a fight — each client still
holding the old row re-added it, marked the state divergent and re-sent. It is
therefore facilitator-claimed through the ledger: the facilitator re-asserts a
round the server has not confirmed, every other client never claims the slice and
simply takes the server's word. Plain "incoming wins" is not the alternative — it
breaks the feature outright, because the round is built once in the phase-entry
effect and any write racing that one heals it away for good.

**What the slice is keyed on is load-bearing.** The signature is
`closedRoundSignature`: the ids **and** each row's `impactDeferredBy`. "Rate
later" is a toggle and leaves the row in the list, so a deferral changes no id —
key the slice on ids alone and the facilitator's own toggle is claimed by nobody
and confirmed by everybody, and the next racing write heals it away silently.
Anything else that becomes editable in place inside this list belongs in that
signature too.

**`columnOrder` is the fifth instance, and the narrowest.** The facilitator's
column reorder (Edit Layout) claims the *relative order of the columns both
states share*: `sameColumnOrder` compares that order in both directions, so a
column added or removed elsewhere is not a disagreement, and the re-assertion
puts the incoming columns — titles and styles as the server has them — in the
local order: only the places the shared columns occupy are refilled, so a
column only the server has stays where the server put it. Claiming the whole
`columns` array would have made the facilitator re-assert stale titles over
another tab's rename.

**`reviewSummary` is the sixth instance, and the only one claimed by role.**
The Review step's summary is facilitator-only content (`sessionGuard.js`), and
typing it is one write per keystroke. A keystroke built on a revision another
write has just moved — a Jira batch stamping its keys into the live session, the
timer's expiry, a participant's vote — is refused and healed, and with incoming
winning the heal took that character away for good:
`__tests__/jiraBatchSessionConvergence.test.ts` pinned exactly one lost
character per batch until this slice existed. Three rules:

- **Only the facilitator's client claims it.** `registerOwnRetroChanges` takes
  `{ isFacilitator }` from `Session.tsx` and claims the slice only then: the
  server puts the field back whenever anyone else writes it, and a
  participant's claim would re-assert the refused value at every heal for as
  long as it lived. No summary and an empty one are the same value.
- **Two facilitator browsers converge like any symmetric slice** — the browser
  that typed re-asserts until the server agrees, the other one never claimed
  and takes the server's word. `twoBrowserSessionConvergence.test.ts` drives it
  (*the facilitator typing the review summary from two browsers*).
- **A state older than the one on screen never takes the summary back.** It is
  the one rule this slice adds to the ledger's: with two pods the heal of a
  keystroke (sent by the pod holding the socket) can overtake a broadcast
  another pod sent earlier through the adapter, so the older state arrives
  after the claim was confirmed. Taken as it came, it put the shorter text back
  on screen and the next keystroke re-asserted that — the character lost after
  all. It compares `_rev` only when both states carry one, and re-sends
  nothing: the server already holds the newer text. The other slices have the
  same exposure in principle, but only typing produces a burst of edits to one
  slice fast enough to meet it.

**The facilitator's settings are the seventh instance, claimed by role like
the summary** (`setting:<name>`: anonymity, hidden cards, the colour, voting
off, the hidden count, unlimited votes, the number, one vote per item, the
board options' "Must cast all votes" and choice of the topics discussed,
read through their defaults so an unset choice and "all" are one value, and
the Welcome step's question). Two
clicks in the open board's settings dialog or the Vote bar within one round
trip are two writes from one revision: the server kept the first and healed
the second away, so the second setting reverted — and three presses of the
number's arrow ended one short. Only the facilitator's client claims (the
server puts the fields back when anyone else writes them), and a re-asserted
setting that takes votes back (a lower number, unlimited off, one vote per
item on) takes them back again from the server's votes, through the same
rules as the click (`capVotes`, `keepOneVotePerItem`): the write that lost
carried the cleanup, and the re-sent state would otherwise hold more votes
than it allows. Settings a **phase change** wrote are never claimed: a switch
of type before any card takes the new type's defaults, and entering the board
from Group shows the cards (`recordBoardTypeChange`), in the phase change's
own write. The phase is navigation, where the server wins, so a phase change
that loses its race is healed away whole; claimed, its settings outlived it,
and a guided Brainstorm took the board's defaults — every card shown, as a
board then started (today, voting off and its counts hidden). A number
typed and left for the phase change's button is not one of them:
`updateSession` claims it as a write of its own before the phase change runs.

**The icebreaker's draw is the eighth instance, claimed by role like the
summary** (`speakerDraw`, *Content library*). "Draw a name" pressed twice
within one round trip is two writes from one revision: the server keeps the
first and heals the second away, and with incoming winning the second name
vanished from the facilitator's screen after everyone had seen it. Only the
facilitator's client claims it (the server puts the field back when anyone
else writes it); the slice is the draw read through `readSpeakerDraw`, so a
malformed stored value and its tidied form are one value; and, like the
summary, a state older than the one on screen never takes the draw back.
`__tests__/speakerDrawMerge.test.ts` holds the three rules.

**The facilitator's reset of everyone's votes is the ninth instance, claimed
by role, and the first that changes everyone's data** (`voteRound`,
`components/session/boardOptions/voteResetLedger.ts`, *Session-shared* →
*Vote options*). The reset is one write from one revision: a teammate's vote
landing first had it refused, and the heal put every vote back, since the
facilitator's client claims none of the teammates' votes. So the reset moves
a counter, `session.voteRound` (facilitator-only in `sessionGuard.js`), and
that is what is claimed:

- **Only the facilitator's client claims it**, when its own write moved the
  round (`registerOwnVoteReset`), and it ends with the role
  (`FACILITATOR_ONLY_KEYS`).
- **While the claim lives, the reset is re-applied whole** onto the incoming
  state (`mergeOwnVoteReset`: every vote, every finished mark, the round put
  back to the facilitator's), and re-sent. A state at the claimed round or
  past it settles the claim: the round is never taken back below the
  server's.
- **What the facilitator placed after their own reset is kept over it**
  (`ownVoteResetPending`, read without settling the claim): while the server
  is at a lower round, every vote and finished mark of theirs on screen came
  after the reset, which took theirs back too. Their merge neither drops
  those claims nor re-sends them one by one; the re-applied reset puts them
  back and the re-sent state carries them, so a server that then holds the
  round settles them, and one that holds the round without them (another of
  the facilitator's screens reset first) has them re-sent as lost writes.
  Before this, the reset re-applied over them took them back, and the
  re-sent state settled their claims as none: the vote was gone without a
  word. When the server's vote model tightened meanwhile, they follow its
  cleanup, as everyone's votes do.
- **Every other client reads a moved round as votes taken back on purpose**
  (`voteRoundMoved`): its merge takes the server's votes, as when the vote
  model tightens, and drops its own finished claim, as a phase change does.
  Without it, a teammate's unconfirmed vote or finished mark looked like a
  lost write of theirs and came back, re-sent, after the reset. Both ways: a
  newer state at a lower round is the facilitator's own reset that never
  landed, its claim expired or ended with the role, and the server's votes
  replace the ones it took back on that screen.
- **A state older than the one on screen, from before a reset the screen has
  seen, is ignored whole** (`behindSeenVoteReset`, `_rev` compared only when
  both states carry one, as the summary's rule): `mergeRemoteRetroSession`
  returns the state on screen and re-sends nothing. With two pods, a broadcast
  sent before the reset can arrive through the adapter after it. Read as a
  reset, it dropped every claim and put the old votes and round back on
  screen, and the next state moved the round on again, so a vote cast since
  and refused meanwhile was never re-sent. Merged as it came, it would settle
  the claim of a vote cast again on a card voted on before the reset. Ignored,
  it settles no claim, the facilitator's reset included. It holds nothing the
  screen lacks: the state on screen is built on a newer server state, which
  already includes it.

`__tests__/voteResetMerge.test.ts` holds the rules, including an ordinary lost
vote still re-sent between two resets, a vote cast after a reset still
re-sent when a state from before it arrives late, and the facilitator's own
vote and finished mark placed after their unconfirmed reset kept over it. A client from before the
round does not read it, so its unconfirmed claims may be re-sent once after a
reset (*Session-shared*, the stated residuals).

**The opening question adds one slice and one setting** (*Opening question*,
`mood.md`). `moodAnswer` is the viewer's whole `moodAnswers[userId]` entry:
their answers to the questions other than the sprint one, which stays on
`happiness`. It is compared whatever the order of its keys, then claimed,
re-applied and confirmed as `happiness` is
(`components/session/mood/moodLedger.ts`, `__tests__/moodLedger.test.ts`).
`setting:moodQuestion` is one of the claimed settings above, read as the screen
reads it (unset is the sprint question), and dropped with the role. Two
facilitator clicks in the question dialog within one round trip end on the
second question, and the answers of two browsers of one participant converge
(`__tests__/twoBrowserSessionConvergence.test.ts` → *the opening question from
two browsers*).

**The facilitator-only slices end with the role (51.0).** The settings, the
review summary, the icebreaker's draw, the column order, the closed-action round and
the vote round of a reset are re-asserted
only while this user still facilitates the session: `mergeRemoteRetroSession`
drops those claims when the incoming state no longer makes them its
facilitator — the role handed on, or taken back by the team's facilitator
(`facilitates` in its context, `isSessionFacilitator`, *Session-shared*). The
server puts those fields back whenever anyone else writes them, so a claim kept
past the role re-sent the refused value at every heal for as long as it lived,
and showed it on this screen over the new facilitator's choice. The role is
read from the newer of the two states, by `_rev` as the summary's rule: with two
pods, a broadcast sent before the state on screen can arrive after it, and its
facilitator is not the session's now (`__tests__/mergeRemoteSession.test.ts` →
*the facilitator-only slices end with the role*).

`__tests__/twoBrowserSessionConvergence.test.ts` is the guard, and it is a
*convergence* test on purpose: it drives the real loop (server CAS, broadcast,
ack, merge, re-send) between two browsers of one participant and fails when the
exchange does not terminate. An assertion on the final state alone passes
mid-flicker — the bug was never a wrong value, it was a value that would not
sit still.

### The server's own patches of a live session — `createLiveSessionPatch`

What the server writes into a live session after a route has answered goes
through `createLiveSessionPatch` (`server/services/liveSessionRename.js`): a
retro's rename (*API*), a Jira batch's keys (*Jira*), a participant's own name
and avatar, the AI check of an action (below). It is the session compare-and-swap
with a few attempts, and the room receives the saved state. Two rules keep it
from taking back a write the room has already seen:

- **It builds on the freshest state.** In degraded mode (`update-session`
  above) this pod's cache moves ahead of the database row, which keeps the
  state from before the outage until a client writes again. A patch built on
  that row saved the older state under a newer revision, and every write the
  room made during the outage was gone, on the screens too. The patch builds on
  the cached copy when its `_rev` is ahead of the row's (same team only), and
  the compare-and-swap still runs against the row.
- **The cache only moves forward.** A write that moved this pod's copy past the
  patch while it saved makes the patch read again: it never sets the cache back
  nor sends the room a state older than the cache. Degraded mode stamps a write
  it accepts with the copy's revision plus one, so a write accepted while the
  patch saved carries *the revision the save took*: when the copy differs from
  the saved row under that one revision, the patch builds on the copy once more
  (the row is at that revision only through the patch's own save), and saves
  the copy as it is when nothing is left to change on it (the write removed
  what the patch carried), so the row never keeps what the room no longer has.

Stated residuals:

- With several pods, only the pod that accepted the degraded writes holds them
  (the adapter carries the broadcast to the other pods' sockets, not to their
  caches). A patch another pod makes after the outage, before any client has
  written, builds on the row and loses them, as every patch did before 49.0.
- The same revision split also comes from a socket write: degraded mode accepts
  a write into the copy at `R+1` while another client's save, already in
  flight, lands at `R+1` too. `acceptWrite` sets the cache to what the store
  saved whatever the copy holds, so the degraded write leaves the cache (the
  room has seen both). This predates 49.0. Two patches of one session made at
  once on one pod can lose it the same way: only the patch whose save the
  degraded write raced reads the copy again; the AI check sends one patch at a
  time per session, a rename or a Jira key can still run beside it.
- A join takes the copy back to the row: `join-session` sets this pod's cache
  to the row it read and sends the joiner that row. The first join or
  reconnection on the pod after an outage, before any client has written,
  drops the degraded writes from the cache, and a patch made after it builds on
  the row without them. This predates 49.0 (the joiner's own first write, built
  on that row, already took the room back) and is left as it is.

Guarded by `__tests__/liveSessionRename.test.ts` (among others: a write this
pod accepted at the very revision the patch's own save took is kept) and,
through real sockets and a real store, `__tests__/socketActionChecks.test.ts`
(a check claimed before an outage and answered after it keeps what was written
meanwhile).

### The AI check of each action (49.0) — written by the server alone

Every action added in a session — a proposal in Discuss, in the ROTI follow-up
or on a health check dimension, an action the facilitator adds directly —
carries the AI's check of its text in `aiReview`, and **only the server writes
it** (`server/services/proposalReviews.js`; the states, the text key and the
reader in `utils/actionCheck.js`). `actions` is not a protected session field:
every client writes whole actions, so a check a client wrote would be shown to
the whole team as the AI's words. Before 49.0 only the facilitator could ask,
from a button, and an inattentive facilitator let through actions that were
none.

- **The guard, on every `update-session` write, before the save.**
  `keepStoredChecks` gives each action exactly the check the write's baseline
  (the stored state it is compared with) holds for that id while its text is
  the stored one, and drops any other, the facilitator's write included. The
  text is compared whole: the check's `key` is a 32-bit hash, and a crafted
  text that shared the old text's key kept a verdict the AI never gave it. A
  check belongs to one action: an id held twice, in the write or in the
  baseline, keeps none, is never claimed and never filled (each step used to
  pick its own copy, and every later write claimed the second one again). A
  changed check is marked like a
  restored field (`restoredFields` gains `actions.aiReview`), so `acceptWrite`
  answers the sender with the saved state before its ack; the degraded-mode
  branch saves the guarded blob too. The team record never stores a check:
  the full-session persists drop them (`withoutChecks`), so do the
  whole-action route and a team merge (*Data Persistence*).
- **The claim, in the write that makes an action due.** Due: no check, a check
  of another text (`key`, an FNV-1a hash of the normalised text), a `pending`
  claim older than 2 minutes (its pod was restarted, or its run was lost), or a
  `failed` check older than 2 minutes. A write claims at most 10 actions
  (`ACTION_CHECK_BOUNDS.claimsPerWrite`), those it adds or rewords first
  (compared with the same baseline); the others stay due and the next writes
  claim them. A finished session (`status` CLOSED or phase CLOSE, the rule of
  `utils/sessionStatus.ts`) claims only what the write adds or rewords — the
  ROTI follow-up is proposed at Close — and the checks due again, never the
  actions it left unchecked (made while AI or the switch was off, or before
  49.0): its facilitator going back through the phases asks the AI nothing.
  Each claimed action is stamped
  `{ state: 'pending', key, at, claim }` in that same write, so the `_rev`
  compare-and-swap lets one write, on one pod, hold a claim. Nothing is claimed
  while AI is off or the facilitator's switch is (`settings.aiActionReview ===
  false`; absent means on). The AI switch is read only when something is due,
  at most once per 30 s per pod; a super-admin's save of the AI settings makes
  the pod that served it read the switch again (`forgetAiSwitch`).
- **The run, after the answer.** `start` runs each claim the write saved,
  detached, and never throws nor rejects: it builds the action's context from
  the saved state (`buildCheckContext`: its topic, cards and comments, the other
  proposals, bounded by `REVIEW_LIMITS`), asks `aiService.checkAction` within
  90 s — at most 4 runs at once on a pod (`ACTION_CHECK_BOUNDS.runsPerPod`); a
  run that waits more than 30 s for its turn asks nothing and is a failure, so
  every answer lands within its claim's life (30 s + 90 s ≤ 2 minutes), and a
  turn is given back at the deadline even if the AI still holds the request
  (its own idle timeout ends that one) — and writes `done` (`verdict`,
  `reason` cut to 300 code units) or
  `failed` through `createLiveSessionPatch`, **into its own claim of the same
  text only** (`fillClaim`): a text changed or claimed again since, or an
  action deleted, takes nothing, and a late verdict never brings a deleted
  action back. The room receives it as an ordinary `session-update`. The
  outcomes of one session go one patch at a time on a pod, those ready by then
  together: a burst of actions answered at about the same moment read one
  revision, lost the compare-and-swap to each other until the patch's attempts
  ran out, and the losers stayed pending until their claims expired. A stale
  or degraded write starts no run: its claims were not saved, or the live
  session cannot be patched.
- **The screens read it through `currentActionCheck`**, which answers only for
  the action's current text, so a verdict is never drawn beside a text it did
  not judge. `ProposalCheck.tsx` draws it on every row (*Retrospectives and
  health checks*). The client merge (`mergeRemoteSession.ts`) takes the
  incoming actions with their checks and re-asserts only the person's own
  proposal votes; the facilitator's switch is a protected settings field
  (`sessionGuard.js`) and, like "Show votes", not one the merge claims back.
- **The rewording** is a route, not a write of the server's
  (`/api/ai/reword-action`, *API*): the text the asker chooses is an ordinary
  write, and the new text is due, so it is checked in turn. The first wording
  is kept in `originalText`, and the way back to it is a write too.

Stated residuals, each an owner's decision of the 49.0 review:

- **The rolling update.** A 48.0 pod has no guard and claims nothing. A write
  it saves keeps whatever check it carries, so a crafted 48.0 client could
  plant a check for the length of the rollout, and a 49.0 pod then keeps it as
  the stored one until the text changes; an action added through a 48.0 pod is
  claimed by the next write that lands on a 49.0 pod. A 48.0 tab kept its
  "Review with AI" button, which still answered while the route was kept; the
  route is removed since (`/api/ai/review-actions`, *API*), and a tab that old
  gets a `404` for it.
- **A baseline the pod cannot read** (D7). The guard reads the same baseline
  the write is compared with. With none (the store does not answer and this
  pod holds no copy), every check in the write is dropped and the actions are
  checked again, except in a finished session, which claims only what a write
  adds or rewords: there they stay without a mark. With a copy known to be
  older than the write (`baselineBehindSender`), that copy's checks are kept,
  so a check written since on another pod can go back to its older state,
  which the next write claims again once it is due; one the copy did not hold
  is dropped, and a finished session does not claim it again either.
- **No cost bound per session** (D12). Every action added is checked, and
  checked again at each change of its text, with no cap per session; a failure
  is tried again 2 minutes later, on a write, with no limit on attempts. The
  load is bounded, not the cost: a write claims at most 10 actions, a pod asks
  about at most 4 at once, a run stops after 90 s, a claim lives 2 minutes, the
  switch is read at most once per 30 s per pod, and a patch fills only the
  claim it holds.
- **What waits for a write.** An action left over by the cap of 10 is claimed
  by a later write: in a session where nobody writes, it waits unchecked. A
  session that reaches Close with actions still unchecked (left over, or added
  while AI or the switch was off) keeps them so: the switch turned on at Close
  checks only what is added or reworded after.

Guarded by `__tests__/proposalReviews.test.ts` (the guard and its whole-text
comparison, ids held twice, the claim, its cap and the finished-session rule,
the run and its bounds, the turns of a pod, a burst filled in fewer patches
than claims),
`__tests__/socketActionChecks.test.ts` (the loop through real
sockets and a real SQLite store: the claim reaches the sender before its ack,
two racing writes claim a text once, a degraded write runs nothing, a late
verdict of an old text is dropped, the facilitator's switch is theirs alone, a
write to a finished session checks what it adds only),
`__tests__/actionCheck.test.ts` and `e2e/action-check.spec.ts` (two screens
and a local stand-in for the AI, `e2e/helpers/aiTwin.ts`).
