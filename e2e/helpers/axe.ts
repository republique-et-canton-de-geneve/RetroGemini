import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';

/**
 * The axe-core audit every e2e spec runs a screen through (audit H42), and the
 * per-screen cap it asserts. Shared since the Jira release: the screens that
 * feature added are reached only by `e2e/jira.spec.ts`, which needs a Jira and
 * a second browser, so they are audited there rather than in
 * `accessibility-audit.spec.ts` — and one cap per screen, kept here, is what
 * stops either spec from quietly measuring against a different rule.
 *
 * Distinct serious/critical WCAG **rules** broken per screen. Measured
 * 2026-08-24 at 1-2 per screen; **remediated to zero on 2026-08-25**. Node
 * counts are printed and attached on every run, but they are not what the gate
 * asserts — see why below.
 *
 * What the two defects were, kept because the shape of the fix is the reusable
 * part:
 *  - `color-contrast` (serious) on every screen — the muted `text-slate-400`
 *    and `text-[10px]` labels, most of them the phase-navigation bar. It was
 *    never six problems: it was four colour tokens used everywhere. The muted
 *    grey went one step darker, and `--color-retro-primary` went from indigo
 *    500 to 600 because white text on the 500 measured 4.46:1 against a 4.5:1
 *    floor — every primary button in the product failed by four hundredths.
 *    Column titles are painted in a colour the *facilitator* picks, so those
 *    could not be fixed by choosing better defaults: `readableTextColor` keeps
 *    the chosen hue and darkens it only as far as the floor requires.
 *  - `select-name` (critical) on the dashboard and in the session header — an
 *    unlabelled `<select>`, which a screen reader announces as nothing at all.
 *    Every `<select>` in the product now has a name, not only the two axe
 *    happened to walk past.
 *
 * **A zero baseline is a real gate, and that is the point of getting here.**
 * Any new serious or critical rule on these screens now fails the pull request
 * rather than being absorbed by an allowance. Do not raise a number to make a
 * change pass — that is the one move both ratchets exist to prevent. A screen
 * joins the audit at zero: the Jira screens did.
 *
 * **Rules and not nodes, and the reason is worth keeping.** Node counts were
 * measured first, because they react when a new offending element joins a rule
 * that is already broken, which is how most regressions would arrive here. They
 * had to be abandoned: the login screen lists every team on the server, so its
 * count grew from 2 to 3 between two runs of this very spec — the metric was
 * measuring how much data the environment happened to hold, and a gate that
 * fails on that gets disabled within a week. A rule count is stable against data
 * volume. The cost is real and should be stated rather than discovered later: a
 * new element breaking an *already-broken* rule on the same screen will not trip
 * this. The printed node counts are the compensating signal — read them in the
 * run output when reviewing a change to shared UI.
 *
 * Impact is axe's own severity. Minor and moderate findings are counted and
 * attached but not capped: capping four severities at once turns one fix into
 * four failing assertions and teaches people to raise numbers rather than lower
 * them.
 */
