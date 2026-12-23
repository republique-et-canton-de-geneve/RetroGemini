# Session tools: the side panel, kudos and quick polls

> Part of the agent guide, moved out of `AGENTS.md` so that it is read when its area is touched, not loaded into every session. A section named in italics elsewhere (*Avatars*, *The look*, *Jira*…) is a file of this folder: the index in `AGENTS.md` says which.

A retrospective and a health check share three **session tools**: the team
agreements (*Team agreements*), **quick polls** and **kudos**. From lg they
live in the **side panel**, beside the participants: a rail at its right edge,
always drawn, and a drawer that shows one section. Below lg one header button
opens them in a tabbed dialog. A card, and a Discuss topic, opens them on its
own words, and a poll asked there belongs to it: drawn and answered on it,
as TeamRetro draws one (*Tools from a card*). **A poll and kudos are also
written with a card**, in the column's own field, as an idea is (*Written with
the card*). What changed in a tool that the viewer has
not seen is **news**, counted on the rail and on the header's button, and
what arrives for the viewer is said in one polite live region. Everything here
is written once, in `components/session/`, and behaves the same in both
session types (*Session shared*).

Not in scope, by the product owner's decision: kudos e-mails, achievement
badges, multiple-choice polls. Planning poker, daily standups, a priority or
due date on actions, a parking lot, presentation mode, a trash, team tags or
archiving and reminder e-mails were declined: build none of them. (A poll
attached to a card was listed here until 2026-12-21, when the product owner
asked for one: the poll a card's tools ask was a title nobody read as a
poll. It is now drawn on its card, *Tools from a card*.) TeamRetro's field also
offers an image and a whiteboard: RetroGemini has neither, and the field adds
none.

| Piece | Where |
|---|---|
| The rules the screens, the export and the Dashboard share | `utils/kudos.js`, `utils/polls.js` |
| The tools of one screen, held once: the controller, the dialog, the live region | `components/session/tools/useSessionTools.tsx`, read through `sessionToolsContext.ts` |
| News and what this browser has seen (pure) | `components/session/tools/sessionToolsNews.ts` |
| What arrived since the server's first state | `components/session/tools/useArrivals.ts` |
| The side panel: the drawer, the rail, a tool's drawer | `components/session/SessionParticipantsPanel.tsx`, `SessionPanelRail.tsx`, `tools/SessionToolDrawer.tsx` |
| The header's button (below lg) | `components/session/tools/SessionToolsButton.tsx` |
| The tabbed dialog, in both modes | `components/session/tools/SessionToolsDialog.tsx` |
| Tools from a card: the drafts, the kudos rule and a poll's place (pure), the button | `components/session/tools/cardTools.ts` (`cardDraftTexts`, `cardKudosRecipient`, `cardPlace`, `placeStillThere`), `CardToolsButton.tsx`; drawn by `Session.tsx` (a card's foot row) and `DiscussPhase.tsx` (each topic) |
| A card written with a poll or kudos: the column's field, its two lists, their arrow keys | `components/session/composer/` (`CardComposer`, `PollPicker`, `KudosPicker`, `listKeys`); drawn by `Session.tsx` (`addWrittenCard`) through the controller's `cardComposer` |
| What a card carries, one thing with it: its words, its deletion, hidden with it (pure) | `components/session/tools/cardExtras.ts` (`kudosByCard`, `ownCardWords`, `writeCardWords`, `deleteCard`, `withoutHiddenCards`) |
| A card that gives kudos: the bubble and its badge, the card's words (pure) | `components/session/kudos/KudosBubble.tsx`, `kudosCard.ts` (`kudosCardText`, `kudosCardMessage`) |
| A poll on its card: the polls drawn there, where a tap or a drag there belongs | `components/session/polls/CardPolls.tsx`, `cardPollsArea.ts` (`inCardPolls`); drawn by `Session.tsx` (`renderTicketCard`) and `DiscussPhase.tsx` (a topic, each card of a group); read through the controller's `cardPolls` |
| The own-change ledger slices | `components/session/tools/sessionToolsLedger.ts`, called from `mergeRemoteSession.ts` |
| Kudos: the kinds, whom a kudos goes to (pure), the panel, the writes | `components/session/kudos/` (`kudosKinds`, `kudosRecipients`, `KudosPanel`, `useKudosTool`) |
| Polls: the answers one can offer and their order, the form, the fields of one's own options, a poll, the delete dialog, the panel, the writes, a control's look and a count's room | `components/session/polls/` (`pollChoices`, `PollForm`, `PollOptionFields`, `PollCard`, `PollDeleteDialog`, `PollsPanel`, `usePollsTool`, `pollLook`) |
| The agreements tool's writes, as a tool | `components/session/agreements/useAgreementsTool.tsx` |
| The Dashboard's count of kudos received | `components/dashboard/MemberKudosCount.tsx`, `useKudosReceived.ts` |
| The meeting export | `utils/sessionToolsSummary.js`, `utils/sessionToolsSummaryLabels.js` |
| The facilitator's switch, server-side | `PROTECTED_SETTINGS_FIELDS` in `server/services/sessionGuard.js` |
| The types | the end of `types.ts` (`SessionKudos`, `SessionPoll`, `PollPlace`, `SessionToolFields`) and `kudosDisabled` in both settings types |
| The strings | `i18n/locales/{en,fr}/kudos.ts` (a card that gives kudos, and the field that writes it: `kudos.card.*`), `polls.ts` (a poll on its card, and the field that writes it: `polls.card.*`, `polls.onCard`); the button, the rail, the news and the card's tools in `agreements.ts` (`agreements.tools.*`); the rail's first word in `phases.ts` (`phases.participants.rail`) |

## The data

All fields are optional and additive; none changes the meaning of an older one.
The side panel and the news add **no** stored or wire field: the section shown
is a screen's state, and what was seen is this browser's (*News*). A card adds
one, on a poll and on a kudos: the place it was asked from, the card it was
written with.

- **`kudos`**, on a retrospective and a health check:
  `{ id, kind, fromId, toId, message?, createdAt, ticketId? }`. `kind` is one of six
  (`KUDOS_KINDS`: thanks, greatJob, proud, congrats, impressive, happy), each
  drawn with a local icon and a word (`KUDOS_KIND_LOOK`). `toId` names any
  member of the team or anyone in the session, no stored field changed for
  it (whom a kudos goes to, and the words, in *What each tool shows*). A
  message is one
  line of at most 140 characters, cut without halving an emoji
  (`cleanKudosMessage`). Add-only: nothing edits or deletes a kudos, but the
  card it was written with.
- **`ticketId?` on a kudos** (56.1): the card it was written with, which draws
  it (*Written with the card*). A kudos sent from the side panel, the header's
  dialog or a card's tools writes none. `kudosCardId` reads it, and an id that
  is not a string of 1 to 128 characters is **no card**: the kudos is still
  read, and shows in the side panel only.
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
  **A poll is asked with `revealed: true`** (56.0, asked by the product
  owner): its results are shown from the start. Hiding them writes `false`,
  and an absent `revealed` still reads as hidden, as it always has: a poll
  asked before 56.0 stays as it was asked.
- **`ticketId?`, `groupId?` on a poll** (since 2026-12-21): the card a
  poll was asked from, or the Discuss topic's group, on which it is drawn and
  answered (*Tools from a card*). A poll writes at most one; a poll asked
  from the side panel or the header's dialog writes none. `pollPlace` reads
  an id that is not a string of 1 to 128 characters, or both fields at once,
  as **no place**: the poll is still read (`readPolls` does not look at
  them) and shows in the side panel only, never hidden. `pollsAt` lists one
  place's polls in the Polls section's order (`pollsInOrder`). A card's id
  is written once, by the poll's author, and never rewritten. The poll its
  card's author asked on it goes with the card; anyone else's keeps the id
  after the card is deleted, and is drawn nowhere then.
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

