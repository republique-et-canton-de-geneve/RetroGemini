# Session tools: kudos and quick polls

> Part of the agent guide, moved out of `AGENTS.md` so that it is read when its area is touched, not loaded into every session. A section named in italics elsewhere (*Avatars*, *The look*, *Jira*…) is a file of this folder: the index in `AGENTS.md` says which.

A retrospective and a health check share one **session tools** dialog, opened
by one button, with one tab per tool: the team agreements (*Team agreements*),
**quick polls** and **kudos**. Everything here is written once, in
`components/session/`, and behaves the same in both session types
(*Session shared*).

Not in scope, by the product owner's decision: kudos e-mails, badges, polls
on cards, multiple-choice polls. Planning poker, daily standups, a priority or
due date on actions, a parking lot, presentation mode, a trash, team tags or
archiving and reminder e-mails were declined: build none of them.

| Piece | Where |
|---|---|
| The rules the screens, the export and the Dashboard share | `utils/kudos.js`, `utils/polls.js` |
| The button, the dialog, the kudos arrival | `components/session/tools/` (`SessionTools`, `SessionToolsDialog`, `useKudosArrivals`) |
| The own-change ledger slices | `components/session/tools/sessionToolsLedger.ts`, called from `mergeRemoteSession.ts` |
| Kudos: the kinds, the tab, the writes | `components/session/kudos/` (`kudosKinds`, `KudosPanel`, `useKudosTool`) |
| Polls: the form, a poll, the delete dialog, the tab, the writes | `components/session/polls/` (`PollForm`, `PollCard`, `PollDeleteDialog`, `PollsPanel`, `usePollsTool`) |
| The agreements tool's writes, as a tool of the dialog | `components/session/agreements/useAgreementsTool.tsx` |
| The Dashboard's count of kudos received | `components/dashboard/MemberKudosCount.tsx`, `useKudosReceived.ts` |
| The meeting export | `utils/sessionToolsSummary.js`, `utils/sessionToolsSummaryLabels.js` |
| The facilitator's switch, server-side | `PROTECTED_SETTINGS_FIELDS` in `server/services/sessionGuard.js` |
| The types | the end of `types.ts` (`SessionKudos`, `SessionPoll`, `SessionToolFields`) and `kudosDisabled` in both settings types |
| The strings | `i18n/locales/{en,fr}/kudos.ts`, `polls.ts`; the button's name in `agreements.ts` (`agreements.tools.*`) |

## The data

All fields are optional and additive; none changes the meaning of an older one.

- **`kudos`**, on a retrospective and a health check:
  `{ id, kind, fromId, toId, message?, createdAt }`. `kind` is one of six
  (`KUDOS_KINDS`: thanks, greatJob, proud, congrats, impressive, happy), each
  drawn with a local icon and a word (`KUDOS_KIND_LOOK`). A message is one
  line of at most 140 characters, cut without halving an emoji
  (`cleanKudosMessage`). Add-only: nothing edits or deletes a kudos.
- **`settings.kudosDisabled`**: `true` once the facilitator turned kudos off
  for the session; absent means on. **Facilitator-only**, enforced by the
  server (`PROTECTED_SETTINGS_FIELDS`). The kudos already given stay readable.
- **`polls`**: `{ id, authorId, question, preset, options: [{ id, label }],
  createdAt, revealed?, closed?, answers? }`, `answers` keyed by person id,
  each an option id. A question is one line of at most 200 characters; a
  preset is one of seven scales (`POLL_PRESETS`: yes/no, agree/disagree, a
  five-point agreement, likelihood, satisfaction, XS to XL, 0 to 5) or
  `custom`, two to ten options of one's own, each at most 60 characters, no
  two the same once case and spaces are set aside (`cleanPollOptions`).
