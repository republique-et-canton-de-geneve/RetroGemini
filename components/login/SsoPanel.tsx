import React, { useEffect, useState } from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import type { MessageKey } from '../../i18n/translate';
import { dataService } from '../../services/dataService';
import {
  allowAutomaticSignInAgain,
  enterSsoTeam,
  forgetInviteForSso,
  leaveForEndSession,
  refreshSso,
  signOutSso,
  ssoSignInHref,
  unlinkSsoTeam,
  useSso,
  type SsoEntry,
  type SsoErrorReason,
  type SsoTeam
} from '../../services/ssoService';
import { DANGER_ICON_BUTTON, LINK_BUTTON, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../dashboard/dashboardLook';
import { enterErrorKey } from './ssoMessages';

/**
 * Single sign-on on the login screen's team list (`docs/agents/sso.md`).
 *
 * Nothing at all while the server has not answered or has it off: the screen
 * is then exactly what it was without it. Otherwise, signed out, one way in
 * ("Sign in with …") and what it is for; signed in, who, the teams the sign-in
 * opens and how to leave. A team whose link no longer opens it says why, in
 * words, and can still be removed.
 */

// The recipes of the team list beside it (TeamLogin.tsx), written out so the
// scanner reads them here too. Unfolded, the linked teams show about four rows
// and scroll past them, so the team list below keeps its room.
const ROWS = 'mt-2 max-h-60 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-200';
const ROW = 'flex items-center gap-3 bg-white px-3.5 py-3';
const OPEN =
  'group flex-1 min-w-0 flex items-center gap-3 text-left rounded-lg outline-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 aria-disabled:cursor-wait';
const INITIALS = 'w-9 h-9 shrink-0 rounded-lg bg-indigo-50 text-indigo-700 text-sm font-semibold flex items-center justify-center';
const NAME = 'block font-semibold text-slate-900 line-clamp-2 wrap-break-word';
const ERROR_BOX = 'flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 mb-4 text-sm text-rose-800';
const BOX_ICON = 'material-symbols-outlined text-lg! leading-5! shrink-0';
const HINT = 'text-xs text-slate-600 mt-2';

const ERROR_KEYS: Record<SsoErrorReason, MessageKey> = {
  denied: 'login.sso.error.denied',
  expired: 'login.sso.error.expired',
  unavailable: 'login.sso.error.unavailable',
  failed: 'login.sso.error.failed',
  disabled: 'login.sso.error.disabled'
};

interface Props {
  /** A team the signed-in person opened: App shows it as a login would. */
  onEnter: (entry: SsoEntry) => void;
  /** Why the last return from the provider came back without a sign-in. */
  signInError?: SsoErrorReason | null;
  /**
   * The login screen is leaving for the provider on its own (`OIDC_AUTO_LOGIN`):
   * the panel says so in place of its button, as the page goes.
   */
  signingInAutomatically?: boolean;
  /**
   * The person asked to sign out, before the request goes: what this browser
   * keeps of them (the teams it opened) goes with them, even if the request
   * then fails, as "Sign out of your account" does.
   */
  onSignOut?: () => void;
}

const SsoPanel: React.FC<Props> = ({ onEnter, signInError = null, signingInAutomatically = false, onSignOut }) => {
  const { t, tp } = useTranslation();
  const sso = useSso();
  const [error, setError] = useState<MessageKey | null>(signInError ? ERROR_KEYS[signInError] : null);
  // The team being opened or removed, or 'signout': one request at a time.
  const [busy, setBusy] = useState<string | null>(null);
  // Whether the linked teams are unfolded; null until asked, which unfolds
  // them only while a link needs attention.
  const [teamsOpen, setTeamsOpen] = useState<boolean | null>(null);

  // The login screen is where links are read: what changed since the page
  // loaded (a password rotated, a team deleted) shows when it comes up.
  useEffect(() => {
    void refreshSso();
  }, []);

  if (!sso.loaded || !sso.enabled) return null;

  const run = async (key: string, action: () => Promise<void>, failure: (err: unknown) => MessageKey) => {
    if (busy) return;
    setBusy(key);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(failure(err));
    } finally {
      setBusy(null);
    }
  };

  const enter = (team: SsoTeam) => run(team.teamId, async () => {
    onEnter(await enterSsoTeam(team.teamId));
  }, (err) => {
    // The link changed under the screen: show it as it is now.
    void refreshSso();
    return enterErrorKey(err);
  });

  const unlink = (team: SsoTeam) => {
    // The list stays unfolded as its rows go, even the last one needing attention.
    setTeamsOpen(true);
    return run(`unlink:${team.teamId}`, () => unlinkSsoTeam(team.teamId), () => 'login.sso.unlinkFailed');
  };

  const signOut = () => run('signout', async () => {
    onSignOut?.();
    const endSessionUrl = await signOutSso();
    if (endSessionUrl) await leaveForEndSession(endSessionUrl, dataService.whenPersisted());
  }, () => 'login.sso.signOutFailed');

  // A sign-out that failed, this panel's or the header's Logout, is said
  // beside the sign-in still there until one succeeds.
  const shownError: MessageKey | null = error ?? (sso.user && sso.signOutFailed ? 'login.sso.signOutFailed' : null);

  const roleLabel = (team: SsoTeam) => t(team.role === 'facilitator' ? 'login.join.role.facilitator' : 'login.join.role.participant');

  const statusText = (team: SsoTeam) => t(team.status === 'revoked' ? 'login.sso.status.revoked' : 'login.sso.status.memberRemoved');

  // Folded by default, so the team list below keeps the room: each linked team
  // opens from it too ("Opens with your account"). A link that no longer opens
  // its team unfolds them, so its reason is read without a click.
  const teamsShown = teamsOpen ?? sso.teams.some((team) => team.status !== 'ok');

  return (
    <section aria-label={t('login.sso.section')} className="mb-6 rounded-xl border border-slate-200 bg-slate-50 p-4">
      {shownError && (
        <div className={ERROR_BOX}>
          <span className={BOX_ICON} aria-hidden="true">error</span>
          <p role="alert" className="min-w-0">{t(shownError)}</p>
        </div>
      )}

      {!sso.user && signingInAutomatically ? (
        <p role="status" className="flex items-center justify-center gap-2 py-1.5 text-sm font-semibold text-slate-700">
          <span className="material-symbols-outlined motion-safe:animate-spin" aria-hidden="true">progress_activity</span>
          {t('login.sso.autoSigningIn', { provider: sso.providerName })}
        </p>
      ) : !sso.user ? (
        <>
          {/* A link, not a button: it is a navigation, to the server and on to
              the provider. Asking for a sign-in lifts a sign-out's brake on
              the automatic one (`allowAutomaticSignInAgain`). */}
          <a
            href={ssoSignInHref()}
            onClick={() => {
              allowAutomaticSignInAgain();
              forgetInviteForSso();
            }}
            className={`${PRIMARY_BUTTON} w-full px-4 py-2.5`}
          >
            <span className="material-symbols-outlined text-xl! leading-none" aria-hidden="true">key</span>
            {t('login.sso.signIn', { provider: sso.providerName })}
          </a>
          <p className={HINT}>{t('login.sso.signInHint')}</p>
        </>
      ) : (
        <>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-semibold text-slate-900 wrap-break-word">
                {t('login.sso.signedInAs', { name: sso.user.name ?? sso.user.email ?? sso.providerName })}
              </h2>
              {sso.user.email && sso.user.name && <p className="text-xs text-slate-600 wrap-break-word">{sso.user.email}</p>}
            </div>
            <button
              type="button"
              onClick={signOut}
              aria-disabled={busy === 'signout'}
              className={`${SECONDARY_BUTTON} shrink-0 px-3 py-1.5 text-sm aria-disabled:cursor-wait`}
            >
              <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">logout</span>
              {t('login.sso.signOut')}
            </button>
          </div>

          {sso.teams.length === 0 ? (
            <p className={HINT}>{t('login.sso.noTeams')}</p>
          ) : (
            <>
              <h3 className="mt-3">
                <button
                  type="button"
                  aria-expanded={teamsShown}
                  aria-controls="sso-linked-teams"
                  onClick={() => setTeamsOpen(!teamsShown)}
                  className={LINK_BUTTON}
                >
                  <span className="material-symbols-outlined text-xl! leading-none" aria-hidden="true">
                    {teamsShown ? 'expand_less' : 'expand_more'}
                  </span>
                  {tp('login.sso.linkedCount', sso.teams.length)}
                </button>
              </h3>
              <ul id="sso-linked-teams" hidden={!teamsShown} aria-label={t('login.sso.yourTeams')} className={ROWS}>
                {sso.teams.map((team) => (
                  <li key={team.teamId} className={ROW}>
                    {team.status === 'ok' ? (
                      <button
                        type="button"
                        onClick={() => enter(team)}
                        aria-disabled={busy === team.teamId}
                        className={OPEN}
                      >
                        <span className={INITIALS} aria-hidden="true">{team.teamName.substring(0, 2).toUpperCase()}</span>
                        <span className="grow min-w-0">
                          <span className={NAME}>{team.teamName}</span>
                          {/* A space in the text, so the name reads "Alpha Team facilitator". */}
                          {' '}
                          <span className="block text-xs text-slate-600">{roleLabel(team)}</span>
                        </span>
                        <span className="material-symbols-outlined shrink-0 text-slate-500 group-hover:text-indigo-600 transition-colors" aria-hidden="true">chevron_right</span>
                      </button>
                    ) : (
                      <div className="flex-1 min-w-0 flex items-center gap-3">
                        <span className={INITIALS} aria-hidden="true">{team.teamName.substring(0, 2).toUpperCase()}</span>
                        <span className="grow min-w-0">
                          <span className={NAME}>{team.teamName}</span>
                          <span className="block text-xs text-amber-900">{statusText(team)}</span>
                        </span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => unlink(team)}
                      aria-disabled={busy === `unlink:${team.teamId}`}
                      aria-label={t('login.sso.unlink', { teamName: team.teamName })}
                      title={t('login.sso.unlink', { teamName: team.teamName })}
                      className={`${DANGER_ICON_BUTTON} aria-disabled:cursor-wait`}
                    >
                      <span className="material-symbols-outlined text-xl! leading-none" aria-hidden="true">link_off</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
};

export default SsoPanel;
