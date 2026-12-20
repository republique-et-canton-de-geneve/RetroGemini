/**
 * What the AI assistant's address and key are, written once for the server and
 * the console (like `jira.js`).
 *
 * ## The address
 *
 * The server sends retrospective content, and the key, to
 * `<address>/chat/completions` (`server/services/aiService.js`), so an address
 * is an http or https URL the server can call, at most 2048 characters. It
 * carries no user name or password (the console shows it and the audit trail
 * records it), and no query or fragment: the path is appended to it, and would
 * land inside them. Any host is allowed and plain http too: an internal LLM is
 * often on a private name without TLS, and decision D20 (HARDENING_STATUS.md)
 * keeps the host unrestricted. `parseJiraBaseUrl` is not reused for that
 * reason: it accepts plain http on the loopback interface only.
 *
 * ## The key
 *
 * Write-only (the console never reads it back) and sent in an
 * `Authorization: Bearer` header, so a key is visible ASCII without spaces —
 * anything else could not travel in that header — and at most 4096
 * characters, the bound a Jira token has.
 *
 * ## Where a key may go
 *
 * A key saved for one server is never sent to another one on a request that
 * does not carry it again: `aiApiOrigin` is what the routes compare. Otherwise
 * whoever holds the console's credential could point the address at a host of
 * theirs and press Test, and the write-only key would arrive there.
 */

export const AI_API_URL_MAX_LENGTH = 2048;
export const AI_API_KEY_MAX_LENGTH = 4096;
export const AI_MODEL_MAX_LENGTH = 200;

export const INVALID_AI_API_URL_ERROR = 'invalid_ai_api_url';
export const INVALID_AI_API_KEY_ERROR = 'invalid_ai_api_key';
export const AI_API_KEY_REQUIRED_ERROR = 'ai_api_key_required';

// Whitespace or a control character anywhere: `new URL` would quietly drop a
// tab or a line break inside the address, and the stored text would keep it.
// eslint-disable-next-line no-control-regex -- control characters are exactly what is refused
const URL_REFUSED_CHARACTERS = /[\s\u0000-\u001f\u007f]/;
const KEY_PATTERN = /^[\x21-\x7e]+$/;

/**
 * The address trimmed, `''` when absent or blank, or `null` when it is not one
 * the server may call.
 */
export const parseAiApiUrl = (value) => {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.length > AI_API_URL_MAX_LENGTH || URL_REFUSED_CHARACTERS.test(trimmed)) return null;
  if (trimmed.includes('?') || trimmed.includes('#')) return null;
  let url;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password || !url.hostname) return null;
  return trimmed;
};

/** The key trimmed, or `null` when it is not one (blank included). */
export const parseAiApiKey = (value) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > AI_API_KEY_MAX_LENGTH || !KEY_PATTERN.test(trimmed)) return null;
  return trimmed;
};

/** The scheme, host and port an address sends a key to, or `null` for no address. */
export const aiApiOrigin = (value) => {
  const url = parseAiApiUrl(value);
  if (!url) return null;
  return new URL(url).origin;
};
