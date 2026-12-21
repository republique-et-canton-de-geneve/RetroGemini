# The opening question: the Welcome step's mood check

> Part of the agent guide, moved out of `AGENTS.md` so that it is read when its area is touched, not loaded into every session. A section named in italics elsewhere (*Avatars*, *The look*, *Jira*…) is a file of this folder: the index in `AGENTS.md` says which.

A retrospective's Welcome step asks one five-point check-in question. The
facilitator chooses it from six:
- the sprint question, "Happiness check", which every retrospective asked before;
- energy;
- psychological safety;
- team collaboration;
- workload;
- confidence.

The wording is ours. The facilitator chooses the question in the "Start New
Retrospective" dialog, and can change it in the Welcome step until the
results are revealed. It adds **no step**: the owner asked on 2026-12-20 for
a richer opening mood and icebreaker, not a new phase. A health check has no
Welcome step, so this file does not apply to health checks.

## Files

| File | What it holds |
|---|---|
| `utils/moodQuestions.js` | The question ids, the default (`sprint`), and the one reader for the screens, Insights, the export and the AI requests: `moodQuestionOf`, `moodAnswersOf`, `writeMoodAnswer`, `writeMoodQuestion`, `moodQuestionNameKey`, `moodForAi`, `readMoodCheck`. Plain JavaScript with JSDoc types, so the server's summary and `aiService.js` import it as the screens do |
| `components/session/mood/moodCatalog.ts` | For each question: its name, title, wording, the participants panel's footer, and its five answers worst to best (an emoji and its words), as message keys |
| `components/session/mood/MoodChoices.tsx` | The five answers, a group named by the question's wording |
| `components/session/mood/MoodResults.tsx` | The revealed results, one row per answer |
| `components/session/mood/MoodQuestionDialog.tsx` | The dialog that changes the question |
| `components/session/mood/moodLedger.ts` | The `moodAnswers` slice of the own-change ledger (*Realtime*) |
| `components/session/WelcomePhase.tsx` | The step |
| `components/dashboard/NewRetroMoodQuestionField.tsx` | The creation dialog's "Opening question" field |
| `i18n/locales/{en,fr}/mood.ts` | The `mood.` namespace |

## Decisions

- **What is stored.** Two new fields, both optional, and no field repurposed:
  - `settings.moodQuestion`, the question in force. An absent field means the
    sprint question, and choosing the sprint question deletes it. It is
    facilitator-only (`PROTECTED_SETTINGS_FIELDS`, `sessionGuard.js`), and
    claimed like the other settings (`CLAIMED_SETTINGS`, *Realtime*).
  - `moodAnswers[userId][questionId]`, a score from 1 to 5, for each question
    other than the sprint one.

  The sprint question still writes `happiness[userId]`, exactly as before.
  `revealHappiness` keeps its meaning, "the opening question's results are
  shown", for every question.
- **Changing the question.** Only the facilitator can change it, only before
  the reveal, and only through a dialog.
  - Once someone has answered, the dialog says how many have answered the
    question in force.
  - A change resets nothing. An answer stays with its question and counts
    again if the facilitator goes back to that question. Everyone answers the
    new one. Choosing the question already in force writes nothing.
  - Once the results are revealed the link is gone, because what is shown is
    the result of one question.
  - The dialog goes too when the right goes while it is open: the results
    revealed from the facilitator's other screen, or the role handed on. It
    does not come back by itself should the right return (as
    `SessionFacilitation.tsx` does), and writes nothing. Its link went with
    it, so the focus lands on the step's heading (`tabIndex={-1}`), not on the
    page's body. The write itself checks the reveal again on the session it is
    built on, so results revealed meanwhile keep their question.
- **One reader.** `moodAnswersOf(session, question)` is how every place reads
  the answers: the step, the header's count, the participants panel, Insights,
  the export and the AI requests. Only a valid score (1 to 5) for the question
  in force is counted. As before, the screens, Insights and the export leave
  out the answers of people marked as gone, and the AI requests send them.
