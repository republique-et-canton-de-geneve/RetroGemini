import { appFetch } from '../../services/publicPath';
import type { Notice } from '../../i18n/notice';
import type { MessageKey } from '../../i18n/translate';

/**
 * The console's calls for the AI settings (docs/agents/api.md, the AI rows).
 *
 * The key is write-only: the read answers `apiKeySet`, never the key, and a
 * save sends `apiKey` only to replace the key (a string) or remove it (`null`).
 * Left out, the stored key is kept.
 *
 * During a rolling update this console can reach a pod of the previous release,
 * whose saves (`/update-ai-settings`, `/test-ai` with a form) replace the
 * settings whole and erase a key they are not sent. So this console never
 * calls them: it saves through `/ai-settings/save`, which such a pod answers
 * with Express's HTML 404 — nothing runs — and which is retried across the
 * rollout window, and it tests with the credential alone, which tests the
 * stored settings on either pod and saves nothing. A previous pod's read still
 * carries the key: only whether there is one is kept, never its value.
 */

export interface AiSettingsView {
  enabled: boolean;
  apiUrl: string;
  model: string;
  allowSelfSignedCerts: boolean;
  /** Whether a key is stored. The key itself never reaches the console. */
  apiKeySet: boolean;
}

/** Each field sent is set, each one left out is kept. `apiKey`: a key replaces, `null` removes. */
export interface AiSettingsChange {
  enabled?: boolean;
  apiUrl?: string;
  model?: string;
  allowSelfSignedCerts?: boolean;
  apiKey?: string | null;
}

export const AI_SETTINGS_READ_PATH = '/api/super-admin/ai-settings';
export const AI_SETTINGS_SAVE_PATH = '/api/super-admin/ai-settings/save';
export const AI_TEST_PATH = '/api/super-admin/test-ai';

// Discriminated by a string: this project does not compile with
// strictNullChecks, under which a boolean `ok` would not narrow.
export type AiResult<T> =
  | { status: 'ok'; data: T }
  | { status: 'failed'; notice: Exclude<Notice, null>; code: string | null };

/** The settings an answer carries, from a pod of this release or of the previous one; `null` when it carries none. */
export const readAiSettings = (data: unknown): AiSettingsView | null => {
  if (!data || typeof data !== 'object') return null;
  const ai = (data as { ai?: unknown }).ai;
  if (!ai || typeof ai !== 'object') return null;
  const value = ai as Record<string, unknown>;
  return {
    enabled: value.enabled === true,
    apiUrl: typeof value.apiUrl === 'string' ? value.apiUrl : '',
    model: typeof value.model === 'string' ? value.model : '',
    allowSelfSignedCerts: value.allowSelfSignedCerts === true,
    // A previous pod sends the key itself: whether it is there is all that is read.
    apiKeySet: value.apiKeySet === true || (typeof value.apiKey === 'string' && value.apiKey !== '')
  };
};

// What each refusal says, in the console's words.
const SAVE_NOTICES: Record<string, MessageKey> = {
  invalid_ai_api_url: 'admin.ai.urlInvalid',
  invalid_ai_api_key: 'admin.ai.keyInvalid',
  ai_api_key_required: 'admin.ai.keyRequired'
};

// The rolling-update window, as in jiraService.ts: 0.5 + 1 + 2 + 4 seconds,
// long enough for the old pods to drain, short enough to report a server
// that really does not serve the route.
const ROLLOUT_RETRIES = 4;
const rolloutDelayMs = (attempt: number) => 500 * 2 ** attempt;

type Answer = { response: Response; data: Record<string, unknown> | null };

const post = async (path: string, sessionToken: string, body: Record<string, unknown>): Promise<Answer> => {
  const response = await appFetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionToken, ...body })
  });
  const data = await response.json().catch(() => null) as unknown;
  return { response, data: data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : null };
};

