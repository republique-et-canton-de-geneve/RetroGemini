# Zero Downtime Requirements

> Part of the agent guide, moved out of `AGENTS.md` so that it is read when its area is touched, not loaded into every session. A section named in italics elsewhere (*Avatars*, *The look*, *Jira*…) is a file of this folder: the index in `AGENTS.md` says which.


`PROXY_BASE_URL` optionally supplies a second HTTPS public mount. Only its exact
configured request Host selects the public prefix. The proxy strips that prefix
once. Keep assets, API calls, Socket.IO paths, navigation and mailed links aligned
with the server-rendered public base while preserving root access.

**CRITICAL**: This application is deployed on OpenShift/Kubernetes with rolling updates. Users may be in the middle of a retrospective session when deployments occur.

### Key Principles
- **Never interrupt active sessions** - All features must support seamless reconnection after pod restarts
- **WebSocket reconnection must be automatic** - The `SyncService` automatically rejoins sessions after reconnection (see `services/syncService.ts`)
- **State must be persistent** - Session state is stored in PostgreSQL/SQLite and synchronized across pods via Socket.IO adapters (Redis or PostgreSQL)

### When Developing New Features
1. **Consider reconnection scenarios** - Will the feature work correctly if the WebSocket disconnects and reconnects mid-operation?
2. **Store necessary state for recovery** - If a feature requires user context, ensure it can be restored after reconnection
3. **Test with rolling updates** - Verify that ongoing sessions survive pod restarts
4. **Use the existing sync patterns** - Follow the `pendingJoin`, `queuedSession`, and auto-rejoin patterns in `syncService.ts`

Single sign-on (*Single sign-on*, `sso.md`) keeps to the same rule: the sign-in
state travels in a cookie every pod can open (sealed with a key derived from
`SESSION_TOKEN_SECRET`), the provider is discovered lazily by each pod, and the
team session token's `via` claim is additive, so a pod of the previous release
accepts the new tokens.

Who facilitates one session (51.0, *Session-shared*, `session-shared.md`) adds
one session field, `facilitatorId`, which a pod of the previous release does
not know. During the rollout, a write that pod serves is guarded as before 51.0:
it reads roles from the roster alone, so it puts back the facilitator-only
changes of the member a session names (their phase change is undone, visibly,
until their socket lands on a new pod), and it does not protect
`facilitatorId`, so a participant's write it serves can change who
facilitates. Both end with the last old pod: hand sessions over once the
rollout is done. A client of the previous release ignores the field and keeps
it in its writes (it changes a copy of the session it holds), so it is never
dropped; the member named sees the participant screen on it until they
reload, and the team's facilitator still sees the controls, whose changes the
server puts back.

The icebreaker's name draw (*Content library*, `content-library.md`) adds one
optional session field, `speakerDraw`. A pod of the previous release does not
protect it, so during the rollout a participant's write that pod serves can
change who was drawn; a client of the previous release ignores the field and
keeps it in its writes, so it is never dropped. Both end with the last old pod.

A retrospective's board options (*Session-shared*, `session-shared.md` → *A
retrospective's board options*) add three optional settings
(`mustCastAllVotes`, `discussScope`, `discussTopCount`) and one optional
session field (`voteRound`), each absent meaning today's behaviour. A pod of
the previous release does not protect them, so during the rollout a
participant's write that pod serves can change them. A client of the previous
release ignores them and keeps them in its writes, so none is dropped: its
participants can finish with votes left, its Discuss lists every topic, and a
vote or finished mark of its own still unconfirmed when the facilitator resets
the votes is re-sent once and comes back. All end with the last old pod and
the last reload.

The Welcome step's opening question (*Opening question*, `mood.md`) adds two
optional session fields, `settings.moodQuestion` and `moodAnswers`. The sprint
question still writes `happiness`, as before. A client of the previous release
ignores both new fields and keeps them in its writes, so they are never
dropped. That client always shows the sprint question and writes its answer to
`happiness`, so while another question is in force the new screens show that
person as not having answered, until their browser loads the new release. A
pod of the previous release does not protect `settings.moodQuestion`, so
during the rollout a participant's write that pod serves can change the
question. The AI summary and the release analysis carry another question's
answers in a new optional request field, `moodCheck`, which that pod ignores,
and a facilitator's browser of the previous release still sends the sprint
answers as happiness whatever the question. All of this ends with the last old
pod and the last old browser.

### Architecture for High Availability
- **Multi-pod support**: Use Redis or PostgreSQL Socket.IO adapter for cross-pod communication
- **Session persistence**: All session state is saved to database on every update
- **Graceful shutdown**: Kubernetes probes (`/health`, `/ready`) ensure proper pod lifecycle management
- **A lost cross-pod adapter is visible, and heals itself**: if the Redis or PostgreSQL Socket.IO adapter fails to initialise, the pod keeps serving with the in-memory adapter (it must — refusing traffic on every pod at once is worse than degraded collaboration), logs the failure loudly, reports it on `/health`, and retries in the background with backoff for roughly ten minutes before leaving the state visible. Alert on `status: 'degraded'`; never gate routing on it