- **Every answer is named in words**, on its tile and in its accessible name
  ("Exhausted, 1 of 5"; in French "À plat, 1 sur 5"). The words come first, so
  the name starts with what is seen (WCAG 2.5.3), and the emoji is hidden. The
  chosen answer is announced with `aria-pressed`. The question's wording names
  the group and is a polite live region, so a participant hears the new
  question when the facilitator changes it.
- **The question is chrome, not content.** It is stored as an id, so each
  person reads it in their own language, like the step's heading always was
  (*Languages*, `i18n.md`). Nothing is written into the session as text.
- **The layout.**
  - On a phone, the answers are a list, one per line. From `sm` up, they are a
    row of tiles. `text-6xl` stays on each button, because the e2e flow finds
    the answers by that class.
  - The results are one row per answer at every width: the emoji, the words
    and the count on one line, with a bar under them. The bar shows that
    answer's share of the answers given, on a track as wide as the card.
  - Columns no longer work: with words under five columns, each answer had a
    fifth of a phone (28px at 320px).
- **The header says "voted"** under the Welcome count, as it does on Close. It
  used to say "finished".
- **At creation.** The dialog's settings panel has a fourth row, "Opening
  question".
  - The row shows only for a guided retrospective. An open board has no
    Welcome step.
  - The dialog opens on the sprint question every time, the default the
    owner's brief names. A question chosen once for one retrospective is not
    carried into the next, so the "Happiness check per retrospective" series
    in Insights does not stop because someone left another question in place.
    The review of the lane (2026-12-21) reversed a first version that started
    on the latest guided retrospective's question.
  - The option is sent only for a question other than the sprint one, so a
    retrospective that asks the sprint question stores nothing new.
- **Insights** (*Insights*). The "Happiness check per retrospective" chart
  stays the sprint question's, so its points are those of today. Each other
  question with at least one point gets its own chart, "{name} per
  retrospective", in the catalogue's order. As before, a retrospective counts
  once its results are revealed or it is finished.
- **The export** (*Export and share*).
  - The summary's `mood` keeps its `{ average, votes }` shape.
  - A new `moodQuestion` field names the question.
  - The document labels the average with the question's name ("Energy level:
    3.0 / 5 (2 votes)").
  - `sessionExport.doc.mood` is gone in favour of `mood.question.sprint.name`,
    which reads "Happiness check" as before.
- **The AI summary and the release analysis** (`server/services/aiService.js`)
  get the opening check through `moodForAi`, from the three places that send
  it: the summary written as the facilitator enters Review (`Session.tsx`),
  the Review step's "Generate with AI" (`ReviewPhase.tsx`) and the release
  analysis (`ReleaseAnalysisModal.tsx`).
  - `happiness` holds the sprint question's answers only while that question
    is asked, as before. Otherwise it is empty: sprint answers left from
    before the question changed, or written by an older browser, are never
    sent as the retrospective's mood.
  - Another question's answers go in a new optional field, `moodCheck`
    (`{ question, answers }`). The server reads it with `readMoodCheck`: a
    question it knows other than the sprint one, and scores from 1 to 5. It
    names the question in English, from the export's words
    (`utils/sessionSummaryLabels.js`), as the prompt's other headings are:
    "Opening check (Workload): 2.5/5 average (2 votes, 5 = best)". The scale
    is said because "Workload: 2/5" alone does not say which end is good.
  - Every valid answer to the question asked is sent, the answers of people
    marked as gone included, as the happiness vote always was.
- **The icebreaker is unchanged.** Its "quick check-in" category (`check_in`,
  15 questions in each language, `i18n/content/icebreakerLibrary.ts`) was
  already there.
- **Merging teams.** `moodAnswers` follows the member, as `happiness` does
  (`server/services/teamMerge.js`, *Team merge*).
- **Not built:**
  - check-out questions;
  - an opening question for health checks;
  - a step of its own;
  - questions the facilitator writes. The six are translated, and a typed
    question would have no second language.

## Zero downtime

- **Old writes keep the new fields.** An older client keeps fields it does
  not know when it writes the session back, because it writes a copy of the
  object, so an old browser's write erases neither field. An older pod stores
  them as it stores any field.