- **Kudos**: anyone, to any member of the team, in the session or not, or,
  in a named session, to a guest still in it, but themselves, while the
  switch is on (*What each tool shows*). The checks (oneself, the limit, the session's maximum) run on
  the screen and again inside the write's updater, against the state the
  write is applied to.
- **Polls**: anyone asks one, its results shown. Each participant answers
  once and may change their answer until the poll is closed. Its **author and
  the facilitator** hide or show the results, close it (final) and delete it,
  after a confirmation dialog.
- **What a card carries**: whoever may write a card's words or delete it (its
  author and the facilitator, in Brainstorm and on the open board) writes or
  deletes what it carries with it (*Written with the card*).
- **The switch**: the facilitator only, enforced by the server.
- **Screen rules, not server rules.** The per-recipient limit, the bounds,
  who controls a poll and a closed poll's answers are kept by the screens, as
  a vote's limits are; a hand-made write can break them. The server enforces
  only the switch. **Stated residual**, with D2: a participant can forge an
  entry under another id, as they can a card.

## One state per screen

Both session screens call `useSessionTools` **once** (`Session.tsx`,
`HealthCheckSession.tsx`, before their early return so the hooks keep their
order) and hand its controller down through `SessionToolsContext`. What draws
the tools reads it: the side panel's rail and drawer, the header's button,
each card's tools button, the polls and the kudos drawn on a card, and the
field a card is written in. So there is one count of news, one dialog and one
live region per screen: a kudos received is said once, whatever draws it
(`__tests__/sessionToolsScreens.test.tsx` → *holds the tools once*). The screen
draws the hook's `overlay` once: the live region and the dialog.

Without the provider (a panel drawn alone, a board in a unit test) the side
panel offers the participants only, through its own `isCollapsed` and
`onToggleCollapse`, the header's and the card's buttons draw nothing, nor does
a card's poll or kudos, and a column's field writes ideas only.

## The side panel: a rail and a drawer

From lg (64rem, `hidden lg:flex` on `session-side-panel`), for both session
types, in the shared `SessionParticipantsPanel`:

- **The rail** (`SessionPanelRail`, `session-rail`, 5rem) is always drawn at
  the panel's right edge, the drawer open or not. Its top band is as tall as
  the drawer's header and holds "Expand panel" while the drawer is closed, an
  empty band otherwise, so its buttons never move. Below it, a group named
  "Side panel" holds four buttons: Participants, Agreements, Polls, Kudos,
  each an icon over its word (11px medium, never wrapped). The words fit in
  both languages, in the wide fallback font: "Agreements" is the widest, 63px
  in Geist and 67px in DejaVu Sans (`e2e/i18n.spec.ts` measures every word
  inside its button at 1024 and 1280px). The section shown is pressed
  (`aria-pressed`), tinted and marked by a bar at the button's left edge, so
  the state is never colour alone. While the participants are not shown, the
  rail counts who is typing last (`typing-now-rail`, an image named "Writing
  now (1)"), under nothing a click aims at.
- **The drawer** sits left of the rail and shows one section: the
  participants (`participants-panel`, 16rem: the rows, the invitees, the
  footer, invite and choose-facilitator, the typing line and the panel's
  motion, as before) or a tool (`SessionToolDrawer`, `session-tool-drawer`,
  `data-tool`, 20rem: a poll's answers and the kudos' kinds need the room). A
  tool's drawer is a region named by its heading (icon, title, "Collapse
  panel"), the tool scrolling below it.
- **One gesture per button.** A rail button opens its section; the button of
  the section shown closes the drawer; another switches. "Expand panel" opens
  the section shown last; "Collapse panel" closes the drawer. The keyboard
  stays on the toggle: collapsing focuses "Expand panel", expanding the
  drawer's "Collapse panel", as the panel's one toggle used to keep the focus
  (`__tests__/sessionSidePanel.test.tsx` → *keeps the keyboard on the toggle*).
- **It opens on the participants for everyone**, as the panel did since 54.0.
  The section is the screen's own state, never synced (as the collapse was).
  The header's participants count steps aside from lg while the participants
  are shown (`localParticipantsPanelCollapsed`, *Session shared*).
- **No slide.** The old panel's width transition is gone: a drawer appears
  and goes, and the board beside it takes the room at once.
- **A tool lays itself out by its room**, never by the window: the drawer's
  body and the dialog's tab panel are size containers (`@container`), and the
  tools use container variants (a poll card's padding at `@sm:`, the kudos'
  two columns at `@md:`). The same panel is right in the 20rem drawer and in
  the dialog (`max-w-2xl`).
- **Wide boards.** The side panel is `shrink-0` beside the board's scroller
  (*Board moves*): a Starfish board's five columns fit at 1920px beside the
  participants and beside a tool's wider drawer
  (`e2e/retro-wide-board.spec.ts`).
- **The room it takes.** The rail adds 5rem to what the participants panel
  took: from lg a phase is 80px narrower beside the participants, 144px beside
  a tool's drawer. The Icebreaker's card narrows its sides where it is under
  42rem (*Content library*), so its rows of buttons stay one line and the
  longest French question fits its field at 1024 × 768 beside the
  participants (`e2e/content-library.spec.ts`). A card's corner is no place
  to press in a test: 4px in from a 14px curve lies outside it or in it by a
  fraction of a pixel as a column's width goes, and the narrower board moved
  one such press off its card (`e2e/retro-touch-card-controls.spec.ts` now
  presses the middle of the card's bottom padding).

## News

What changed in a tool that the viewer has not seen (`sessionToolsNews.ts`,
pure). Each tool lists its **items**, each counted once however much changed
about it, and the **marks** that say what changed; an item is news while one
of its marks is unseen.

- **Agreements**: a proposal someone else made (`p:id`); a decision on a
  proposal (`d:id:state`; not for the facilitator, who makes them); each
  agreement in force in the list the tool shows (`a:id`). The agreement an
  accepted proposal became is counted once, through its decision; one the
  facilitator added in this session is not news to them. **What was settled
  before the viewer first opened the session in this browser is no news**
  (`settledAgreementMarks`): the agreements in force and the proposals already
  decided are remembered as seen at the server's first state, and not counted
  before it. The list is the team's, so until 56.4 each session opened, old or
  new, counted all of it again. What changes from then on is news, while the
  viewer is there or away; a proposal still open is news from the start.
- **Polls**: a poll someone else asked (`p:id`), its results shown (`r:id`,
  from the start: seen with the poll, and one item with it), its close
  (`c:id`). An open poll the viewer has not answered is news until they answer
  it, even on screen (`pending`: what the header's badge counted before the
  side panel).
- **Kudos**: a kudos someone else sent, to anyone (`k:id`).
- **What a card hidden from the viewer carries is no news until the card is
  shown** (`withoutHiddenCards`, *Written with the card*): neither listed, nor
  counted, rung or said. Listed there, a poll's question gave away the words
  of a card its reader was not shown yet. What was seen of a card hidden since
  stays seen: a tool on screen prunes its marks to what the whole session
  holds, hidden cards included (`heldItemsRef`).
- **The viewer's own writes are never news**: a kudos of theirs carries no
  mark, a proposal of theirs only the facilitator's decision on it, and a poll
  of theirs only its results and its close, which the facilitator may change
  too; they are seen as the poll is asked, whether its form is on screen or it
  is written with a card (`onAsked`). Results
  they show from a card, where no tool is on screen, are seen at their press
  (`revealOnCard`): without it, the button counted and rang what they had just
  done. A poll of their own still waits for their answer (`pending`), so it is
  counted; it is marked `own`, and never rings as they ask it.
- **A mark taken back is no longer seen** (`takenBackMarks`): a poll's results
  hidden, whether the polls are on screen or not. A room that votes blind
  hides them first and shows them at the end: that end is news and rings for
  everyone else, who saw the poll before they were hidden included. Hiding
  them is no news. Only that mark is taken back: with several pods, a
  broadcast older than the screen's state can lack an entry the next one
  brings back, and what was seen of it stays seen.
- **Seen means on screen**: the tool's drawer section shown (from lg; the
  hook reads `(min-width: 64rem)`, below which no drawer is drawn) or its tab
  active in the dialog. A tool on screen counts every mark it holds as seen
  from the render that shows them.
- **Kept in this browser, never in the session**: `localStorage`
  (`retro-session-tools-seen`), one entry per session and viewer
  (`{ s, u, t, agreements?, polls?, kudos? }`; without `agreements`, the
  session was not opened yet), the 60 written most recently
  (`MAX_REMEMBERED_SESSIONS`), each tool's marks pruned to what it holds when
  written. Written only once the server's first state is drawn (`ready`): a
  seed from the cache would prune marks it lacks. Two tabs on one session share
  its entry, each reading it as it opens: a tool that is not on screen changes
  only the marks concerned, in what the browser holds by then
  (`changeSeenMarks`), never the others, which the other tab may have seen
  since. **Every read and write is guarded and fails toward news**: storage
  that cannot be read shows everything as new, the settled agreements
  aside, and a write that throws
  (private mode, a full quota) keeps the marks for the page's life only.
- **Signals.** A badge on each rail button (aria-hidden, `rail-badge`) and
  the count in words in its name ("Agreements, 2 new", its `aria-label`, with
  a space between the word and the badge: *Accessibility*); below lg, the total
  on the header's button (*The header's button*). When a tool's news grows,
  its rail button and the header's button play the short `fx-ring` (*Motion*:
  `playEffect` checks `motionAllowed()`; an outline drawn by `::after`, so no
  box moves). Not for a tool on screen, nor before the server's first state,
  nor for the quiet seconds after it (`useArrivals`, `QUIET_AFTER_LIVE_MS`): a
  snapshot a reconnection brings back is no news. **What becomes news rings,
  each time it does**: the watcher follows each item that is news and each of
  its marks not seen, and forgets what is news no longer (`forgetGone`), so a
  poll's results shown, its close or a decision on a proposal rings once its
  item was seen. What stays news never rings twice, and what goes (the results
  hidden) never rings. The live region's watchers forget nothing: each thing
  is said once.

