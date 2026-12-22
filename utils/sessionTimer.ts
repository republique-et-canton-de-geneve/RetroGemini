/**
 * The session countdown — one implementation for retrospectives and health
 * checks. Every timer write either session type makes goes through the
 * mutators below, and both headers render `components/session/SessionTimer`,
 * so a change to the timer lands in both by construction.
 *
 * The state lives in five `settings` fields (`SessionTimerSettings` in
 * types.ts) and is a wire contract: nothing is written per tick, every client
 * derives the remaining time from `timerStartedAt`, and the clients of the
 * previous release read the same fields during a rolling update. Change what a
 * field *means* and those clients show a different time than the new ones.
 *
 * Each mutator edits a settings draft in place and returns whether it changed
 * anything, so a gesture is exactly one session write — or none at all when
 * there is nothing to do. Two writes for one gesture would both be stamped
 * with the same revision, and the server refuses the second as stale.
 *
 * Who may write what is the server's rule (`server/services/sessionGuard.js`):
 * `timerInitial` is facilitator-only, the other four are open to every client,
 * because every client writes the expiry and anyone may silence the alarm.
 * Only `startTimer`, `addTimerSeconds` and `resetTimer` write `timerInitial`.
 *
 * A sixth, optional field keeps the duration the facilitator set for each
 * phase (`timerPhaseSeconds`): entering a phase starts its timer from it
 * (`phaseTimerSeconds`), not from the phase's default. Only the facilitator's
 * gestures write it (`rememberPhaseTimer`, through the editor's save and
 * +30 s / +1 min on a stopped timer), and the server keeps it facilitator-only.
 */
import type { HealthCheckSession, SessionTimerSettings } from '../types';

/** A settings object as stored — health checks saved before the timer carry none of these. */
export type TimerSettings = Partial<SessionTimerSettings>;

/** What a timer shows when nothing more specific applies. */
export const DEFAULT_TIMER_SECONDS = 300;

/**
 * 99:59, the longest value the timer accepts. It keeps the display to five
 * characters, and e2e/i18n.spec.ts measures both session headers with the
 * timer set to exactly this; an unbounded editor let `99999999999` minutes
 * overflow the header.
 */
export const MAX_TIMER_SECONDS = 99 * 60 + 59;

const wholeSeconds = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : null;

const clampSeconds = (value: number): number => Math.min(MAX_TIMER_SECONDS, wholeSeconds(value) ?? 0);

/**
 * The timebox each health-check phase starts with, as `retroTips.ts` holds the
 * retrospective's. A separate table on purpose: three health-check phases share
 * an id with a retro phase (DISCUSS, REVIEW, CLOSE), and looking them up in the
 * retro tips would silently hand a health check the retro's timeboxes.
 *
 * - SURVEY: silent individual rating, like the retro's Brainstorm (7 min) —
 *   about 35 s for each of the default template's eleven dimensions.
 * - DISCUSS: a timebox per dimension, as the retro's Discuss is per topic.
 * - REVIEW, CLOSE: as in a retrospective.
 */
export const HEALTH_CHECK_PHASE_TIMER_SECONDS: Readonly<Record<HealthCheckSession['phase'], number>> = {
  SURVEY: 420,
  DISCUSS: 480,
  REVIEW: 180,
  CLOSE: 180
};

export const getHealthCheckPhaseDefaultTimerSeconds = (phase: string): number =>
  Object.prototype.hasOwnProperty.call(HEALTH_CHECK_PHASE_TIMER_SECONDS, phase)
    ? HEALTH_CHECK_PHASE_TIMER_SECONDS[phase as HealthCheckSession['phase']]
    : DEFAULT_TIMER_SECONDS;

/** The fields a new session is created with: stopped at `seconds` (as `resetTimer` leaves it). */
export const createTimerSettings = (seconds: number): SessionTimerSettings => {
  const value = clampSeconds(seconds);
  return { timerSeconds: value, timerInitial: value, timerRunning: false, timerAcknowledged: value === 0 };
};

