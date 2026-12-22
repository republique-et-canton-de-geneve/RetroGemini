# Insights

> Part of the agent guide, moved out of `AGENTS.md` so that it is read when its area is touched, not loaded into every session. A section named in italics elsewhere (*Avatars*, *The look*, *Jira*…) is a file of this folder: the index in `AGENTS.md` says which.

The team dashboard's **Insights** tab (« Tendances » in French), after Health
Checks: the team's key figures, its trends and the words its cards use most,
over the last 3, 6 or 12 months or all time. It only reads the team record the
dashboard already holds: **no route, no stored field, nothing written**.

The pieces, all under `components/dashboard/insights/`:

| File | What it holds |
|---|---|
| `insightsModel.ts` | `computeInsights(team, period, now)`: every number of the tab, a pure function of the record, the period and the day |
| `insightsSessions.ts` | reads one retrospective or health check defensively; what each shows everyone (ROTI, mood, cards); who took part |
| `insightsActions.ts` | the action figures and the actions created and closed per month |
| `insightsPeriod.ts` | the periods, their first day, and `readTimestamp` (a stored date or nothing) |
| `../storedDate.ts` | `readStoredDate`: a stored date read by the convention of the locale that wrote it; the Dashboard's one date reader, shared with the Actions tab's sort and the Retros tab's impact line |
| `insightsWords.ts`, `insightsStopWords.ts` | the words of a card and the ranked list; the English and French stop words |
| `insightsFormat.ts` | numbers, percents, days and months in the interface language |
| `insightsScale.ts` | the axes, bar widths and month-label stride of the charts |
| `insightsLook.ts` | the charts' classes: series, bars, grid, axes, tiles |
| `InsightsTab.tsx` | the tab: title, range, period, then the three parts |
| `InsightsFigures.tsx`, `InsightsTrends.tsx`, `InsightsWords.tsx` | the key figures, the charts, the words |
| `InsightsChartCard.tsx`, `InsightsLineChart.tsx`, `InsightsBarChart.tsx`, `InsightsTable.tsx`, `useElementWidth.ts` | a chart's frame, its drawings and its table |

`Dashboard.tsx` only mounts `<InsightsTab team={team} />`; `DashboardTabs.tsx`
lists the tab. The text is the `insights.` namespace (`i18n/locales/*/insights.ts`).

## Rules

- **The model is the tab.** Every figure, trend and word comes from
  `computeInsights`; the components format and draw its result and decide
  nothing. A new figure is a field of `Insights` with its test in
  `__tests__/insightsModel.test.ts`, then a drawing.
- **A record written by anyone.** The model reads sessions and actions as
  `unknown` (`readRetro`, `readHealthCheck`, `readActions`): a field of the wrong
  type counts as absent, never throws. The tab renders on every dashboard
  render, so a throw here would blank the dashboard; the impact line is
  computed on the normalized copy for the same reason (see *Residuals*).
  Each kind of session is read by its own fields, chosen by its kind and
  never by which fields the record holds (`retroParticipantCount`,
  `healthCheckParticipantCount`): a session is stored as its client sent it,
  and a health check carrying a `tickets` that is no list threw while the
  branch was chosen by `'tickets' in session`.
