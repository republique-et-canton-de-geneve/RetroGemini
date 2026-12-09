import { useSyncExternalStore } from 'react';
import { appFetch, appPath } from './publicPath';
import type { Team } from '../types';

/**
 * Single sign-on in the browser (`docs/agents/sso.md`).
 *
 * The server holds who is signed in, in an HttpOnly cookie no script can read:
 * this module only asks it (`/api/auth/oidc/session`) and keeps the answer as
 * one snapshot every screen reads (`useSso`). Until the first answer, and
 * whenever the server says single sign-on is off — or does not know the route
 * (a pod of the previous release during a rolling update) — the snapshot says
 * "off", and no screen shows anything of it: the application is exactly what
 * it was without it.
 */

export type SsoRole = 'facilitator' | 'participant';
export type SsoLinkStatus = 'ok' | 'revoked' | 'member_removed';
export type SsoErrorReason = 'denied' | 'expired' | 'unavailable' | 'failed' | 'disabled';

export interface SsoTeam {
  teamId: string;
  teamName: string;
  role: SsoRole;
  status: SsoLinkStatus;
}

export interface SsoUser {
  name: string | null;
  email: string | null;
}

export interface SsoState {
  /** Whether the server has answered once. Before, nothing is shown. */
  loaded: boolean;
  enabled: boolean;
  /** The operator's name for the provider ("SSO" by default). */
  providerName: string;
  /**
   * The operator asked for the automatic sign-in (`OIDC_AUTO_LOGIN`): the
   * home page sends a visitor nobody signed in yet to the provider at once,
   * unless this browser said it must not (`automaticSignInAllowed`).
   */
  autoLogin: boolean;
  user: SsoUser | null;
  teams: SsoTeam[];
  /**
   * A sign-out this page sent failed: the person is still signed in although
   * they asked to leave. The login screen says so, and no team is linked to
   * them from this page until a sign-out succeeds: on a shared computer the
   * next person's teams would otherwise become theirs.
   */
  signOutFailed: boolean;
}

/** What `/api/auth/oidc/enter` answers: a team session, as a login's. */
export interface SsoEntry {
  team: Team;
  sessionToken: string;
  role: SsoRole;
  memberId: string | null;
}

/** A refusal of a single sign-on route, by the code the route answered. */
export class SsoRequestError extends Error {
  code: string;
  status: number;

  constructor(code: string, status: number) {
    super(code);
    this.name = 'SsoRequestError';
    this.code = code;
    this.status = status;
  }
}

const OFF: SsoState = { loaded: false, enabled: false, providerName: 'SSO', autoLogin: false, user: null, teams: [], signOutFailed: false };
const ERROR_REASONS: readonly SsoErrorReason[] = ['denied', 'expired', 'unavailable', 'failed', 'disabled'];
// The join screen remembers its invitation here while the browser is at the
// provider: `?join=` leaves the address as soon as App reads it. Kept for
// one sign-in only: one abandoned at the provider must not bring the
// invitation back with a sign-in made later from the team list.
const PENDING_INVITE_KEY = 'retro-sso-pending-invite';
const PENDING_INVITE_MAX_AGE_MS = 15 * 60 * 1000;
// The automatic sign-in's two brakes (`automaticSignInAllowed`). The browser's
// own: someone who signed out of their account on purpose is never signed in
// again behind their back, in any tab, until they ask for a sign-in here. The
// tab's: set before the tab leaves for the provider on its own and on every
// return from it, and lifted only once the server says who is signed in, so a
// failed, cancelled or abandoned sign-in, or one the server does not accept,
// leaves the team password on screen rather than going round again.
const AUTO_SIGN_IN_OPT_OUT_KEY = 'retro-sso-auto-off';
const AUTO_SIGN_IN_PAUSE_KEY = 'retro-sso-auto-paused';

let state: SsoState = OFF;
const listeners = new Set<() => void>();
// A sign-out on its way, and a count of sign-outs: a read of `/session` waits
// for the first, and is dropped when the second moved while it ran. The login
// screen reads `/session` as it comes up, which is right after the header's
// Logout; sent before the sign-out answered, that read still carried the
// cookie, and an answer arriving after the sign-out's said "signed in" again.
let pendingSignOut: Promise<unknown> | null = null;
let signOuts = 0;

const publish = (next: SsoState) => {
  state = next;
  for (const listener of listeners) listener();
};

export const getSsoState = (): SsoState => state;

export const subscribeSso = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The single sign-on snapshot, re-rendering on every change. */
export const useSso = (): SsoState => useSyncExternalStore(subscribeSso, getSsoState, getSsoState);

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