export const BASELINE: Record<string, number> = {
  // e2e/accessibility-audit.spec.ts
  login: 0,
  // e2e/login-team-picker.spec.ts: the team list as tiles, in French (45.3).
  // The audit above walks whatever list the server holds, which may be short.
  'login-team-grid': 0,
  'create-team': 0,
  dashboard: 0,
  'retro-icebreaker': 0,
  'retro-open-actions': 0,
  'retro-brainstorm': 0,
  'retro-group': 0,
  'retro-close': 0,
  'healthcheck-survey': 0,
  'healthcheck-close': 0,
  // e2e/retro-open-board.spec.ts: the open board (42.0), with cards, a vote and
  // a second person connected. Joined at zero.
  'retro-open-board': 0,
  // Its settings dialog (42.1), scoped: the dialog over the board.
  'retro-open-board-settings': 0,
  // e2e/jira.spec.ts
  'jira-console-card': 0,
  'jira-settings-card': 0,
  'jira-review-step': 0,
  'jira-batch-dialog': 0,
  'jira-dashboard-actions': 0,
  // One parent issue per session (41.0): the card with both type lists, and
  // the dialog with its parent field and its parent issues.
  'jira-settings-card-session-parent': 0,
  'jira-batch-dialog-session-parent': 0,
  // The team's board and its members' Jira users (50.0): the card with a
  // Scrum board read and a member's Jira user found, and the dialog with the
  // board's line and each issue's assignee. Joined at zero.
  'jira-settings-card-board-users': 0,
  'jira-batch-dialog-board': 0,
  // 51.0 (*Assignees*): the dialog the one click opens for an issue Jira
  // cannot assign to its action's assignee, the count tied to Create.
  'jira-batch-dialog-assignees': 0,
  // 54.0: the Close step's dark ROTI card, scoped, with a follow-up action
  // accepted there and its own "Create in Jira".
  'jira-roti-follow-up': 0,
  // e2e/admin-team-restore.spec.ts
  'admin-backup-import-card': 0,
  'admin-team-restore-dialog': 0,
  // e2e/accessibility-audit.spec.ts, with a second participant (2026-10-22):
  // one member per participant colour, the invite-link member picker, the
  // participant's own Group screen, and a participant marked as departed.
  'dashboard-members': 0,
  'join-member-picker': 0,
  'retro-group-participant': 0,
  'retro-group-participant-left': 0,
  // 43.0, with the second participant: the Brainstorm phase while they write a card
  // (whole screen), and the Vote phase's participants panel, scoped.
  'retro-brainstorm-typing': 0,
  'retro-vote-participants': 0,
  // The "Start New Retrospective" dialog (docs/agents/content-library.md), each
  // scoped: as it opens, the first quick format chosen, and with the custom
  // template's editor open under its card. Its formats are radio cards, and
  // Create is described by the line that names the format chosen. Joined at zero.
  'dashboard-new-retro': 0,
  'dashboard-new-retro-custom': 0,
  // e2e/admin-console-accessibility.spec.ts: the console, whole page, per tab.
  'admin-console-teams': 0,
  'admin-console-team-edit': 0,
  'admin-console-settings-open': 0,
  'admin-console-restore-confirm': 0,
  // The AI card with a key saved, scoped: the address moved to another server
  // (the warning, Save's refusal), the key to be removed, both fields refused.
  'admin-console-ai-key-moved': 0,
  'admin-console-ai-key-remove': 0,
  'admin-console-ai-field-errors': 0,
  'admin-console-feedbacks': 0,
  'admin-console-comment-dialog': 0,
  'admin-console-live': 0,
  'admin-console-logs': 0,
  'admin-console-backups': 0,
  // The console's info message and notification cards when their stored
  // values could not be read (whole page), and its five confirmations, each
  // scoped: changing the Jira address, deleting a feedback, clearing the logs,
  // restoring and deleting a stored backup (they were the browser's confirm()).
  'admin-console-settings-read-failed': 0,
  'admin-console-jira-address-confirm': 0,
  'admin-console-feedback-delete-confirm': 0,
  'admin-console-clear-logs-confirm': 0,
  'admin-console-backup-restore-confirm': 0,
  'admin-console-backup-delete-confirm': 0,
  // e2e/admin-team-merge.spec.ts: the merge and delete dialogs, scoped.
  'admin-team-merge-dialog': 0,
  'admin-team-delete-dialog': 0,
  // e2e/avatars.spec.ts: the avatar picker over a session, scoped (45.0).
  'avatar-picker': 0,
  // The one-time avatar hint under the header, scoped: a guest's in a
  // retrospective (a French phone) and the facilitator's on the dashboard.
  'avatar-hint': 0,
  'avatar-hint-dashboard': 0,
  // e2e-prod/sso.spec.ts: the login screen with single sign-on on (47.0), the
  // whole page, signed out (the way in) and signed in (who, and a linked team);
  // a linked team starred in the team list, and the screen an automatic
  // sign-in cancelled at the provider comes back to (51.0).
  'sso-login-signed-out': 0,
  'sso-login-signed-in': 0,
  'sso-login-linked-favorite': 0,
  'sso-auto-login-cancelled': 0,
  // 51.0: the invitation dialog with the company directory (docs/agents/directory.md).
  'invite-directory': 0,
  // e2e/action-check.spec.ts: a participant's Discuss screen with the AI check
  // of an action (49.0), its reason open and the author's rewordings open.
  'discuss-action-check': 0,
  // e2e/session-facilitator.spec.ts (51.0): a participant's retrospective
  // while they facilitate it, whole (the band under the header), and the
  // dialog they hand it over with, scoped.
  'retro-facilitated-by-participant': 0,
  'session-facilitator-dialog': 0,
  // e2e/kudos-polls.spec.ts (56.0): a column's field with the answers a poll
  // can offer open under it, a poll chosen, the kudos' kinds and people open,
  // kudos chosen; then a card that gives kudos. Each scoped, joined at zero.
  'retro-composer-poll': 0,
  'retro-composer-poll-chosen': 0,
  'retro-composer-kudos': 0,
  'retro-composer-kudos-chosen': 0,
  'retro-card-kudos': 0,
  // e2e/retro-card-editor.spec.ts (54.0): a Brainstorm card open for editing,
  // scoped, its field as tall as its text.
  'retro-card-editor': 0,
  // e2e/export-share.spec.ts: "Share the results" on a retrospective's Review
  // step (light) and Close step (dark, with the e-mail), the e-mail dialog and
  // the dashboard's "Download or share" dialog, each scoped. Joined at zero.
  'export-panel-review': 0,
  'export-panel-close': 0,
  'export-email-dialog': 0,
  'export-dashboard-dialog': 0,
  // e2e/content-library.spec.ts (docs/agents/content-library.md): the "Start
  // New Retrospective" dialog with a search typed, scoped; the facilitator's
  // and a participant's Icebreaker with a name drawn, whole; and the "Start
  // Health Check" dialog describing a built-in model, scoped. Joined at zero.
  'library-new-retro-search': 0,
  'library-icebreaker-draw': 0,
  'library-icebreaker-draw-participant': 0,
  'library-new-healthcheck': 0,
  // e2e/insights.spec.ts: the dashboard's Insights tab, whole page, for a team
  // with no session yet and for one with a history, every chart's table open.
  // Joined at zero.
  'dashboard-insights-empty': 0,
  'dashboard-insights': 0,
  // e2e/agreements.spec.ts: the Dashboard's team agreements, whole, in force
  // and archived; the dialog that deletes one; the session's team agreements
  // in the side panel's drawer as a participant (a proposal with its straw
  // vote; audited in the tools dialog as `session-agreements-dialog` until
  // 2026-12-21) and as its facilitator (an accepted and a
  // rejected proposal); and the Open Actions step's reminder of the
  // agreements, each scoped.
  'dashboard-agreements': 0,
  'agreements-delete-dialog': 0,
  'session-agreements-participant': 0,
  'session-agreements-facilitator': 0,
  'retro-open-actions-agreements': 0,
  // The session-hardening lane, each joined at zero: a retrospective's Discuss
  // proposal with its "who voted" list open from the keyboard, scoped
  // (e2e/retro-full-flow.spec.ts); the health check facilitator's Discuss
  // dimensions, one open, scoped to their list (e2e/healthcheck-full-flow.spec.ts);
  // and a card's comments in an anonymous retrospective, scoped
  // (e2e/avatars.spec.ts).
  'retro-discuss-voter-list': 0,
  'healthcheck-discuss-facilitator': 0,
  'retro-comments-anonymous': 0,
  // e2e/board-options.spec.ts (docs/agents/session-shared.md, *Vote options*
  // and *What gets discussed*): a participant's Vote bar while "Must cast all
  // votes" holds "I'm Finished" back, with a search of the cards typed, scoped;
  // the facilitator's dialog that resets everyone's votes, scoped; and a
  // participant's Discuss step with topics set aside and a search of the
  // topics typed, whole. Joined at zero.
  'retro-vote-must-cast-all': 0,
  'retro-vote-reset-dialog': 0,
  'retro-discuss-set-aside': 0,
  // e2e/mood.spec.ts (docs/agents/mood.md): the Welcome step's opening
  // question. The facilitator's step asking a question other than the sprint
  // one, whole, with its "Change question" link; the dialog that changes it,
  // scoped, warning that one person has answered; and a participant's
  // revealed results on a French phone, whole. Joined at zero.
  'mood-welcome-question': 0,
  'mood-question-dialog': 0,
  'mood-results-participant': 0,
  // e2e/kudos-polls.spec.ts: the session tools' polls and kudos
  // (docs/agents/session-tools.md), each scoped: the form that asks a poll,
  // with a preset and with options of one's own; an open poll with its
  // results hidden, then shown; the dialog that deletes one; the kudos
  // with a kudos given; the kudos turned off, as a participant reads them; and
  // the Dashboard's Members tab with the kudos a member received, whole.
  // Joined at zero. Since 2026-12-21 each tool is audited in the side
  // panel's drawer, where it opens from lg.
  'session-polls-form': 0,
  'session-polls-custom-form': 0,
  'session-polls-open': 0,
  'session-polls-results': 0,
  'session-polls-delete-dialog': 0,
  'session-kudos': 0,
  'session-kudos-off': 0,
  'dashboard-members-kudos': 0,
  // 2026-12-21 (docs/agents/session-tools.md), each scoped and joined at zero: the
  // facilitator's rail with a tool's news on its button, a badge and words
  // (e2e/kudos-polls.spec.ts); the participant's side panel on the Group
  // screen with each tool in its drawer, and a card's tools dialog opened
  // from a card whose author may receive kudos (e2e/accessibility-audit.spec.ts).
  'session-rail-news': 0,
  'retro-side-panel-agreements': 0,
  'retro-side-panel-polls': 0,
  'retro-side-panel-kudos': 0,
  'retro-card-tools': 0,
  // A poll asked from a card, drawn and answered on it (e2e/kudos-polls.spec.ts):
  // a participant's card in Group, its results shown, scoped. Joined at zero.
  'retro-card-poll': 0,
};

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

