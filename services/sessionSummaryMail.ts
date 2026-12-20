import { appFetch } from './publicPath';
import { dataService } from './dataService';

/**
 * The summary e-mail, as the screens ask it (docs/agents/export-share.md):
 * whether this server can send one, and the sending itself. The team
 * credential this tab holds goes in the body, as for the invitation mail. The
 * request names the session and the members by id: the server builds the mail.
 */

export type SummarySessionType = 'retrospective' | 'healthcheck';

/** What a send answered: how many mails left, or why none did (the route's code, or `network`). */
export type SummaryMailResult =
  | { ok: true; sent: number; failed: number; skipped: number }
  | { ok: false; error: string };

const credentials = () => ({
  password: dataService.getAuthenticatedPassword() ?? undefined,
  sessionToken: dataService.getSessionToken() ?? undefined
});

const post = (path: string, body: object) =>
  appFetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0);

/**
 * Whether the screens offer the summary e-mail: this server has SMTP. False
 * whenever that cannot be told (a pod of the previous release, which does not
 * know the route, or a dropped connection): the control is then not offered.
 */
export const summaryMailAvailable = async (teamId: string): Promise<boolean> => {
  try {
    const response = await post(`/api/team/${encodeURIComponent(teamId)}/session-summary/status`, credentials());
    if (!response.ok) return false;
    const body = await response.json();
    return body?.email === true;
  } catch {
    return false;
  }
};

/** Sends the summary of a session to the members `recipientIds` names. Never throws. */
export const sendSummaryMail = async ({
  teamId,
  sessionType,
  sessionId,
  memberId,
  recipientIds,
  language
}: {
  teamId: string;
  sessionType: SummarySessionType;
  sessionId: string;
  memberId: string;
  recipientIds: string[];
  language: string;
}): Promise<SummaryMailResult> => {
  let response: Response;
  try {
    response = await post(`/api/team/${encodeURIComponent(teamId)}/session-summary/email`, {
      ...credentials(),
      sessionType,
      sessionId,
      memberId,
      recipientIds,
      language
    });
  } catch {
    return { ok: false, error: 'network' };
  }
  // A pod of the previous release answers the route with the application's
  // page: no JSON, and a failure like any other.
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    return { ok: false, error: typeof body?.error === 'string' ? body.error : response.status === 429 ? 'too_many_summaries' : 'failed' };
  }
  return { ok: true, sent: count(body?.sent), failed: count(body?.failed), skipped: count(body?.skipped) };
};
