import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ActionItem, JiraIssueResult, JiraLink, JiraStatus } from '../../types';
import { isJiraIssueKey, isJiraLinked, isJiraUncertain } from '../../utils/jira.js';
import { issueSource, jiraParentScope } from '../../utils/jiraIssueContent.js';
import { jiraService, JiraServiceError, type CreateIssuesOutcome } from '../../services/jiraService';
import { useTranslation } from '../../i18n/I18nContext';
import { noticeText, type Notice } from '../../i18n/notice';
import JiraLinkBadge from './JiraLinkBadge';
import JiraBatchDialog from './JiraBatchDialog';
import JiraFollowUpNotes from './JiraFollowUpNotes';
import { followUpLines } from './jiraFollowUps';
import { jiraInFlight, useJiraActionInFlight } from './jiraInFlight';
import { isJiraStatusStaleCode, isOpenForJira, jiraAvailability, type JiraActionKind } from './jiraAvailability';
import { jiraSearchUrl } from './jiraSearchUrl';
import { isNoTextRefusal, jiraMessagesOf, refusesJiraLabels } from './jiraBatchResults';
import { withLiveSession, type PreviewSession, type PreviewTeam } from './jiraIssuePreview';
import { assigneeCheckKey, assigneeScopeOf, isAssigneeProblem, rosterNamesOf } from './jiraAssignees';
import type { JiraAssigneeSeed } from './useJiraAssigneeChecks';

interface Props {
  action: ActionItem;
  status: JiraStatus | null | undefined;
  teamId: string;
  isFacilitator: boolean;
  /** The live session showing the action, so the server patches its row too (finding A-5). */
  sessionId?: string;
  /** Where the action lives; a backlog action has no session to patch. */
  kind: JiraActionKind;
  /** Who clicked, named in the issue's description. */
  requestedBy: string;
  /**
   * The team record the dialog previews from (the sub-task modes open it for
   * this one action), and where the parent issue of an action in doubt is
   * read. Passed by the screen, never read from dataService while rendering.
   */
  team: PreviewTeam;
  /** The retrospective or health check the screen shows, if any. */
  session?: PreviewSession;
  /**
   * After an answer that changed the action (created, already linked, in
   * doubt), or its session's parent issue: refresh the screen (finding A-6,
   * review F2-3).
   */
  onCreated?: (results: JiraIssueResult[]) => void;
  /** After an answer saying the status the screen holds is out of date (the token was refused…). */
  onStatusStale?: () => void;
  /**
   * What the control is drawn on: the Review step's white rows, or the dark
   * card of the Close step's ROTI follow-up (54.0). Its words, the link that
   * checks Jira and the question before "Create anyway" take that surface's
   * ink; the buttons and the key's badge carry their own fill.
   */
  surface?: JiraControlSurface;
}

export type JiraControlSurface = 'light' | 'dark';

// The inks of what has no fill of its own, measured on each surface
// (rotiFollowUpJira.test.tsx): slate-700 and indigo-700 on white, slate-200
// and indigo-300 on the Close step's slate-800.
const LOOK: Record<JiraControlSurface, { text: string; link: string; cancel: string }> = {
  light: {
    text: 'text-slate-700',
    link: 'text-indigo-700 underline hover:text-indigo-900',
    cancel: 'text-slate-600 hover:bg-slate-100'
  },
  dark: {
    text: 'text-slate-200',
    link: 'text-indigo-300 underline hover:text-white',
    cancel: 'text-slate-200 hover:bg-slate-700 hover:text-white'
  }
};

// What this control learned from its own requests, on top of what the action
// carries. `key` and `uncertain` stand in until the screen re-renders with
// the refreshed action; `message` is what the region says, kept as what to
// say (a Notice), never as a sentence.
interface Learned {
  key: string | null;
  uncertain: boolean;
  message: Notice;
  jiraMessages: string[];
  /** Said after Jira's words: where to fix what Jira refused (the target's labels). */
  hint: Notice;
  /** What followed the creation: whom it was assigned to, where it went on the board. */
  followUps: Pick<JiraIssueResult, 'assignment' | 'placement'>;
}

const NOTHING_LEARNED: Learned = { key: null, uncertain: false, message: null, jiraMessages: [], hint: null, followUps: {} };

