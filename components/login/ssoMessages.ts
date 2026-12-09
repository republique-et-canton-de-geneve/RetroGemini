import type { MessageKey } from '../../i18n/translate';
import { SsoRequestError } from '../../services/ssoService';

/**
 * The message of a refused `/api/auth/oidc/enter`, by the route's code: the
 * single sign-on panel's and the team list's, which open linked teams alike
 * (`docs/agents/sso.md`).
 */
export const enterErrorKey = (err: unknown): MessageKey => {
  const code = err instanceof SsoRequestError ? err.code : '';
  if (code === 'sso_link_revoked') return 'login.sso.status.revoked';
  if (code === 'sso_member_removed') return 'login.sso.status.memberRemoved';
  return 'login.sso.enterFailed';
};