const readTeams = (value: unknown): SsoTeam[] => {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return [];
    const { teamId, teamName, role, status } = entry as Record<string, unknown>;
    if (!isText(teamId) || typeof teamName !== 'string') return [];
    if (role !== 'facilitator' && role !== 'participant') return [];
    if (status !== 'ok' && status !== 'revoked' && status !== 'member_removed') return [];
    return [{ teamId, teamName, role, status }];
  });
};

const readUser = (value: unknown): SsoUser | null => {
  if (!value || typeof value !== 'object') return null;
  const { name, email } = value as Record<string, unknown>;
  return { name: isText(name) ? name : null, email: isText(email) ? email : null };
};

/**
 * Asks the server who is signed in. An answer that is not one (a refusal, an
 * old pod's page, no network) keeps what the snapshot already said, and the
 * first one reads as "off": a failure never shows a sign-in that cannot work.
 */
const readSession = async (): Promise<SsoState> => {
  if (pendingSignOut) await pendingSignOut.catch(() => undefined);
  const started = signOuts;
  try {
    const response = await appFetch('/api/auth/oidc/session', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    const body = response.ok ? await response.json() : null;
    // A sign-out began meanwhile: this answer may predate it.
    if (started !== signOuts) return state;
    if (body && typeof body === 'object' && typeof body.enabled === 'boolean') {
      publish(body.enabled
        ? {
          loaded: true,
          enabled: true,
          providerName: isText(body.providerName) ? body.providerName : OFF.providerName,
          autoLogin: body.autoLogin === true,
          user: readUser(body.user),
          teams: readTeams(body.teams),
          // Read again, a sign-in this page failed to end is still there.
          signOutFailed: state.signOutFailed
        }
        : { ...OFF, loaded: true });
      // Someone is signed in: the sign-in this tab went for worked (a later
      // expiry may sign in on its own again).
      if (state.enabled && state.user !== null) resumeAutomaticSignIn();
      return state;
    }
  } catch {
    // Read as "nothing new" below.
  }
  if (!state.loaded) publish({ ...OFF, loaded: true });
  return state;
};

// One read at a time: App and the login screen both ask as the page comes up.
let inflight: Promise<SsoState> | null = null;

/**
 * Asks the server who is signed in (see `readSession`); a call made while a
 * read is on its way shares that read.
 */
export const refreshSso = (): Promise<SsoState> => {
  if (!inflight) {
    inflight = readSession().finally(() => {
      inflight = null;
    });
  }
  return inflight;
};

/** Where the browser goes to sign in: the server sends it on to the provider. */
export const ssoSignInHref = (): string => appPath('/api/auth/oidc/login');

// Storage can throw (a private window, blocked site data): a brake that cannot
// be read is on, since signing someone in against a wish no one could keep is
// the worse mistake; one that cannot be written lasts for the page.
let optOutInPage = false;
let pausedInPage = false;

const readFlag = (storage: () => Storage, key: string): boolean => {
  try {
    return storage().getItem(key) !== null;
  } catch {
    return true;
  }
};

const writeFlag = (storage: () => Storage, key: string, on: boolean): void => {
  try {
    if (on) storage().setItem(key, '1');
    else storage().removeItem(key);
  } catch {
    // Kept for this page by the in-page flags.
  }
};

/** This browser's person signed out of their account: no automatic sign-in here until they ask for one. */
export const optOutOfAutomaticSignIn = (): void => {
  optOutInPage = true;
  writeFlag(() => localStorage, AUTO_SIGN_IN_OPT_OUT_KEY, true);
};

/**
 * No automatic sign-in from this tab until the server says who is signed in:
 * it tried, the provider sent it back, or a reset link brought the person here
 * for a team password.
 */
export const pauseAutomaticSignIn = (): void => {
  pausedInPage = true;
  writeFlag(() => sessionStorage, AUTO_SIGN_IN_PAUSE_KEY, true);
};

/** The server said who is signed in: this tab's brake comes off (`readSession`). */
function resumeAutomaticSignIn(): void {
  pausedInPage = false;
  writeFlag(() => sessionStorage, AUTO_SIGN_IN_PAUSE_KEY, false);
}

/**
 * The person asked for a sign-in ("Sign in with …"): a sign-out they made
 * earlier no longer holds the automatic sign-in back. Whether this tab tries
 * on its own again is the return's business (`ssoLanding`).
 */
export const allowAutomaticSignInAgain = (): void => {
  optOutInPage = false;
  writeFlag(() => localStorage, AUTO_SIGN_IN_OPT_OUT_KEY, false);
};

/**
 * Whether the login screen may send this visitor to the provider on its own
 * (`OIDC_AUTO_LOGIN`): single sign-on is on and asks for it, nobody is signed
 * in, no sign-out this page sent is still failing, and neither brake is on.
 * The screen adds what only it knows: an invitation, a reset link, a team
 * still being restored.
 */
export const automaticSignInAllowed = (sso: SsoState): boolean =>
  sso.loaded
  && sso.enabled
  && sso.autoLogin
  && sso.user === null
  && !sso.signOutFailed
  && !optOutInPage
  && !pausedInPage
  && !readFlag(() => localStorage, AUTO_SIGN_IN_OPT_OUT_KEY)
  && !readFlag(() => sessionStorage, AUTO_SIGN_IN_PAUSE_KEY);

/**
 * Leaves for the provider on the visitor's behalf. The tab's brake goes on
 * first: whatever comes back — a sign-in, an error, the Back button from the
 * provider's form — this tab does not leave on its own again until a sign-in
 * succeeds.
 */
export const signInAutomatically = (): void => {
  pauseAutomaticSignIn();
  forgetInviteForSso();
  window.location.assign(ssoSignInHref());
};

const post = async (path: string, body: Record<string, unknown>) => {
  let response: Response;
  try {
    response = await appFetch(`/api/auth/oidc/${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  } catch {
    throw new SsoRequestError('network', 0);
  }
  const data = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok) {
    // The sign-in ended meanwhile (its twelve hours, a sign-out in another tab).
    if (response.status === 401 && data?.error === 'sso_not_signed_in') publish({ ...state, user: null, teams: [] });
    throw new SsoRequestError(typeof data?.error === 'string' ? data.error : 'failed', response.status);
  }
  return data ?? {};
};

/** Opens a team the signed-in person linked; throws `SsoRequestError`. */
export const enterSsoTeam = async (teamId: string): Promise<SsoEntry> => {
  const data = await post('enter', { teamId });
  const { team, sessionToken, role, memberId } = data as Record<string, unknown>;
  if (!team || typeof team !== 'object' || !isText(sessionToken) || (role !== 'facilitator' && role !== 'participant')) {
    throw new SsoRequestError('failed', 200);
  }
  return { team: team as Team, sessionToken, role, memberId: isText(memberId) ? memberId : null };
};

/**
 * Links the team a session token opens to the signed-in person, as its
 * facilitator (no `memberId`: the session must have been opened with the team
 * password) or as the member `memberId`. Answers whether the server linked it;
 * never throws, since nothing on screen waits for it.
 */
export const linkSsoTeam = async ({ teamId, sessionToken, memberId = null }: { teamId: string; sessionToken: string; memberId?: string | null }): Promise<boolean> => {
  try {
    const data = await post('link', memberId ? { teamId, sessionToken, memberId } : { teamId, sessionToken });
    publish({ ...state, teams: readTeams(data.teams) });
    return true;
  } catch {
    return false;
  }
};

/** Removes a team from the signed-in person's teams; throws `SsoRequestError`. */
export const unlinkSsoTeam = async (teamId: string): Promise<void> => {
  const data = await post('unlink', { teamId });
  publish({ ...state, teams: readTeams(data.teams) });
};

/**
 * Ends the single sign-on in this application. Answers the provider's
 * end-session address when the server wants the browser sent there too
 * (`OIDC_PROVIDER_LOGOUT`), else null. Throws `SsoRequestError` when the
 * server did not sign out: the screen must not say it did, and the snapshot
 * says it failed (`signOutFailed`) until a sign-out succeeds.
 */
export const signOutSso = async (): Promise<string | null> => {
  // A sign-out is asked for: the automatic sign-in must never undo it, here
  // or in another tab, until a sign-in is asked for again.
  optOutOfAutomaticSignIn();
  signOuts += 1;
  // This sign-out's number: a later one, started meanwhile, keeps its own wait.
  const mine = signOuts;
  const request = post('logout', {});
  pendingSignOut = request;
  try {
    const data = await request;
    publish({ ...state, user: null, teams: [], signOutFailed: false });
    return isText(data.endSessionUrl) ? data.endSessionUrl : null;
  } catch (err) {
    // Off here (`404 sso_disabled`), there was nothing to end. Anything else
    // leaves the person signed in although they asked to leave.
    if (!(err instanceof SsoRequestError && err.code === 'sso_disabled')) publish({ ...state, signOutFailed: true });
    throw err;
  } finally {
    if (signOuts === mine) pendingSignOut = null;
  }
};

// How long, at most, the page waits for the writes queued before a sign-out
// before it leaves for the provider's end-session address.
const END_SESSION_WAIT_MS = 3_000;

/**
 * Sends the browser to the provider's end-session address
 * (`OIDC_PROVIDER_LOGOUT`) once `pending` (`dataService.whenPersisted()`) has
 * settled, a few seconds at most: the writes queued before the sign-out still
 * go out, since `dataService.logout()` keeps the credentials for them but a
 * page that has left sends nothing; writes that never settle do not keep the
 * person on the page.
 */
export const leaveForEndSession = async (url: string, pending: Promise<unknown>, maxWaitMs = END_SESSION_WAIT_MS): Promise<void> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    pending.catch(() => undefined),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, maxWaitMs);
    })
  ]);
  clearTimeout(timer);
  window.location.assign(url);
};

/**
 * How a team session was opened, read from its token's `via` claim (the
 * signature is the server's business; this only decides whether asking it to
 * link is worth a request): 'team-password', 'invite', 'sso', or null for a
 * token from before single sign-on.
 */
export const sessionTokenVia = (token: string | null | undefined): 'team-password' | 'invite' | 'sso' | null => {
  const part = typeof token === 'string' ? token.split('.')[1] : undefined;
  if (!part) return null;
  try {
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const via = (JSON.parse(atob(base64 + '==='.slice((base64.length + 3) % 4))) as { via?: unknown } | null)?.via;
    return via === 'team-password' || via === 'invite' || via === 'sso' ? via : null;
  } catch {
    return null;
  }
};

/** What a return from the provider said, read from `?sso=` once per page load. */
export type SsoLanding =
  | { kind: 'signed-in'; invite: unknown }
  | { kind: 'error'; reason: SsoErrorReason; invite: unknown }
  | null;

// `/?sso=off`: the home page once without the automatic sign-in, for whoever
// has no account at the provider (a guest facilitator, an operator's
// break-glass access). Read like a return: it pauses this tab's automatic sign-in.
const OPT_OUT_PARAM = 'off';

let landing: SsoLanding | undefined;

/**
 * The return from the provider this page was loaded with, or null. Read once
 * and memoized: the first call removes `?sso=` and `?reason=` from the address
 * (a reload must not say it again) and takes the invitation the join screen
 * remembered across the sign-in, which App then opens as if `?join=` were
 * still there — signed in or not, so a cancelled sign-in still joins.
 */
export const ssoLanding = (): SsoLanding => {
  if (landing !== undefined) return landing;
  const params = new URLSearchParams(window.location.search);
  const kind = params.get('sso');
  if (kind !== 'signed-in' && kind !== 'error' && kind !== OPT_OUT_PARAM) {
    landing = null;
    return landing;
  }
  const reason = params.get('reason');
  params.delete('sso');
  params.delete('reason');
  const search = params.toString();
  window.history.replaceState({}, document.title, `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`);
  // Every return puts the tab's brake on, a sign-in's too: it comes off only
  // once a read of the session finds the person (`readSession`). A return
  // whose sign-in the server then refuses keeps the team password on screen.
  pauseAutomaticSignIn();
  if (kind === OPT_OUT_PARAM) {
    landing = null;
    return landing;
  }
  // Data, whoever wrote it: App checks it as it checks a `?join=` link.
  let invite: unknown = null;
  try {
    const stored = sessionStorage.getItem(PENDING_INVITE_KEY);
    sessionStorage.removeItem(PENDING_INVITE_KEY);
    const pending = stored ? JSON.parse(stored) as { invite?: unknown; at?: unknown } | null : null;
    const age = typeof pending?.at === 'number' ? Date.now() - pending.at : Infinity;
    invite = age >= 0 && age <= PENDING_INVITE_MAX_AGE_MS ? pending?.invite ?? null : null;
  } catch {
    // No storage, or not JSON: the invitation link must be opened again.
  }
  landing = kind === 'signed-in'
    ? { kind, invite }
    : { kind, reason: (ERROR_REASONS as readonly string[]).includes(reason ?? '') ? reason as SsoErrorReason : 'failed', invite };
  return landing;
};

/**
 * Remembers the invitation of the join screen (what App decoded from
 * `?join=`) across the sign-in that is about to start, in this tab only.
 */
export const rememberInviteForSso = (invite: object): void => {
  try {
    sessionStorage.setItem(PENDING_INVITE_KEY, JSON.stringify({ invite, at: Date.now() }));
  } catch {
    // No storage: the invitation link must be opened again after signing in.
  }
};

/** Forgets a remembered invitation: a sign-in started from the team list joins nothing. */
export const forgetInviteForSso = (): void => {
  try {
    sessionStorage.removeItem(PENDING_INVITE_KEY);
  } catch {
    // Nothing stored that could be removed.
  }
};

/** For tests: forget the snapshot and the landing, as a new page load would. */
export const resetSsoForTests = (): void => {
  state = OFF;
  landing = undefined;
  pendingSignOut = null;
  signOuts = 0;
  inflight = null;
  optOutInPage = false;
  pausedInPage = false;
};
