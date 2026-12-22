#!/usr/bin/env node
/**
 * Decision D6 — a two-way lint ratchet.
 *
 * `eslint . --max-warnings 110` only ever caught the count going *up*. The cap
 * sat exactly on the current count, so there was no headroom for a new warning
 * (correct) and no signal at all when work removed one: the budget silently
 * gained a free slot, and the next warning to appear took it unnoticed. A budget
 * that only ratchets in the direction of decay is not a ratchet.
 *
 * ESLint runs **once** here — a second pass costs ~20 s, which is why this is a
 * wrapper around one run rather than an extra CI step. The rule itself lives in
 * `lintBudget.mjs` so it can be tested without paying for a lint run.
 */
import { ESLint } from 'eslint';
import { evaluateLintBudget } from './lintBudget.mjs';

/**
 * The number of warnings this repository currently tolerates. Lower it whenever
 * the count drops — never raise it without saying why in the pull request.
 *
 * Current composition (2026-12-20): **67 pre-existing** — 11 no-explicit-any,
 * 10 no-unused-vars, 14 no-non-null-assertion, 14 react-hooks/exhaustive-deps,
 * 14 no-console, 3 no-alert, 1 unattributed — plus **11 accessibility**
 * findings surfaced by `eslint-plugin-jsx-a11y` (audit H42): 5
 * click-events-have-key-events, 5 no-static-element-interactions, 1
 * media-has-caption.
 *
 * Lot L23 took 46 out of this budget, and the two halves left different
 * things behind. The 29 label-has-associated-control findings were **fixed**:
 * every label now names its control, guarded at runtime by
 * `__tests__/formLabelAssociation.test.tsx`. The 17 no-autofocus findings were
 * **judged and kept**, each with an `eslint-disable-next-line` carrying its
 * reason and backed by `__tests__/autofocusJustification.test.tsx`. That
 * distinction is the point of the disables: a warning nobody intends to act on
 * is not a measurement of debt, it is noise that hides the next real finding,
 * and the ratchet only means something while every number in it is still live.
 *
 * The a11y half is a *baseline being measured*, not debt being accepted: the
 * ratchet is what turns it into a number that can only go down, and the
 * remediation plan lives in HARDENING_STATUS.md H42. Raising the budget was the
 * price of measuring at all — a plugin added at `error` would have failed the
 * build on the day it landed and been switched off by the end of the week.
 */
// 133 -> 117: translating the super-admin console replaced its sixteen
// `catch (err: any)` with `catch (err)` read through `noticeFromError`.
// 117 -> 113: the feedback image thumbnails (super-admin console and team
// board) were `<img onClick>`, two jsx-a11y findings each; they are buttons of
// the shared ImageGallery now, which opens them in a dialog.
// 113 -> 106: the session timer became one component shared by both session
// types. Its time is a button rather than a clickable `<div>` (two jsx-a11y
// findings each for the face and the editor wrapper), and the countdown left
// Session.tsx with its `any`, its `console.log` and its stale-closure effect.
// 106 -> 104: the email-address fix moved the Dashboard's recovery field into
// its own component, dropping the dead `updatedTeam` it computed on every
// keystroke, and the forgot-password handler's `catch (err: any)` became
// `catch (err: unknown)`.
// 104 -> 101: the feedback form says on screen why an image or a submission
// did not go through, instead of three `alert()` calls.
// 101 -> 100: the Review step's `currentUser` prop, unused until then, names
// the reader of the Jira discovery note and who requested each issue.
// 100 -> 99: the backups table's download, reworked so its blob URL is revoked
// after the download starts, dropped the `catch (err)` it never read.
// 99 -> 98: the feedback board's `feedbacks` prop, renamed `localFeedbacks`
// and never read, left with `teamFeedbacks` from the team answers.
// 98 -> 95: App renders its main shell only for a team screen it can show, so
// the three `currentUser!` handed to the Dashboard and both sessions are
// narrowed instead of asserted.
// 95 -> 94: the health check's end-to-end flow read the header's name block
// into a `facilitatorName` it never used; the line went with the header's
// restyle.
// 94 -> 92: the login screen's favourite star was a `span role="switch"`
// inside the team's button, which no Tab reached (click-events-have-key-events
// and interactive-supports-focus); it is a button of its own beside it.
// 92 -> 88: the participants count in both session headers was a clickable
// `<div>` (click-events-have-key-events and no-static-element-interactions
// each); it is a status now, and the panel's rail opens the panel.
// 88 -> 82: the six unused declarations CodeQL reported, two imports (the
// Dashboard's TeamFeedbackType, the feedback board's FeedbackComment) and
// four score helpers nothing called (the Dashboard's getScoreColor and
// getScoreTextColor, the health check's getScoreColor and hasCompletedSurvey).
// 82 -> 78: the console's four `confirm()` calls (clearing the logs, restoring
// and deleting a stored backup, deleting a feedback) are dialogs of the page
// (components/admin/ConsoleConfirmation.tsx); the Jira card's fifth, judged and
// kept with a disable, went with them, and so did its disable.
// 78 -> 72: the Discuss headers of both session types and a proposal's words
// were clickable `<div>`s and `<span>`s (click-events-have-key-events and
// no-static-element-interactions each); they are buttons now
// (components/session/DiscussFocusButton.tsx, ProposalActionRow.tsx).
// 72 -> 70: a column's add field is a component of its own
// (components/session/composer/CardComposer.tsx), and its two non-null
// assertions left Session.tsx with it.
const BUDGET = 70;

const eslint = new ESLint();
const results = await eslint.lintFiles(['.']);

const formatter = await eslint.loadFormatter('stylish');
const output = await formatter.format(results);
if (output.trim()) {
  console.log(output);
}

const { ok, message } = evaluateLintBudget({
  errors: results.reduce((total, result) => total + result.errorCount, 0),
  warnings: results.reduce((total, result) => total + result.warningCount, 0),
  budget: BUDGET,
});

if (!ok) {
  console.error(`\n${message}`);
  process.exit(1);
}

console.log(message);