- **Two slices in the own-change ledger** (*Realtime*):
  - `moodAnswer`: the viewer's whole `moodAnswers[userId]` entry, compared
    whatever the order of its keys. It is claimed at the `updateSession` choke
    point and re-applied while the claim lives, next to `happiness`.
  - `setting:moodQuestion`: one of the claimed settings, dropped when the role
    ends.
- **The AI requests' `moodCheck`** is a new optional request field. A pod of
  the previous release ignores it, and gets an empty `happiness` for a
  question other than the sprint one.

## Stated residuals

- **An older browser during a rolling update** shows the sprint question
  whatever the facilitator chose, and writes its answer to `happiness`.
  - While another question is in force, the new screens neither count nor
    show that answer, because it belongs to the sprint question. That person
    shows as not having answered until their browser loads the new release.
  - The answer is kept, and counts if the facilitator goes back to the sprint
    question.
- **An older facilitator's browser** cannot choose a question: it has no field
  and no link. It can still reveal the results and move on.
- **An older pod does not protect `settings.moodQuestion`.** During the
  rollout, a participant's crafted write could change it. The new screens'
  writes never do.
- **The AI during a rolling update.**
  - A pod of the previous release ignores `moodCheck`: a retrospective that
    asks another question gives its AI summary no opening check.
  - A facilitator's browser of the previous release still sends every sprint
    answer as `happiness`, whatever question is asked, so sprint answers
    given before the question changed can reach the AI as "Team Happiness".
  - Both end with the last old pod and the last old browser.
- **Two screens of the facilitator racing.** One reveals the results while
  the other confirms a new question within the same round trip. The second
  write was built before the reveal reached it. The server refuses it as
  stale, but the own-change ledger re-applies a claimed setting on the healed
  state (*Realtime*). The results can then end revealed on the new question,
  which the facilitator can no longer change. Closing the dialog on the
  reveal and checking the reveal in the write narrow this to that round trip.
- **The README's screenshot** of the Welcome phase (`retro-welcome-demo.webp`)
  predates the labelled answers.

## Guarding tests

- `__tests__/moodQuestions.test.ts`: what is stored and read, the sprint
  question on `happiness`, invalid values ignored.
- `__tests__/welcomeMood.test.tsx`:
  - the step: answers named in words, the question changed with its warning
    and nothing reset, the link gone after the reveal;
  - the dialog closed with nothing written when the results are revealed or
    the role goes while it is open, the focus on the heading, and a write
    built on a revealed session that keeps the question;
  - the results, and French;
  - every new text, measured.
- `__tests__/moodLedger.test.ts` and
  `__tests__/twoBrowserSessionConvergence.test.ts` (*the opening question from
  two browsers*): the ledger slices, which converge.
- `__tests__/sessionGuardRestore.test.ts`: the question put back when a
  participant writes it.
- `__tests__/moodCounts.test.tsx`: the header's and the panel's counts for
  every question.
- `__tests__/moodCreation.test.tsx`, `__tests__/moodCreateSession.test.ts`:
  the creation dialog, its default (the sprint question every time it opens),
  and what `createSession` stores.
- `__tests__/insightsMood.test.tsx`: a chart per question, the sprint series
  unchanged.
- `__tests__/moodSummary.test.ts`, `__tests__/sessionSummaryLabels.test.ts`:
  the question's name and average in the export, and the two copies of the
  names.
- `__tests__/teamMerge.test.ts`: `moodAnswers` follows the member.
- `__tests__/moodAi.test.tsx`: `moodForAi` and `readMoodCheck`, and what the
  three AI requests carry for a retrospective that asks another question.
  `__tests__/aiService.test.ts` (*names the opening question…*) and
  `__tests__/aiReleaseAnalysis.test.ts` (*labels each retrospective's opening
  check…*): the line the server writes, and the checks it does not read.
- `e2e/mood.spec.ts`: two browsers, a French phone at 320px.
  - The flow: the question chosen at creation, answered from the keyboard,
    changed in the step with its warning, then revealed.
  - Three states audited at zero: `mood-welcome-question`,
    `mood-question-dialog`, `mood-results-participant`.
  - The answers and the results measured against the screen's edges.
