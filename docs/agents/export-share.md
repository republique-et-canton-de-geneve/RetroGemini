# Export and share a session's results

> Part of the agent guide, moved out of `AGENTS.md` so that it is read when its area is touched, not loaded into every session. A section named in italics elsewhere (*Avatars*, *The look*, *Jira*…) is a file of this folder: the index in `AGENTS.md` says which.

The results of a retrospective or a health check leave the application in four
ways: a **Markdown** file, a **CSV** file, the browser's **print** dialog (where
the reader prints or saves a PDF), and an **e-mail** the facilitator sends to
the team's members. The Actions tab of the dashboard also saves **every action
of the team** as a CSV file. Excel files, a PDF made by the server and
publishing to other tools are not built.

Where they are:

- "Share the results" on the **Review** and **Close** steps of a retrospective
  and of a health check, for everyone in the session (the e-mail for the
  facilitator only). The Close step's screen is dark: the panel takes the dark
  card of that screen (`tone="dark"`).
- An icon button "Download or share …" on each **closed** retrospective and
  health check of the dashboard's lists, for the team's facilitator, which
  opens a dialog with the same controls; the e-mail form takes the dialog's
  place rather than opening a second dialog over it.
- "Download actions (CSV)" under the list of the dashboard's **Actions** tab,
  every action whatever the filter shows. Under the list, not on the toolbar
  row: that row holds the filters and "Create in Jira" alone
  (`__tests__/dashboardActionsTab.test.tsx`, a maintainer's request).

## Files

| File | What it holds |
|---|---|
| `utils/sessionSummary.js` | The summary of a session **as data** (`buildRetroSummary`, `buildHealthCheckSummary`), when it is ready (`isSummaryReady`). Plain JavaScript with JSDoc types, so `server.js` imports it as the screens do |
| `utils/sessionSummaryDocument.js` | The summary as a list of **blocks** (title, headings, fields, lists, notes, paragraphs), and the blocks as Markdown and as plain text. The print view and the e-mail's HTML render the same blocks |
| `utils/sessionSummaryCsv.js` | The summary as CSV, the team's actions as CSV, and the cell rule |
| `utils/sessionSummaryLabels.js` | The document's words in both languages, for the server, and its translator (`summaryTranslator`) with the app's placeholder and plural rules |
| `utils/sessionToolsSummary.js`, `utils/sessionToolsSummaryLabels.js` | The kudos and polls of a session as summary data, document blocks and CSV rows, and their words (see *Session tools*) |
| `utils/exportFileName.js` | A file name from the session's name and date, safe on every file system |
| `components/sessionExport/` | The panel, the controls, the dashboard's button and dialog, the e-mail form and dialog, the print view, the download, the look (`exportLook.ts`) |
| `services/sessionSummaryMail.ts` | The browser's two calls: whether the server can mail, and the sending |
| `server/routes/sessionSummaryRoutes.js` | `/api/team/:teamId/session-summary/status` and `/email` (see *API*) |
| `server/services/sessionSummaryEmail.js` | The mail: subject, plain text and HTML, from the summary, in English or French |
| `i18n/locales/{en,fr}/sessionExport.ts` | The `sessionExport.*` namespace: the controls, and the document's words (`sessionExport.doc.*`). The opening question's names are the `mood.question.*.name` keys of the `mood.` namespace, copied into `sessionSummaryLabels.js` like the rest |

## Decisions

- **One summary, four renderings.** The downloads, the print view and the mail
  are written from the same data and the same blocks, so they cannot say
  different things. The screens render the document's words through the app's
  own `t()`/`tp()` (the reader's language); the server cannot load the
  TypeScript dictionaries and renders them through `summaryTranslator`. The
  words are written twice, as `utils/jiraIssueContent.js` does, and
  `__tests__/sessionSummaryLabels.test.ts` fails when the two drift.
- **Anonymity is a promise, whatever the settings.** A summary never says who
  wrote a card, who voted for what, who proposed or voted on an action, or who
  rated what: not in an anonymous session, and not in another one either. An
  anonymous session gives the number of participants without their names. A
  health check gives each dimension's ratings as counts, and its comments in
  alphabetical order, so their order says nothing about who wrote them. An
  action's assignee is named: it was decided in the open and every screen shows
  it. So is a kudos' recipient; its sender is named outside an anonymous
  session only, as the kudos tool does, and a poll gives its counts, never who
  answered what (*Session tools*).
- **Kudos and polls** follow both session types' own sections, each only when
  the session has one: the kudos in the order they were given, the polls in
  the order they were asked, with how many answered and, unless they are
  hidden, their results (`utils/sessionToolsSummary.js`). Kudos written as a
  card are also in that card's column, in the card's own words ("To Marie:
  Thank you. …"), as is the question of a poll written with one.
- **Ready from the Review step.** A summary is offered from the Review step on,
  or once the session is closed (`isSummaryReady`); never on an open board,
  which has no Review step. The dashboard offers it on closed sessions only.
- **What a retrospective's summary holds.** Its name, date (as the session
  stores it), participants (everyone listed, once), each column with its loose
  cards and groups in the board's order and their votes, the topics by votes
  (the Discuss order) with the actions decided on each, the action list (text,
  assignee, status, topic), the opening
  mood and the ROTI averages when they were revealed (without the votes of
  people marked as gone, as the screens count), and the Review summary. The
  opening mood is the answers to the question the Welcome step asked, labelled
  with that question's name ("Energy level: 3.0 / 5 (2 votes)"; "Happiness
  check" for the sprint question, as before). The summary carries the
  question as `moodQuestion` beside `mood`, which keeps its `{ average, votes }`
  shape (*Opening question*, `mood.md`). A
  health check's: name, date, template, each dimension with its average, the
  count of each rating, its comments and its actions, the actions, the ROTI.
  An action decided on the ROTI (both Close screens link it to
  `ROTI_FOLLOW_UP_LINK_ID`) is labelled "ROTI follow-up" in place of a topic,
  in both session types.
- **Markdown escapes what would change its structure**: the characters that
  open emphasis, code, links, tables or HTML, an entity, and a line that would
  start a heading, a quote, a list or a rule. Line breaks inside a card become
  spaces; the Review summary keeps its paragraphs and lines.
- **CSV**: RFC 4180 (CRLF, a field with `"`, `,`, a line break, `;` or a tab
  quoted, `"` doubled), a UTF-8 byte-order mark so Excel reads the accents,
  every row as wide as the widest. A spreadsheet never runs a text as a
  formula: an `=`, `+`, `-` or `@` where some reader starts a cell gets an
  apostrophe right before it. That is the start of a field, and also after a
  `;` (Excel with a `;` list separator cuts there), a tab (Excel's text
  import) or a line break (neither of those reads a quote that does not open
  the record), even behind spaces or quotes, which a reader may trim. A comma
  is not such a place: a field with one is quoted, and every reader that cuts
  at commas reads that quote. The price: a line of a multi-line text that
  starts with `-` (a list in the Review summary) reads `'-` in the file.
  Control characters are removed first, so they cannot hide one. The summary
  is one sheet of sections separated by an empty row.
- **Numbers** are written with one decimal and the reader's decimal mark
  ("4,5 / 5" in French), as the Close screens write them.
- **File names**: `<session name>_<date>.<extension>`, whitespace as `-`,
  invisible characters and `<>:"/\|?*` removed or replaced, at most 150 bytes,
  no trailing dot or space, a Windows device name (`con`, `com1`, …) prefixed.
- **Downloads are made in the page**: a Blob, a temporary object URL, a link
  clicked and removed, the URL revoked ten seconds later. Nothing goes to the
  server and nothing is fetched; it works offline and under the production CSP,
  which is not touched (`e2e-prod/export-download.spec.ts`).
- **Print** renders the blocks into a `.print-summary` element at the end of
  `<body>` (a portal), never drawn on screen, marks the body
  `printing-summary`, and opens `window.print()`. The print stylesheet
  (`@media print` in `index.css`) then hides every other child of the body and
  prints the summary dark on white, an item never cut across two pages, a
  heading never left alone at the foot of one. `afterprint` removes it all.
  Every rule is scoped to that class: printing any other page is unchanged.
- **The e-mail is never a relay.** The browser names a session, the sender and
  members, by id, and the language. The server reads the session from the team
  record (or its live row when that holds a newer `_rev`), builds the summary
  itself and mails it, as plain text and simple HTML, only to the addresses the
  roster holds for the active members named, each once, one mail per member so
  nobody sees another's address. No text, markup or address from the request
  goes into a mail. The dialog lists the members who have an address, all
  ticked; nobody can be typed in.
- **Facilitator-only, enforced by the server**: the sender must be on the
  active roster and facilitate the session or the team (`sessionRoleOf`), the
  role read from the roster. Which member the caller is rests on the id it
  claims, as every facilitator check of a live session (decision D2,
  `session-shared.md`): the team credential is the boundary, and the audit row
  says which credential sent it.
- **Offered only when the server can mail.** No route said whether SMTP was
  configured, so `/session-summary/status` does, behind the team credential.
  The page keeps a "yes" for its lifetime (SMTP does not change while a server
  runs); a "no" or a failure is asked again on the next screen. Without SMTP
  the control is not there at all.
- **Limits**: rejected credentials count per address (20 in 15 minutes, 401s
  only); sent summaries count per team (20 an hour, only a request that sent
  something spends one). Both are per pod. The route keeps the team's budget
  itself (`createWindowBudget`): it takes the unit last, once nothing is left
  to refuse, and gives it back when no mail went. A caller who hangs up before
  the answer is charged, since its mails still go: express-rate-limit's
  `skipFailedRequests` gave the unit back on a closed connection, so hanging up
  on each request mailed the roster without limit. An exhausted budget answers
  `429` after every refusal, so an anonymous caller learns nothing of it.
- **Audited**: every send writes `team.session-summary-email` with the session,
  how many mails left and failed, and the credential, never an address
  (`audit-trail.md`).

## Zero downtime

Nothing is stored: the summary is read from fields every release already
writes, and the downloads and the print are made in the page, on any pod.
During a rolling update, a pod of the previous release does not know the two
routes: the status reads as "no" (the control is not offered), and a send that
reaches such a pod fails with "The summary could not be sent. Try again later."
Nothing is half-written either way.

## Stated residuals

- **A French CSV in Excel.** The file is comma-separated. Excel set to a list
  separator of `;` (French and Swiss settings) opens each record in its first
  column, and cuts it again at a `;` or a line break inside a text, so those
  rows read out of shape; the formula rule covers what follows each cut.
  *Data → From text*, with the comma as separator, reads it whole.
  LibreOffice, Numbers and Google Sheets read it as it is. A `;` file would
  break every other reader.
- **The date is the one the session stores**, written by the browser that
  created it (`toLocaleDateString()`), so "12/20/2026" or "20.12.2026"
  depending on that browser; the file name carries it with `-` for `/`.
- **The limits are per pod**, as the other limiters of the product: with N
  pods a team can send up to N × 20 summaries an hour.
- **A health check's ROTI average** leaves out the people marked as gone, as
  the retrospective's Close screen does; the health check's own Close screen
  counts only the people on its active roster, so a vote from someone the
  session never listed counts in the summary and not on that screen.
- **A browser that never fires `afterprint`** keeps the body marked until the
  panel goes, so a second print of the page from the browser's menu prints the
  summary again rather than the screen. Chromium, Firefox and Safari fire it.
- **The dashboard's dialog is the facilitator's.** A participant reaches the
  results from the session's own Review and Close steps, not from the dashboard.

## Tests that guard it

- `__tests__/sessionSummary.test.ts`: what each summary holds, readiness, the
  anonymity promise, the optional action fields, a ROTI follow-up flagged in
  both session types, the board and Discuss orders restated against the
  screens' own helpers.
- `__tests__/sessionSummaryDocument.test.ts`: the blocks, the Markdown and its
  escaping, the plain text, the localized numbers.
- `__tests__/sessionSummaryCsv.test.ts`: RFC 4180 read back by a parser, the
  formula guard (each file, a payload in every text, read as RFC 4180 and cut
  at every `;`, tab and line break with its quotes unread), the byte-order
  mark, the team's actions.
- `__tests__/exportFileName.test.ts`, `__tests__/sessionSummaryLabels.test.ts`
  (the drift between the two copies of the words, the six question names
  included); `__tests__/moodSummary.test.ts`: the opening question's name and
  average, never another question's answers.
- `__tests__/sessionToolsSummary.test.ts`: the kudos and polls sections in the
  Markdown, plain text and CSV of both session types, the anonymity rule, who
  left, results only when revealed, and their words' drift.
- `__tests__/sessionSummaryRoutes.test.ts`: every refusal and its order, never a
  relay (addresses from the roster only, one mail each), the live row, the
  limits (a caller who hangs up is charged, two sends in flight never share
  the last unit); `__tests__/sessionSummaryEmail.test.ts`: the mail in both languages,
  escaped; `__tests__/sessionSummaryMailClient.test.ts`: the browser's calls.
- `__tests__/securityEventAudit.test.ts`: the audit row, never an address.
- `__tests__/sessionExportPanel.test.tsx`, `__tests__/sessionExportDashboard.test.tsx`:
  the controls, the files, the print view, the e-mail form, French;
  `__tests__/sessionExportLook.test.tsx`: the measured colours on both screens,
  the recipes, the print stylesheet.
- `e2e/export-share.spec.ts`: both session types, the files saved by Chromium,
  the print view under print media, the e-mail dialog, the dashboard, the
  Actions tab, and four states audited at zero (`export-panel-review`,
  `export-panel-close`, `export-email-dialog`, `export-dashboard-dialog`).
- `e2e-prod/export-download.spec.ts`: the downloads and the print under the
  production CSP, with no violation and no request elsewhere.