/** The stored fields, read defensively. */
export interface TimerState {
  running: boolean;
  /** When the current run started — set only while running. */
  startedAt: number | null;
  /** Length of the current run. */
  initial: number;
  /** Remaining time while stopped. */
  seconds: number;
  acknowledged: boolean;
}

/**
 * Reads the timer out of a settings object without changing it.
 *
 * A session with no timer fields — every health check stored before health
 * checks had a timer — reads as stopped at `fallbackSeconds` (its phase's
 * default). That default is never written back on a reader's behalf: a
 * participant's client that wrote `timerInitial` would have its whole write
 * refused by the server, so the fields appear the first time the facilitator
 * sets the timer or changes phase.
 *
 * A timer marked running with no usable start time cannot count down; it
 * reads as stopped, so the facilitator can start it again.
 */
export const readTimer = (settings: TimerSettings | undefined, fallbackSeconds: number): TimerState => {
  const seconds = wholeSeconds(settings?.timerSeconds);
  const initial = wholeSeconds(settings?.timerInitial);
  const startedAt = settings?.timerStartedAt;
  const hasStart = typeof startedAt === 'number' && Number.isFinite(startedAt);
  const running = settings?.timerRunning === true && hasStart;
  const stopped = seconds ?? initial ?? clampSeconds(fallbackSeconds);
  return {
    running,
    startedAt: running ? (startedAt as number) : null,
    initial: initial ?? stopped,
    seconds: stopped,
    acknowledged: settings?.timerAcknowledged === true
  };
};

/**
 * Remaining time at `now`. While running it is derived from the start time,
 * so it never drifts and nothing is written per tick. It is clamped to the
 * run's length as well as to zero: a client whose clock runs behind the
 * starter's would otherwise show more time than the run ever had.
 */
export const remainingSeconds = (state: TimerState, now: number): number => {
  if (!state.running || state.startedAt === null) return state.seconds;
  const elapsed = Math.floor((now - state.startedAt) / 1000);
  return Math.min(state.initial, Math.max(0, state.initial - elapsed));
};

/** The moment the current run reaches zero, or null when it is not running. */
export const timerEndsAt = (state: TimerState): number | null =>
  state.running && state.startedAt !== null ? state.startedAt + state.initial * 1000 : null;

/** Ran out and nobody has silenced it yet: the display bounces. */
export const isAlarmPending = (state: TimerState): boolean =>
  !state.running && state.seconds === 0 && !state.acknowledged;

/** Whether pressing play would start anything. */
export const canStartTimer = (state: TimerState): boolean =>
  !state.running && (state.seconds > 0 || state.initial > 0);

// The stored durations per phase when they are a record, or null. Every client
// writes the session, so the value is data: a list, a string or `null` is no
// record (a list is an object, and its indexes would read as phases).
const phaseDurations = (settings: TimerSettings | undefined): Record<string, unknown> | null => {
  const stored: unknown = settings?.timerPhaseSeconds;
  return typeof stored === 'object' && stored !== null && !Array.isArray(stored) ? (stored as Record<string, unknown>) : null;
};

/**
 * The duration the facilitator set for `phase` in this session, as the timer
 * accepts it, or null when none was set (or what is stored is not a number).
 * Read as an own key only: 'constructor' or '__proto__' finds nothing.
 */
export const rememberedPhaseSeconds = (settings: TimerSettings | undefined, phase: string): number | null => {
  const durations = phaseDurations(settings);
  if (!durations || !Object.prototype.hasOwnProperty.call(durations, phase)) return null;
  const value = wholeSeconds(durations[phase]);
  return value === null ? null : clampSeconds(value);
};

/**
 * What a phase's timer starts from when the phase is entered (both session
 * types' `setPhase`): the duration the facilitator set for it in this session,
 * else the phase's default. Set 10:00 for Brainstorm, move on, come back, and
 * it is 10:00 again.
 */
export const phaseTimerSeconds = (settings: TimerSettings | undefined, phase: string, defaultSeconds: number): number =>
  rememberedPhaseSeconds(settings, phase) ?? clampSeconds(defaultSeconds);