- **Read, never rewritten.** `readKudos` and `readPolls` filter what is well
  formed and keep the stored order; a write appends to, or changes one entry
  of, the **stored** list, so an entry this release cannot read (a newer
  release's, a hand-edited one) is kept as it is. A kudos to oneself is never
  shown, whoever wrote it.
- **Bounds**, so the record stays small: three kudos from one sender to one
  recipient per session, said in words when reached (`kudos.limit`); 300
  kudos and 20 polls per session.

## Who writes what

Every person writes the session, as they write a card (D2 in
`HARDENING_STATUS.md`: identity is self-asserted), through the single
`updateSession` choke point of both screens.

- **Kudos**: anyone, to anyone of the session but themselves, while the
  switch is on. The checks (oneself, the limit, the session's maximum) run on
  the screen and again inside the write's updater, against the state the
  write is applied to.
- **Polls**: anyone asks one. Each participant answers once and may change
  their answer until the poll is closed. Its **author and the facilitator**
  show or hide the results, close it (final) and delete it, after a
  confirmation dialog.
- **The switch**: the facilitator only, enforced by the server.
- **Screen rules, not server rules.** The per-recipient limit, the bounds,
  who controls a poll and a closed poll's answers are kept by the screens, as
  a vote's limits are; a hand-made write can break them. The server enforces
  only the switch. **Stated residual**, with D2: a participant can forge an
  entry under another id, as they can a card.

## What the screens show

- **The button** (`SessionTools`, placed like the agreements button was: the
  header's `toolsButton` slot at every width, the participants panel's footer
  from lg while it is expanded, stepped aside from md to lg while the sync chip
  says something other than "Live"). Its accessible name says what it opens,
  "Session tools: team agreements, polls and kudos", and what needs the
  viewer: ". 1 poll awaits your answer" for each open poll they have not
  answered (`pollsAwaiting`), counted on a badge drawn over its corner (the
  header's layout never changes with it; aria-hidden, the words are in the
  name and the tooltip). It opens on the Polls tab while a poll awaits the
  viewer, else on the tool they viewed last (team agreements first).
- **The dialog** (`SessionToolsDialog`, a `ModalDialog` portalled to the body):
  "Session tools", three WAI-ARIA tabs, Agreements, Polls and Kudos (arrow
  keys move between them; the selected one is underlined as well as tinted).
  Each tab is one word ("Accords", "Sondages", "Kudos" in French): below sm
  their icons step aside and their words shrink, so the three fit a 320px
  phone in both languages, in the wide fallback font (`e2e/i18n.spec.ts`
  checks the strip does not overflow; "Team agreements" and "Accords
  d’équipe" did, by about 25 and 55px).
- **Kudos tab**: the facilitator's switch (`role="switch"`, its state in
  `aria-checked`); the form (the six kinds as radio tiles, icon and word, the
  chosen one outlined and ticked; the recipient; the optional message; Send,
  which says "Kudos sent to …" in a status region); the kudos given, newest
  first, each "{kind} for {recipient}", its message, and "From …" outside an
  anonymous session. Off, a notice replaces the form and the list stays.
- **The kinds' tiles fit their words.** One column below 520px, two from
  there, never three: "Congratulations" is about 108px in Geist and 127px in
  the wide fallback font, and with two columns at 320px and three from 640px
  it ran out of its tile, over its tick and off the tab (27px of sideways
  scroll at 320px, WCAG 1.4.10). The tick has a corner of its own, kept on
  every tile (`pr-7`), so choosing a tile never moves its word; a word wider
  than its tile wraps (`wrap-break-word`) rather than spill. `e2e/i18n.spec.ts`
  chooses the longest word ("Congratulations", "Impressionnant") and measures
  every tile and the tab at 320, 390, 520, 640 and 1280px, in both languages.
- **Each notice is said, even in the same words.** A live region speaks when
  its content changes, and the same words set again change nothing. The
  kudos form's notices are numbered per send (the status's line keyed on it,
  the alert mounted anew), so "This session holds as many kudos as it can"
  is said again on a second try; "Kudos sent to …" is emptied anyway by the
  recipient's list, which a send resets.
- **Whom a kudos goes to.** In a named session, the participants still in it
  but oneself. **In an anonymous session, the team's members** but oneself,
  never the live roster: a name joining the list as "Participant 5" comes
  online would say who Participant 5 is (the invitees rule of *Session
  shared*). The recipient is named, as an action's assignee is.
- **Polls tab**: "New poll" opens the form (the question takes the focus; the
  focus comes back to "New poll" once the form is put away or a poll deleted,
  and stays on a poll its viewer closes, on that poll's Show or Hide results
  button: "Close poll" goes with the close, and the poll moves below the open
  ones, a node React moves losing the focus, so `PollCard` puts it back in a
  layout effect once the closed poll is drawn);
  the polls, the open ones first, each newest first. A poll shows its question,
  Open or Closed and Results shown or hidden **in words**, "Asked by …" (never
  in an anonymous session), "n of m participants answered", the viewer's own
  answer as radio pills in a fieldset named after the question, and, once
  revealed, the results as a list named after the question whose items write
  out each option's count and share (the bars are decoration, aria-hidden).
- **Who answered what is never shown**, in any session, to anyone, the
  facilitator included. The results stay hidden from everyone, the author
  included, until revealed.
- **Who left counts for nothing.** "m" is the participants still in the
  session; an answer from someone the facilitator marked as having left counts
  neither in "n" nor in the results. It is kept, and counts again if they come
  back.
- **A preset's labels are content**: written onto the poll when it is created,
  in the session's template language (a retrospective's `templateLanguage`, a
  health check's built-in model language, else the viewer's), as every text
  written onto a session is (*i18n*). A poll asked in French reads "Oui / Non"
  to an English reader.
