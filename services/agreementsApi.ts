import type { Team, TeamAgreement } from '../types';
import { readAgreements } from '../utils/agreements.js';

/**
 * The client side of the team agreement routes
 * (server/routes/teamAgreementRoutes.js, docs/agents/agreements.md). One call
 * per gesture; the answer is the whole list as stored, which replaces the
 * cached team's copy, so a screen that opens later shows it.
 */

export type AgreementAction = 'add' | 'edit' | 'archive' | 'restore' | 'delete';

/** What went wrong, as a screen says it. */
export type AgreementWriteError = 'limit' | 'forbidden' | 'failed';

export type AgreementWriteResult =
  | { ok: true; agreements: TeamAgreement[]; agreement?: TeamAgreement }
  | { ok: false; error: AgreementWriteError };

// The route's own answers come from a pod that serves it, and are final; any
// other failure (an older pod's HTML 404, a network error) is retried across a
// rolling update by `postAcrossRolloutFor`.
const FINAL_REFUSALS = new Set([
  'invalid_text',
  'invalid_request',
  'invalid_agreement',
  'agreements_forbidden',
  'agreement_not_found',
  'agreements_limit'
]);

/**
 * The id one add carries on every send (`req_` and 16 url-safe characters):
 * `postAcrossRolloutFor` re-sends a write whose answer it lost, which may
 * follow one the server made, and the route makes an add once per id.
 */
export const newAgreementRequestId = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const base64 = btoa(String.fromCharCode(...bytes));
  return `req_${base64.replace(/\+/g, '-').replace(/\//g, '_')}`;
};

export interface AgreementApiDeps {
  getAuthenticatedTeam: () => Team | null;
  hasTeamCredentials: () => boolean;
  postAcrossRolloutFor: <T>(
    endpoint: string,
    body: Record<string, unknown>,
    isFinal: (error: string) => boolean
  ) => Promise<{ data: T | null; error: string | null }>;
}

export const writeTeamAgreements = async (
  action: AgreementAction,
  body: Record<string, unknown>,
  deps: AgreementApiDeps
): Promise<AgreementWriteResult> => {
  const team = deps.getAuthenticatedTeam();
  if (!team || !deps.hasTeamCredentials()) return { ok: false, error: 'failed' };
  const teamId = team.id;

  const sent = action === 'add' && body.requestId === undefined ? { ...body, requestId: newAgreementRequestId() } : body;
  const { data, error } = await deps.postAcrossRolloutFor<{ agreements?: unknown; agreement?: TeamAgreement }>(
    `/api/team/${teamId}/agreements/${action}`,
    sent,
    (code) => FINAL_REFUSALS.has(code)
  );
  if (error === 'agreements_limit') return { ok: false, error: 'limit' };
  if (error === 'agreements_forbidden') return { ok: false, error: 'forbidden' };
  if (error || !data || !Array.isArray(data.agreements)) {
    if (error) console.warn(`[agreements] Failed to ${action} an agreement`, error);
    return { ok: false, error: 'failed' };
  }

  const agreements = readAgreements(data.agreements) as TeamAgreement[];
  // Signed out, or another team logged in, while the write ran: the answer is
  // not this cache's.
  const current = deps.getAuthenticatedTeam();
  if (current && current.id === teamId) current.agreements = agreements;
  return { ok: true, agreements, ...(data.agreement ? { agreement: data.agreement } : {}) };
};
