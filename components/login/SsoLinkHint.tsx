import React from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import { allowAutomaticSignInAgain, rememberInviteForSso, ssoSignInHref, useSso } from '../../services/ssoService';

/**
 * One line under the password, creation and join forms, while single sign-on
 * is on (`docs/agents/sso.md`): signed in, it says the team will be linked to
 * the account, so nobody is surprised to find it there next time; signed out,
 * on the join screen of an invitation, it offers to sign in first, and the
 * invitation is remembered across the sign-in (`rememberInviteForSso`).
 * Nothing at all when single sign-on is off, or while a sign-out that failed
 * stands (`signOutFailed`): nothing is linked then.
 */

interface Props {
  /** The join screen's invitation: offering to sign in needs one to come back to. */
  invite?: object | null;
}

const SsoLinkHint: React.FC<Props> = ({ invite = null }) => {
  const { t } = useTranslation();
  const sso = useSso();
  if (!sso.loaded || !sso.enabled) return null;
  // A sign-out that failed: App links nothing to that person now, so the
  // form promises nothing (the panel says the sign-out failed).
  if (sso.user && sso.signOutFailed) return null;

  if (sso.user) {
    return (
      <p className="mt-4 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
        <span className="material-symbols-outlined text-base! leading-4! shrink-0 text-slate-500" aria-hidden="true">key</span>
        <span className="min-w-0 wrap-break-word">{t('login.sso.willLink', { name: sso.user.name ?? sso.user.email ?? sso.providerName })}</span>
      </p>
    );
  }

  if (!invite) return null;
  return (
    <a
      href={ssoSignInHref()}
      onClick={() => {
        allowAutomaticSignInAgain();
        rememberInviteForSso(invite);
      }}
      className="mt-4 self-center inline-flex items-center gap-1.5 rounded-md px-1 text-sm font-semibold text-indigo-700 hover:text-indigo-800 hover:underline underline-offset-2"
    >
      <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">key</span>
      {t('login.sso.joinSignIn', { provider: sso.providerName })}
    </a>
  );
};

export default SsoLinkHint;
