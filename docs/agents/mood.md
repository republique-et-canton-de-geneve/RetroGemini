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
| `utils/moodQuestions.js` | The question ids, the default (`sprint`), and the one reader for the screens, Insights and the export: `moodQuestionOf`, `moodAnswersOf`, `writeMoodAnswer`, `writeMoodQuestion`, `moodQuestionNameKey`. Plain JavaScript with JSDoc types, so the server's summary imports it as the screens do |
| `components/session/mood/moodCatalog.ts` | For each question: its name, title, wording, the participants panel's footer, and its five answers worst to best (an emoji and its words), as message keys |
| `components/session/mood/MoodChoices.tsx` | The five answers, a group named by the question's wording |
| `components/session/mood/MoodResults.tsx` | The revealed results, one row per answer |
| `components/session/mood/MoodQuestionDialog.tsx` | The dialog that changes the question |
| `components/session/mood/moodLedger.ts` | The `moodAnswers` slice of the own-change ledger (*Realtime*) |
| `components/session/WelcomePhase.tsx` | The step |
| `components/dashboard/NewRetroMoodQuestionField.tsx`, `newRetroMoodQuestion.ts` | The creation dialog's "Opening question" field and its default |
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
- **One reader.** `moodAnswersOf(session, question)` is how every place reads
  the answers: the step, the header's count, the participants panel, Insights
  and the export. Only a valid score (1 to 5) for the question in force is
  counted. As before, the answers of people marked as gone are left out.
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
  - The default is the question of the team's latest guided retrospective,
    so a series carries on in Insights. A team with no guided retrospective
    starts with the sprint question.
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
- **The AI summary and the release analysis read `happiness` only**
  (`server/services/aiService.js`, fed by `ReviewPhase.tsx`, `Session.tsx`
  and `ReleaseAnalysisModal.tsx`). A retrospective that asks another question
  gives them no opening mood, or only the sprint answers given before the
  facilitator changed the question.
- **The README's screenshot** of the Welcome phase (`retro-welcome-demo.webp`)
  predates the labelled answers.

## Guarding tests

- `__tests__/moodQuestions.test.ts`: what is stored and read, the sprint
  question on `happiness`, invalid values ignored.
- `__tests__/welcomeMood.test.tsx`:
  - the step: answers named in words, the question changed with its warning
    and nothing reset, the link gone after the reveal;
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
  the creation dialog, its default, and what `createSession` stores.
- `__tests__/insightsMood.test.tsx`: a chart per question, the sprint series
  unchanged.
- `__tests__/moodSummary.test.ts`, `__tests__/sessionSummaryLabels.test.ts`:
  the question's name and average in the export, and the two copies of the
  names.
- `__tests__/teamMerge.test.ts`: `moodAnswers` follows the member.
- `e2e/mood.spec.ts`: two browsers, a French phone at 320px.
  - The flow: the question chosen at creation, answered from the keyboard,
    changed in the step with its warning, then revealed.
  - Three states audited at zero: `mood-welcome-question`,
    `mood-question-dialog`, `mood-results-participant`.
  - The answers and the results measured against the screen's edges.
