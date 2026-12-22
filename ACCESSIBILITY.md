# Accessibility statement — RetroGemini

_Last reviewed: 2026-12-20. Audit method and remaining gaps below._

## The standard we work to

**WCAG 2.1 level AA**, which is the standard the Swiss federal accessibility
norm **eCH-0059** builds on and which a Geneva cantonal deployment is expected
to meet.

This is a statement of **what has been tested and what is known to be missing**,
not a conformance certificate. No external accessibility audit has been
commissioned, and no assistive-technology user has tested the product. Both of
those are worth doing and neither has been done — see *What we have not done*.

## How it is tested, and how that stays true

Two automated gates run on **every pull request**, and both are ratchets: the
number they allow can fall, never rise. Beside them, the unit suites measure
the colours of what the audit cannot open (last row).

| Gate | What it checks | Where |
|---|---|---|
| axe-core, the main flows | Serious/critical WCAG 2.0/2.1 A + AA rules on ten screens — login, team creation, the dashboard, five retrospective phases (icebreaker, open actions with a live impact-rating round, brainstorm, group, close) and two health-check screens (survey, close), including two **dark** screens, which a light-only sweep cannot check — and, since 2026-10-22, four states with more than one person: the Dashboard's Members tab with one member per participant colour (and one colour the palette does not know), the invite link's member picker, a participant's own Group screen, and the Group phase with a participant marked as departed. Since 43.0, two more: the Brainstorm phase while the participant writes a card (the typing cue on their row and, above the list, the line naming who is writing), and the Vote phase's participants panel, audited on its own, each row saying in words how many votes its person can still place. Two more audited on their own, the "Start New Retrospective" dialog as it opens and with the custom template's editor open under its card: its formats are radio buttons drawn as cards in a group named "Format", the first quick format checked, each named by its format's name and described by its description, and the Create button in its footer, always in view, described by the line that names the format chosen ("Format: Start, Stop, Continue"). Every retrospective screen from the icebreaker on is audited with **two participants of different colours** (the facilitator's indigo and a lime participant, the pair that failed first while initials were white; since 45.0 the initials are the tone's dark ink on its pastel body, and `__tests__/participantColors.test.ts` measures every tone) | `e2e/accessibility-audit.spec.ts` |
| axe-core, the administration console | The same rules on the whole console page, once per tab: Teams, and a team's inline editor open; the settings cards opened up (the AI fields shown, an info message previewed, a restore file chosen), and the confirmation the whole-store restore asks for, cancelled; the AI card with a key saved, on its own, in three states (the address moved to another server, with the warning and Save's refusal beside the key; the key marked for removal; both fields refused, each `aria-invalid` with its error), its read answered in the browser since the e2e server holds no key; the info message and notification cards when their stored values could not be read (each says so in its status region with "Try again", its Save `aria-disabled` and described by that line, the switch disabled), the reads answered in the browser with a server error; the confirmation saving another Jira address asks for, on its own, the saved address answered in the browser; Feedback, its comment dialog, and the confirmation its Delete asks for; Live, with a session running in another browser; Server Logs, and the confirmation "Clear Logs" asks for; Backups, with a protected and an unprotected row, and the confirmations a row's restore and deletion ask for. Each confirmation is a dialog of the page, named by its question, with the keyboard on Cancel (the console asked with the browser's `confirm()` until 2026-12-20), audited on its own and cancelled, except the checkpoint's deletion. The run cannot change the server: every console call outside the reads and the three backup writes it means to make is aborted and fails the test. The merge, delete and one-team-restore dialogs are audited on their own, over real data, in the specs that open them | `e2e/admin-console-accessibility.spec.ts`, `e2e/admin-team-merge.spec.ts`, `e2e/admin-team-restore.spec.ts` |
| axe-core, eleven Jira screens | The same rules, with a Jira connected and a second participant in the session: the Review step with the discovery note, the "Create in Jira" button and a control on every action; the open batch dialog with its preview; the Dashboard's Actions tab with a linked and an unlinked action; the team's *Settings → Jira* card; the console's Jira card, with the warning beside its field that the address differs from the saved one; and, since 41.0, two states of the one-parent-issue-per-session mode: the *Settings → Jira* card with its three modes and both issue-type lists loaded, and the batch dialog with its "Parent issue (optional)" field and its list of parent issues; and, since 50.0, two states of the team's board and its members' Jira users: the *Settings → Jira* card with a Scrum board read (its field described by the board's name and the sprint issues go to) and the list of members, each with its Jira user and buttons named after the member, and the batch dialog with its board line and the Jira user each action's issue is assigned to; and, since 51.0, the batch dialog the one-click control opens for an issue Jira cannot assign to its action's assignee: the issue's line "Assignee in Jira" says why in words ("Nobody: …"), and the count of the issues left without an assignee is shown above them, describes the Create button and is said by the dialog's status region; and, since 54.0, the Close step's dark ROTI card with a follow-up action accepted there and its own "Create in Jira, …" button, which a participant never gets. The two cards (in both of the team card's states), the dialogs, the ROTI card and the Review step (without the session header and participants panel, which `accessibility-audit.spec.ts` audits whole on five other phases, and the panel alone on a sixth (Vote), with two participants) are audited on their own; the Dashboard's Actions tab is audited whole. The console around its Jira card is audited whole by its own spec, which never turns Jira on; the Dashboard's Settings tab around the team's card is not otherwise audited (gap 2) | `e2e/jira.spec.ts` |
| axe-core, the open board | The same rules on the open board (42.0), with cards, a vote and a second person connected: the board's bar with its search, its sort and the facilitator's controls, every column's add field, each card's vote button (named by the total it shows first, 2.5.3), and the participants panel listing the people connected right now, with the line above it naming who is writing a card; and, scoped, the board's settings dialog. The search's result count is a status message (4.1.3). Its keyboard paths are the Group phase's for a card (pick it up, then a card, a group or a column) and Brainstorm's for a group (pick it up, then "Move here"), pinned by `__tests__/sessionOpenBoard.test.tsx` | `e2e/retro-open-board.spec.ts` |
| axe-core, the console's backup import card | The same rules on the Backups tab's *Import a backup file* card, audited on its own with a file chosen, before it is sent: the labelled file input, its hint, and the import button (since 45.0 the console's secondary button: slate-700 on white, and slate-600 on slate-100 while a file is being sent) | `e2e/admin-team-restore.spec.ts` |
| axe-core, the avatar picker | The same rules on the avatar picker (45.0), opened from the viewer's own avatar over a session and audited on its own: the large current avatar with the person's name (since 48.0 a field labelled "My name" with its Save button, in a dialog then named "My name and avatar"), the family tabs (one in the Tab order, arrows between them), and the grid of pictures, each a button named by its picture's name with `aria-pressed`, "My initials" first | `e2e/avatars.spec.ts` |
| axe-core, the avatar hint | The same rules on the band under the header that tells each person that the avatar can be changed, until they choose an avatar, open the picker or put the band away (45.3), audited on its own in two states: a guest's on a French phone (390 × 844) in a named retrospective, where it shows its title and its two buttons and its sentence is read but not shown, and the facilitator's on the dashboard at 1280px, where its three sample pictures, hidden from assistive technology, and its sentence sit beside the buttons. A note named by its title, "Choose my avatar" with `aria-haspopup="dialog"`, and "Got it" described by the title. The same tests measure that the band starts where the header ends and that each of its buttons is in view and at least 24px tall | `e2e/avatars.spec.ts` |
| axe-core, the login screen's team list | The same rules on the login screen's team list as tiles (45.3), the whole page, in French at 1280 × 800: fourteen teams with long names, found by a search, two of them favourites listed first and again among all teams, each team a button holding its name and its meta line, followed by its star, a switch with `aria-checked` named "Ajouter … aux favoris" or "Retirer … des favoris". The main flows' audit of the login screen reads whatever list the server holds, which may be short | `e2e/login-team-picker.spec.ts` |
| axe-core, the login screen with single sign-on | The same rules on the login screen with single sign-on on (47.0), the whole page, served by `server.js` under its CSP with the suite's own OpenID provider: signed out, the "Sign in with …" link and the sentence saying what it is for; signed in, the heading naming who, the Sign out button, and the list of linked teams, each team a button holding its name and its role, followed by an icon button named "Remove … from your account". A link that no longer opens its team says why in words, and is no button (`__tests__/ssoPanel.test.tsx` measures those texts). Since 51.0, two more: a linked team starred in the team list, its row named "… Opens with your account" and its star a switch with `aria-checked`, and the screen an automatic sign-in cancelled at the provider comes back to, which says so in words and leaves the password way open. The same spec measures that the header's two doors, "Logout Team" and "Sign out of your account", stay in view at 320px in both languages | `e2e-prod/sso.spec.ts` |
| axe-core, the invitation dialog with the company directory | The same rules on a retrospective's invitation dialog with a company directory configured (51.0), audited on its own after a search: the search field named "Search the directory" and described by the status line under it, which says in words what the search found ("1 person found. Choose who to invite."); each person a button with `aria-pressed` holding their name and their address; the people chosen listed under "From the directory", each with an icon button named "Remove … (…)"; and the address field kept below, labelled "Or type email addresses". `__tests__/inviteModalDirectory.test.tsx` walks the keyboard path: the arrow keys go from the field to the results and back | `e2e-prod/sso.spec.ts` |
| axe-core, who facilitates one session | The same rules on a retrospective that the team's facilitator handed to a participant (51.0), in two states: the participant's whole screen, under the header the band "You facilitate this session." in a status region, with its "Hand over…" button, and the dialog that hands it over, audited on its own: named by its title "Who facilitates this session?", a radio group whose first choice is "The team’s facilitator", each person a radio named after them ("… (you)" for the viewer), the radio in force checked and focused, and what the choice changes said in words before Confirm, which it describes. The same spec checks on both screens that the band says who facilitates as soon as the role changes hands, and that the team's facilitator takes it back from it. `__tests__/sessionFacilitatorUi.test.tsx` measures the band's and the dialog's colours | `e2e/session-facilitator.spec.ts` |
| axe-core, a card's editor | The same rules on a Brainstorm card open for editing (54.0), audited on its own: the field named "Ticket text", as tall as the card's text from its two rows (up to 60% of the screen, past which it scrolls), with no scrollbar of its own. The same spec measures that it grows and shrinks with what is typed, and fits again when its width changes, the keyboard still in it. `__tests__/cardEditorFit.test.tsx` holds the measure | `e2e/retro-card-editor.spec.ts` |
| axe-core, the dashboard's Insights tab | The same rules on the team dashboard's Insights tab, the whole page, in two states: a team with no session yet, where one sentence says what the tab will show and no period is offered, and a team with two retrospectives, a health check and three actions, every chart's table open. The period is a group named "Period" whose choices say their state with `aria-pressed`; each key figure is a term and its value, a figure with too little data saying so in words; each chart is a group named by its title, its drawing an image named "…, chart" and described by the sentence under it that gives its average in words, its series told apart by the shape of their marks and the dash of their lines as well as their colour, and its "Show as a table" button (`aria-expanded`) opening a table with a caption, a header per column and the session or month heading each row; the words of the cards are an ordered list named "Most frequent words", each word with its count in words. `__tests__/insightsLook.test.tsx` measures every mark, line and text of the charts, and every text of the tab with each table open | `e2e/insights.spec.ts` |
| axe-core, the AI check of an action | The same rules on a participant's Discuss screen, the whole page, with the AI check of each action (49.0), served by the suite's own stand-in for the AI on 127.0.0.1: each proposal's verdict said in words ("AI: not an action", "AI: needs more detail", "AI: concrete action"), its icon hidden from assistive technology, a button with `aria-expanded` that opens its reason in a status, open; and the author's rewordings open, a region named after the proposal, each choice a "Use" button named after its text. The same spec checks on the facilitator's screen that Escape closes the reason with the focus on its button. `__tests__/actionCheckRows.test.tsx` measures every text of the check on each row that draws it, light and dark | `e2e/action-check.spec.ts` |
| axe-core, sharing a session's results | The same rules on what downloads, prints and mails the summary of a session, audited on their own in four states: "Share the results" on a retrospective's Review step, a region named by its heading with three buttons that say what they do ("Download Markdown", "Download CSV", "Print or save as PDF"), their icons hidden from assistive technology; the same region on the Close step's dark screen, with "Send by e-mail" for the facilitator of a server that can mail; the e-mail dialog, named by its title, the members who have an address as checkboxes in a group named "Recipients", each named "name (address)", all ticked, no field to type an address in, and what the sending did said in a status region; and the dashboard's "Download or share" dialog of a closed retrospective, opened by an icon button named "Download or share" and the session's name, where the e-mail form takes the dialog's place with the focus on its title, and gives it back to "Send by e-mail". The same spec checks that the print view prints alone, dark on white, while the page around it does not. `__tests__/sessionExportLook.test.tsx` measures every text of the region on both screens and of the dialog | `e2e/export-share.spec.ts` |
| axe-core, the content library | The same rules on four states of the content library (docs/agents/content-library.md): the "Start New Retrospective" dialog with a search typed, audited on its own: the field named "Find a template", described by the status line under it, which says in words how many templates match ("1 template matches.") or that none does, and the formats sorted under headings by kind, each a radio button drawn as a card, named by its name and described by its description and its columns; a search that hides the format chosen keeps it chosen, and the same status line says so in words, as does the line beside Create; the facilitator's Icebreaker with a name drawn, the whole page: the "Draw a name" button, its "Start over", the status line that names who answers next and how many are left to draw, and the field that picks the category of the "Random" question, named "Question category"; a participant's Icebreaker, the whole page, its status line naming who was drawn ("Your turn to answer!" on the screen of the person drawn); and the "Start Health Check" dialog with a built-in model chosen, audited on its own: the models grouped by language, the team's own last, the chosen model's description and dimensions under the field, which they describe. The same spec checks that Escape empties the search before it closes anything, that choosing a format creates nothing, that Tab reaches a format, Space chooses it and Tab then Enter on Create creates the retrospective, that a draw leaves "Draw a name" where it was, on a computer and on a phone, that "Start over" pressed from the keyboard hands the focus to "Draw a name" as it hides, and that a reload keeps who was drawn | `e2e/content-library.spec.ts` |
| axe-core, team agreements | The same rules on five states: the Dashboard's Agreements tab, whole, with agreements in force, each with its number read in words ("Agreement 2"), and archived (each row's buttons named after its agreement); the dialog that deletes one; a session's team agreements in the side panel's drawer as a participant, scoped, with a proposal and its straw vote (three buttons named in words with their counts, the viewer's choice said by `aria-pressed`, a group named after the proposal); the same drawer as its facilitator, with an accepted proposal and a rejected one (struck through and said in words, "Rejected"); and the Open Actions step's reminder of the agreements, scoped. `__tests__/sessionAgreements.test.tsx` and `__tests__/dashboardAgreementsTab.test.tsx` check the names and states the audit cannot read | `e2e/agreements.spec.ts` |
| axe-core, Discuss and comments | The same rules on three states, each audited on its own: a retrospective's proposal in Discuss with its list of who voted opened from the keyboard (the count a button that says whether the list is open, the list a group named "Who voted" that the keyboard can scroll); the health check facilitator's Discuss dimensions with one opened from the keyboard (each dimension's name a button inside its heading, its state said by `aria-expanded`); and a card's comments in an anonymous retrospective, every comment signed "Anonymous" on the neutral disc. `__tests__/proposalVoterList.test.tsx`, `__tests__/discussFocusButton.test.tsx` and `__tests__/ticketCommentsAnonymity.test.tsx` check the keyboard paths, the focus and the names the audit cannot read | `e2e/retro-full-flow.spec.ts`, `e2e/healthcheck-full-flow.spec.ts`, `e2e/avatars.spec.ts` |
| axe-core, board options | The same rules on three states: a participant's Vote bar, scoped, while "Must cast all votes" holds "I'm Finished" back (kept in the tab order with `aria-disabled`, its reason said in words and tied to it by `aria-describedby`) and a search of the cards typed (its count said by a polite status); the facilitator's dialog that resets everyone's votes, scoped (focus starts on "Keep the votes"); and a participant's Discuss step, whole, with topics set aside (a heading and a badge in words, never a fading alone) and a search of the topics typed. `__tests__/sessionBoardOptions.test.tsx` and `__tests__/discussBoardOptions.test.tsx` check the names, descriptions and states the audit cannot read | `e2e/board-options.spec.ts` |
| axe-core, the opening question | The same rules on three states of the Welcome step's opening question (docs/agents/mood.md). First, the facilitator's step asking a question other than the sprint one, the whole page: the question's heading and its wording, which names the group of five answers; each answer a button named by its words and its place on the scale ("Completely safe, 5 of 5"), pressed when it is the viewer's answer, its emoji hidden from assistive technology; the count of answers in words; and the "Change question" link, its icon hidden. Second, the dialog that changes the question, audited on its own: a group of radio buttons, each named by a question's name and described by its wording, and above them, once someone has answered, a sentence that says how many have and that their answers stay with that question. Third, a participant's revealed results on a French phone at 320px, the whole page: a list named "Answers by choice" whose rows each say one answer and its count in one sentence ("Hardly safe: 1 answer"), the bars and emoji hidden. The same spec checks that the participant answers from the keyboard, that the dialog gives the focus back to "Change question", and that neither the answers nor the results go past a 320px screen. `__tests__/welcomeMood.test.tsx` measures every new text of the step and of the dialog | `e2e/mood.spec.ts` |
| axe-core, the session tools' side panel and a card's tools | The same rules on six states of the session tools (docs/agents/session-tools.md), each scoped. The facilitator's rail with a tool's news: each button an icon over its word, the section shown said by `aria-pressed` and a mark beside it, a tool's news a badge hidden from assistive technology and said in words in the button's name ("Agreements, 1 new"). A participant's side panel on the Group screen with each tool in its drawer (team agreements, polls, kudos): the drawer a region named by its heading, with "Collapse panel", the tool laid out by the drawer's width. A card's tools dialog, opened from a card whose author may receive kudos: its title, the card's words quoted, three tabs, and the new poll's question filled with the card's words. And a poll asked from a card, drawn on that card in Group with its results shown: a group of radio buttons named after the poll ("Your answer to …"), each option described by its count and share in words ("1 answer, 100%"), the viewer's answer said by the checked radio, the bars hidden from assistive technology, and the button that shows or hides the results named after the poll. `__tests__/sessionSidePanel.test.tsx`, `__tests__/sessionTools.test.tsx`, `__tests__/cardTools.test.tsx`, `__tests__/cardPolls.test.tsx` and `__tests__/cardPollsBoard.test.tsx` check the names, states, the focus, the keyboard path and the live region the audit cannot read | `e2e/kudos-polls.spec.ts`, `e2e/accessibility-audit.spec.ts` |
| axe-core, a card written with a poll or kudos | The same rules on five states of a poll and of kudos written where a card is (docs/agents/session-tools.md, *Written with the card*), each scoped. A Brainstorm column's field with the answers a poll can offer open under it: the button that opened the list says so (`aria-expanded`), the list is a group named "Answers" whose rows are buttons. The same field with a poll chosen: its answers a list named "Answers", the field still described by "Press Enter to add", its round buttons named in words ("Add the poll", "Remove the poll"). The field with the kinds and the people of kudos open: the six kinds radio buttons drawn as tiles, the chosen one outlined and ticked, a search field named "Find a teammate…" and described by the number of people found, the people buttons in lists named after their group. The field with kudos chosen, and the card that gives them: the kind and the person written in words, the badge hidden from assistive technology. The same spec writes the poll's question and sends it from the keyboard, and chooses the one person a search leaves with Enter. `__tests__/cardComposer.test.tsx` and `__tests__/kudosLook.test.tsx` check the focus, the arrow keys, Escape, the alerts and the colours the audit cannot read | `e2e/kudos-polls.spec.ts` |
| `eslint-plugin-jsx-a11y` | Accessibility rules across the whole React tree, inside the repository's two-way lint budget | `eslint.config.js`, `scripts/lint.mjs` |
| Measured colour pairs, in the unit suites | What a screen paints, measured with axe-core's own colour engine against the colours the build actually ships: Tailwind's palette and then the application's own theme tokens (`index.css`), a translucent background blended over the one behind it, and a colour the helper cannot name (an arbitrary value, a gradient, an opacity) refused rather than guessed. Each token's job is stated as a pair (muted text, a control's edge, the brand on its tints, the initials of each person's tone); a card's colours are measured for hundreds of column colours, the facilitator's and random ones; every field's edge in `components/` is read from the source and measured against its fill. This is the layer that reaches what the e2e audit never opens: a hover, a tooltip, a state only one kind of link shows | `__tests__/helpers/tailwindTheme.ts`, `__tests__/lookTokens.test.ts`, `__tests__/cardTones.test.ts`, `__tests__/fieldEdgeContrast.test.ts`, `__tests__/participantColors.test.ts` and the `*Look.test.tsx` suites |

**Current measurement (2026-12-22): zero serious or critical axe violations
on every audited state — 109 in all: eighteen in the main flows, eight console
states, the console's settings cards when their stored values could not be
read, the console's AI card in three states, four console dialogs and its
five confirmations (changing the Jira address, deleting a feedback, clearing
the logs, restoring and deleting a stored backup),
eleven Jira screens, the backup import card,
the open board and its settings dialog, the avatar picker, the avatar hint in
its two states, the login screen's team list as tiles, the login screen
with single sign-on in four states (signed out, signed in, a linked team
starred, and back from a cancelled automatic sign-in), the Discuss screen with
the AI check of an action, the invitation dialog with the company
directory, a retrospective a participant facilitates with the dialog
that hands it over, a card's editor, the four states that share a
session's results (its region on the Review and Close steps, the e-mail
dialog and the dashboard's dialog), the content library in four states
(the template search, the Icebreaker's draw on the facilitator's and a
participant's screen, and the health check model's description), the
dashboard's Insights tab in its two states (a team with no session yet, and
one with a history), five states of the team agreements: the
Dashboard's tab, the dialog that deletes one, the session's side panel as a
participant and as its facilitator, and the Open Actions step's reminder,
three states of the Discuss and comments screens: a retrospective's
proposal with its list of who voted opened from the keyboard, the health
check facilitator's Discuss dimensions with one open, and a card's comments
in an anonymous retrospective,
three states of a retrospective's board options: a participant's Vote
bar while every vote must be cast, the dialog that resets everyone's votes,
and the Discuss step with topics set aside,
the Welcome step's opening question in three states: the facilitator's
step, the dialog that changes the question, and a participant's revealed
results on a phone,
eight states of the session tools' polls and kudos: the form that asks a
poll, with a preset and with options of one's own, an open poll with its
results hidden and then shown, the dialog that deletes one, the kudos with
one given, the kudos a facilitator turned off, and the Dashboard's Members
tab with the kudos a member received, five states of the session tools'
side panel and a card's tools: the facilitator's rail with a tool's news, a
participant's side panel with each tool in its drawer, and a card's tools
dialog, and a poll asked from a card, drawn and answered on that card, and five
states of a card written with a poll or kudos: the column's field with the
answers of a poll to choose, a poll chosen, the kinds and the people of kudos
to choose, kudos chosen, and the card that gives them.** The main
screens have been at zero since 2026-08-25 (nine then, ten now),
the Jira screens since 2026-10-20 (five, seven since 41.0, nine since 50.0, ten since 51.0, eleven since 54.0), the import card
since 41.0, the four multi-participant states and the console since
2026-10-22, the open board since it joined (42.0), its settings dialog
since it joined (42.1), the Brainstorm phase while a participant writes
and the Vote phase's participants panel since they joined (43.0), the
avatar picker since it joined (45.0), the avatar hint's two states and
the team list as tiles since they joined (45.3), and the login screen with
single sign-on, signed out and signed in, since they joined (47.0), and the
Discuss screen with the AI check of an action since it joined (49.0), and the
login screen's two newer states, the invitation dialog with the company
directory and the two states of a session's own facilitator since they
joined (51.0), a card's editor since it joined (54.0), the AI card's
three states with a key saved since they joined (2026-12-20), the four
states that share a session's results since they joined, the content
library's four states since they joined, the Insights tab's two states
since they joined, the team agreements' five states since they joined, and
the three Discuss and comments states since they joined, the board
options' three states since they joined, the opening question's three
states since they joined, and the eight states of polls and kudos since
they joined (2026-12-20), and the side panel's and a card's tools' five
states and a poll on its card since they joined (2026-12-21), and the five
states of a card written with a poll or kudos since they joined (56.1). The cap
for every state is one table, `BASELINE` in `e2e/helpers/axe.ts`, and each
`color-contrast` finding is printed with its colour pairs and ratios, so a fix
can be checked against the surface it lands on. The lint run reports 5 accessibility warnings (recounted 2026-12-20, six fewer since the Discuss headers of both session types and a proposal's words became buttons), listed by
rule in `scripts/lint.mjs` — down from 71, after every form label was
associated with its control and each `autoFocus` was judged (see below). The
largest remaining group is controls that respond to a click with no keyboard
equivalent.

A gate at zero is what makes the claim durable: a new serious or critical
violation on those screens now fails the pull request instead of being absorbed
by an allowance.

**Motion is tested both ways (45.0).** Every animation of the interface is
declared for readers who have not asked for less motion, or stopped for a
reader who has (the typing cue's dots): the effects, every spinner, pulse and
bounce, and every transition that moves or resizes a box, or draws a line
that moves (the participants panel's width, a bar's height or width, a
switch's knob, the timer's ring).
Every smooth scroll asks the same question: the topic the facilitator
focuses in Discuss, in a retrospective and in a health check, the release
analysis' result and a board column the navigator brings in glide for a
reader who allows motion and arrive at once for one who asked for less.
`__tests__/reducedMotionGate.test.ts` checks this in every class and every
smooth scroll the code writes and in every rule of the stylesheet. For a
reader who asked for less, only fades still play: of a colour, a shadow or
an opacity. The end-to-end suites emulate *reduced motion* by default: a
card still rising or a row still fading would otherwise be measured or
audited half-way. A second project runs
the specs an animation can change — the touch timings, the full flow, the wide
board and the accessibility audit — with motion on, and a spec of its own proves
that each animation plays once, leaves nothing behind, moves no box a click
aims at, and that reduced motion plays none. With motion on, every audit first
waits for the page's animations to end, so axe never samples a colour
mid-fade.

**Automated testing is a floor, not a conformance claim.** axe inspects the
markup that exists; it cannot report an operation that has *no* keyboard path,
because there is no bad markup to find. That is why the audit included a manual
keyboard-and-focus pass, and why the most serious finding came from it.

## What was found, and what was done

Measured 2026-08-24 by an axe-core run over six screens plus a scripted
keyboard-and-focus walk. Remediated 2026-08-25, which added three screens: the
Group phase, where the keyboard work landed, and the two dark close screens,
where a light-screen contrast sweep had made things worse.

| Finding | Standard | State |
|---|---|---|
| **Grouping tickets was pointer-only** — the Group phase card was a `div` with `draggable`, no role and no key handler, so it was unreachable by keyboard | 2.1.1 Keyboard | **Fixed.** Every card, group and column carries a button: pick a card up, then confirm on the target; Escape cancels. It replaces the tap-to-group shortcut rather than sitting beside it, so pointer, touch and keyboard all follow one flow |
| **Modals were not dialogs** — thirteen overlays, one `role="dialog"`, no focus trap, Escape handled in three files | 4.1.2, 2.1.2 No keyboard trap | **Fixed.** One shared shell (`components/common/ModalDialog.tsx`) gives every overlay the role, the accessible name, Escape, a focus trap and focus returned to whatever opened it |
| **Contrast below the floor** on muted labels, the phase bar, and every primary button (white on indigo-500 measured 4.46:1 against 4.5:1) | 1.4.3 Contrast | **Fixed.** Muted text one step darker, the brand primary one step darker. Column titles are painted in a colour the facilitator picks, so they are darkened only as far as the floor requires, keeping the chosen hue |
| **An unlabelled `<select>`** announced as nothing at all | 4.1.2 Name, Role, Value | **Fixed** — for all twelve in the product, not only the two the audit walked past |
| **No focus indicator on the phase bar** | 2.4.7 Focus visible | **Fixed** |
| **Phase titles were plain text**, so a screen reader got no outline | 1.3.1 Info and relationships | **Fixed** — they are headings |
| **Icon-only buttons announced the icon font's ligature** ("arrow_back") | 4.1.2 Name, Role, Value | **Fixed 2026-08-27.** Six were given an `aria-label` in the first pass; the rest were left on the reasoning that a `title` gave them "another name", and that reasoning is **wrong** — in the accessible-name algorithm a button's content wins over its `title`, so `title="Delete Team"` still announced "delete". All **72** now carry an `aria-label` (the earlier counts of 17 and 8 were both measurement errors, not smaller problems — see `HARDENING_STATUS.md`). axe passes them either way: a name existed, it was simply the wrong one, which is why the guard is a source check — `__tests__/iconButtonNames.test.tsx` walks the TypeScript AST and fails the build on the next one. Where a control repeats per row, the name repeats too — accepted, because the row's identifying text precedes its controls. The exception is the column and dimension builders, where the icon and colour buttons come *before* the field naming the column, so those carry the column's index |
| **A switch with no accessible name at all** — the health check's "Anonymous mode" toggle renders only its knob `<span>` and had no `title`, so it announced as "button" and nothing more. Its twin on the New Retrospective dialog has carried a label all along | 4.1.2 Name, Role, Value | **Fixed 2026-08-27.** Found while measuring the row above, not by a tool: axe reports this one, but the dialog it lives in is not among the nine audited screens. The same suite now fails on any button that renders nothing and names nothing |
| **30 labels named nothing** — a visible label sitting above its field, associated with it by proximity alone. A screen reader announced the control without its name, and clicking the label did not focus the field. ESLint reported 29; the 30th was invisible to it, because the rule skips a label whose children are a conditional expression, and only a rendered check found it | 1.3.1 Info and relationships, 3.3.2 Labels or instructions | **Fixed 2026-08-26.** 23 now carry `htmlFor` against their control's `id`. The other **seven** named a *group* of controls rather than one — three column/dimension builders, the invite member picker, the retrospective picker (5 `group`), the feedback type and the analysis style (2 `radiogroup`) — and became real groups with an accessible name instead. The feedback type also gained the `name` attribute it lacked, without which its two radios were **two tab stops** rather than one group entered at the selected option, and a screen reader lost the "1 of 2" position. (An earlier draft of this row said the arrow keys moved nothing without it. Measured in a real browser that was wrong — they work either way here — and the correction is kept rather than quietly dropped, because the browser test asked for in review is what found it) |
| **`autoFocus` on 17 controls** | 3.2.1 On focus (the risk), 2.4.3 Focus order (the reason they stay) | **Judged 2026-08-26, all 17 kept.** Every one follows a user action that destroyed the control the user was on: an inline editor replacing its own trigger (11), a view swapped in by a click (4), a panel that has just opened (2). Removing them would drop focus to the top of the document, which is the defect, not the fix. Each carries its reason at the site and the behaviour is pinned by `__tests__/autofocusJustification.test.tsx` |
| **Ticket text on a coloured card** chose black or white by a brightness average, not by contrast — the default rose "Stop" column got white text at 3.67:1 where near-black gives 4.86:1 | 1.4.3 Contrast | **Fixed** — the choice is made by measured contrast, so it is right for any colour a facilitator picks |
| **Visible text missing from the name** — the language switcher showed "EN"/"FR" but was named "English"/"Français", and the timer showed "7:00" but was named "Set the timer (7:00)". axe-core 4.14 reports both (`label-content-name-mismatch`, now enabled by default and matching whole words, with parentheses ignored), and every audited screen went red on the dependency bump | 2.5.3 Label in Name | **Fixed 2026-10-19.** The names start with what the control shows: "FR, Français", "7:00, set the timer" (the alarm's name too, which the audit never reaches). Review then found five more that the audit never reaches because they appear only while a card is held or the tips panel is open: the board's "Move here", "Group here", "Move selected card here" and "Add selected card to this group" targets, and the tips panel's "Hide". `__tests__/labelInName.test.tsx` applies the 4.14 rule to every one of these pairs in both languages |
| **Action text fields with no name** — on the Review step and the Dashboard's Actions tab, each action's text is an editable field, and none had an accessible name: a screen reader announced an unnamed edit field per row. Neither screen had been audited with actions on it (the dashboard audit runs before any action exists), so the first Jira audit found it, one critical `label` finding per row | 4.1.2 Name, Role, Value, 1.3.1 | **Fixed 2026-10-20.** Each is named "Action text" ("Texte de l'action"), fixed text so the name does not change while typing; the value says which action it is. `__tests__/reviewPhaseActionTextName.test.tsx` and `__tests__/dashboardActionsTab.test.tsx` pin it in both languages |
| **The max votes field had no name** — the number beside "Max:" in the Vote phase's bar, whose visible label is a plain text span: a screen reader announced an unnamed edit field. The Vote phase is not among the audited screens, so the first audit of the open board, which reuses the control, found it (`label`, critical) | 4.1.2 Name, Role, Value | **Fixed 2026-10-28.** Named "Max votes per person" ("Votes max par personne"), which carries the visible "Max" (2.5.3); pinned on the board and in the Vote phase by `__tests__/sessionOpenBoard.test.tsx` |
| **The retrospective chip on a Dashboard action** — the retrospective an action came from, grey on a light grey chip, measured 4.34:1 | 1.4.3 Contrast | **Fixed 2026-10-20**, one step darker; found by the same audit |
| **The first shape of the keyboard fix broke `nested-interactive`** — a card turned into a `role="button"` around its own reaction buttons | 4.1.2 Name, Role, Value | **Fixed before landing**, and the Group phase was added to the audit: it was the one interactive screen the audit did not walk |
| **Avatar initials were white on every participant colour**, and seven of the eight are too light for white: lime measured 1.96:1, emerald 2.46, amber 2.15, cyan 2.36, fuchsia 3.54, pink 3.58, rose 3.76. Only the facilitator's indigo passed (4.58), which is why ten screens walked by one facilitator never saw it. Drawn in ten places: the dashboard and session headers, the Members tab, the participants panel, the invite link's member picker, a card's author, and the comment dialog's three avatars | 1.4.3 Contrast | **Fixed 2026-10-22**, and redrawn in 45.0. The fix chose the initials' colour per colour by measured contrast — black on the seven light colours (5.59:1 to 10.74:1), white kept on indigo. Since 45.0 each colour names a tone, and the initials are the tone's dark ink on its pastel body (see *Colours that were not measured for every value* below); either way they come from one module, `utils/participantColors.ts`. A colour the palette does not know is drawn in the neutral tone (its ink on its body, 7.60:1) instead of being written into the page as a class. `__tests__/participantColors.test.ts` measures every pair from the tokens the build paints (Tailwind's theme, then `index.css`) with axe-core's own colour engine, so a token that moves fails the build. `__tests__/avatarColorSource.test.ts` refuses a raw `.color` in `App.tsx` and `components/` anywhere but the module's three functions (`avatarColorClasses`, `participantColorClass`, `participantToneHex`), a `style` or `key` attribute, a copy into another participant record, or a key into a colour map (plus one listed exemption, an announcement type's own colour), and an avatar drawn with classes that are not the module's. The colour-by-author card takes its author's tone through `participantToneHex` (`utils/cardHue.ts`), and `utils/cardTones.ts` turns it into the card's tint and inks, painted as a hex `style`, with near-black words measured at 7:1 on any tint; an unknown colour gives the neutral tone. The guard follows reads of `.color`, so a colour destructured out of a participant (`const { color } = user`) is outside what it sees |
| **A departed participant's avatar was faded to 50%**, which put its initials below the floor on every colour (1.40:1 on lime) | 1.4.3 Contrast | **Fixed 2026-10-22.** It is drawn in neutral grey, never faded (8.40:1 then; since 45.0 the neutral tone, 7.60:1); the "Left the session" chip beside it says why |
| **"no tickets" in near-white** under a participant who has not written anything yet (1.48:1), and the "+N" overflow and rating progress at 4.26:1 on the current user's own tinted row | 1.4.3 Contrast | **Fixed 2026-10-22**, one step darker than the muted grey (6.77:1 on the tinted row) |
| **Two hints of a member-email invite link** — "No email on file" under each name, at 4.26:1 on the selected row, and "Joining as …" at 4.35:1 on its grey box | 1.4.3 Contrast | **Fixed 2026-10-22**, one step darker (6.77:1 and 6.90:1). Not reached by the e2e audit, which opens the join screen through the plain team link; `__tests__/teamLoginInviteContrast.test.tsx` measures both as rendered |
| **The comment dialog's author line at 70% opacity**, taking the initials and the name to about 2.9:1 | 1.4.3 Contrast | **Fixed 2026-10-22.** No opacity; the name is muted by colour, which is measured |
| **The administration console**: muted grey on its grey page (4.35:1), mid-tone buttons and badges in white text (2.15:1 to 3.80:1), the active tab's colour on the page (2.93:1 to 3.34:1), and a per-team "Change Password" in amber-600 (3.19:1) — one node per team, most of the 182 measured on 2026-10-20 | 1.4.3 Contrast | **Fixed 2026-10-22, by surface, not by sweep.** `text-slate-500` stays on the console's white cards, where it measures 4.77:1, and goes one step darker only where it lands on the grey page or a tinted panel; each failing hue goes one step darker, and pairs between 4.5:1 and 4.6:1 one more step, so a Tailwind update cannot tip them. The Live tab's count badge no longer pulses (an animated opacity is measured at a random moment), and since 45.3 neither does the dot beside each live session: the word beside it ("LIVE") says the state |
| **The health-check score tooltip's digits**, white on the five rating colours (1.94:1 to 3.65:1, and 4.51:1 on the lowest) | 1.4.3 Contrast | **Fixed 2026-10-22.** Black on all five, the better of black and white on each (`utils/healthRatingColors.ts`). The table is measured by `__tests__/participantColors.test.ts`, and each digit as the Dashboard paints it by `__tests__/healthRatingTooltipContrast.test.tsx`, which renders the tooltip. Not reached by the e2e audit: the tooltip shows on hover over a health check that has votes |
| **A card's controls appeared only under a hovering pointer** — its edit and delete buttons, and the control that adds its first comment, were transparent until the pointer hovered the card. A keyboard user tabbed onto a control nobody could see; on a phone, where nothing hovers, editing and commenting were never found and the delete was invisible yet tappable | 2.4.7 Focus Visible, 1.4.11 Non-text Contrast | **Fixed 2026-10-28.** Each shows on focus, and is hidden only where a pointer can hover, so a touch screen always shows it. The pencil a phone now always shows was slate-300 on white (1.48:1, below the 3:1 of 1.4.11 Non-text Contrast): it takes the card's measured text colour, and the first line of text ends before it — on a computer too, where the pencil, shown under the pointer, covered the last words of the line (reported by the maintainer on the deployed board). A comment's edit and delete, in the comments dialog, were hidden the same way until the fifteenth review, slate-300 on white: they now show the same way, slate-500 (4.77:1). The card's *Add reaction*, always shown, and an action row's done circle and trash — in Review, Open Actions, the health check's Review and the Dashboard's Actions tab — were slate-300 on white too (1.49:1), and the checked circle emerald-500 (2.54:1): they are slate-500 and emerald-600 since the sixteenth review; on a coloured card — every card coloured by its column, the default — *Add reaction* takes the card's measured text colour, as the pencil does, since the seventeenth (slate-500 measured 1.0 to 1.6:1 there). `__tests__/sessionOpenBoard.test.tsx` pins the classes and measures the colours — with axe-core's own engine on a white card (`__tests__/sessionActionControlsContrast.test.tsx` the action rows), and against the card's own colour on a coloured one, light and dark, its open state laid over it, reading the one colour each is painted in at rest — `e2e/retro-touch-card-controls.spec.ts` the layout on an emulated phone and, hovered, on a computer. Found by the review of the open board, which puts every one of them on one screen. axe-core cannot see it: the markup is complete, only its opacity is wrong |
| **The keyboard lost its place on the open board's votes** — with one vote per card, then the board's default, the vote button turned `disabled` the moment it was used, under the focus, and taking back one's last vote removed the cross that had it: either way the focus fell to the page. And the number of votes per person, which draws no outline of its own, showed no focus at all once the board's settings put it in a dialog, where the keyboard reaches it | 2.4.3 Focus Order, 2.4.7 Focus Visible | **Fixed 2026-10-28.** A vote button that cannot add right now is `aria-disabled`, still focused and announced as unavailable; the cross hands the focus to the vote button before it goes — or, on a card or group its reader cannot read, which takes no vote and has no vote button, to the card or group itself (fixed 2026-11-02, found by the second review of 42.1); the number's stepper draws a ring around the field that has the focus. The guided Vote phase's plus and minus did the same — the vote that used the last one, or took the last one back, turned the pressed button off — and are `aria-disabled` too (fixed 2026-11-04, found by the fifth review of 42.1). `__tests__/sessionOpenBoard.test.tsx` pins all four by the attribute each button carries, never `disabled`: jsdom leaves the focus on a button turned disabled, where a browser drops it. Found by the review of the open board; neither jsdom nor axe-core sees where the focus goes |
| **An open card editor lost the focus, then took it from another field** — on the open board, a teammate's edit that took the card out of the search removed its editor and the focus fell to the page; when the card came back, its editor took the focus from the field being typed, and wrote what was typed there into the card | 2.4.3 Focus Order | **Fixed 2026-11-04**, found by the sixth review of 42.1. A card whose editor was opened during a search stays in view, with its group, until the search changes, so the Tab out of the editor reaches the card's next control (kept only while the editor was open, the card went at that Tab, with the control, found by the seventh review); and an editor whose card leaves the screen closes, so it never takes the focus back. An editor left for a press of the mouse and drawn again during it (a teammate's write moved its card) takes no focus, so the field pressed keeps it; and it closes with the drop that puts its card in a new group, so the new group's title keeps the focus to be named (found by the eighth review). An editor gone back into with the keyboard before that press ended is typed in again: the card's editor opened again after it takes the focus, and the caret moved with the arrow keys after a drag stays where it was put (found by the ninth review). The editor opened again after a keyboard click's write closed it during such a press takes the focus too, and keeps it as the press ends; a press on the field puts the caret where it presses; and a press in a group's title on the open board places the caret and selects its words there, where it used to start a drag of the group (found by the tenth review). The group's keyboard control to move it stays during such a press, whose release a right click's menu takes, where it went for as long as the press lasted (found by the eleventh review). And the presses and taps that follow the first of a double click or a double tap press nothing but what the first pressed, where the card growing back after an editor closed, a Delete, a vote, a field or a dialog's backdrop that came under the pointer took the focus or acted, for everyone (found by the eleventh to the twentieth reviews; since 2026-11-09 one rule, which replaced a layout heuristic that kept missing cases). Its stated cost: a quick retry beside a missed control, or a correction within a fingertip of the first tap, presses nothing until a short pause, and taps at a steady pace delete one card per pause. `__tests__/doubleGestureGuard.test.ts` pins the rule; `__tests__/sessionOpenBoard.test.tsx` → *the card editor* pins the presses of the mouse; `__tests__/sessionGroupTouch.test.tsx` → *the next tap of a double tap* and `e2e/retro-touch-card-controls.spec.ts` the taps, the mouse a browser emulates for them included |
| **The "IN PROGRESS" and "OPEN BOARD" statuses** of the Dashboard's retrospective and health-check lists, 12px green on white at 3.22:1, and the two "saved" notices of its Settings tab in the same green | 1.4.3 Contrast | **Fixed 2026-10-28**, one step darker (4.94:1). The e2e audit never opens a list holding a session in progress, so `__tests__/dashboardOpenBoard.test.tsx` measures both lists as rendered |
| **The participants panel's typing cue**. The icon beside "writing a ticket" was read out as its ligature ("stylus_note"). It was drawn at 24px in a 16px line, so a row grew 8px when its person started writing and every row below moved under the pointer, the facilitator's hover-revealed *Mark as left* among them. A first card shrank its author's row by 7px the same way, and the session's first card added the contribution line to every row at once. Its dots kept blinking for readers who asked for less motion | 1.1.1 Non-text Content | **Fixed 2026-11-10** (43.0). The icon is hidden from assistive technology and sized to its line. The contribution line keeps one height with or without cards, and is drawn on every row from the start of Brainstorm (found by the review of 43.0). The dots stand still under `prefers-reduced-motion`. The line above the list that names who is writing reserves three lines, which hold every case measured (1 to 5, 12 and 30 people writing, first and last names, in English and French, in Inter and DejaVu Sans): with two, the third name was cut in French. Names longer than those measured can still be cut: the line's title holds every name, but only a mouse reaches it, and each person's row still shows their cue. `__tests__/participantsPanel.test.tsx` pins the classes; `e2e/retro-full-flow.spec.ts` measures the rows at the session's first card, while a participant writes, after their first card and when they finish voting |
| **The participants panel's status check** — "Finished" and "Vote recorded", the only sign on a row that its person is done, drawn in emerald-400 and emerald-500: 1.73 to 2.46:1 on white and on the current user's tinted row | 1.4.11 Non-text Contrast | **Fixed 2026-11-10** (43.0), found by the review of 43.0: emerald-600 for the soft tone, a person finished in a retrospective (3.67:1 on white, 3.28:1 on the tinted row), and emerald-700 for the strong tone, a vote recorded and every check of the health check, which draws the same one (5.37:1 and 4.80:1). `__tests__/avatarInitialsContrast.test.tsx` measures both tones on both surfaces with axe-core's own colour engine; axe-core itself skips icon ligatures |
| **States said by fading or pulsing** (found by the 45.0 restyle) — the Welcome phase's unchosen moods drawn at 40% and in greyscale, a participant's disabled action controls at 50%, a postponed action at 60%, an applied AI group at 70%, disabled buttons of the Dashboard, the Feedback Hub, the comments dialog and the health check faded by an opacity, empty score bars faded, a done action faded; and two states that pulsed forever, the Icebreaker's waiting line and the "Vote needed" badge. A fade takes text under 4.5:1 whatever its colour, and a pulse spends half its time there | 1.4.3 Contrast, 1.4.1 Use of Colour | **Fixed 2026-11-19** (45.0) on the restyled screens: each state has colours of its own, measured (a postponed action in slate-600, a crossed-out done action, a tinted applied group, a disabled button in slate-600 on slate-100), and the two pulses are gone, their words kept; the retrospective's ROTI histogram still faded its empty scores until 45.3, and draws them as the health check's does: a slate-600 stub with no number above it, which marks where the score sits, not how many chose it (the count is the number over a bar). That stub is not held to 3:1 and measures 2.08:1 on the slate-800 close card. Not every disabled control is done yet (gap 9) |
| **Contrast failures the restyle measured** — the Icebreaker's waiting line slate-500 on slate-800 (2.6:1); the Discuss chevron (1.5:1); a proposal's Save, white on emerald-500 (2.46:1), its tooltip's "Not voted" (3.19:1) and its dark variant's delete (2.6:1); the Members tab's edit and remove icons (1.5:1); the archive confirmations, white on amber-500 (about 2:1); the AI suggestions' *Accept* (4.46:1) and *Accept all* (2.54:1); the health check's score on its tile, its "Saved" and its accepted actions' delete (about 1.9:1); a column's remove button in *Edit Layout* and the feedback form's remove-image control, white on red-500; the origin chip's icon in the raw column colour; and text of 10 and 11px in several dialogs and the health check | 1.4.3 Contrast, 1.4.11 Non-text Contrast | **Fixed 2026-11-19** (45.0). Each takes a darker step of its hue, or the brand primary, measured on the surface it lands on; the small text is 12px. The `*Look.test.tsx` suites measure them |
| **Colours that were not measured for every value** — a person's initials and presence dots, and a card on a column whose colour the facilitator picks | 1.4.3 Contrast, 1.4.11 Non-text Contrast | **Fixed 2026-11-19** (45.0). A person is drawn in one of nine measured tones (a pastel body, an ink of the same hue for the initials and the dots: 4.5:1 for the initials, and the ink on white and on the reader's own row). A card is a soft tint of its column's colour with near-black words, and its controls take that colour's ink, both computed for any colour: `__tests__/cardTones.test.ts` measures the words at 7:1 and the controls at 4.5:1 on hundreds of colours |
| **The edges of fields and switches** — a text field, select or textarea drawn with a slate-300 border (1.59:1 on white), often the only thing that shows where the control is, and a switch's off track in the same grey | 1.4.11 Non-text Contrast | **Fixed 2026-11-19** (45.0): slate-400, 3.41:1 on white. `__tests__/fieldEdgeContrast.test.ts` reads every field of the interface from its source and measures each border against each fill it can take. At focus the icon picker's search field took indigo-400 (2.79:1) until 45.3; it takes the fields' indigo-600 (6.36:1), measured |
| **A chosen option said by its colour alone** — the Welcome phase's moods, the ROTI scores of both session types, the health check's survey scores, *Move On* in Discuss, the invite dialog's tabs and its member rows | 4.1.2 Name, Role, Value | **Fixed 2026-11-19** (45.0): each is a button with `aria-pressed`, and so is every picture of the new avatar picker |
| **More choices said by their look alone** (found by the third review of 45.3) — the filter pills of the Dashboard's Actions tab, of the Feedback Hub (type and status) and of the console's feedback tab (type and status); the template editors' colour swatches, each named only by its hex code ("#dc2626"), and their icon tiles; and the Dashboard's two anonymity switches, announced "Toggle anonymous mode, button" with no on or off | 4.1.2 Name, Role, Value | **Fixed 2026-11-23** (45.3): each pill, swatch and icon tile carries `aria-pressed`, each swatch is named by its colour in words in both languages ("Red", "Rouge"), and both switches are `role="switch"` with `aria-checked`. `__tests__/filterPillState.test.tsx` refuses any element drawn with the chosen pill's recipe (`FILTER_PILL_ON`) without `aria-pressed` and renders the three screens; `__tests__/columnPickers.test.tsx`, `__tests__/i18nShared.test.tsx` and `__tests__/dashboardOpenBoard.test.tsx` → *the anonymity switches* hold the rest |
| **Three switches named by the action they would take, and the current item of a set and one's own reactions said by their look alone** (found by the third review of 45.3) — the console's new-team notification, AI features and AI self-signed certificates were buttons holding only their knob, named by a title that named the action and changed with the state ("Enable AI features", then "Disable AI features"); the current tab of the Dashboard and of the console, and the current phase of both session headers, were marked by their class alone; a card's reaction chips showed the viewer's own by the brand tint only | 4.1.2 Name, Role, Value | **Fixed 2026-11-23** (45.3): the three are `role="switch"` with `aria-checked`, named by their setting in both languages ("New Team Notification", "AI Assistant", "Allow Self-Signed Certificates"), the new-team and self-signed ones described by their line; the current tab carries `aria-current="page"` and the current phase `aria-current="step"`; each reaction chip carries `aria-pressed`. `__tests__/superAdminSwitches.test.tsx`, `__tests__/currentItemState.test.tsx` and `__tests__/reactionChipState.test.tsx` hold them |
| **Icons read as part of a button's name, and two icon names read as words** — on a phone "What's New" was announced as "auto_awesome"; the login screens' "Back" as "arrow_back Back"; each member row of the invite dialog ended in "toggle_on". Two names no cut of the icon font draws, `groups_off` and `clarity`, showed and were read as the raw words | 1.1.1 Non-text Content, 2.5.3 Label in Name | **Fixed 2026-11-19** (45.0). Icons beside a label are hidden from assistive technology: 51 buttons announced an icon beside their label, and none does any more (`__tests__/iconButtonNames.test.tsx` fails on the next one). The last six needed more than hiding. A card's comments button and a proposal's three vote buttons hold only an icon and a count, so the icon *was* their name ("comment 2", "thumb_up 1", and "remove" for a neutral vote): they are named in words, the count they show first ("2 comments", "1 vote for", "Vote neutral"). *Suggest groups with AI* says with `aria-busy` what only its spinner said, and the release analysis' copy button already said its outcome in words. The two names are drawn with glyphs the font has, a stored `clarity` read as `light_mode`, and `e2e-prod/icon-ligatures.spec.ts` measures every icon name the application can draw as one glyph in the built app |
| **The Icebreaker cut its question off on short phones.** Its card had a fixed 600px, which a short phone squeezed, so the facilitator's field scrolled inside itself and hid part of the French default question (78px at 320 × 568, 36px at 360 × 640, and 9px at 375 × 667 under the avatar hint), and a participant's card, centred in a screen too short for it, lost its top where no scroll reaches (60px at 320 × 568) | 1.4.10 Reflow | **Fixed 2026-11-20** (45.3). Below 640px the card is as tall as what it holds and the screen scrolls instead, the card's top never cut off; the facilitator's field is as tall as the tallest built-in question of the retro's language, so it never scrolls inside itself and "Random" stays under the finger from one built-in question to the next; a participant's question breaks a word longer than its box. `e2e/no-stray-scrollbars.spec.ts` measures it on five phones from 320 × 568 to 414 × 896, under the avatar hint and without it. A phone held sideways is not covered (gap 12) |
| **The template editors' icon picker ran past a phone's dialog** (found by the third review of 45.3) — a fixed 600px popover with ten columns of icons, it made the Create Custom Template and Create Retro Template dialogs scroll sideways on a phone, its close button out of view; the colour picker beside it, 256px wide, ran past the dialog on a 320px phone | 1.4.10 Reflow | **Fixed 2026-11-23** (45.3): each picker takes at most the width of its column's row, and the icon grid lays out as many columns as fit (ten on a computer, as before, fewer on a phone; eight at 1280px since the new retrospective's editor moved to its dialog's right column). `e2e/template-pickers.spec.ts` measures both editors at 320, 390 and 1280px, since jsdom lays nothing out |

**What 45.0 adds, and how it stays accessible.** *Motion*: a guest who
arrives, a card that lands, a vote cast, hidden cards shown and a dialog
opening each have a short animation. All of it is decoration — what it
accompanies is already on screen in words or in a count — and a reader whose
system asks for reduced motion gets none of it: each of these animations,
like every spinner and every transition that moves or resizes a box, is
declared for readers who have not asked, a smooth scroll glides for them
alone, and nothing animates on the way out, so a dialog gives the focus back
at once. Apart from a card that arrives, which rises 14 pixels into its
own place for half a second, and a participant's row that slides in
sideways, no animation changes the size or place of a control a click aims
at. *Avatars*: each person can choose a
picture in place of their initials. The picture is decoration: an avatar is
named by the person ("Alice Roux"), never by its picture, and the picker's
opener is a button named "Alice Roux, choose my avatar" ("Alice Roux, change
my name or avatar" since 48.0, when the picker took the person's name too; its
initials first while it shows them, since what is seen must be in the name,
2.5.3). The picker
is a dialog like every other, reached by Tab, with arrow keys between its
families, and it says "Avatar saved." or why it could not save. An anonymous
session shows no chosen avatar anywhere: a picture beside a card would say who
wrote it. Since 45.3 a band under the header says that the avatar can be
changed: a note named by its title and met in reading order, never a live
region and never taking the focus. Each person is shown it until they choose
an avatar and, in each browser, until they open the picker there or put the
band away. Its "Got it", pressed from the keyboard, hands the keyboard to the
next control drawn after the band, or, when none is drawn, to the person's
own avatar in the header, the button that opens the picker: never to the
page.

## Languages

The interface is available in **English and French**. It opens in the first
of the two the browser prefers and can be switched at any time from the
language control on the login screen, the dashboard header and both session
headers.

- **3.1.1 Language of page.** `<html lang>` follows the interface language, so
  a screen reader reads a French screen with French pronunciation rules rather
  than English ones. Pinned by `__tests__/i18nCore.test.tsx`.
- **3.1.2 Language of parts.** Each option of the language control is written
  in its own language ("English", "Français") and marked with `lang`, so a
  French speaker on an English screen can find the way out without reading the
  screen they want to leave. Content whose language can differ from the
  screen's is marked too: the retrospective template cards, the built-in
  column titles and icebreaker questions of a retro run in its template
  language, the text of "What's New" when a release has no French version
  yet and falls back to English, and the server log lines the administration
  console shows (English machine text). Pinned by
  `__tests__/i18nLanguageOfParts.test.tsx`, `__tests__/i18nShared.test.tsx`
  and `__tests__/i18nSuperAdmin.test.tsx`.
- **Not covered:** text the team writes (tickets, comments, a column title or
  icebreaker question the facilitator types or edits) carries no language
  marking and is read in the screen's language — the application cannot know
  which language a person wrote in, and guessing the template's would be wrong
  as often as right.

## Known gaps

Stated because a documented gap is honest and silence is not.

1. **Controls that answer a click and not a key — now the largest group.** 4
   lint findings across the React tree (recounted 2026-12-20): click handlers
   on static elements, elements that take a click without being focusable.
   The Group phase was the one this audit measured and fixed; it is not the
   only one. The product mark of the dashboard's top bar, which takes a
   facilitator back to the dashboard, is a clickable `div` the keyboard cannot
   reach (the 45.0 restyle kept its structure, since turning it into a button
   changes behaviour), and the dialog frame's backdrop takes a click that
   Escape already gives the keyboard. Do not read "grouping is
   keyboard-accessible" as "the application is". (Since 2026-12-20 six of
   these findings are gone: choosing the topic to discuss, in a retrospective
   and in a health check, went through a clickable header with no keyboard
   path and no role, and a facilitator edited a proposal by clicking its
   words. The topic's or the dimension's words are now a button that says
   whether it is open (`aria-expanded`) and still covers the whole header for
   the pointer (`components/session/DiscussFocusButton.tsx`); a proposal's
   words are a button named "…, edit the proposal", and the focus comes back
   to them when the edit closes. The "x/y voted" list beside a proposal's
   votes, which a mouse hover alone opened, is a toggletip a press, Enter or
   Space opens and Escape closes (`components/session/ProposalVoterList.tsx`);
   the health check's score bars still name their raters on a hover alone.) (Feedback image thumbnails, on the team board and
   the super-admin console, were four of these findings; since 2026-10-07
   they are buttons opening the image in a dialog. The session timer was four
   more: setting it and silencing its alarm went through clickable `div`s, so
   the keyboard could start it but not set it, and a participant could not
   silence it at all. Since 2026-10-08, in the one timer both session types
   share, the time is a button whenever pressing it does something — setting
   the duration, silencing the alarm — and its name carries the time shown; the
   editor it opens takes focus, saves on Enter and cancels on Escape. The login
   screen's favourite star was two more, a `span` with `role="switch"` inside a
   team's button; since 2026-11-20 it is a button of its own, see gap 10. The
   participants count of both session headers was four more: a clickable
   `div` that expanded a collapsed participants panel from `lg` and did
   nothing below it, where the panel is not drawn. Since 2026-11-23 it is a
   plain count, and the collapsed panel's rail expands the panel with its
   own button. Below 2xl its caption is out of sight, never out of the
   accessibility tree: since 45.3 the count is read in words after its
   number, "3/5 finished", where it was "3/5" alone.)
2. **Screens not covered by the automated audit.** The sixteen states of
   `e2e/accessibility-audit.spec.ts` are the main flows, and they include a
   dark screen at each end (both close screens). `e2e/jira.spec.ts` adds eleven
   Jira screens: the Dashboard's Actions tab, audited whole, and ten audited
   only within the feature's own area (the console's Jira card, the team's
   *Settings → Jira* card in project mode, in the one-parent-per-session
   mode and with a board and its members' Jira users, the batch dialog
   without and with its parent-issue field and list, with its board and
   with its assignees, the Review step without the session header and
   participants panel, and the Close step's ROTI card with a follow-up
   action's own control).
   The administration console is audited whole, once per tab
   (`e2e/admin-console-accessibility.spec.ts`). The team feedback board, the
   template builders, the Dashboard's Retrospectives, Health Checks and
   Settings tabs (apart from the Jira card), the retrospective's Discuss
   phase on the facilitator's screen, its Vote phase
   outside the participants panel, its Review step outside the Jira scope,
   the health check's Discuss phase outside the facilitator's list of
   dimensions (its overview chart, and a participant's screen) and its
   Review phase are checked by the lint
   rules but have no axe run. (The open board, its settings dialog, the
   avatar picker, the avatar hint in its two states, the login screen's team
   list as tiles, the login screen with single sign-on, a participant's
   Discuss screen with the AI check of an action, a card's editor, a
   retrospective's proposal with its list of who voted open, the health check
   facilitator's Discuss dimensions, a card's comments in an anonymous
   retrospective and the Welcome phase with its opening question are audited
   by their own specs; the rest of the retrospective facilitator's Discuss
   screen is not.)
   The 45.0 restyle measured the colours of most of
   those screens in the unit suites instead (*How it is tested*, last row), which
   covers contrast and nothing else axe checks. **This gap has now cost something measurable:** the nameless switch
   in the row above is a defect axe *does* report, sitting on a dialog the audit
   never opens. A source-level guard found it; the run would have, had it gone
   there. (The console was the previous case: measured once on 2026-10-20 at
   182 `color-contrast` nodes and one `label` finding, both fixed — the label in
   41.0, the contrast on 2026-10-22.)
3. *(Closed 2026-11-19, kept so that the other gaps keep their numbers.)*
   **Buttons that announced their icon beside their label.** 51 did on the
   release before 45.0 and 23 after its first restyle (counted with the
   TypeScript parser over `App.tsx` and `components/`: a `<button>` with no
   `aria-label`, an icon span not hidden from assistive technology, and other
   content). The console's restyle hid its seventeen, saying in words what an
   icon alone had said (a spinner while saving, a lock on a protected backup),
   and the last six were settled one by one (the row *Icons read as part of a
   button's name* above). None is left, and the same count is now a test:
   `__tests__/iconButtonNames.test.tsx` fails on the next button that reads an
   icon beside its words.
4. **No testing with real assistive technology.** Everything above is measured
   with automated tools and a scripted keyboard walk. Nobody has driven this
   product with a screen reader, a switch device or voice control, and no
   external audit has been commissioned. Automated tools are estimated to catch
   roughly a third of real accessibility barriers.
5. **Colour choices are the facilitator's.** Column colours are user-chosen.
   Whatever colour is picked, a card is drawn as a light tint of it with
   near-black words, and the column's title is near-black too (since 45.0;
   the template editors still darken a title in its own colour until it reads),
   but a facilitator can still pick two colours whose tints are hard to tell
   apart. The column's title and icon say which column a card is in, never its
   colour alone.
6. ~~Participants' avatars in a session with more than one person.~~ Closed
   2026-10-22, see *What was found*.
7. ~~A hidden card is hidden from sight only.~~ Closed 2026-10-28. With
   "Reveal cards" off in Brainstorm, or "Hide cards" on an open board, another
   participant's card used to keep its real text in the page, painted
   transparent under a blur: a screen reader read every hidden card aloud and a
   find in page matched its words. It now shows a filler of the same shape
   under the blur (`hiddenCardFiller`), hidden from assistive technology, and
   says "Hidden card" to a screen reader; none of its words reach the page.
   The blurred filler is pure decoration, which 1.4.3 exempts as incidental
   text, and axe would still measure it at about 1.2:1 as text, so the audit
   keeps walking the participant's Group phase rather than their Brainstorm.
   `__tests__/sessionOpenBoard.test.tsx` and `__tests__/hiddenCardFiller.test.ts`
   pin it.
8. **A participant cannot scroll the participants list from the keyboard in
   Safari.** The list scrolls when it is longer than the panel, and for a
   participant it holds nothing focusable: Safari does not make a scrolling
   region focusable, so Tab never enters it and the rows below the fold, the
   Vote phase's votes left among them, stay out of the keyboard's reach. A
   facilitator's rows hold the *Mark as left* buttons, so Tab scrolls them
   (on an open board, which has no such button, the facilitator's list is in
   the same case). Firefox and recent Chromium make such a region focusable
   themselves.
   No audited state has a list long enough to scroll, so axe's
   `scrollable-region-focusable` never runs on it. Found by the review of 43.0;
   the list was the same before it.
9. **Some disabled controls are still faded by an opacity** (21, in eight
   files, counted 2026-11-19 after the console's restyle, which removed its
   own): the board's action bars, the Jira screens, two login controls, the
   icebreaker's and the column move buttons. WCAG
   exempts an inactive control from the contrast floor, so this is not a
   failure, but their look is not measured as the restyled screens' disabled
   states now are, and the helper that measures colours refuses an opacity
   rather than guess it. They are left for the screens' next change.
10. **The team list's favourite star is drawn under 3:1.** On the login
    screen the star is amber-500, 2.15:1 on white, under the 3:1 an icon that
    carries a state needs (1.4.11); its two states differ in shape (filled or
    outlined), not only in colour. Its keyboard half closed on 2026-11-20: the
    star was a `span` with `role="switch"` inside the team's button, a nested
    control that no Tab reached and whose label the team's button read as part
    of its name. It is now a button of its own after the team's, still a switch
    with the same names: Tab reaches it right after its team, and Space or
    Enter turns it on or off. A team keeps its row among all teams whatever
    its star (53.0), where the focus stays on the star pressed; when the
    keyboard unstars a favourite, or stars one of the teams opened last, its
    row there goes and the focus moves to the team's star in its new group.
    The rest of the row still opens the team.
    `__tests__/teamLoginLayout.test.tsx`, `__tests__/teamLoginRecent.test.tsx`
    and `e2e/login-team-picker.spec.ts` pin it.
11. **What a screen reader says for an avatar has not been listened to.** The
    names are measured in tests (the person's name, the opener's "…, change my
    name or avatar", "…, choose my avatar" before 48.0, with its initials first
    while it shows them), but no one has heard
    them with a screen reader; gap 4 applies to this release's additions too.
12. **A phone held sideways can cut off the top of the Icebreaker.** The fix
    for short phones (*What was found*) applies below 640px wide only. From
    640px the Icebreaker keeps its larger layout, its card centred in what
    the screen leaves under the header, and nothing scrolls up to a card
    taller than that: at 667 × 375, with 268px of session under the header
    and the avatar hint, the card loses its top 120px (its icon, down to the
    top of its title) where no scroll reaches, measured on 2026-11-20.
    Closing it needs a change from 640px up, which the fix left alone on
    purpose.

## Feedback

If something in this application is not usable for you, tell the team that
operates your deployment — they can reach the maintainers through the
repository's issue tracker. Please say which screen, what you were trying to do,
and what assistive technology you use, if any.

## For maintainers

- The remediation plan and its ordering live in `HARDENING_STATUS.md` (finding
  H42).
- **Never raise either ratchet to make a change pass.** Lower `BASELINE` in
  `e2e/helpers/axe.ts` and `BUDGET` in `scripts/lint.mjs` in the
  same change that removes a finding. A screen joins the audit at zero. A new accessibility violation is a defect
  like any other.
- A state that joins or leaves `BASELINE` changes the count of audited states
  this statement gives (under *How it is tested*) in the same change:
  `__tests__/accessibilityStatementCount.test.ts` counts the table's keys and
  fails until the two agree.
- When adding a modal, use `components/common/ModalDialog.tsx`. Rebuilding the
  overlay by hand is how the product ended up with thirteen of them and one
  `role="dialog"`.
- As a class, a participant's colour reaches the screen only through
  `utils/participantColors.ts` (`avatarColorClasses` for an avatar,
  `participantColorClass` for dots, `participantToneHex` for a surface painted
  inline), never raw — not in a local variable either — and every person is
  drawn by `components/common/Avatar.tsx`. A colour added to the palette needs
  its tone in `index.css` and in that module's tables, and the theme tests will
  ask for both.
- A chosen avatar is read through `components/session/sessionAvatars.ts`
  alone, which shows none in an anonymous session; `__tests__/avatarSource.test.ts`
  refuses any other read.
- An animation is decoration, declared only for readers who have not asked for
  reduced motion, or stopped under `reduce` as the typing cue's dots are
  (`AGENTS.md`, *Motion*). A Tailwind `animate-*` utility and a transition
  that moves or resizes a box are written behind `motion-safe:`, with their
  duration, a smooth scroll asks `motionAllowed()` first, and
  `__tests__/reducedMotionGate.test.ts` refuses the next one that does not.
  Never convey a state by an animation alone, and never by fading the other
  options.
