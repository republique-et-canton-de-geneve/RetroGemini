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