interface AuditOptions {
  /**
   * Audit only this part of the page. For a card added to a screen the audit
   * has never walked (the Dashboard's Settings tab), or a card or dialog in a
   * state the whole-screen audit never reaches (the console's Jira card with
   * Jira on, a dialog opened over real data): the cap then measures that part,
   * and a finding elsewhere on that screen is neither blamed on it nor allowed
   * to hide behind it. A screen that *is* audited whole stays whole — scoping
   * it would drop what it already gates.
   */
  scope?: Locator;
}

const SCOPE_ATTRIBUTE = 'data-axe-scope';

interface ContrastPair {
  fg: string;
  bg: string;
  ratio: number;
  nodes: number;
  firstTarget: string | undefined;
}

/** `{ fgColor, bgColor, contrastRatio }`, as axe's color-contrast check reports a node. */
const contrastData = (data: unknown): { fg: string; bg: string; ratio: number } | null => {
  if (!data || typeof data !== 'object') return null;
  const { fgColor, bgColor, contrastRatio } = data as Record<string, unknown>;
  if (typeof fgColor !== 'string' || typeof bgColor !== 'string' || typeof contrastRatio !== 'number') return null;
  return { fg: fgColor, bg: bgColor, ratio: contrastRatio };
};

/**
 * The distinct colour pairs behind a color-contrast violation, from axe's own
 * node data. Reporting only: a contrast fix is directional (AGENTS.md), and the
 * pair — which text, on which surface — is what tells a reviewer whether a
 * darker token is right here, rather than a node count or a first selector.
 */