## The live region

One polite live region per screen (`session-tools-announcer`), portalled to
the body and drawn empty first. It says three things: a kudos the viewer
receives ("{name} sent you kudos: {kind}"), a poll someone else asks ("{name}
asked a poll: {question}") and an agreement someone else proposes ("{name}
proposed an agreement: {text}"). Nobody is named in an anonymous session
("You received kudos: {kind}", "New poll: {question}", "New agreement
proposal: {text}"). Nothing for a tool on screen (its list shows it), before
the server's first state, nor during the quiet seconds after it. Each line is
keyed on its arrival, so words said before are said again (the same kind from
the same sender); several arrivals at once say the newest, **whichever tool it
is in**: each tool's watcher only hears what arrived, and one effect after the
three says the newest of the commit (by `createdAt`), not the line of the
watcher that ran last. Both screens tell
the tools when that first state is drawn (`ready`, each screen's
`serverStateApplied`) and put it down when the session stops being live:
without the first, nothing is said; without the second, a late first state
after a reconnection would announce what arrived meanwhile.

## The header's button

`SessionToolsButton`, in both headers (the retro's through `SessionHeader`'s
`toolsButton` slot), **below lg only** (`lg:hidden`): from lg the rail opens
each tool and the header's width goes to the phase bar. From md to lg it steps
aside while the sync chip says something other than "Live"; in a
facilitator's header, their count gives way below 360px and their avatar
below 440px instead (*Session shared*). Its name says what it opens, "Session
tools: team agreements, polls and kudos", and the news in words (". 2 new"),
counted on a badge over its corner (`session-tools-badge`, aria-hidden; the
header's layout never changes with it). It opens the dialog on a poll that
awaits the viewer first, else on the first tool with news, else on the tool
viewed last, in the drawer or the dialog (the team agreements to begin with).

- **The dialog** (`SessionToolsDialog`, a `ModalDialog` portalled to the body):
  "Session tools", three WAI-ARIA tabs, Agreements, Polls and Kudos (arrow
  keys move between them; the selected one is underlined as well as tinted).
  Each tab is one word ("Accords", "Sondages", "Kudos" in French): below sm
  their icons step aside and their words shrink, so the three fit a 320px
  phone in both languages, in the wide fallback font (`e2e/i18n.spec.ts`
  checks the strip does not overflow; "Team agreements" and "Accords
  d’équipe" did, by about 25 and 55px).

## Tools from a card

- **The button** (`CardToolsButton`, `card-tools-btn`): in each readable
  card's foot row, after Comments, on a board and in every phase that draws
  the row. An icon button named "Card tools", its title saying what it offers
  there ("Poll the room, send kudos or propose an agreement"; "add" for the
  facilitator; no kudos where the card offers none). Revealed as the first
  comment's control is: on hover and focus where something hovers, always on
  a phone. 28px, the card's hue ink on a tinted card; the foot row keeps the
  corner Delete's reserve (`pr-7`), so it never lies under it. A hidden card
  draws no foot row, so no button. On each **Discuss topic** too, revealed by
  the topic's hover (`group/topic`) and lifted above its stretched focus
  button: a group hands its title, a single card its text and its author.
- **The dialog in card mode**: the same `SessionToolsDialog`, titled "Card
  tools", the card's words quoted and clamped to three lines
  (`card-tools-quote`), and the tabs **Poll**, **Kudos** and **Agreement**,
  opening on Poll. Poll: the new-poll form open, the question filled with the
  card's words on one line, cut to 200 characters without halving an emoji
  (`cardDraftTexts`), the focus on it. Offline, the form opens all the same,
  its fields disabled and the offline notice under it; a session that holds as
  many polls as it can (20) opens on its polls instead, "New poll" disabled
  and the full notice beside it, the words kept for when a deleted poll makes
  room. Each notice says why nothing can be sent, wherever the form is.
  Kudos: only when the card has a named
  author other than the viewer who may receive one (not an anonymous session,
  kudos on, an author the kudos form offers: a member of the team, in the
  room or not, or a guest still in it; `cardKudosRecipient`), the author
  already chosen. A guest who left offers no Kudos tab. Agreement: the field
  filled, cut to 280.
- **A draft is offered once**: used or put away, it is gone from its tab.
  After a success the dialog stays on its tab and shows the result (the poll
  asked, the kudos sent, the proposal listed). Nothing is written while the
  session is not live (each form's submit is disabled, as everywhere). An
  agreement keeps no link to the card; **a poll keeps its place**: every poll
  the Poll tab asks, the second one too, stores the card's id, or the
  topic's group's (`cardPlace`, through `ToolDraft.pollPlace`, which is not
  a draft: it stays once the words are used).
- **It closes once its card is hidden or gone** (from another tab too): the
  card deleted, a topic's group gone, or the card hidden from its viewer on a
  board, in Brainstorm or in a step before it, a group read whole as on the
  board (`cardStillShown`, which `useSessionTools` asks through the screen's
  `cardShown` and closes the dialog as the render finds it). As the card's
  comments and editor close (*Open board*): it went on quoting the card
  whole, and a poll or an agreement sent from it would say what it holds.
  The card hands its id, or the topic's group its id (`ticketId`, `groupId`
  on `CardContext`): the dialog closes on it, and a poll asked there stores it.
- **A poll is drawn on its card** (`CardPolls`), under the card's words and
  above its foot row, wherever that row is drawn: Brainstorm, Group (a
  grouped card too), Vote and the open board, never on a card its viewer
  cannot read, nor on the one being edited. On a **Discuss topic**, a card's
  topic draws its card's polls, a group's topic its group's, and each small
  card of the group its own, all lifted above the topic's stretched focus
  button (`relative z-10`), as the topic's other controls are. **Below sm
  the topic's header wraps** (`flex-wrap sm:flex-nowrap`): its number and its
  column (the topic's words, votes, polls and small cards) take the first
  line, "Move On" and the chevron the end of the second. On one line beside
  them, the column kept 70 to 130px of a 390px screen (less for the
  facilitator, whose chevron says "Click to discuss"), and a poll's answers
  broke letter by letter (WCAG 1.4.10). The box that holds the number and the
  column is not positioned, so the focus button's `::after` still covers the
  whole header, its second line included. From sm, one line, as before.
  A group's poll is drawn on its Discuss topic only: the board's group has
  no tools button,
  so only Discuss asks one. A health check draws no card, and nothing changes
  there. The views and the writes are the Polls section's, handed down by the
  controller (`cardPolls`: `of(place)`, `answer`, `reveal`, `total`,
  `isLive`), never a second copy of their rules; without the tools nothing
  is drawn.
- **Its controls are the poll's, never the card's.** A tap that ends in a
  card's poll is left to it, as a tap on a button is (`inCardPolls`, which the
  card's and the group container's `onTouchEnd` read beside
  `closest('button, textarea, input')`): the row's label checks its radio,
  and the card is not picked up, held or moved, its group neither. A press
  that begins there and is dragged on moves nothing (`refusesPollDrag`
  cancels the card's or the group's drag at its start, read from the press
  `pressRef` holds). A click reaches no handler of the card (it has none), and
  on a Discuss topic none of the focus button's, which the poll lies above.
  The keyboard: Tab reaches the poll's one button, in its header, then the
  radio group (the chosen answer, else the first), in the order they are
  drawn; the arrows move between the answers, answering as they move, as
  native radios do. No key the board listens to (Escape puts a held card
  down) is kept from it.

## Written with the card

Asked by the product owner on 2026-12-22, with TeamRetro's own screens: a poll
or kudos could only be asked from the side panel or from a card already
written, in a dialog, and nobody found it. They are now chosen **in the field
a card is written in** (`CardComposer`), in Brainstorm and on the open board. A
card carries one thing: a poll, or a kudos. An agreement is still proposed from
the card's tools, which stay. A health check has no card, and changes nothing.

### The field

- **Two buttons under the text**, "Poll" and "Kudos", an icon and its word,
  `aria-expanded`; then "Press Enter to add" and the round "+", as before. The
  hint is drawn whole or not at all: in a narrow column its box, one line high,
  clips it, and it stays the field's description (`aria-describedby`). Kudos
  turned off by the facilitator take their button away, and their open list,
  whose focus goes to the field; offline, both wait (`disabled`), as the field
  does.
- **A list opens in the column, under the field**, and pushes the cards down:
  it is never a layer over the board, which would cover what is being written
  on a phone. One list at a time. It closes with its button, Escape
  (`usePopoverEscape`, *Accessibility*), a choice, the card added, or the
  connection lost, and **never by a press elsewhere**: closed under a press,
  it moved the board away from it. As it opens it is brought into view with its
  field (`scrollIntoView`, `block: 'nearest'`; smooth only when
  `motionAllowed()`).
- **A poll in one press** (`PollPicker`): the eight sets of answers
  (`POLL_CHOICES`, the order the form follows too), "Options of my own" first,
  a line under it, then the scales, each a row. The list takes the keyboard,
  the arrows move in it as Tab does (`moveInList`). Chosen, the field asks "Ask
  your question…" and the answers are drawn under it as the poll will write
  them, in the session's template language (`pollAnswers`, `lang` said when it
  is not the reader's); options of one's own are typed there, in the form's own
  fields (`PollOptionFields`), Enter in one of them adding the card.
- **Kudos in one press** (`KudosPicker`): the six kinds as badges over their
  words, "Thank you" chosen, then the people under a search (`matchesSearch`,
  the board's: neither accents nor case count). One press on a person chooses
  them and closes the list, Enter the one person left by the search. They are
  the people and the groups of the kudos form (*Whom a kudos goes to*), each
  beside their face, and in an anonymous session the team's members only, with
  no picture. Someone who may not be thanked now is said why at once
  (`kudosRefusal`), the list left open. The search takes the keyboard as the
  list opens where something hovers; on a phone, whose keyboard would cover the
  list, the reader taps it when they want it.
- **✓, or Enter, adds the card and what it carries in one session write**
  (`addWrittenCard` in `Session.tsx`): no screen ever holds one without the
  other. The poll and the kudos are made by the tools' own `prepare`
  (`usePollsTool`, `useKudosTool`: the checks of the side panel, run on the
  screen and again in the write), never a second copy of their rules. What is
  missing or refused (no question, two options alike, a session that holds as
  many polls as it can, kudos turned off meanwhile) is said in an alert under
  the field, nothing is written and the words stay. An Enter held down since it
  chose from a list adds nothing by itself (`event.repeat`): it sent the kudos
  before their message was typed. **✕ takes the poll or the kudos off and keeps
  the words.** After ✓ the field is empty, focused and an idea's again.
- **React never fills the field** and never draws it again: it is the same
  element whatever is chosen (`KudosBubble` without kudos draws nothing around
  it), so neither the words nor the focus are lost. What was chosen is this
  browser's until the card is added; an outage keeps it.

### The card

- **A poll written with a card is a poll asked on it**: the card's words are
  its question, `ticketId` its place, and it is drawn and answered there as any
  (`CardPolls`, *Tools from a card*).
- **A card that gives kudos draws them** (`KudosBubble`): a white bubble with
  the kind's badge and word in the kind's colour (`KUDOS_KIND_LOOK`: an icon,
  a word and a colour, never the colour alone; measured,
  `__tests__/kudosLook.test.tsx`), the message, and "To {name}", or "To you"
  for whom it thanks. The field draws the same bubble around itself while the
  kudos are written, so what is written looks like what is added.
- **Its text is the whole kudos in words** (`kudosCardText`), "To Marie: Thank
  you.", the message under it, in the session's template language: content, as
  a poll's answers. So every place that shows a card's text says the kudos, one
  without a message included, and none had to learn what a kudos is: Discuss, a
  vote button's name, the comments, the search, the export, the assistant, an
  older client. The board alone reads that line back (`kudosCardMessage`:
  either language, whatever name it holds, with or without its full stop) and
  writes only the message as words. A line that is no longer the kudos' own (an
  older client lets its author reword the whole text) is shown whole.
- **To whoever writes the card, it and what it carries are one thing**
  (`cardExtras.ts`), written in one session write. The card's editor opens on
  the message alone and writes it to the card and to the kudos; it may be
  emptied, as no other card may. Rewording a card rewords the question of the
  poll its author asked on it, as long as that question was the card's words.
  Deleting a card deletes its kudos and its author's polls. A poll **someone
  else** asked on the card, from its tools, is theirs: it changes with neither.
- **What a hidden card carries is hidden with it** (`withoutHiddenCards`, for
  a poll asked from the card's tools too): the board draws neither, and the
  side panel lists neither, counts no news, rings nothing and says nothing,
  until the card is shown. The poll's question is the card's words, and the
  kudos' message too: listed there, they said what a card its reader was not
  shown yet holds. **In the steps before Brainstorm too**, which draw no card
  but keep the side panel on screen: only Group and the steps after it show
  every card (`phaseShowsEveryCard`), so a facilitator going back to Welcome
  with the cards hidden shows nothing of them. Only the lists and the news
  leave them out: the limits and the writes read the whole session. A card
  that is gone hides nothing.
- **Kudos given with a card count as any other**: listed in the Kudos section,
  counted on the Members tab, listed in the export's Kudos section, where the
  card is also among its column's. In the Insights words only the message
  counts (*Insights*).

### The kinds' tiles in a column

A column's field can be 230px wide (three columns beside the open side panel at
1024px), so the tiles follow the list's own width (`@container`): under
14.75rem, one to a line, the word beside its badge; from there two, the word
under its badge; three from 24rem. "Congratulations" is 93px at 12px in Geist
and 109px in the wide fallback font, and broke in two in a 99px tile. The tick
sits in the tile's top corner, above the word where the tile is a column.
`e2e/i18n.spec.ts` measures the field at rest, with each list open and every
tile, in the three layouts and both languages, from 320 to 1920px.

## What each tool shows

- **Kudos**: the facilitator's switch (`role="switch"`, its state in
  `aria-checked`); the form (the six kinds as radio tiles, icon and word, the
  chosen one outlined and ticked; the recipient; the optional message; Send,
  which says "Kudos sent to …" in a status region); the kudos given, newest
  first, each "{kind} for {recipient}" ("Pour {recipient} : {kind}" in
  French, the words below), its message, and "From …" outside an anonymous
  session. Off, a notice replaces the form and the list stays.
- **The kinds' tiles fit their words.** One column until the panel itself
  is 28rem wide (`@md:`, the drawer never is; the dialog from a phone of about
  540px), two from there, never three: "Congratulations" is about 108px in
  Geist and 127px in the wide fallback font, and with two columns at 320px
  and three from 640px it ran out of its tile, over its tick and off the tab
  (27px of sideways scroll at 320px, WCAG 1.4.10). The tick has a corner of
  its own, kept on every tile (`pr-7`), so choosing a tile never moves its
  word; a word wider than its tile wraps (`wrap-break-word`) rather than
  spill. `e2e/i18n.spec.ts` chooses the longest single word
  ("Congratulations", "Impressionnant") and measures every tile, in the dialog
  at 320, 390, 520, 640 and 1280px and in the side panel's drawer at 1280px,
  in both languages. "Un vrai plaisir" has more letters but is narrower
  (91px in Geist and 111px in DejaVu Sans, against 104 and 123px for
  "Impressionnant"), and could wrap between its words where a single word
  cannot: choose another word if a new one is wider.
- **Each notice is said, even in the same words.** A live region speaks when
  its content changes, and the same words set again change nothing. The
  kudos form's notices are numbered per send (the status's line keyed on it,
  the alert mounted anew), so "This session holds as many kudos as it can"
  is said again on a second try; "Kudos sent to …" is emptied anyway by the
  recipient's list, which a send resets.
- **Whom a kudos goes to** (`kudosRecipients.ts`, pure). In a named session,
  **every member of the team, in the session or not**, and everyone still in
  it, a guest who is not a member included: oneself aside, each person once
  (by id), named as the session names them, else as the team does, sorted by
  name. A guest who left is not offered; a former member never is (the list
  is built from `team.members`; `archivedMembers` reach the hook as
  `formerMembers`, read for names only). Where some members
  are not in the session, the recipient list draws two labelled groups
  (`optgroup`), "In this session" then "Other team members", so the viewer
  reads who is here; otherwise one plain list (the product owner, testing
  55.2: kudos must reach a teammate who is not at the retrospective). **In an
  anonymous session, the team's members** but oneself, in one plain list,
  never the live roster: a name joining the list as "Participant 5" comes
  online would say who Participant 5 is, and so would a group of the people
  in the session (the invitees rule of *Session shared*). The recipient is
  named, as an action's assignee is. A kudos to someone who is not in the
  session is listed with their name, counted on the Members tab and named in
  the meeting export, all by id; once that member is removed from the team,
  the list still names them from its former members (`formerMembers`, read
  for names only and never offered), as the export does.
- **The words** are the ones a team writes on a kudos card, not the English
  translated. In French the kinds are Merci, Bravo, Chapeau, Félicitations,
  Impressionnant and Un vrai plaisir ("Quelle fierté" and "Quel bonheur" read
  as a translation, the same field report); a list line reads as a card
  addressed to someone, "Pour Marie : Chapeau" (U+00A0 before the colon:
  "Merci pour Marie" said thanks for Marie), and its sender "Envoyé par
  Ana" ("De Ana" wants "D’Ana" before a vowel). The card's hints say "Lancer
  un sondage" ("Sonder la salle" was "poll the room" word for word). The
  export says the same (`kudos.doc.*`).
- **A poll on its card** (`CardPolls`), as TeamRetro draws one, compact for
  a card 18rem wide: a white inset under the card's words, its header the
  title "Poll" ("Sondage") beside the `how_to_vote` icon (aria-hidden),
  "Closed" ("Clos") in a chip when it is, and the poll's one button; its
  question written only when it is not the card's words as the card's tools
  prefill them (`cardDraftTexts`; a group's topic compares its title), so the
  card's words are never written twice; its options as **the full-width rows
  of one radio group**, native radios (`accent-indigo-600`) in a fieldset
  named "Your answer to “{question}”" (sr-only legend), each radio named by
  its label (`aria-labelledby`). The viewer's answer is checked, ticked and
  outlined, never said by a colour alone. **The tick has a corner of its
  own on every row** (`pr-7`, the tick placed in it), as the kudos tiles keep
  theirs: drawn beside the chosen answer only, it took 24px from its words,
  and choosing a long answer rewrapped it and moved the rows below.
  **Results shown**, each row writes its count and share ("2 · 67%", the
  radio described by "2 answers, 67%") over an aria-hidden bar of its share
  (`bg-indigo-200`, its width never transitioned), beside the answer's words
  while they keep 5rem (`basis-20`), else under them at the row's end (the
  row wraps): in a group's small card on a 320px phone, 53px were left
  beside "1 · 100%" and "Strongly disagree" broke inside both its words;
  **hidden**, no count at all and one line says so ("Results hidden for
  now."). **A count keeps the room of the widest it can be**, everyone in the
  session on that answer (`COUNT_ROOM`, its words in `data-widest`, drawn by
  the style sheet: no text, nothing reads it), here and in the side panel. The
  results being shown from the start, every answer changes the counts while
  the poll is pressed: from "0 · 0%" to "1 · 100%" a count took 14px from the
  words beside it, and choosing another answer moved the rows under it by
  22px at 320px. Its foot: "n of m participants answered", counting only
  those still in the session.
  **The one button**, for its author and the facilitator only, is Show or
  Hide results, named after the question (`polls.revealNamed`,
  `polls.hideNamed`; `pollLook`'s `POLL_CONTROL`, as in the side panel), at
  the end of the header's line, where nothing above it changes when it is
  pressed; both its words share one grid cell, the one not said `invisible`
  and aria-hidden, so it keeps its place and its size whichever it says. In
  the foot, under the line that goes once the results are shown, it jumped
  up by that line when pressed (22px, 38px in French, where the line wraps),
  and a second press at the same place missed it. **A poll that takes no
  answer** (closed, or the session not live) keeps its radios, and offline
  its button, in the tab order, `aria-disabled`, never `disabled`: a press or
  a key there writes nothing and the radio checked stays the answer (the
  press is cancelled, a change is not written). Disabled, the control
  holding the keyboard dropped it to the page as the poll closed under it or
  the connection went (*Accessibility*, "A button that waits says why, and
  keeps its place"). The lock is said in words, "Closed" on the poll and the
  session's banner offline, and shown by the cursor; the locked button is
  `POLL_CONTROL_LOCKED`, slate-600 on slate-100, measured. Closing and
  deleting stay in the side panel; "Asked by" and who answered what are never
  written on a card. Every text measures 4.5:1 at least, on white and over
  the bar (`__tests__/cardPolls.test.tsx`); long words wrap
  (`wrap-break-word`, the fieldset `min-w-0`), so a narrow card grows taller,
  never wider.
- **The side panel says a poll is on a card**, in words, a chip "On a card"
  ("Sur une carte"), only while that card, or its group, is still in the
  session (`placeStillThere`, shown to the viewer or not), and never quotes
  the card: a card hidden from its viewer would say what it holds.
- **The form lists every set of answers** (56.1), as the column's field does:
  radio rows in a group "Answers" (`POLL_CHOICES`), "Yes / No" chosen, the
  fields of one's own options under their row. It was a `<select>`, which
  showed one of the eight.
- **Polls**: "New poll" opens the form (the question takes the focus; the
  focus comes back to "New poll" once the form is put away or a poll deleted,
  and stays on a poll its viewer closes, on that poll's Show or Hide results
  button: "Close poll" goes with the close, and the poll moves below the open
  ones, a node React moves losing the focus, so `PollCard` puts it back in a
  layout effect once the closed poll is drawn);
  the polls, the open ones first, each newest first. A poll shows its question,
  Open or Closed and Results shown or hidden **in words**, "Asked by …" (never
  in an anonymous session), "n of m participants answered", the viewer's own
  answer as radio pills in a fieldset named after the question, and, while
  they are shown, the results as a list named after the question whose items
  write out each option's count and share (the bars are decoration,
  aria-hidden).
  As on a card, a closed poll's answers, and offline its Show or Hide, Close
  and Delete, stay in the tab order, `aria-disabled`, a press writing nothing
  (`PollCard`; "Closed" says the one, the offline line above the polls the
  other, the cursor shows both).
- **The results are shown from the start** (56.0), to everyone, as the answers
  come in. Its author or the facilitator hides them, from everyone, themselves
  included, and shows them again: a room that wants to vote blind hides them
  before anyone answers. The form has no choice to make: Hide results is on
  the poll as soon as it is asked.
- **Who answered what is never shown**, in any session, to anyone, the
  facilitator included.
- **Who left counts for nothing.** "m" is the participants still in the
  session; an answer from someone the facilitator marked as having left counts
  neither in "n" nor in the results. It is kept, and counts again if they come
  back.
- **A preset's labels are content**: written onto the poll when it is created,
  in the session's template language (a retrospective's `templateLanguage`, a
  health check's built-in model language, else the viewer's), as every text
  written onto a session is (*i18n*). A poll asked in French reads "Oui / Non"
  to an English reader.
- **A kudos received** is news on the Kudos button (and rings it) and is
  said in the live region (*The live region*); in an anonymous session, any
  two kudos of one kind read alike and are said again all the same.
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

- Kudos given with a card are in the Kudos section as the others are; the
  card itself is in its column, in its own words ("To Marie: Thank you. …").
- Kudos are listed in the order they were given, each "{kind} for
  {recipient}" ("Pour {recipient} : {kind}" in French), its message, and
  "from {sender}" ("envoyé par …") **only outside an anonymous
  session**: the anonymity promise of `utils/sessionSummary.js` names the
  recipient (as it names an action's assignee) and never an anonymous
  session's sender; the CSV has no Sent by column there at all.
- Polls are listed in the order they were asked, each with how many answered
  (who left aside), Open or Closed, and its results (count and share, the
  share written the reader's way) **unless they are hidden**, which it says
  ("Results not revealed.").
- The words are the dictionaries' `kudos.kind.*`, `kudos.doc.*` and
  `polls.doc.*`, re-declared in plain JavaScript for the server
  (`utils/sessionToolsSummaryLabels.js`, merged into `SUMMARY_LABELS`);
  `__tests__/sessionToolsSummary.test.ts` fails if they drift.

## Realtime and the own-change ledger

Each person's own writes survive a healed snapshot (*Realtime*):
`registerOwnToolChanges` claims, from both screens' choke point, a slice per
own new kudos (`kudos:<id>`), own new poll (`poll:<id>`), own answer
(`pollAnswer:<id>`), a poll's results shown or hidden (`pollReveal:<id>`), its
close or deletion (`pollControl:<id>`; a poll this screen no longer holds is
taken out of a broadcast that still carries it) and the facilitator's switch
(`kudosSwitch`). The results and the close are claimed apart: every poll starts
with its results shown, and a close re-applied with them showed again what
someone else had hidden at the same moment. An answer given, or results shown,
on a card are the same writes through the same choke point (`usePollsTool`'s
`answer` and `reveal`, handed to `CardPolls`), so the same slices keep them
(`__tests__/cardPollsBoard.test.tsx` → *the own-change ledger*). A poll's
place is part of the poll: its slice re-adds it whole. `mergeOwnToolChanges` re-applies a
claimed slice over a broadcast that lacks it until the server agrees or the
claim expires, and never touches anyone else's entries. A close is final
whoever made it: the incoming closed state wins, and an answer is not
re-applied to a poll the broadcast says is closed; and a broadcast older than
the state on screen (`isOlderState`, two pods, as for the review summary in
*Realtime*) never reopens a poll the screen holds closed, claimed or not. It
re-sends nothing: the server holds the newer state (review of PR #608, a
Codex finding; `__tests__/sessionToolsLedger.test.ts`). **A poll that goes with
its card is not claimed** (`wentWithItsCard`), as the card's deletion is not: a
refused write brings the card back, and its poll and its kudos with it. A card
written with a poll or kudos comes back whole from a broadcast that lost it,
however long the connection was cut: the card as a pending creation
(*Realtime*), what it carries by its slice. The switch is facilitator-only, so
its claim is dropped when the viewer stops facilitating
(`dropFacilitatorToolClaims`), as the agreements' decisions are.

## Merge, restore, backups

- **Team merge** (*Team merge*): a session's kudos follow their sender and
  their recipient through the member map, a poll its author and each answer
  its participant (`rewriteSessionCommon`); an entry that is not one is
  carried as it is. Two ids of one person unified by the merge can turn a
  kudos into one to oneself, which no screen shows. A poll's `ticketId` or
  `groupId`, and a kudos' `ticketId`, are carried as they are (each entry is
  copied whole), and stay right: a merge rewrites member ids, never a card's or
  a group's.
- **The server** reads no poll: `server/services/sessionGuard.js` protects
  `kudosDisabled` alone, so a poll's place travels as the rest of the poll.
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
- The side panel and the news store nothing: an older client draws the old
  panel and button, and ignores what this release keeps in `localStorage`
  (`retro-session-tools-seen`).
- **A poll's place** (`ticketId`, `groupId`) is unknown to a client of the
  previous release: it shows the poll in its side panel only, and keeps the
  place when it writes the poll back (its writes copy the stored poll, and
  it sends the whole blob it holds). **Residual:** during the rollout, a
  poll asked from a card by an older client stores no place, and is drawn on
  no card, only in the side panel, as before.
- **Results shown from the start** (56.0) change no field's meaning: the poll
  says `revealed: true`, which every release that knows polls reads. A poll
  asked by a client of the previous release says nothing and stays hidden, on
  every screen, until its results are shown.
- **A card written with a poll or kudos** (56.1) reads on every release. An
  older client shows a kudos card as its words, "To Marie: Thank you. …", lists
  the kudos in its Kudos section, and keeps `ticketId` in what it writes; it
  draws the poll on its card since 55.3. **Residuals**, while an older client is
  in the room: it lists, counts and announces what a hidden card carries; its
  editor rewords the whole text of a kudos card, leaving the kudos' message as
  it was; and it deletes the card alone, whose kudos or poll then stays in the
  side panel on its own.
- The header's button keeps its test ids (`session-agreements-button`,
  `session-tools-badge`); the panel footer's button
  (`session-agreements-panel-button`) is gone, the rail taking its place, and
  the live region is `session-tools-announcer` (it was `kudos-announcer`,
  when it said kudos only).

## Stated residuals (not only during a rollout)

- **A poll asked from a card before the place was stored** (on the test
  builds 55.1 and 55.2 of this branch, the only ones that could ask one) has
  no card: it stays in the side panel, without "On a card", and is drawn on
  no card; the same poll asked again from the card is drawn there. Nothing
  guesses its card from its question: a poll asked from the side panel with a
  card's words would be pinned to that card, and two cards can share words.
- Identity is self-asserted (D2): who sent a kudos, who asked a poll and who
  answered are what each client writes. A participant can send a kudos under
  another's id, or control a poll by claiming its author's id.
- **Who answered what is on the wire**: the stored poll keeps each person's
  answer by id (it must, to let them change it), and every client of the
  session receives the session. The screens and the export never show it; a
  participant reading the socket traffic can. Likewise an anonymous session's
  kudos keep their sender's id.
- **Results shown as the answers come in let the room guess** who gave one: an
  answer that lands as someone presses reads as theirs, and in a room of two
  each knows the other's, in an anonymous session too. Hiding the results
  before anyone answers is the way to a vote nobody can read.
- An answer and a close sent at the same moment: the order the server takes
  them in decides. An answer taken before the close counts; one that meets
  the closed poll is dropped (the closed state settles its claim) and the
  poll shows closed without it.
- A kudos, a poll or a proposal that arrived while the viewer was offline is
  not announced when they come back, nor rung: the arrival watcher baselines
  on the first state after a reconnection. It is still counted as news on its
  button. The same for what arrives in the quiet seconds after that state.
- **What was seen is this browser's.** Another device or browser shows the
  same news again, and so does clearing the site's data; a browser that
  refuses storage (some private modes) shows it again after each reload. A
  61st session written pushes out the oldest, whose news comes back if it is
  opened again. A poll's results hidden, then shown again, while the viewer
  was away are not news to them: this browser never saw them hidden.
- **An agreement added outside a session is not news in the next one**: one
  added on the Dashboard, or in another session, before the viewer first
  opens this one counts as already there.
- **Below lg there is no drawer**: a tool is seen only in the dialog, and
  from lg only in the drawer (the header's button is not drawn there).
- **The reading order follows the screen**: the drawer comes before the
  rail, so from a rail button, Shift+Tab reaches the drawer's content.
- **A kudos to someone who is not in the session reaches them later**: no
  live region and no news on a screen they do not have open, and no e-mail
  (declined). They read it in the session's kudos, "for you", when they open
  it, and in their count on the Members tab.
- **The members offered are the team as the screen opened it**: a session
  screen's `team` is refreshed on the Dashboard, not during the session, so a
  member added or archived meanwhile joins or leaves the list once the viewer
  comes back from the Dashboard or reloads. Someone who joins the session is
  offered at once, as a person in it.
- An agreement started from a card keeps no link to it, and a poll keeps the
  card's id, never its words: they are copied once into the question. An edit
  of the card afterwards rewords only the poll its author asked, and only while
  its question was the card's words (*Written with the card*); a poll someone
  else asked, or a question changed in the form, stays as asked, and the card
  then writes it under its new words, which no longer repeat it. The dialog's
  quote does not follow an edit either: it only closes once the card is hidden
  or gone.
- **A poll whose card is gone** (someone else's poll on a card deleted since, or
  one asked on a group since dissolved) is drawn on no card: it stays in the
  side panel, without "On a card".
- **A poll on a hidden card waits for the card**: who cannot read the card finds
  the poll nowhere, and answers it once the cards are shown.
- **What a hidden card carries is on the wire**, as the hidden card's own words
  are: every client receives the session. The Members tab, on the Dashboard,
  counts a kudos as soon as it is written, its card shown or not.
- **A kudos card's words keep the name they were written with**: someone who
  changes their name since is named anew in the bubble and in the Kudos section,
  not in the card's own line (Discuss, the export's column).
- **A drag a touch screen starts with a long press** (where the browser
  offers one) is not refused from a card's poll: the board refuses the drag
  of a press the mouse began there (`pressRef` holds the mouse's press). A
  tap there is the poll's on every screen.
- **The arrows answer as they move** in a card's poll, as in the side panel:
  a native radio group checks the radio the arrow reaches, and each is a
  write.
- **Results shown, the counts take room**: each row's count and share sits
  beside its words, or under them in a narrow row, so hiding or showing the
  results can rewrap a long answer or put a count on a line of its own, and
  move the rows below once, as the line "Results hidden for now." comes or
  goes; the button sits above all of it. On a card, an answer moves nothing,
  the results shown or hidden: the tick has its corner and each count the room
  of the widest, which only the tenth or the hundredth participant widens. In
  the side panel the tick still widens the pill chosen, which can rewrap the
  pills and move the results under them by a line. A word longer than a
  narrow row (an option of one's own) still breaks rather than overflow.
- **Offline, "New poll" and the poll form are still `disabled`** (the side
  panel): a field typed in when the connection goes loses the keyboard to
  the page. The offline line says why; a poll's own controls keep it.
- **A tool's drawer at 1024px leaves the Icebreaker 624px**: its rows of
  buttons wrap and the longest French question scrolls in its field until the
  drawer shows the participants again or is collapsed.

## Guarding tests

- `__tests__/sessionToolRules.test.ts` — the shared rules of both tools, and
  a poll's place (`pollPlace`: an id of 1 to 128 characters, malformed
  values and both fields read as no place, a malformed place never hiding a
  poll; `pollsAt`: one place's polls in the Polls section's order, a group
  never taken for a card).
- `__tests__/cardPolls.test.tsx` — a poll on its card, through the tools
  harness: nothing without the tools or on a card no poll was asked from;
  the rows of one radio group, open polls first, the question only when it
  is not the card's words; answering (checked, ticked, outlined, written
  through the session); the tick's corner kept on every row, the chosen
  row's padding the others'; no count while hidden and the line that says
  so; each count and share with its bar once shown, and the room of the widest
  count kept on every row; "n of m" without who
  left; the one button for the author and the facilitator only, in the
  header beside the title and "Closed", before the answers and the hidden
  line, its two words in one grid cell, and none for another participant;
  closed, and not live, the radios and the button `aria-disabled`, never
  disabled, a press or a key writing nothing and the radio checked staying
  the answer, the locked button's colours measured; the keyboard kept where
  it was as the poll locks and unlocks; another person's answer arriving;
  French; the keyboard (Tab to the button, then the answers, the arrows);
  where a tap or a drag starts (`inCardPolls`); every text's contrast, over
  the bar too. And the side panel's "On a card", only while the card or the
  group is there, never quoting the card, in both languages.
- `__tests__/cardPollsBoard.test.tsx` — the retrospective screen: a card's
  poll under its words in Brainstorm, Group (a grouped card too), Vote and
  on the open board, none on the board's group, on a card its viewer cannot
  read, nor on the card being edited; a tap on an answer answering and
  picking up nothing (a card, a grouped card, a group in Brainstorm), the
  card's words still picking it up; a drag from an answer moving nothing (a
  card, a group), the card's words still dragging it; the own-change ledger
  keeping an answer through a state that healed it away (and re-sending
  it); on Discuss, a card's topic, a group's topic and each small card with
  their own polls, every one of them lifted above the facilitator's focus
  button (`relative` and `z-10`, both: jsdom does no hit testing, so it reads
  the classes, and `e2e/kudos-polls.spec.ts` presses them), and an answer
  taken there that no handler around the poll turns into a focus change (it
  cannot tell whether the stretched button lies above the poll).
- `__tests__/cardComposer.test.tsx` — a card written with a poll or kudos, on
  the retrospective's own screen: the list of answers, one press, one session
  write that adds the card with its poll or its kudos; the words typed before
  kept; what is missing or refused said, nothing written; options of one's own;
  ✕ keeping the words; the session's language and the reader's; the search,
  Enter on the one person left, "you"; kudos turned off, before and meanwhile;
  each person's picture, and none in an anonymous session; a list closed by
  Escape or its button, one at a time, brought into view, and its focus back in
  the field when kudos are turned off; offline; the card sent again with what
  it carries after a two-minute cut; the open board; then what a card carries
  hidden with it (the board, the side panel, the live region, in Brainstorm and
  in each step before it), listed on its own once the card is gone and still
  seen once shown again, its editor on the message alone, a message taken away,
  a poll reworded and deleted with it, and the author's own poll never news to
  them.
- `__tests__/cardExtras.test.ts`, `__tests__/kudosCard.test.ts` — the pure
  rules of what a card carries, and of a kudos card's words (every kind, both
  languages, any name, a message on several lines, a line reworded elsewhere,
  the entries this release cannot read kept).
- `__tests__/kudosLook.test.tsx` — each kind told by an icon and a word, its
  word and its icon at 4.5:1 on their own ground, the bubble's order and words
  in both languages, and the field left the same element without kudos.
- `__tests__/kudosRecipients.test.ts` — whom a kudos goes to: everyone still
  in a named session, then the team's other members, a member who left among
  them and never a guest who left, one plain list while every member is
  here, each person once under the session's name, the reader's order, an
  anonymous session's members only in one plain list, entries that are not
  people skipped.
- `__tests__/sessionToolsNews.test.ts` — the marks of each tool, an item
  counted once, the viewer's own writes, a pending poll, the marks a poll that
  hides its results takes back, the facilitator's decisions and additions,
  what this browser keeps (per session and viewer, the 20 most recent,
  pruned, changed from what it holds by then), and every way storage fails,
  toward news.
- `__tests__/sessionSidePanel.test.tsx` — the rail and the drawer: the
  participants first, switching, closing, "Expand panel" on the section shown
  last, the focus kept on the toggle, each tool's news on its button in words
  and on a badge, cleared once on screen, the word and the badge's figure in
  the name as axe reads them (in both languages), later changes, a pending
  poll kept, the ring (and none for a section on screen; again for a poll's
  results, its close and a decision once seen, never twice; for the results
  shown at the end of a blind vote, none as they are hidden, nor for whoever
  shows them from a card), what was seen not counted again once a broadcast
  dropped it and the next brought it back, nor forgotten by another tab as a
  poll's results are hidden, the contrast of each word, the words in French,
  and the panel drawn without the tools.
- `__tests__/sessionTools.test.tsx` — the header's button (its name and badge
  with the news, opening on a poll that awaits, then on news, then on the tool
  viewed last, drawn below lg only, stepping aside for the sync chip, what was
  seen remembered per session and viewer across a reload, a broken storage
  showing news again, nothing written before the server's first state, the
  ring), sending kudos, the limit, anonymous sessions of both types, the
  facilitator's switch, the recipient list (the people still in the room,
  then the team's other members, each group under its label; a guest still
  in the room; a member who left; one plain list while every member is in
  the room, and in an anonymous session), a kudos to a member who is not in
  the session listed with their name, and still named once that member is
  removed from the team (`formerMembers`, never offered), the French kinds,
  groups and lines, the French switch's hint naming the kudos,
  the live region (a kudos and its anonymous form, a
  kudos that reads like the one before it said again, nothing while the kudos
  are on screen, a poll someone else asks, never named in an anonymous
  session, a poll gone from one broadcast and back said once, the newest said
  of arrivals in several tools at once), the "full"
  alert said again on a second try, preset labels in the
  template language, every set of answers listed with "Yes / No" chosen,
  options of one's own, no ring for a poll the viewer asks, "n of m" with a
  participant who left, a new poll's results shown from the start and following each answer,
  its author free to hide them, the room of the widest count kept on every
  result in both languages, the offline notice in both languages, the
  author's and the facilitator's controls, the focus kept on a poll its
  viewer closes, a
  closed poll's answers `aria-disabled` and writing nothing, the keyboard
  kept on a poll that locks (on an answer once someone else closes it, on
  Show, Close and Delete once offline, each pressed in vain), the delete
  confirmation, entries this release cannot read kept on write.
