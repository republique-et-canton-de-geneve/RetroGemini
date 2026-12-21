# The content library — templates, health check models, icebreakers and the name draw

> Part of the agent guide, moved out of `AGENTS.md` so that it is read when its area is touched, not loaded into every session. A section named in italics elsewhere (*Avatars*, *The look*, *Jira*…) is a file of this folder: the index in `AGENTS.md` says which.

What a facilitator starts from: the built-in retrospective templates, the
built-in health check models, the icebreaker questions, and the draw of who
answers the icebreaker next. Everything in the first three is **content**
(*Languages*, `i18n.md`): written in English and in French, chosen by the
session's template language or by the model's own, and marked with `lang`
where the page's language differs. Nothing is copied from another product: the
formats are public, the wording is ours.

## Retrospective templates

- **Declared once, in `i18n/content/retroTemplates.ts`**, like the thirteen that
  came first: each column's id, colour tone and icon, and its titles in both
  languages. Thirteen formats joined, twenty-six in all: Plus / Delta, WRAP,
  FLAP, Hopes and Fears, Pre-mortem, Remember the Future, After Action Review,
  SWOT, Energy Levels, Mountain Climb, What? So What? Now What?, Circles and
  Soup, Iceberg.
  Left out as duplicates of a template already there: Anchors and Engines
  (Sailboat), Wins and Challenges, Glad/Sad/Mad with actions (Mad/Sad/Glad),
  KPT, Liked/Learned/Lacked (4Ls), I Like / I Wish / I Wonder (Rose/Thorn/Bud),
  and Six Thinking Hats (a facilitation technique, not a board).
- **A new template goes at the end.** The legacy ids, their order and their
  presets are pinned by `__tests__/retroTemplates.test.ts` (a prefix, so the
  list can grow); `__tests__/contentLibraryRetroTemplates.test.ts` pins the
  library's: unique ids, no name or column set repeated in a language, two to
  five columns, French typography and English title case, and an icon from the
  icon picker or one the legacy templates already use (the font ships every
  icon, and `e2e-prod/icon-ligatures.spec.ts` measures the ones the code names).
- **Every template has a kind**, `components/library/retroTemplateGroups.ts`:
  quick formats, metaphors, looking ahead, digging deeper. The map is typed
  `Record<RetroTemplateId, …>`, so a template added without a kind fails
  `npm run type-check`.

## The "Start New Retrospective" dialog

`components/dashboard/NewRetroDialog.tsx` holds the dialog, its settings and
its footer; `components/library/RetroTemplatePicker.tsx` the formats;
`components/library/retroFormats.ts` what a choice is (`RetroFormat`: a
built-in, a saved or the custom template), its name and the search;
`components/dashboard/NewRetroCustomTemplate.tsx` the custom template's
editor. The dialog mounts when it opens, so every opening starts afresh: a
name suggested from the last retro, the first quick format, the starter
columns.

- **Wide, and one box scrolls.** The panel is `max-w-5xl` and as tall as the
  screen allows (`h-full max-h-256`, so typing a search does not resize it).
  From `lg` it has two columns, the settings (name, facilitator, board type,
  anonymity, template language, opening question) on the left and the formats
  on the right; below, one column. Its header and footer never scroll
  (`shrink-0`); its body (`new-retro-body`) is the only box that does, and
  nothing inside it scrolls on its own (the formats scrolled again in a box of
  `max-h-80` until 2026-12). On a phone held sideways (`max-height: 30rem`)
  the body is too short to read: the whole panel scrolls instead and the footer
  sticks to its bottom. **The footer then hides nothing the keyboard reaches**
  (WCAG 2.4.7, technique C43): the panel's `scroll-padding-bottom` is the
  footer's height and some (`scroll-pb-36` below `sm`, where the footer is
  about 95px with its buttons on two lines; `scroll-pb-24` from `sm`, about
  71px), so a control Tab reaches is scrolled above it, not left under it.
  Section titles are the look's (`SETTING_TITLE` for
  "Settings" and "Format", `SECTION_LABEL` for each kind), and the segmented
  controls wrap their labels at 320px rather than push the dialog sideways.
