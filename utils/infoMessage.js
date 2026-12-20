/**
 * The info banner, written once for the server and the console.
 *
 * The super admin writes it (`/api/super-admin/info-message`) and every
 * visitor reads it (`/api/info-message`), anonymous ones included: the login
 * screen and the dashboard draw it as text. The route stored whatever the body
 * held, so an object would have reached those screens as a React child (and
 * stopped them for everyone), and a megabyte of text was served to each
 * visitor. A banner is a string, at most this many UTF-16 code units — what
 * the console's `maxLength` counts.
 */
export const INFO_MESSAGE_MAX_LENGTH = 2000;

export const INVALID_INFO_MESSAGE_ERROR = 'invalid_info_message';

/**
 * `{ ok: true, message }` — `''` when the banner is cleared, which an absent
 * or null value also means — or `{ ok: false }`. The text is kept as typed.
 */
export const parseInfoMessage = (value) => {
  if (value === undefined || value === null) return { ok: true, message: '' };
  if (typeof value !== 'string' || value.length > INFO_MESSAGE_MAX_LENGTH) return { ok: false };
  return { ok: true, message: value };
};

/**
 * The banner `/api/info-message` serves, whatever the row holds: its text, or
 * `''` when it holds none. Only this release's save checks what it stores; a
 * banner saved before it (the previous route stored any JSON, and the previous
 * console's field had no bound) or by a pod of the previous release during a
 * rolling update is read here too. A longer text is served cut to the bound,
 * never inside a character: the console reads the same route, so it shows
 * what visitors see.
 */
export const servedInfoMessage = (value) => {
  if (typeof value !== 'string') return '';
  if (value.length <= INFO_MESSAGE_MAX_LENGTH) return value;
  const last = value.charCodeAt(INFO_MESSAGE_MAX_LENGTH - 1);
  // A high surrogate there is half of a character the bound would cut in two.
  const end = last >= 0xd800 && last <= 0xdbff ? INFO_MESSAGE_MAX_LENGTH - 1 : INFO_MESSAGE_MAX_LENGTH;
  return value.slice(0, end);
};

/**
 * The banner of an answer of `/api/info-message`, as the screens that draw it
 * read it (the login screen, the dashboard, the console's card): the route's
 * own rule, applied again by the reader. The route serves text, but a reader
 * does not take the wire's word for it: an answer of another shape (a pod
 * older than the route's rule, a gateway's own JSON) put an object into
 * React's children, which stopped the login screen for every visitor.
 */
export const infoMessageOfAnswer = (data) =>
  servedInfoMessage(data !== null && typeof data === 'object' && !Array.isArray(data) ? data.infoMessage : undefined);