- **A kudos received** plays the short `fx-ring` on the button (decoration,
  after the kudos is in the list, `playEffect` checks `motionAllowed()`;
  *Motion*) and is said once in a polite live region portalled to the body:
  "{name} sent you kudos: {kind}", or "You received kudos: {kind}" in an
  anonymous session. Each kudos replaces the region's line (keyed on its
  arrival), so words said before are said again: the same kind from the same
  sender, or any two kudos of one kind in an anonymous session. Not for the
  first state the server sends after a (re)connection, nor for three seconds
  after (`QUIET_AFTER_LIVE_MS`): a healed snapshot is no news
  (`useKudosArrivals`). Both screens tell the tools when that first state is
  drawn (`ready`, each screen's `serverStateApplied`) and put it down when the
  session stops being live: without the first, kudos stay silent; without
  the second, a late first state after a reconnection announces the kudos
  given meanwhile.
- **The Dashboard's Members tab** says under each member's role how many kudos
  they received across the team's sessions, retrospectives and health checks
  alike (`kudosReceivedCounts`, computed once per team record), and nothing
  for none, so a team that never gave kudos sees its list as before. An
  anonymous session's kudos count too: the count names no sender. Its icon is
  sized `text-sm!` (*Offline*, rule 5: a plain `text-sm` left it a 24px glyph
  beside the 12px count).

## The meeting export

`summarizeSessionTools` adds `kudos` and `polls` to both summaries
(`buildRetroSummary`, `buildHealthCheckSummary`); `sessionToolBlocks` adds a
Kudos and a Polls section to the document (Markdown, plain text for the
e-mail, the print view, the e-mail's HTML) and `sessionToolRows` two sections
to the CSV. A section exists only when the session has at least one entry.

- Kudos are listed in the order they were given, each "{kind} for
  {recipient}", its message, and "from {sender}" **only outside an anonymous
  session**: the anonymity promise of `utils/sessionSummary.js` names the
  recipient (as it names an action's assignee) and never an anonymous
  session's sender; the CSV has no Sent by column there at all.
- Polls are listed in the order they were asked, each with how many answered
  (who left aside), Open or Closed, and its results (count and share, the
  share written the reader's way) **only when revealed**, else "Results not
  revealed.".
- The words are the dictionaries' `kudos.kind.*`, `kudos.doc.*` and
  `polls.doc.*`, re-declared in plain JavaScript for the server
  (`utils/sessionToolsSummaryLabels.js`, merged into `SUMMARY_LABELS`);
  `__tests__/sessionToolsSummary.test.ts` fails if they drift.

## Realtime and the own-change ledger

Each person's own writes survive a healed snapshot (*Realtime*):
`registerOwnToolChanges` claims, from both screens' choke point, a slice per
own new kudos (`kudos:<id>`), own new poll (`poll:<id>`), own answer
(`pollAnswer:<id>`), own reveal, hide, close or deletion of a poll
(`pollControl:<id>`; a poll this screen no longer holds is taken out of a
broadcast that still carries it) and the facilitator's switch
(`kudosSwitch`). `mergeOwnToolChanges` re-applies a
claimed slice over a broadcast that lacks it until the server agrees or the
claim expires, and never touches anyone else's entries. A close is final
whoever made it: the incoming closed state wins, and an answer is not
re-applied to a poll the broadcast says is closed. The switch is
facilitator-only, so its claim is dropped when the viewer stops facilitating
(`dropFacilitatorToolClaims`), as the agreements' decisions are.

## Merge, restore, backups

- **Team merge** (*Team merge*): a session's kudos follow their sender and
  their recipient through the member map, a poll its author and each answer
  its participant (`rewriteSessionCommon`); an entry that is not one is
  carried as it is. Two ids of one person unified by the merge can turn a
  kudos into one to oneself, which no screen shows.
- **One-team restore** (*Team restore*) and **backups** carry sessions whole,
  so kudos, polls and the switch come back as the backup holds them.

## Rolling updates

- A pod of the previous release does not know `kudosDisabled`. **Residual:**
  during the rollout, a participant's write through such a pod can turn kudos
  back on (the facilitator turns them off again; nothing is lost).
- An older client keeps the new fields when it writes a whole session (it
  sends the blob it holds) and its merge takes the broadcast's values, so it
  never erases a kudos or a poll; it does not show them, and does not re-apply
  claims for them. **Residual:** an own kudos, poll or answer written by this
  release can be lost if an older client's stale snapshot lands between the
  write and its broadcast and this client is gone before re-asserting it.
- The session tools button keeps its test ids (`session-agreements-button`,
  `session-agreements-panel-button`); only its name, the dialog's title and
  the agreements tab's word ("Agreements", `agreements.tools.tab`, which
  replaces `agreements.session.button`) changed.

## Stated residuals (not only during a rollout)

- Identity is self-asserted (D2): who sent a kudos, who asked a poll and who
  answered are what each client writes. A participant can send a kudos under
  another's id, or control a poll by claiming its author's id.
- **Who answered what is on the wire**: the stored poll keeps each person's
  answer by id (it must, to let them change it), and every client of the
  session receives the session. The screens and the export never show it; a
  participant reading the socket traffic can. Likewise an anonymous session's
  kudos keep their sender's id.
- An answer and a close sent at the same moment: the order the server takes
  them in decides. An answer taken before the close counts; one that meets
  the closed poll is dropped (the closed state settles its claim) and the
  poll shows closed without it.
- A kudos received while the viewer was offline is not announced when they
  come back (it is in the list): the arrival watcher baselines on the first
  state after a reconnection.

## Guarding tests

- `__tests__/sessionToolRules.test.ts` — the shared rules of both tools.
- `__tests__/sessionTools.test.tsx` — the button's name and badge, opening on a
  poll that awaits, the last tool, sending kudos, the limit, anonymous
  sessions of both types, the facilitator's switch, the live announcement
  (and its anonymous form, and a kudos that reads like the one before it said
  again), the "full" alert said again on a second try, preset labels in the
  template language (a French retrospective, a French health check model),
  options of one's own, "n of m" with a participant who left, the offline
  notice in both languages, the author's and the facilitator's controls, the
  focus kept on a poll its viewer closes, the delete confirmation, entries
  this release cannot read kept on write.
- `__tests__/sessionToolsScreens.test.tsx` — both screens, a retrospective and
  a health check, with a mocked sync service: a kudos received is said once
  the server's first state is drawn and its quiet seconds are over, and the
  first state after a reconnection announces nothing, however late it comes
  (each screen's `serverStateApplied`, set and put down).
- `__tests__/sessionToolsLedger.test.ts` — every slice through a healed
  snapshot, in both session types, and the switch's claim dropped with the role.
- `__tests__/sessionGuardRestore.test.ts` — the switch protected and restored.
- `__tests__/sessionToolsSummary.test.ts` — the export: sections, order,
  anonymity, who left, results only when revealed, the CSV, the words' drift.
- `__tests__/memberKudosCount.test.tsx` — the Members tab's counts, and its
  icon sized with the important modifier.
- `__tests__/teamMerge.test.ts` (*kudos and polls*), `__tests__/teamRestore.test.ts`
  (*kudos and polls*).
- `__tests__/sessionAgreements.test.tsx` — the agreements tab of the dialog
  and the button's placements.
- `e2e/kudos-polls.spec.ts` — a retrospective with a participant (ask, answer,
  "n of m" live, show, close with the focus kept on the poll, delete; a kudos
  announced to the facilitator;
  the switch), the button with its badge at 320px, the Members tab's count, and
  a health check's poll with options of one's own; eight axe states
  (`session-polls-form`, `session-polls-custom-form`, `session-polls-open`,
  `session-polls-results`, `session-polls-delete-dialog`, `session-kudos`,
  `session-kudos-off`, `dashboard-members-kudos`). The header-fit checks of
  `e2e/i18n.spec.ts` measure the headers with the button, and again with a
  two-digit participants' count ("12/15"; from md to lg the right-hand
  cluster's gaps narrow to 6px for it, `md:max-lg:gap-1.5` in both headers),
  and open the dialog at 320px in both languages, its tabs and, with the
  longest word chosen, the kinds' tiles from 320 to 1280px (what the screens
  show: the kinds' tiles fit their words).