const contrastPairs = (nodes: Array<{ any: Array<{ id: string; data: unknown }>; target: unknown }>): ContrastPair[] => {
  const pairs = new Map<string, ContrastPair>();
  for (const node of nodes) {
    const pair = contrastData(node.any.find((check) => check.id === 'color-contrast')?.data);
    if (!pair) continue;
    const key = `${pair.fg} on ${pair.bg}`;
    const existing = pairs.get(key);
    if (existing) existing.nodes += 1;
    else pairs.set(key, { ...pair, nodes: 1, firstTarget: Array.isArray(node.target) ? node.target.join(' ') : undefined });
  }
  return [...pairs.values()].sort((a, b) => b.nodes - a.nodes);
};

/** Long enough for every entrance of the look (the longest is under 2 s), short enough to fail a stuck one. */
const ANIMATION_SETTLE_TIMEOUT_MS = 5_000;

/**
 * Waits until every finite animation of the page has ended. axe measures text
 * under CSS opacity at its blended colour, so a fade or an entrance caught
 * half-way reads as a `color-contrast` finding on a screen capped at zero.
 * Animations that repeat for ever (the typing dots) never end and are not
 * waited for; a finite one still running after the bound fails the audit with
 * its name and target, rather than letting the run hang or measure it mid-way.
 */
