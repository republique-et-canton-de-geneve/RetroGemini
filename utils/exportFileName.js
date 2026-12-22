/**
 * The name a downloaded file is saved under (docs/agents/export-share.md):
 * the session's name and date, `Sprint-42-retro_20.12.2026.md`, safe on every
 * file system a reader may save it to.
 *
 *  - Windows refuses `< > : " / \ | ? *` and control characters, a name that
 *    ends with a dot or a space, and the device names (`CON`, `NUL`, `COM1`…)
 *    whatever their extension; macOS refuses `:` and Linux `/`. Each of those
 *    characters becomes a dash, and a device name gets a leading underscore.
 *  - Invisible format characters go: a right-to-left override would show
 *    `retro_dm.exe` as something else.
 *  - A leading dot would hide the file; leading and trailing dots and dashes go.
 *  - Spaces become dashes, which nothing has to quote.
 *  - The name is cut at 150 bytes of UTF-8 (file systems count bytes, 255 at
 *    most), never inside a character.
 */

const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
const UNSAFE = /[<>:"/\\|?*]/g;
const DEVICE_NAME = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/i;
const MAX_BYTES = 150;

const utf8Length = (character) => {
  const point = character.codePointAt(0) ?? 0;
  if (point < 0x80) return 1;
  if (point < 0x800) return 2;
  if (point < 0x10000) return 3;
  return 4;
};

/** @param {unknown} value */
const segment = (value) =>
  String(value ?? '')
    .normalize('NFC')
    .replace(/\s+/g, '-')
    .replace(INVISIBLE, '')
    .replace(UNSAFE, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');

/** @param {string} text */
const cutToBytes = (text) => {
  let bytes = 0;
  let cut = '';
  for (const character of text) {
    const size = utf8Length(character);
    if (bytes + size > MAX_BYTES) break;
    bytes += size;
    cut += character;
  }
  return cut;
};

/**
 * @param {{ name?: unknown, date?: unknown, extension: string, fallback?: string }} parts
 *   `fallback` names the file when `name` leaves nothing (an empty or all-symbol name).
 * @returns {string}
 */
export const exportFileName = ({ name, date, extension, fallback = 'export' }) => {
  const stem = segment(name) || segment(fallback) || 'export';
  let base = cutToBytes([stem, segment(date)].filter(Boolean).join('_')).replace(/[-._]+$/, '');
  if (!base) base = 'export';
  if (DEVICE_NAME.test(base.split('.')[0])) base = `_${base}`;
  return `${base}.${extension}`;
};