- **Placed by their day.** A session's `date` is
  `new Date().toLocaleDateString()` in its creator's browser, so its form is
  that browser's locale. `readStoredDate` (`components/dashboard/storedDate.ts`)
  reads it by the convention of the locales that write that form: year first
  is year, month, day; dots or dashes with the year last are day first
  ("10.01.2026" is 10 January, which V8's `Date.parse` reads as 1 October);
  slashes are month first unless the first number cannot be a month; three
  numbers without a four-digit year are no date; anything else goes to the
  native parser only when it holds a four-digit year and another number (an
  ISO instant), so "Sprint 3", which `Date.parse` reads as 1 March 2001, is no
  date; a value that is not text is none either, and nothing throws. It is the
  Dashboard's one date reader: the Actions tab's sort (`actionSorting.ts`), the
  Retros tab's impact line (`actionImpact.ts`) and the ratings round's order
  (`closedActionsForRating.ts`) read with it too. Then `readTimestamp` keeps a
  date only from 1 January 2020 (before the product) to tomorrow. A session
  with no readable day counts for **all time only**, and is drawn on no chart.
  An action's creation is its `createdAt`, else its session's day.
- **The period starts on the first of a month**: on 20 December, 3 months is
  from 1 September, 6 months from 1 June. The range line says "From June 2026
  to today", « Depuis juin 2026 » in French, which has no elision to make
  before avril, août or octobre (« De avril » is not French). The choice is
  the tab's own state, 6 months first, kept while the tab stays open
  (`useState` in `InsightsTab`; another dashboard tab unmounts it). Nothing
  is stored: a period in the URL or the team record would be a new field for
  one person's view.
- **What is held.** Guided retrospectives and health checks in the period are
  the sessions held, those in progress included (the tile says how many are in
  progress). **An open board is no meeting**: it can stay open for weeks and
  nobody gives a mood or a ROTI there. It is counted apart ("Plus 1 open board,
  counted apart"), its shown cards count in the words and its actions in the
  actions, and it stays out of the participants, the cards per retrospective
  and every per-session trend.
- **Shown, never more.** A ROTI is read once revealed (`settings.revealRoti`)
  or once the session is finished (`rotiShown`, `components/dashboard/retroRoti.ts`,
  which the Retros tab's card follows too: it used to show a retrospective's
  ROTI in progress as soon as one person had answered); a mood once revealed
  (`settings.revealHappiness`) or finished; a card's text once everyone could
  read it (`cardsVisibleToEveryone` for a board; a guided retrospective from
  Group on, or finished). A card nobody else saw yet counts in the number of
  cards, never in the words. The averages are `retroRotiSummary`'s, the Retros
  tab's rule, over the 1-to-5 votes.
- **One mood chart per opening question** (*Opening question*, `mood.md`). A
  retrospective's mood is the answers to the question its Welcome step asked,
  read through `moodAnswersOf`, the one reader the step and the export use.
  - The "Happiness check per retrospective" chart stays the sprint
    question's, so its points are those it always drew.
  - Each other question with at least one point gets its own chart, "{name}
    per retrospective", in the catalogue's order (`trends.otherMoods`). A
    question with no point gets no empty frame.
  - Who answered any question counts among the session's participants.
- **Anonymous sessions count like the others.** No figure involves an author:
  the participants of a session are the union of the people listed, those who
  rated, voted a mood or a ROTI, and the ids that wrote a card, counted and
  never named.
- **Averages weigh each session the same.** Participants per session over the
  sessions someone joined; cards per retrospective over the retrospectives
  holding a card; a trend's average over its points. Each tile says what it
  counts ("Over 3 sessions").
- **Actions are a cohort.** The figures read the actions **created in the
  period** (proposals left out, an id listed twice counted once): created =
  closed + still open, and the share closed is closed / created. The median
  days open is taken over the cohort's closed actions that carry both
  `createdAt` and `closedAt` (an even count takes the mean of the two middle
  values; a close before its creation is left out), and the tile says how
  many it counts and how many it leaves out. For all time, an action with
  no date joins the cohort. The month chart counts creations by month of
  creation and closes by month of `closedAt`; a close with no date is said
  under the chart: its creation is drawn, its closing is not.
- **The backlog is today's, whatever the period.** "Open for more than 30
  days" is no cohort figure: it counts every action open now whose creation
  is more than 30 days ago, out of every action open now ("Of 3 open today,
  whatever the period"). Read among the period's actions, it left out the
  oldest exactly, and disagreed with the Actions tab's open list. An open
  action with no date counts as open, never as old. A period with nothing in
  it shows its empty state, this figure with the others.
- **Impact** is the Retros tab's own line (`retroImpactSummaries`), guided
  retrospectives only, drawn only while the team rates its closed actions
  (`isActionImpactRatingEnabled`).
- **Words.** `insightsWords.ts` folds case (NFC first), drops links, email
  addresses, numbers, ordinals and one-letter words, strips French elisions
  (l', qu'…) and English possessives, drops English contractions, and leaves
  out the stop words of the retrospective's `templateLanguage`. A
  retrospective with no stored language (before 33.0) applies both lists: its
  cards may be French. A word counts once per card; the list is the 20 most
  frequent, by cards, then alphabetically. **A card that gives kudos counts the
  message typed on it only** (`typedCards`, *Written with the card* in
  `session-tools.md`), never the line that names a person and a kind: it put
  colleagues' names among the team's most used words. The stop words include the
  evaluation words that top every retrospective without naming a topic (good,
  better, bien, mieux…), and « ça », with « ca » as a keyboard without a
  cedilla writes it ('ça marche', 'ça bloque'); topic words (team, sprint,
  temps, équipe) stay.

## Figures and charts

- **The key figures** are a `<dl>` per part (sessions, actions), each tile a
  term, its value and up to two details. A tile spans four rows of its list
  and lays its parts on them (`grid-rows-subgrid`, `insightsLook.ts`), so the
  values of a row line up where one label wraps; the list has no row gap
  (it would open inside every tile too) and the tiles keep their distance
  with a bottom margin. A value the period cannot give is "–", hidden from
  assistive technology, with "Not enough data" for it.

- **Hand-made SVG**, no library. The width is measured (`useElementWidth`), the
  drawing scales with a `viewBox`. Classes only from the theme
  (`insightsLook.ts`): retrospectives indigo-600 circles on a solid line,
  health checks cyan-600 squares on a dashed line; actions created a solid
  violet-700 bar, actions closed an emerald-700 outlined bar to its right.
  Gridlines slate-200, baseline slate-400, axis text slate-600. The dashboard
  has no dark variant, so the charts have none either.
- **Never the only carrier.** Each chart card is a group named by its title;
  the drawing is an image named "…, chart", described by the sentence under it
  that gives its average in words; each point has a `<title>`; a "Show as a
  table" button (`aria-expanded`, `aria-controls`) opens a real table with a
  caption, column headers and the session or month heading each row. Two
  series are told apart by marker shape and dash as well as colour, with a
  legend. An empty chart is a sentence, never an empty frame; a chart with one
  point says "Only one point so far: a trend needs at least two", never that
  the team held one session: a point is a session that shows its score (or
  has rated actions), and many sessions can show one.
- **No motion.** The charts follow no change of state worth animating; none is
  declared (*Motion*).
- **Numbers** go through `insightsFormat.ts`: `localizeDecimal` and the
  interface's `Intl` locale (`fr-CH`: "3,8" and "67%").

## Residuals

- **An ambiguous day written with slashes.** A fr-FR or en-GB browser
  writes 10 January as "10/01/2026", which reads as 1 October, month first,
  as an en-US browser means it; nothing in the string tells them apart. A day
  after the 12th reads right. The guard drops impossible dates, not plausible
  wrong ones.
- **The dashboard's copy is the input.** The tab draws the record the
  dashboard fetched and the live updates it applies; a session changed
  elsewhere shows once the dashboard refreshes, like every other tab.
- **The dashboard around the tab reads the raw record.** Its dates and the
  lists of its body, of the impact line, of the Actions tab and of the health
  check tab are read totally (`readStoredDate`; `entriesOf` and `recordOf` in
  `storedEntries.ts`), and the session persist routes store the lists every
  screen reads (*Data Persistence* → *Session persists*). A reader left
  untotal elsewhere shows an error fallback instead of a blank page: the
  Dashboard's, below the header, when its own body fails, the tab's, below
  the tab bar, when a tab does (`components/common/ErrorBoundary.tsx`,
  `session-shared.md` → *When a screen fails*).
- **A large history is computed in the browser** at each team change
  (`useMemo` on the record and the period). Hundreds of sessions are
  milliseconds; no cache is kept.
- **The dashboard's tabs, tightened.** The dashboard stops growing at
  1152px (`max-w-6xl`, `p-6`): its tab strip is never wider than 1104px. With
  Insights, the seven French tabs took 1013px, and the team agreements' tab
  (another change) brings an eighth, « Accords d’équipe »: eight took 1193px,
  so the strip would have scrolled sideways at every width. Every dashboard
  tab is now `px-2.5` with a `gap-1.5` before its label (`DashboardTabs.tsx`):
  seven French tabs take about 915px and fit from 1024px, eight take about
  1081px and fit from 1152px (measured in Chromium with an eighth tab of that
  label; the fonts are the app's own). A ninth would not fit: the strip
  scrolls sideways then, as it does on a phone, until the tabs are rethought
  (a menu of the rarer ones, or shorter labels).
- **A count inside a sentence** ("1234 cards read") is `tp`'s raw count,
  without grouping, as everywhere `tp` is used; the figures themselves go
  through `Intl`.
- **Rolling updates.** The tab adds no field, no route and no stored state: an
  older pod serves the same record, and an older bundle simply has no Insights
  tab. Nothing can be erased by either. It reads the opening question's two
  optional fields (*Opening question*); a retrospective without them is the
  sprint question's, as before.

## Guarding tests

- `__tests__/insightsModel.test.ts`, over the fixture team of
  `__tests__/helpers/insightsFixture.ts` (no dates, an anonymous session, an
  open board, a session in progress, a health check with no ratings, an action
  without dates): every figure, trend and rule above, by name.
- `__tests__/insightsWords.test.ts`: the words of a card and the ranked list.
- `__tests__/insightsScale.test.ts`: axes, bars and month labels.
- `__tests__/storedDate.test.ts`: every form a browser writes, read the way it
  meant; junk ("Sprint 3", "1.2.3") and values that are not text read as no
  date, never a throw. `__tests__/actionSorting.test.ts` and
  `__tests__/actionImpactRollup.test.ts` hold the same for the Actions tab's
  sort and the impact line (a Swiss retrospective of the 1st to the 12th in
  its own month; a malformed record read without throwing).
- `__tests__/insightsTab.test.tsx`: the tab's place after Health Checks, the
  period, each figure's text, the charts' names, descriptions, legends and
  tables, the empty states, French.
- `__tests__/insightsLook.test.tsx`: marks at 3:1, series apart by more than
  colour, every text at 4.5:1 with every table open.
- `e2e/insights.spec.ts`: a seeded team in Chromium, the keyboard path to a
  table, and the axe audit of both states, `dashboard-insights-empty` and
  `dashboard-insights`, at zero; then the Retros tab's ROTI, shown for a
  finished retrospective, hidden for one left in progress until its
  facilitator reveals it (`rotiShown`; the unit test is
  `dashboardActionImpact.test.tsx` → *shows the ROTI of a retrospective in
  progress only once it is revealed*).
- `e2e/no-stray-scrollbars.spec.ts`: the seven French dashboard tabs fit from
  1024px.
- `__tests__/insightsMood.test.tsx`: a chart per opening question, the sprint
  series unchanged, an answer never charted under another question.
- Pinned by name since review: a health check carrying `tickets` or
  `happiness` of any type, and the participants read by kind
  (`insightsModel.test.ts`); the backlog figure in every period
  (`insightsModel.test.ts`); « ça » and « ca » (`insightsWords.test.ts`);
  « Depuis avril 2026 », the table button's icon at `text-base!` (*Offline*,
  rule 5) and the one-point note (`insightsTab.test.tsx`).