/**
 * Keep `seconds` as `phase`'s duration for the rest of the session. Writes a
 * new record, never into the stored one: every gesture is dry-run on a shallow
 * copy of what the screen shows first. Says whether anything changed.
 */
export const rememberPhaseTimer = (settings: TimerSettings, phase: string, seconds: number): boolean => {
  const value = clampSeconds(seconds);
  if (rememberedPhaseSeconds(settings, phase) === value) return false;
  settings.timerPhaseSeconds = { ...(phaseDurations(settings) as Record<string, number> | null), [phase]: value };
  return true;
};

/**
 * Start from the remaining time. A timer that ran out starts again from the
 * length of the run that just ended, in the same write that silences its
 * alarm — pressing play used to acknowledge and start in two writes, and the
 * second always lost the revision race, so one click only silenced it.
 */
export const startTimer = (settings: TimerSettings, now: number, fallbackSeconds: number): boolean => {
  const state = readTimer(settings, fallbackSeconds);
  if (!canStartTimer(state)) return false;
  const from = state.seconds > 0 ? state.seconds : state.initial;
  settings.timerRunning = true;
  settings.timerStartedAt = now;
  settings.timerInitial = from;
  settings.timerSeconds = from;
  settings.timerAcknowledged = false;
  return true;
};

/**
 * Stop, keeping the remaining time. The remaining time is computed at the
 * click, not read from the display: a backgrounded tab repaints about once a
 * minute, so its display can be a minute stale when someone switches back to
 * it and pauses.
 */
export const pauseTimer = (settings: TimerSettings, now: number, fallbackSeconds: number): boolean => {
  const state = readTimer(settings, fallbackSeconds);
  if (!state.running) return false;
  settings.timerRunning = false;
  settings.timerSeconds = remainingSeconds(state, now);
  settings.timerStartedAt = undefined;
  return true;
};

/**
 * The +30 s / +1 min shortcuts. A running timer lengthens its run (the
 * remaining time is the run's length minus the elapsed time); a stopped one
 * becomes a run of the new length. Never past `MAX_TIMER_SECONDS`.
 *
 * Given the `phase`, a stopped timer showing its full length (just entered,
 * set, or silenced after it ran out) keeps the new length as that phase's
 * duration for the session (`rememberPhaseTimer`): it is the facilitator
 * setting the timebox. More time for a run, a paused one or one ringing at
 * 0:00 is not a new timebox, and is kept for that run only.
 */
export const addTimerSeconds = (
  settings: TimerSettings,
  delta: number,
  // Same shape as the other gestures; lengthening a run does not depend on
  // how much of it has elapsed.
  _now: number,
  fallbackSeconds: number,
  phase?: string
): boolean => {
  const state = readTimer(settings, fallbackSeconds);
  if (state.running) {
    // Bound the run's length, not only what is left of it: the length is what
    // the display returns to once the alarm is silenced, and what a restart
    // runs again. (Remaining never exceeds the length, so this bounds both.)
    const added = Math.min(delta, MAX_TIMER_SECONDS - state.initial);
    if (added <= 0) return false;
    settings.timerInitial = state.initial + added;
    return true;
  }
  const next = Math.min(MAX_TIMER_SECONDS, Math.max(0, state.seconds + delta));
  if (next === state.seconds) return false;
  settings.timerSeconds = next;
  settings.timerInitial = next;
  if (phase !== undefined && state.seconds === state.initial) rememberPhaseTimer(settings, phase, next);
  return true;
};

/**
 * Stop and set to `seconds`: the editor's value (`setTimerDuration`), or what
 * the phase being entered starts from (`phaseTimerSeconds`; both session types
 * call this from their `setPhase`). A 0:00
 * set this way has not run out, so there is no alarm to silence — it reads as
 * stopped, not as a bouncing alarm. Says whether anything changed, so an
 * editor saved without an edit sends nothing.
 */