- **Choose, then create.** Every format, built-in, saved or custom, is a native
  radio drawn as a card (`CHOICE_CARD`, *The look*), one group for all, each
  named by its format's name and described by its description (or its
  columns); a click, Space or an arrow key chooses one and never creates. The
  chosen card is ticked and its radio checked. The first quick format is
  chosen when the dialog opens (`DEFAULT_RETRO_FORMAT`). The footer, always in
  view, names the format chosen ("Format: Start, Stop, Continue", in the
  template language and marked with its `lang`) beside Cancel and "Create
  retrospective" (`new-retro-create`), which that line describes
  (`aria-describedby`).
- **Enter in the name creates; Enter anywhere else does not.** Create is the
  submit button of the settings' form (`form="new-retro-form"`, outside it in
  the DOM), so Enter in the session's name is an implicit submission. The
  formats, their search and the custom editor are outside that form: Enter in
  the search or on a radio creates nothing, and the pickers' buttons, some
  written without `type="button"`, cannot submit it. Every button inside the
  form is `type="button"`, or Enter in the name would press it first.
- **The custom template** is chosen like any other ("Build your own"); its
  editor opens under its card and uses the footer's button, its own start and
  back buttons gone. Its fields keep their ids, and a name given saves it as a
  team template when the retro is created, as before. **Escape closes an open
  icon or colour picker first, and only it** (`usePopoverEscape`,
  *Accessibility*): the template being built stays, and the next Escape
  closes the dialog.
- **Saved templates** are listed under their own heading with their columns.
  A saved choice holds the template's name and columns as they were when it
  was chosen, and its card is found again by its place in the team's list,
  guarded by its name and its columns (`savedIndexOf`, compared as values,
  their keys in any order): a list that changes while the dialog is open (a
  template saved or deleted elsewhere) never swaps the columns created, nor
  ticks the twin of the one chosen, two templates of one name told apart by
  their columns.
- **The search reads what the reader sees**: a built-in's name, description and
  column titles in the retro's template language and its kind's heading in the
  page's, and a saved template's name and column titles. It folds case,
  accents and punctuation (`foldForSearch`), and every word typed must be
  found, with or without its spaces ("premortem" finds "Pre-mortem"). The
  custom template is always listed.