- `__tests__/cardTools.test.tsx` — the drafts (one line, cut without halving
  an emoji), whom a card offers kudos to, what still shows to its viewer
  (`cardStillShown`: a card or a group hidden by a board, by a Brainstorm or
  in a step before it, deleted, gone), the button (its title, revealed on
  hover, nothing without the tools, in French for a participant and the
  facilitator), the dialog
  (the quote, the tabs, each prefill, the focus; no Kudos tab for one's own
  card, a group, an anonymous session, kudos off or a guest who left; a
  member who wrote the card and left still thanked, already chosen; a
  success staying on its tab, the draft used once; the facilitator's
  addition; nothing written offline, the offline notice under the form; a
  full session opening on its polls, the words kept; every poll the card's
  tab asks storing the card, or the topic's group, and none for a poll asked
  from the session tools or a card that names none).
- `__tests__/discussCardTools.test.tsx` — a Discuss topic's button (revealed
  by the topic's hover, above the focus button), a card's dialog and a
  group's (its title, no kudos), and the dialog closing once the retro goes
  back to a Brainstorm that hides the card or the topic's group is gone.
- `__tests__/sessionOpenBoard.test.tsx` (*closes a card's tools*) — a board
  card's dialog closing once the facilitator hides the cards, staying on the
  viewer's own card, and closing once the card is deleted.
- `__tests__/sessionAgreements.test.tsx` — the agreements tool, and a
  proposal someone else makes said in the live region.
- `__tests__/sessionToolsScreens.test.tsx` — both screens, a retrospective and
  a health check, with a mocked sync service: one state per screen (the
  header's badge and the rail count the same news), a kudos received said
  once the server's first state is drawn and its quiet seconds are over, and
  the first state after a reconnection announcing nothing, however late it
  comes (each screen's `serverStateApplied`, set and put down).
- `__tests__/sessionToolsLedger.test.ts` — every slice through a healed
  snapshot, in both session types, a close that never shows again the results
  someone else hid, the switch's claim dropped with the role, and a card and
  what it carries put back together, or brought back together when its deletion
  is refused.
- `__tests__/sessionGuardRestore.test.ts` — the switch protected and restored.
- `__tests__/sessionToolsSummary.test.ts` — the export: sections, order,
  anonymity, who left, results only when revealed, the CSV, the words' drift,
  the French kinds and line, a member who was not in the session named.
- `__tests__/memberKudosCount.test.tsx` — the Members tab's counts, a kudos
  to a member who was not in the session counted, and its icon sized with
  the important modifier.
- `__tests__/teamMerge.test.ts` (*kudos and polls*), `__tests__/teamRestore.test.ts`
  (*kudos and polls*).
- `e2e/kudos-polls.spec.ts` — a retrospective with a participant, from the
  rail (ask, answer, "n of m" and the results following live on both
  screens, hide, answer, show again, close with the focus kept on the poll
  and its answers `aria-disabled`, delete; the facilitator's Polls
  button counting the poll, and the header's button with its badge at
  320px; a proposal and a kudos news on the
  facilitator's rail, said in the live region and cleared once their section
  is shown; the recipient list's two groups, and a kudos to a member who
  never joins, on both screens; the switch; a poll asked from a card, its
  question filled, hidden from the other screen with its card, then news there
  once Group shows the cards, "On a card" in the
  facilitator's side panel, and drawn on the card on both screens,
  answered there by the participant, its results hidden and shown again there
  by the facilitator, the button's box the same after each press, who answers
  too, each count following on both screens; a poll on the agreement scale
  asked on a second card by the facilitator and answered; that card grouped
  from the keyboard with the first, a
  poll asked on the group's topic in Discuss, its answer, its Hide and Show
  results and the small card's Hide results pressed for real above the
  focus button, which none of them toggles; the topic's header measured at
  1280px (one line), then at 390 and 320px (the column beside the number as
  wide as the topic, its polls with it, "Move On" and the chevron under it
  at the line's end, no word of an answer broken, the small card's long
  answers and their counts included (beside them at 390px, under them at
  320px), nothing past the side), and at 320px choosing another answer
  moving no row and narrowing no answer's words, the results shown, then
  hidden), the Members tab's counts, the absent member's too, and a health
  check's poll with options of one's own; a second retrospective, where a poll
  and kudos are written with a card, from the keyboard and with presses, hidden
  from the facilitator with their cards, news and drawn there once the cards
  are shown, answered, then reworded and deleted with their cards on both
  screens; fifteen axe states
  (`session-polls-form`, `session-polls-custom-form`, `session-polls-open`,
  `session-polls-results`, `session-polls-delete-dialog`, `session-kudos`,
  `session-kudos-off`, `session-rail-news`, `dashboard-members-kudos`,
  `retro-card-poll`: the participant's card with its poll's results shown,
  scoped; `retro-composer-poll`, `retro-composer-poll-chosen`,
  `retro-composer-kudos`, `retro-composer-kudos-chosen`: the column's field with
  each list open, then each choice made; and `retro-card-kudos`, a card that
  gives kudos).
- `e2e/agreements.spec.ts` — the agreements in the drawer, for a participant
  and the facilitator, "Collapse panel" handing the focus to "Expand panel".
- `e2e/accessibility-audit.spec.ts` — the participant's side panel with each
  tool in its drawer (`retro-side-panel-agreements`, `-polls`, `-kudos`) and a
  card's tools dialog (`retro-card-tools`).
- `e2e/i18n.spec.ts` — the rail's words inside their buttons at 1024 and
  1280px and the header's button not drawn there, in both languages; the
  headers with the button below lg, and again with a two-digit participants'
  count ("12/15"; from md to lg the right-hand cluster's gaps narrow to 6px
  for it, `md:max-lg:gap-1.5` in both headers); the dialog at 320px in both
  languages, its tabs and, with the longest word chosen, the kinds' tiles
  from 320 to 1280px; the same tiles in the drawer at 1280px; and a column's
  field from 320 to 1920px, at rest and with each list open, nothing past its
  edge and its own tiles measured in their three layouts.
- `e2e/retro-wide-board.spec.ts` — five columns beside a tool's drawer at
  1920px.