// What a refused call says when no route-specific sentence applies.
const refusal = ({ response, data }: Answer, fallback: MessageKey): Exclude<Notice, null> => {
  if (response.status === 401) return { key: 'admin.notice.sessionExpired' };
  if (response.status === 429) {
    return data?.retryAfter
      ? { key: 'login.superAdmin.tooManyAttemptsRetryIn', params: { retryAfter: String(data.retryAfter) } }
      : { key: 'login.superAdmin.tooManyAttemptsLater' };
  }
  return { key: fallback };
};

const codeOf = (answer: Answer): string | null => (typeof answer.data?.error === 'string' ? answer.data.error : null);

export const loadAiSettings = async (sessionToken: string): Promise<AiResult<AiSettingsView>> => {
  try {
    const answer = await post(AI_SETTINGS_READ_PATH, sessionToken, {});
    const settings = answer.response.ok ? readAiSettings(answer.data) : null;
    if (settings) return { status: 'ok', data: settings };
    return { status: 'failed', notice: refusal(answer, 'admin.ai.loadFailed'), code: codeOf(answer) };
  } catch {
    return { status: 'failed', notice: { key: 'admin.ai.loadFailed' }, code: null };
  }
};

/**
 * Saves `change` and answers the settings now stored. A pod that does not
 * serve the route yet (an HTML 404, nothing ran) is retried across the
 * rollout window; a refusal of the route itself is final.
 */
export const saveAiSettings = async (sessionToken: string, change: AiSettingsChange): Promise<AiResult<AiSettingsView>> => {
  for (let attempt = 0; ; attempt += 1) {
    let answer: Answer;
    try {
      answer = await post(AI_SETTINGS_SAVE_PATH, sessionToken, { ...change });
    } catch (err) {
      return { status: 'failed', notice: err instanceof Error && err.message ? { raw: err.message } : { key: 'admin.ai.saveFailed' }, code: null };
    }
    const olderPod = answer.response.status === 404 && !answer.data;
    if (olderPod && attempt < ROLLOUT_RETRIES) {
      await new Promise(resolve => setTimeout(resolve, rolloutDelayMs(attempt)));
      continue;
    }
    if (olderPod) return { status: 'failed', notice: { key: 'admin.ai.serverUpdating' }, code: null };
    const settings = answer.response.ok ? readAiSettings(answer.data) : null;
    if (settings) return { status: 'ok', data: settings };
    const code = codeOf(answer);
    const key = code && Object.prototype.hasOwnProperty.call(SAVE_NOTICES, code) ? SAVE_NOTICES[code] : null;
    return { status: 'failed', notice: key ? { key } : refusal(answer, 'admin.ai.saveFailed'), code };
  }
};

/** Tests the stored settings: the credential alone, so no pod saves anything. */
export const testAiSettings = async (sessionToken: string): Promise<AiResult<{ response: string }>> => {
  try {
    const answer = await post(AI_TEST_PATH, sessionToken, {});
    if (answer.response.ok) return { status: 'ok', data: { response: String(answer.data?.response ?? '') } };
    const code = codeOf(answer);
    if (answer.response.status === 401 || answer.response.status === 429) {
      return { status: 'failed', notice: refusal(answer, 'errors.connectionFailed'), code };
    }
    if (code === 'ai_not_configured') return { status: 'failed', notice: { key: 'errors.aiNotConfigured' }, code };
    // The upstream's own detail, as the route gives it to the console (a
    // sentence the server is known to send is translated, i18n/errorMessages.ts).
    if (typeof answer.data?.message === 'string' && answer.data.message) {
      return { status: 'failed', notice: { raw: answer.data.message }, code };
    }
    return { status: 'failed', notice: { key: 'errors.connectionFailed' }, code };
  } catch (err) {
    return { status: 'failed', notice: err instanceof Error && err.message ? { raw: err.message } : { key: 'errors.connectionFailed' }, code: null };
  }
};