export const resetTimer = (settings: TimerSettings, seconds: number): boolean => {
  const value = clampSeconds(seconds);
  const acknowledged = value === 0;
  const unchanged =
    settings.timerRunning === false &&
    settings.timerStartedAt === undefined &&
    settings.timerSeconds === value &&
    settings.timerInitial === value &&
    settings.timerAcknowledged === acknowledged;
  settings.timerRunning = false;
  settings.timerStartedAt = undefined;
  settings.timerSeconds = value;
  settings.timerInitial = value;
  settings.timerAcknowledged = acknowledged;
  return !unchanged;
};

/**
 * The editor's save: stop at `seconds` (`resetTimer`) and keep it as `phase`'s
 * duration for the session (`rememberPhaseTimer`), in one write. A save that
 * leaves the timer as it was (the time pressed by mistake, then a click away)
 * keeps nothing and sends nothing: what the timer shows untouched is already
 * where the phase starts from, or a time the facilitator did not choose.
 */
export const setTimerDuration = (settings: TimerSettings, seconds: number, phase: string): boolean => {
  if (!resetTimer(settings, seconds)) return false;
  rememberPhaseTimer(settings, phase, seconds);
  return true;
};

/**
 * Silence the alarm, for everyone, and show the run's length again. Any
 * client may do it, so it never writes `timerInitial`.
 */
export const acknowledgeTimer = (settings: TimerSettings, fallbackSeconds: number): boolean => {
  const state = readTimer(settings, fallbackSeconds);
  if (!isAlarmPending(state)) return false;
  settings.timerAcknowledged = true;
  settings.timerSeconds = state.initial;
  settings.timerStartedAt = undefined;
  return true;
};

/**
 * The expiry, written by every client whose countdown reaches zero — the
 * facilitator's tab may be closed or throttled in the background, so nobody
 * can be the only writer. Applied only to the run the client watched: a write
 * is applied to the newest state held, which can be ahead of the one drawn
 * (components/session/useSessionState.ts), and a write built for one run must
 * not stop the next one after a quick restart, nor the same run once the
 * facilitator has lengthened it. `timerStartedAt` is kept so every client can
 * tell which run ended.
 */
export const finishTimer = (settings: TimerSettings, startedAt: number, now: number): boolean => {
  if (settings.timerRunning !== true || settings.timerStartedAt !== startedAt) return false;
  // The same run can have been lengthened since (+30 s / +1 min keep its
  // start): only a run that is really over is finished.
  const endsAt = timerEndsAt(readTimer(settings, 0));
  if (endsAt === null || now < endsAt) return false;
  settings.timerRunning = false;
  settings.timerSeconds = 0;
  settings.timerAcknowledged = false;
  return true;
};

/** M:SS, unpadded minutes. Anything that is not a non-negative number reads as 0:00. */
export const formatTimer = (seconds: number): string => {
  const value = wholeSeconds(seconds) ?? 0;
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
};

/**
 * How much of the run is left, from 1 (all of it) to 0, for the ring drawn
 * around the time. A view of what every client already derives: nothing is
 * stored for it. 0 when there is no run to measure against (a 0:00 timer), so
 * a stroke offset never receives NaN.
 */
export const timerRingFraction = (remaining: number, initial: number): number => {
  if (!Number.isFinite(remaining) || !Number.isFinite(initial) || initial <= 0) return 0;
  return Math.min(1, Math.max(0, remaining / initial));
};

/** The last seconds of a run, which the display marks with more than a colour (WCAG 1.4.1). */
export const TIMER_ENDING_SECONDS = 10;

/** A running timer in its last seconds; at zero the alarm takes over with signs of its own. */
export const isTimerEnding = (remaining: number, running: boolean): boolean =>
  running && remaining > 0 && remaining <= TIMER_ENDING_SECONDS;

/** The editor's two fields as seconds; seconds past 59 carry over (0:90 is 1:30). */
export const parseTimerInput = (minutes: string, seconds: string): number => {
  const m = Number.parseInt(minutes, 10);
  const s = Number.parseInt(seconds, 10);
  const total = (Number.isFinite(m) ? m : 0) * 60 + (Number.isFinite(s) ? s : 0);
  return clampSeconds(total);
};