const SKIPPED_MESSAGES: Partial<Record<JiraIssueResult['status'], Exclude<Notice, null>>> = {
  in_progress: { key: 'jira.action.inProgress' },
  closed: { key: 'jira.action.closed' },
  not_found: { key: 'jira.action.notFound' },
  // `sessionParent` mode: nothing was sent, its parent issue held it back.
  parent_uncertain: { key: 'jira.action.parentUncertain' },
  parent_in_progress: { key: 'jira.action.parentInProgress' }
};

const LINKING_STATUSES = new Set<JiraIssueResult['status']>(['created', 'already_linked', 'created_not_saved']);

// An answer after which the action the screen holds is out of date: it has an
// issue now, or may have one.
const changesAction = (outcome: CreateIssuesOutcome): boolean =>
  outcome.unknown.length > 0
  || outcome.stopped === 'outcome_unknown'
  || outcome.results.some(r => LINKING_STATUSES.has(r.status) || r.status === 'uncertain');

// Which element should hold the keyboard after a change unmounted the one
// that had it: the new link, the main button of the state, the confirmation.
type FocusTarget = 'badge' | 'primary' | 'confirm';

/**
 * One action's Jira control (finding U-3).
 *
 *  - A participant sees the action's issue, or the doubt about it, and
 *    nothing to press: facilitator-only is a rule of these screens
 *    (maintainer decision D1 leaves the routes open to any team credential).
 *  - A facilitator of a team that can create (a usable token and a target)
 *    gets "Create in Jira" on an open action without an issue, named
 *    "Create in Jira, <action>" so a list of them stays apart, the visible
 *    words first (WCAG 2.5.3).
 *  - Sending: the button stays where it is, focusable and named, with
 *    `aria-disabled` and "Creating…". Never the `disabled` attribute: a
 *    disabled button cannot hold focus, so the keyboard would land on the page
 *    in the very commit that turned it off. Clicks are ignored, and so are
 *    clicks while a batch holds the action (`jiraInFlight`).
 *  - Created: the button gives way to the link, the keyboard moves to it when
 *    it was on the button, and the status region says "<KEY> created".
 *  - Refused, or skipped by the server: the button stays, and the reason —
 *    Jira's own words for a refusal, shown as Jira wrote them ("Jira refused
 *    this issue." when it gave none), or "this action has no text" for the
 *    refusal the server makes itself (`reason: 'no_text'`) — is tied to it
 *    with `aria-describedby`.
 *  - Uncertain (the answer was lost, or the server marked the action): never
 *    created again on its own. "May already be in Jira", a search of the
 *    target to check (under the parent issue of its session, in
 *    `sessionParent` mode, when this screen knows it), and "Create anyway",
 *    which asks once more before sending `force: true`.
 *  - Project mode is one click, and the request carries the target the
 *    status shows (design F2 [R2]): a screen whose status went stale while
 *    someone saved another target creates where it said it would. The click
 *    first asks Jira whom it would assign the issue to (*Assignees*): when
 *    nobody — no account, several, or one Jira does not let be assigned
 *    issues there — it opens the batch dialog with this one action instead,
 *    which says why before anything is created, and whose Create goes on. A
 *    check that cannot answer creates as before.
 *  - In the sub-task modes "Create in Jira…" (and "Create anyway") opens the
 *    batch dialog with this one action (`aria-haspopup="dialog"`), so the
 *    parent issue can always be named, and the one created or reused is shown
 *    before anything leaves for Jira. While it is open the control holds on;
 *    when it closes after a key landed, the keyboard goes to the new link,
 *    since the button that opened it is gone.
 *  - "Not sent" because of its parent issue (in doubt, being created
 *    elsewhere, refused by Jira) is said as such, never as "may already be in
 *    Jira": the action was not sent.
 *  - The conditions that offered the button can end under it: a refusal makes
 *    the screen read the status again (the token was refused, Jira was turned
 *    off), a reconnect can read it mid-request, and the facilitator role can
 *    move to someone else. Removing the button then
 *    would drop the keyboard on the page in that commit, and the message with
 *    it. So once a request starts, the control stays — unavailable, its
 *    message still tied to it — until the keyboard leaves it, the rule
 *    JiraBatchButton follows for its dialog; the reason line takes over then.
 *
 * The status region is rendered with the control and holds every message, so
 * a screen reader hears each change; the success it announces is visually
 * hidden, since the link itself shows it. What followed a creation (whom the
 * issue was assigned to in Jira, where it went on the team's board, or why
 * not) stays visible in it, as notes beside the new link.
 */
