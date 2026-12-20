import type { Notice } from '../../i18n/notice';

/**
 * A settings card's save, as the page's banners say it (SuperAdmin): `null`
 * clears them as a save starts, then its failure, or its success.
 */
export type SaveOutcome = { error: Exclude<Notice, null> } | { success: Exclude<Notice, null> } | null;

/**
 * What a refused super-admin call says, as the console's other cards say it:
 * the console session (401), the rate limit (429, with the wait the server
 * gave), or nothing, for the caller's own sentence. Reads the body only for a
 * 429, so a caller can still read a 400's code.
 */
export const consoleRefusal = async (response: Response): Promise<Exclude<Notice, null> | null> => {
  if (response.status === 401) return { key: 'admin.notice.sessionExpired' };
  if (response.status !== 429) return null;
  const data = (await response.json().catch(() => null)) as { retryAfter?: unknown } | null;
  return data?.retryAfter
    ? { key: 'login.superAdmin.tooManyAttemptsRetryIn', params: { retryAfter: String(data.retryAfter) } }
    : { key: 'login.superAdmin.tooManyAttemptsLater' };
};