- **A status line under the field says what the search found** ("3 templates
  match.", "No template matches …"), in a `role="status"` the field is
  described by (4.1.3); it is empty while nothing is typed.
- **A search never changes what Create uses.** When it hides the format
  chosen, that format stays chosen: the status line adds "The format you
  chose, SWOT, is hidden by this search.", and the footer still names it,
  "Hidden by the search, still chosen." Nobody creates with a format they
  cannot identify.
- **Escape empties the search first**, and only an empty field lets Escape
  close the dialog (`ModalDialog` listens on the document, so the field stops
  the key from going further while it holds text).
- **Test ids**: `retro-template-<id>` (`-saved-<index>`, `-custom`) on each
  card, which a click chooses; `new-retro-name`, `board-type-*`,
  `template-language-*`, `new-retro-mood-question`, `new-retro-body`,
  `new-retro-chosen-format` and `new-retro-create`. Every e2e spec that starts
  a retro from the Dashboard chooses, then creates, through
  `e2e/helpers/newRetro.ts`; unit tests through
  `__tests__/helpers/newRetroDialog.ts`.
- **Guarded by** `__tests__/newRetroDialog.test.tsx` (a click creates nothing,
  Create uses the format chosen in the template language, saved and custom
  through the same button, Enter, the footer's name, one box that scrolls,
  the footer's scroll padding on a short screen, Escape closing a picker
  first), `__tests__/columnPickers.test.tsx` (Escape in a dialog, picker
  first), `__tests__/retroTemplatePicker.test.tsx` (the radios, the search,
  the hidden choice, two templates of one name), and in a browser by `e2e/content-library.spec.ts` (the search and
  the keyboard path), `e2e/no-stray-scrollbars.spec.ts` (one box scrolls, the
  title and Create stay put, at 1280, 390 and 320px; on a phone held
  sideways, at 844 × 390 and 568 × 320, the panel scrolls whole and no
  control Tab reaches ends under the footer), `e2e/i18n.spec.ts`
  (nothing past the dialog's sides and the footer in view at 320, 768 and
  1280px, in both languages) and `e2e/accessibility-audit.spec.ts`
  (`dashboard-new-retro`, `dashboard-new-retro-custom`).

## Health check models

- **Eight models, each declared once in both languages**,
  `i18n/content/healthCheckModels.ts`: Team Pulse, Scrum Values, Psychological
  Safety, Team Effectiveness, DevOps Practices, Remote and Hybrid Work,
  Well-being, Agile Principles; five to ten dimensions each, with what good and
  bad look like. Each becomes one template per language (`<model>_en`,
  `<model>_fr`) after `team_health_en` / `team_health_fr` in
  `services/dataService.ts`; the default model stays the first.
- **Built in, so `isDefault: true`**: they are not the team's custom models,
  which Settings lists and edits as before. A team record never stores them.
- **A team's own model has one rule, `utils/healthCheckTemplate.js`**, which
  the server's save route and the Dashboard's editor share: an id of its own
  (never a built-in model's), a name, 1 to 50 dimensions each with an id and a
  name, at most 100 code units per name and 1,000 per description. The editor holds the same limits (`maxLength`, and
  "Add Dimension" turns off at 50 with a note saying why), so it never sends
  what the server would cut; the server cuts what a tab of the release before
  sends, and keeps only the fields it knows (*API Endpoints*,
  `/healthcheck-template/save`). Every built-in model fits it whole
  (`healthCheckTemplateRules.test.ts` → *keeps every built-in model whole*).
  `isDefault` is never stored with a team's model, and is dropped when read
  (`readCustomHealthCheckTemplates`): Settings lists only the models without
  it, so a stored one hid a team's model from the only screen that edits or
  deletes it.
- **One table says the language of every built-in model**,
  `utils/healthCheckModelLanguages.js` (import-free, so the server image, which
  ships `utils/` and not `i18n/`, reads it): the Jira issue's content language
  (`utils/jiraIssueContent.js`) and the AI review's (`server/services/proposalReviews.js`)
  read it, and so does the dialog. A model the table does not know is a team's
  own, written in no particular language. The same file names the default
  model of each screen language (`defaultHealthCheckModelId`), which the
  dialog offers a team that has run no health check yet: a renamed template
  fails `__tests__/healthCheckModels.test.ts` rather than letting the dialog
  fall back, without a word, to the list's first.
- **The dialog's field** (`components/library/HealthCheckModelSelect.tsx`)
  keeps its id and its label, lists the built-in models by language, the
  reader's first, the team's own last, and says under it what the chosen model
  looks at: its description and its dimensions, in the model's language, behind
  a label in the reader's. The field is described by that text.

## Icebreaker questions

- **About a hundred questions per language, in seven categories**,
  `i18n/content/icebreakerLibrary.ts`: getting to know each other, just for
  fun, team building, quick check-in, about work, remote teams, deeper
  questions. Each entry holds its category and both languages.
- **The twenty legacy questions come first, unchanged**: a question is
  re-localised by its index (`localizeIcebreaker`), and sessions stored before
  hold those texts.
- **No new question is longer than the longest legacy French one** (84
  characters): below `sm` the facilitator's field is sized by copies of every
  built-in question (*The look*, the Icebreaker), and `e2e/no-stray-scrollbars.spec.ts`
  measures the three tallest at 320px.
- **"Random" never draws the question on the screen again**, and draws from the
  category the facilitator chose beside it
  (`components/library/IcebreakerCategorySelect.tsx`). The category is the
  facilitator's own choice for their next draw, kept in the component, never in
  the session: nobody else draws. Its field shows the category chosen, so its
  name ("Question category") is read, not shown, and the row of buttons fits a
  tablet on one line; its width is its widest option's, so choosing does not
  move "Random".

## Who answers next: the name draw

The facilitator presses "Draw a name" in the Icebreaker; everybody sees who
was drawn. `components/library/SpeakerDrawPanel.tsx` holds its two parts, the
line (`SpeakerDrawStatus`) and the facilitator's buttons
(`SpeakerDrawControls`), which `components/session/IcebreakerPhase.tsx` places
apart; `utils/speakerDraw.ts` holds the rules, who can be drawn included
(`drawableIds`), and `components/Session.tsx` only wires them (the roster and
the left list it holds, and the two writes).

- **One optional session field, `speakerDraw`**: `{ currentId, drawnIds, round }`
  (`types.ts`). Absent until the first draw and on every session from before.
  It is data until read: `readSpeakerDraw` takes any value and returns a draw
  or null (ids deduplicated, the current one counted as drawn, at most 500
  kept, a round below 1 read as 1).
- **Who can be drawn** (`drawableIds`): the session's participants connected
  right now (`connectedUsers`) and not marked as having left, the facilitator
  included; someone connected whom the session does not list yet is not drawn,
  since no screen could name them.
  Nobody is drawn twice in a round; when everyone connected has had a turn, the
  next draw starts a new round, and its first name is not the one just drawn
  (unless they are alone). "Start over" names nobody and starts a new round.
- **Facilitator-only, enforced by the server**: `speakerDraw` is in
  `PROTECTED_SESSION_FIELDS` (`server/services/sessionGuard.js`), so a
  participant's write that changes it is put back (`restoreProtectedFields`).
  The facilitator's client claims it in the own-change ledger
  (`components/session/mergeRemoteSession.ts`, *Realtime*, the eighth
  instance), so a draw that loses a race is re-sent rather than healed away,
  and a state older than the one on screen never takes it back.
- **It survives a reconnection and a pod restart** because it is session
  state: written through `updateSession`, saved with the session, sent to
  every client on join.
- **A team merge carries it to its member** (*Merging teams*,
  `server/services/teamMerge.js`): the person drawn and everyone who has had a
  turn are member ids, rewritten like every other. An id that in the merged
  team is only the other team's member names nobody, as for `facilitatorId`:
  that member was never in the session. The draw is facilitation, not work:
  it is one of the merge digest's `NAVIGATION_KEYS`, with the topic in focus,
  so a name drawn in a source after the merge does not make its deletion
  report `source_changed`.
- **An anonymous retro names nobody, to the facilitator either.** The
  participants panel shows pseudonyms beside what each one has done: a name
  spoken in the room after "Participant 3" was drawn would tie the two. The
  person drawn reads "Your turn to answer!"; everyone else, "Someone has been
  drawn: their own screen tells them." The ids still travel with the session,
  as every participant's do: the anonymity is the screen's, as it is
  everywhere else in the product.
- **Said in words, announced**: the line that names who answers next is a
  `role="status"`, always rendered (so the first name is announced), whose
  content is replaced on each turn (keyed on the round, the count and the
  person, so the same name drawn again is announced again). How many are left
  is the facilitator's to know: participants read only who.
- **Where it sits.** The line that names who answers next is under the title,
  on every screen, and keeps its place before the first draw. The facilitator's
  "Draw a name" and "Start over" sit at the bottom of the card, with the switch
  to an open board: the card has room for the question beside them, which a
  panel of its own under the title did not leave on a laptop (the longest
  French question scrolled inside its field at 1024 × 768). The phase is a
  container: beside the side panel (*Session tools*: a rail, then a drawer,
  from lg) a card narrower than 42rem has 20px sides instead of 40, so each
  row of buttons stays one line in both languages and the field keeps its
  third line at 1024 × 768. With a tool's wider drawer open there, the rows
  wrap and that question scrolls in its field.
- **Nothing moves under the finger.** From `sm` up the card's height does not
  follow the draw, and the buttons are at its bottom; "Draw a name" keeps one
  label, and "Start over" keeps its place, unseen and out of reach, before the
  first draw. From the keyboard, "Start over" hands the focus to "Draw a name"
  as it hides (to the next control when nobody can be drawn), never to the page
  (*Accessibility*): only when it held the focus, since a tap in Safari focuses
  nothing. Below `sm` the card is as tall as what it holds and centred while
  there is room, so a line shorter after a draw moved it half a line: copies of
  every line the facilitator's status can say, never seen nor read, size its
  cell, as the question's copies size the field. `e2e/content-library.spec.ts`
  measures the button before and after a draw, on a computer and on a phone,
  and the longest built-in questions in the field at 1280 × 900, 1024 × 768 and
  768 × 1024.
- **No motion.** A drawn name is a change of state the words already say; a
  spinning wheel would be decoration over a control (*Motion*).

## Rolling update residual

- A pod of the previous release does not protect `speakerDraw`: during the
  rollout, a participant's write that pod serves can change who was drawn.
  It ends with the last old pod.
- A client of the previous release ignores `speakerDraw` and keeps it in its
  writes (it changes a copy of the session it holds), so it is never dropped;
  it shows no draw and claims nothing.
- A client of the previous release lists neither the new templates, nor the
  new models, nor the categories; a session started from a new template or
  model works there (its columns and dimensions are copied into the session),
  and a new icebreaker question shows as text typed by the facilitator (it is
  not re-localised when the template language changes, and is not marked with
  `lang`).
- A team merge served by a pod of the previous release carries `speakerDraw`
  with the source's ids (in the merged retro the draw can name nobody, or count
  someone as drawn who was not), and its digests count a draw as work. A digest
  of one release checked by a pod of the other differs for a retro that holds
  a draw: the deletion asks for a `source_changed` (or `merged_team_changed`)
  acknowledgement it would not have asked, and loses nothing. A digest an old
  pod recorded keeps asking after the rollout.
- A pod of the previous release reads a health check of a new model as it
  reads one of a team's own models: its Jira issues are written in the team's
  usual language (its latest retrospective's) and its AI review in no
  particular one, where a pod of this release uses the model's language.
- A pod of the previous release still stores a team's own model as it comes
  (extra fields, `isDefault`, text of any length) until it is replaced; this
  release reads such an entry without `isDefault` and draws it whole, and cuts
  it only when it is saved again. A Dashboard tab of the previous release has
  no limit: a new pod cuts what it sends past the limits, and refuses only
  what no release could draw (no name, no dimension, two dimensions with one
  id).

## Guarding tests

`__tests__/contentLibraryRetroTemplates.test.ts`, `__tests__/retroTemplates.test.ts`,
`__tests__/retroTemplatePicker.test.tsx`, `__tests__/healthCheckModels.test.ts`,
`__tests__/healthCheckModelSelect.test.tsx`, `__tests__/healthCheckTemplateRules.test.ts`
(a team's own model: the rule, the save route, the legacy merge and the
read), `__tests__/dashboardHealthCheckTemplateLimits.test.tsx` (the editor's
limits), `__tests__/icebreakerLibrary.test.ts`,
`__tests__/icebreakerCategorySelect.test.tsx`, `__tests__/speakerDraw.test.ts`,
`__tests__/speakerDrawPanel.test.tsx` (*starting over from the keyboard*),
`__tests__/speakerDrawSession.test.tsx` (who can be drawn, through the
retrospective screen), `__tests__/speakerDrawMerge.test.ts`,
`__tests__/teamMerge.test.ts` (the draw's ids follow their member, and a draw is
not work),
`__tests__/sessionGuardRestore.test.ts` (*protects who was drawn to answer the
icebreaker*), `__tests__/i18nSession.test.tsx` (Random in the template
language, never the question on the screen), and `e2e/content-library.spec.ts`,
which checks "Start over" from the keyboard and audits four states at zero
(`library-new-retro-search`, `library-icebreaker-draw`,
`library-icebreaker-draw-participant`, `library-new-healthcheck`).