const JiraActionControl: React.FC<Props> = ({
  action,
  status,
  teamId,
  isFacilitator,
  sessionId,
  kind,
  requestedBy,
  team,
  session,
  onCreated,
  onStatusStale,
  surface = 'light'
}) => {
  const { t, language } = useTranslation();
  const look = LOOK[surface];
  const baseId = useId();
  const regionId = `${baseId}-region`;
  const questionId = `${baseId}-question`;
  // Kept with the action it is about, so a control reused for another action
  // shows nothing of the previous one.
  const [learnedFor, setLearnedFor] = useState<{ actionId: string; learned: Learned }>({
    actionId: action.id,
    learned: NOTHING_LEARNED
  });
  const learned = learnedFor.actionId === action.id ? learnedFor.learned : NOTHING_LEARNED;
  const [announcement, setAnnouncement] = useState('');
  const [confirming, setConfirming] = useState(false);
  // Set by a request this control runs; cleared once the keyboard is
  // elsewhere. While set, the control stays even when nothing offers it now.
  const [lingering, setLingering] = useState(false);
  // The dialog of the sub-task modes, with the action and the status it was
  // opened with: a status read since may no longer offer anything, and the
  // results must stay readable until Close.
  // `seed`: the assignee check the one click already had answered, so the
  // dialog says it without asking again.
  const [dialog, setDialog] = useState<{
    force: boolean;
    action: ActionItem;
    status: JiraStatus;
    wasUncertain: boolean;
    seed: JiraAssigneeSeed | null;
  } | null>(null);
  // Where the keyboard goes when the dialog closes, asked for by an answer read
  // through it: the new link, or "Create anyway" for an action left in doubt.
  // The button that opened the dialog has given way to either, so the dialog
  // cannot hand the keyboard back to it (final review, WCAG 2.4.3).
  const focusOnClose = useRef<FocusTarget | null>(null);
  const sending = useJiraActionInFlight(action.id);

  const rootRef = useRef<HTMLDivElement>(null);
  const badgeRef = useRef<HTMLElement | null>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<FocusTarget | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // A click that focused nothing (Safari), or a keyboard that moved on while
  // the request ran: there is nothing to hold, so nothing holds the control.
  // A passive effect, so it sees where the layout effect below has just moved
  // the keyboard (the new link, "Create anyway").
  useEffect(() => {
    if (lingering && !rootRef.current?.contains(document.activeElement)) setLingering(false);
  }, [lingering]);

  // Runs after every commit: the element asked for exists once the state that
  // renders it has, and the request is dropped once served.
  useLayoutEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    const element = target === 'badge' ? badgeRef.current : target === 'confirm' ? confirmRef.current : primaryRef.current;
    if (!element) return;
    pendingFocus.current = null;
    element.focus();
  });

  const text = action.text.trim();
  const linkedKey = learned.key ?? (isJiraLinked(action) ? (action.jira as { key: string }).key : null);
  const uncertain = !linkedKey && (learned.uncertain || isJiraUncertain(action));
  const badgeLink: JiraLink | undefined = linkedKey
    ? { key: linkedKey, createdAt: '' }
    : uncertain ? { uncertainSince: '' } : undefined;
  const baseUrl = status?.baseUrl ?? null;
  const offered = isFacilitator && jiraAvailability(status).state === 'ready' && isOpenForJira(action);
  const subtaskMode = status?.target?.mode === 'parent' || status?.target?.mode === 'sessionParent';

  // The keyboard moves only when it was on this control, or nowhere (a mouse
  // click in Safari focuses nothing): someone who tabbed on while a request
  // ran keeps their place.
  const keyboardIsHere = () => {
    const active = document.activeElement;
    return !active || active === document.body || !!rootRef.current?.contains(active);
  };

  const moveFocusTo = (target: FocusTarget) => {
    if (keyboardIsHere()) pendingFocus.current = target;
  };

  const settle = (actionId: string, next: Learned, say: string, focus?: FocusTarget) => {
    if (!mounted.current) return;
    // Through the dialog the keyboard is in it: it moves on close, not now.
    if (focus) {
      if (viaDialog.current) focusOnClose.current = focus;
      else moveFocusTo(focus);
    }
    setLearnedFor({ actionId, learned: next });
    setAnnouncement(say);
    // Again, for a keyboard that this answer brings back (the new link).
    setLingering(true);
  };

  const viaDialog = useRef(false);

  const readOutcome = (actionId: string, outcome: CreateIssuesOutcome, wasUncertain: boolean) => {
    const result = outcome.results.find(r => r.actionId === actionId);
    const keep = { ...NOTHING_LEARNED, uncertain: wasUncertain };

    if (result && LINKING_STATUSES.has(result.status) && isJiraIssueKey(result.key)) {
      const key = result.key as string;
      if (result.status === 'created_not_saved') {
        // Said by the region, visibly: the next click would create it again.
        settle(actionId, { ...NOTHING_LEARNED, key, message: { key: 'jira.action.notSaved', params: { key } } }, '', 'badge');
      } else {
        const say = result.status === 'already_linked' ? t('jira.action.alreadyLinked', { key }) : t('jira.action.created', { key });
        const followUps = result.status === 'created' ? { assignment: result.assignment, placement: result.placement } : {};
        settle(actionId, { ...NOTHING_LEARNED, key, followUps }, say, 'badge');
      }
      return;
    }
    if (result?.status === 'refused') {
      // `no_text` is the server's own refusal: the action's copy on the team
      // record has no text, and nothing was sent to Jira. Any other refusal is
      // Jira's, with or without words.
      if (isNoTextRefusal(result)) {
        settle(actionId, { ...keep, message: { key: 'jira.action.noText' }, jiraMessages: [] }, '');
        return;
      }
      const jiraMessages = jiraMessagesOf(result);
      settle(actionId, {
        ...keep,
        message: { key: jiraMessages.length > 0 ? 'jira.action.refused' : 'jira.action.refusedNoMessage' },
        jiraMessages,
        hint: refusesJiraLabels(result) ? { key: 'jira.action.labelsRefused' } : null
      }, '');
      return;
    }
    if (result?.status === 'parent_refused') {
      // Jira refused the parent issue, not this one: nothing was sent.
      const jiraMessages = jiraMessagesOf(result);
      settle(actionId, {
        ...keep,
        message: { key: jiraMessages.length > 0 ? 'jira.action.parentRefused' : 'jira.action.parentRefusedNoMessage' },
        jiraMessages,
        hint: refusesJiraLabels(result) ? { key: 'jira.action.labelsRefused' } : null
      }, '');
      return;
    }
    const skipped = result ? SKIPPED_MESSAGES[result.status] : undefined;
    if (skipped) {
      settle(actionId, { ...keep, message: skipped }, '');
      return;
    }
    // Marked by the server, a result this client cannot read (a "created"
    // without a valid key), or the answer was lost: it may exist in Jira.
    if (result || outcome.unknown.includes(actionId) || outcome.stopped === 'outcome_unknown') {
      const message: Notice = result?.status === 'uncertain' ? { key: 'jira.action.uncertain' } : { key: 'jira.batch.outcomeUnknown' };
      settle(actionId, { ...NOTHING_LEARNED, uncertain: true, message }, '', 'primary');
      return;
    }
    if (outcome.stopped) {
      settle(actionId, { ...keep, message: { raw: outcome.stopped } }, '');
      // The dialog has already asked for the status again.
      if (isJiraStatusStaleCode(outcome.stopped) && !viaDialog.current) onStatusStale?.();
      return;
    }
    settle(actionId, { ...keep, message: { raw: 'unknown_error' } }, '');
  };

  const create = async (force: boolean) => {
    const actionId = action.id;
    if (!offered || sending || jiraInFlight.has(actionId)) return;
    const wasUncertain = uncertain;
    setLingering(true);
    if (confirming) {
      setConfirming(false);
      moveFocusTo('primary');
    }
    setAnnouncement('');
    setLearnedFor({ actionId, learned: { ...learned, message: null, jiraMessages: [], hint: null, followUps: {} } });

    jiraInFlight.add([actionId]);
    const unassigned = await unassignedCheck();
    if (unassigned) {
      jiraInFlight.remove([actionId]);
      if (mounted.current && status) showDialog({ force, action, status, wasUncertain, seed: unassigned });
      return;
    }
    try {
      const outcome = await jiraService.createIssues(teamId, [actionId], {
        // The target this screen shows, as the batch dialog sends it [R2].
        target: status?.target ?? undefined,
        sessionId: kind === 'backlog' ? undefined : sessionId,
        requestedBy,
        language,
        force: force || undefined
      });
      readOutcome(actionId, outcome, wasUncertain);
      if (changesAction(outcome)) onCreated?.(outcome.results);
    } catch (err) {
      const code = err instanceof JiraServiceError ? err.code : 'unknown_error';
      settle(actionId, { ...NOTHING_LEARNED, uncertain: wasUncertain, message: { raw: code } }, '');
      if (isJiraStatusStaleCode(code)) onStatusStale?.();
    } finally {
      jiraInFlight.remove([actionId]);
    }
  };

  // *Assignees*: the check of the one click, for the action's assignee where
  // the target puts the issue. Its answer, when it leaves the issue without
  // an assignee; `null` otherwise, and when it could not answer: the
  // creation then goes on, and its follow-up says what came of the assignee.
  const unassignedCheck = async (): Promise<JiraAssigneeSeed | null> => {
    const assigneeId = action.assigneeId;
    const scope = assigneeScopeOf(status?.target ?? null);
    if (!assigneeId || !scope || !rosterNamesOf(team).has(assigneeId)) return null;
    try {
      const checks = await jiraService.checkAssignees(teamId, [assigneeId], scope);
      return isAssigneeProblem(checks[assigneeId])
        ? { key: assigneeCheckKey(teamId, [assigneeId], scope), answer: { checks, error: null } }
        : null;
    } catch {
      return null;
    }
  };

  const askToForce = () => {
    if (!offered || sending) return;
    moveFocusTo('confirm');
    setConfirming(true);
  };

  // The dialog, with this one action: in the sub-task modes, and in project
  // mode for an assignee Jira would leave the issue without.
  const showDialog = (opened: NonNullable<typeof dialog>) => {
    setLingering(true);
    setAnnouncement('');
    setLearnedFor({ actionId: opened.action.id, learned: { ...learned, message: null, jiraMessages: [], hint: null, followUps: {} } });
    focusOnClose.current = null;
    setDialog(opened);
  };

  const openDialog = (force: boolean) => {
    if (!offered || sending || jiraInFlight.has(action.id) || !status) return;
    showDialog({ force, action, status, wasUncertain: uncertain, seed: null });
  };

  const dialogDone = (outcome: CreateIssuesOutcome, refusal?: string | null) => {
    const opened = dialog;
    if (!opened) return;
    viaDialog.current = true;
    try {
      if (refusal) {
        settle(opened.action.id, { ...NOTHING_LEARNED, uncertain: opened.wasUncertain, message: { raw: refusal } }, '');
      } else {
        readOutcome(opened.action.id, outcome, opened.wasUncertain);
      }
    } finally {
      viaDialog.current = false;
    }
    // A parent issue the dialog reported (created, in doubt, refused) changed
    // the cache even when the action did not, as when Jira refused the first
    // sub-task of a fresh parent: the screen reads it again either way
    // (review F2-3). Every consumer of `onCreated` only refreshes.
    if (changesAction(outcome) || outcome.parents.length > 0) onCreated?.(outcome.results);
  };

  const closeDialog = () => {
    // The button that opened it gave way to the link or to "Create anyway":
    // the keyboard goes there (the dialog gives it back to its opener only
    // while that still exists).
    if (focusOnClose.current) pendingFocus.current = focusOnClose.current;
    focusOnClose.current = null;
    setDialog(null);
  };

  // The parent issue the action goes under in `sessionParent` mode, when this
  // screen knows it: an action in doubt is looked for there [R10].
  const parentKeyOf = (): string | null => {
    if (status?.target?.mode !== 'sessionParent') return null;
    const readTeam = withLiveSession(team, session, kind);
    const source = issueSource({ team: readTeam, actionId: action.id, preferredSessionId: kind === 'backlog' ? undefined : sessionId });
    const scope = jiraParentScope(source).key;
    const held = readTeam?.jiraParents && Object.prototype.hasOwnProperty.call(readTeam.jiraParents, scope)
      ? readTeam.jiraParents[scope] as { key?: unknown }
      : null;
    return held && isJiraIssueKey(held.key) ? held.key as string : null;
  };

  const cancelForce = () => {
    moveFocusTo('primary');
    setConfirming(false);
  };

  if (!isFacilitator && !lingering && !dialog) return <JiraLinkBadge link={action.jira} baseUrl={baseUrl} />;

  const hasRegion = offered || lingering || !!linkedKey || !!dialog;
  if (!hasRegion) return badgeLink ? <JiraLinkBadge link={badgeLink} baseUrl={baseUrl} /> : null;
  // Sending, or kept only for the keyboard: focusable, named, inert.
  const unavailable = sending || !offered;

  const hasMessage = !!learned.message;
  const hasFollowUps = followUpLines(learned.followUps).length > 0;
  const region = (
    <div id={regionId} role="status" className={hasMessage || hasFollowUps ? `basis-full text-xs ${look.text}` : 'sr-only'}>
      {hasMessage && (
        <>
          <span>{noticeText(learned.message, t)}</span>
          {learned.jiraMessages.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {learned.jiraMessages.map((message, index) => <li key={index}>{message}</li>)}
            </ul>
          )}
          {learned.hint && <span className="mt-1 block">{noticeText(learned.hint, t)}</span>}
        </>
      )}
      <JiraFollowUpNotes assignment={learned.followUps.assignment} placement={learned.followUps.placement} surface={surface} />
      {announcement && <span className="sr-only">{announcement}</span>}
    </div>
  );

  const buttonClass = `inline-flex items-center gap-1 rounded-md border border-indigo-300 bg-white px-2 py-0.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 aria-disabled:opacity-70 aria-disabled:hover:bg-white ${sending ? 'aria-disabled:cursor-wait' : 'aria-disabled:cursor-not-allowed'}`;
  const describedBy = hasMessage ? regionId : undefined;

  let body: React.ReactNode;
  if (linkedKey) {
    body = (
      <JiraLinkBadge link={badgeLink} baseUrl={baseUrl} focusRef={badgeRef} />
    );
  } else if (uncertain) {
    const checkUrl = jiraSearchUrl(baseUrl, { text, target: status?.target, parentKey: parentKeyOf() });
    body = (
      <>
        <JiraLinkBadge link={badgeLink} baseUrl={baseUrl} />
        {checkUrl && (
          <a
            href={checkUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t('jira.action.checkLabel', { text })}
            className={`text-xs font-semibold ${look.link}`}
          >
            {t('jira.action.check')}
          </a>
        )}
        {confirming ? (
          <span className="inline-flex flex-wrap items-center gap-2">
            <span id={questionId} className={`text-xs ${look.text}`}>{t('jira.action.confirmForce')}</span>
            <button
              ref={confirmRef}
              type="button"
              onClick={() => { void create(true); }}
              aria-disabled={unavailable ? true : undefined}
              aria-label={t('jira.action.confirmForceYesLabel', { text })}
              aria-describedby={questionId}
              className={buttonClass}
            >
              {t('jira.action.confirmForceYes')}
            </button>
            <button
              type="button"
              onClick={cancelForce}
              className={`rounded-md px-2 py-0.5 text-xs font-semibold ${look.cancel}`}
            >
              {t('jira.action.cancel')}
            </button>
          </span>
        ) : (
          <button
            ref={primaryRef}
            type="button"
            onClick={() => (subtaskMode ? openDialog(true) : askToForce())}
            aria-disabled={unavailable ? true : undefined}
            aria-haspopup={subtaskMode ? 'dialog' : undefined}
            aria-label={sending ? t('jira.action.creatingLabel', { text }) : t('jira.action.createAnywayLabel', { text })}
            aria-describedby={describedBy}
            className={buttonClass}
          >
            {sending ? t('jira.creating') : t('jira.action.createAnyway')}
          </button>
        )}
      </>
    );
  } else {
    body = (
      <button
        ref={primaryRef}
        type="button"
        onClick={() => (subtaskMode ? openDialog(false) : void create(false))}
        aria-disabled={unavailable ? true : undefined}
        aria-haspopup={subtaskMode ? 'dialog' : undefined}
        aria-label={sending
          ? t('jira.action.creatingLabel', { text })
          : t(subtaskMode ? 'jira.action.createDialogLabel' : 'jira.action.createLabel', { text })}
        aria-describedby={describedBy}
        className={buttonClass}
      >
        <span className="material-symbols-outlined text-sm" aria-hidden="true">{sending ? 'sync' : 'add_task'}</span>
        {sending ? t('jira.creating') : t(subtaskMode ? 'jira.createWithDialog' : 'jira.create')}
      </button>
    );
  }

  return (
    <div
      ref={rootRef}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setLingering(false);
      }}
      className="inline-flex flex-wrap items-center gap-2"
    >
      {body}
      {region}
      {dialog && (
        <JiraBatchDialog
          actions={[dialog.action]}
          status={status ?? dialog.status}
          teamId={teamId}
          sessionId={sessionId}
          kind={kind}
          team={team}
          session={session}
          requestedBy={requestedBy}
          force={dialog.force}
          initialAssignees={dialog.seed}
          onClose={closeDialog}
          onDone={dialogDone}
          onStatusStale={onStatusStale}
        />
      )}
    </div>
  );
};

export default JiraActionControl;