export const waitForFiniteAnimations = async (
  page: Page,
  { timeoutMs = ANIMATION_SETTLE_TIMEOUT_MS }: { timeoutMs?: number } = {},
) => {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const running = await page.evaluate(() =>
      document.getAnimations()
        .filter((animation) => {
          const { endTime } = animation.effect?.getComputedTiming() ?? {};
          return animation.playState === 'running'
            && typeof endTime === 'number' && Number.isFinite(endTime);
        })
        .map((animation) => {
          const name = (animation as CSSAnimation).animationName
            || (animation as CSSTransition).transitionProperty
            || animation.id || 'animation';
          const target = (animation.effect as KeyframeEffect | null)?.target;
          const where = target
            ? `${target.tagName.toLowerCase()}${target.id ? `#${target.id}` : ''}`
            : 'no target';
          return `${name} on ${where}`;
        }));
    if (running.length === 0) return;
    if (Date.now() >= deadline) {
      throw new Error(
        `axe audit: ${running.length} animation(s) still running after ${timeoutMs} ms: ${running.join(', ')}. `
          + 'An audit would measure them half-way.',
      );
    }
    await page.waitForTimeout(50);
  }
};

export const audit = async (page: Page, testInfo: TestInfo, screen: string, { scope }: AuditOptions = {}) => {
  // A screen with no cap would be compared with `undefined` and fail with a
  // message that names nothing useful: say what is missing instead.
  if (!Object.prototype.hasOwnProperty.call(BASELINE, screen)) {
    throw new Error(`axe audit: "${screen}" has no entry in BASELINE (e2e/helpers/axe.ts); add it at 0.`);
  }

  await waitForFiniteAnimations(page);

  const builder = new AxeBuilder({ page }).withTags(WCAG_TAGS);
  if (scope) {
    // axe takes CSS selectors, not Playwright locators: mark the element for
    // the run, and take the mark off afterwards.
    await scope.evaluate((element, [name, value]) => element.setAttribute(name, value), [SCOPE_ATTRIBUTE, screen] as const);
    builder.include(`[${SCOPE_ATTRIBUTE}="${screen}"]`);
  }
  const results = await builder.analyze().finally(async () => {
    if (scope) await scope.evaluate((element, name) => element.removeAttribute(name), SCOPE_ATTRIBUTE).catch(() => undefined);
  });

  const bySeverity = (impact: string) =>
    results.violations.filter((violation) => violation.impact === impact);

  const summary = {
    screen,
    scoped: !!scope,
    critical: bySeverity('critical').length,
    serious: bySeverity('serious').length,
    moderate: bySeverity('moderate').length,
    minor: bySeverity('minor').length,
    violations: results.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      nodes: violation.nodes.length,
      firstTarget: violation.nodes[0]?.target?.join(' '),
      ...(violation.id === 'color-contrast' ? { pairs: contrastPairs(violation.nodes) } : {}),
    })),
  };

  // Attached rather than only asserted: the *report* is the deliverable a
  // commission asks for, and a passing assertion carries no evidence.
  await testInfo.attach(`axe-${screen}.json`, {
    body: JSON.stringify(summary, null, 2),
    contentType: 'application/json',
  });
  console.info(
    `[axe] ${screen}: ${summary.critical} critical, ${summary.serious} serious, `
      + `${summary.moderate} moderate, ${summary.minor} minor`,
  );
  for (const violation of summary.violations) {
    console.info(`[axe]   ${screen} · ${violation.impact} · ${violation.id} · ${violation.nodes} node(s) · ${violation.firstTarget}`);
    for (const pair of violation.pairs ?? []) {
      console.info(`[axe]   ${screen} · color-contrast · ${pair.fg} on ${pair.bg} (${pair.ratio.toFixed(2)}:1) × ${pair.nodes} · ${pair.firstTarget}`);
    }
  }

  const blockingViolations = results.violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious',
  );
  const blockingNodes = blockingViolations.reduce((total, v) => total + v.nodes.length, 0);

  // `soft`, so one screen over budget does not abort the walk: the value of an
  // audit is the *complete* baseline, and a hard assertion on screen one would
  // leave the others unmeasured — which is how a measurement quietly becomes a
  // spot check.
  expect.soft(
    blockingViolations.length,
    `${screen}: ${blockingViolations.length} serious/critical WCAG rules broken `
      + `(baseline ${BASELINE[screen]}, ${blockingNodes} offending nodes). `
      + `Rules: ${blockingViolations.map((v) => `${v.id}×${v.nodes.length}`).join(', ') || 'none'}. `
      + 'If this dropped, lower the baseline in the same change — the number may only go down.',
  ).toBeLessThanOrEqual(BASELINE[screen]);

  return summary;
};
