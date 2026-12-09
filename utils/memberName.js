/**
 * A member's name as the person types it for themselves, written once for the
 * server and the screens (like `emailAddress.js`): the rename route
 * (`server/routes/teamMemberNameRoutes.js`) judges with it, the field that
 * sends it (`components/common/OwnNameForm.tsx`) says the same thing before
 * anything is sent, and the company directory's search
 * (`server/services/directoryService.js`) cleans the names it returns with it. `vitest.config.ts` measures `utils/**` on both extensions,
 * so it sits inside the coverage gate. AGENTS.md, *Avatars*, "Your own name".
 *
 * A name is drawn in every participant's panel, on every card the person
 * wrote and in every list of the team, so the rule cleans what a paste leaves
 * behind and refuses what cannot be a name:
 *
 *  - every run of whitespace (a tab, a line break, a no-break space) becomes
 *    one space, and the ends are trimmed;
 *  - what draws nothing or reorders the text around it is dropped: control
 *    characters, the bidirectional marks, embeddings, overrides and isolates
 *    (one of them made "Ada" read as another name), the byte order mark, and
 *    half a character (a lone surrogate, which no font can draw);
 *  - an accented letter is stored in one spelling (Unicode NFC), whichever
 *    way the keyboard composed it, so two people never hold "José" twice;
 *  - what is left must hold something, and at most `MEMBER_NAME_MAX_LENGTH`
 *    characters counted as the field's `maxLength` counts them (UTF-16
 *    units), so the server never refuses a name the field let through.
 */

export const MEMBER_NAME_MAX_LENGTH = 60;

// Whitespace a paste carries inside a name. Each becomes a space, so two
// words never run together. NEL (U+0085) is the one JavaScript's `\s` misses.
const isSpacingControl = (codePoint) => (codePoint >= 0x09 && codePoint <= 0x0d) || codePoint === 0x85;

const isDropped = (codePoint) =>
  codePoint <= 0x1f // C0 controls
  || (codePoint >= 0x7f && codePoint <= 0x9f) // DEL and the C1 controls
  || codePoint === 0x061c // Arabic letter mark
  || codePoint === 0x200e || codePoint === 0x200f // left-to-right and right-to-left marks
  || (codePoint >= 0x202a && codePoint <= 0x202e) // embeddings and overrides
  || (codePoint >= 0x2066 && codePoint <= 0x2069) // isolates
  || codePoint === 0xfeff // byte order mark
  || (codePoint >= 0xd800 && codePoint <= 0xdfff); // a lone surrogate

/**
 * `{ ok: true, name }` with the name to store, or `{ ok: false, reason }` with
 * `reason` `'empty'` (nothing a name is made of, or not text at all) or
 * `'too_long'`.
 *
 * @param {unknown} value
 * @returns {{ ok: true, name: string } | { ok: false, reason: 'empty' | 'too_long' }}
 */
export const cleanMemberName = (value) => {
  if (typeof value !== 'string') return { ok: false, reason: 'empty' };
  let kept = '';
  // By code point: a pair of surrogates comes out whole, a lone one alone.
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (isSpacingControl(codePoint)) kept += ' ';
    else if (!isDropped(codePoint)) kept += character;
  }
  const name = kept.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!name) return { ok: false, reason: 'empty' };
  if (name.length > MEMBER_NAME_MAX_LENGTH) return { ok: false, reason: 'too_long' };
  return { ok: true, name };
};

/**
 * Two names are one when their keys are equal: case, spacing and the spelling
 * of accents aside. The participants panel tells people apart by
 * `trim().toLowerCase()` (sessionRoster.ts → `sessionParticipants`); two
 * names that panel would take for one always share a key here. The rename
 * refuses a name another member holds, archived members included (a session
 * never drops a participant), so a name it accepts never hides another member
 * of the team from that panel.
 *
 * @param {unknown} name
 * @returns {string}
 */
export const memberNameKey = (name) =>
  typeof name === 'string' ? name.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase() : '';

/**
 * True when a member other than `memberId` already holds `name`, a
 * facilitator included. Reads the roster as data: an entry that is not a row
 * with a string name holds no name.
 *
 * @param {unknown} members
 * @param {string} memberId
 * @param {string} name
 * @returns {boolean}
 */
export const isMemberNameTaken = (members, memberId, name) => {
  const key = memberNameKey(name);
  if (!key || !Array.isArray(members)) return false;
  return members.some((member) =>
    member !== null
    && typeof member === 'object'
    && member.id !== memberId
    && typeof member.name === 'string'
    && memberNameKey(member.name) === key
  );
};

/**
 * True when `value` is a rename's date: a positive whole number of
 * milliseconds the server's clock gave (`nameAt`).
 *
 * @param {unknown} value
 * @returns {value is number}
 */
export const isNameTime = (value) => Number.isSafeInteger(value) && value > 0;

/**
 * The name a session lists for a participant who is also on the team, and its
 * date: the team record's, as the retrospective screen has always put it on
 * the first state it receives (a rename made on the Dashboard), unless the
 * session's copy was renamed later than the record this screen holds. That
 * copy is the rename route's (its live-session patch dates it), and a record
 * cached before the rename would put the old name back on everyone's screen.
 *
 * The winner's date goes with its name, and none when it has none, so the
 * copy and the record agree: the roster merge then leaves the copy as it is
 * (sessionRoster.ts), and the server can vouch for the pair against the
 * record (`server/services/participantNameGuard.js`). Spread it over the
 * copy: `{ ...participant, ...reconciledNameAndDate(participant, member) }`.
 *
 * @param {{ name: string, nameAt?: unknown }} participant
 * @param {{ name: string, nameAt?: unknown }} member
 * @returns {{ name: string, nameAt?: number }}
 */
export const reconciledNameAndDate = (participant, member) => {
  const listedAt = isNameTime(participant.nameAt) ? participant.nameAt : 0;
  const recordAt = isNameTime(member.nameAt) ? member.nameAt : 0;
  if (listedAt > recordAt) return { name: participant.name, nameAt: listedAt };
  return recordAt > 0 ? { name: member.name, nameAt: recordAt } : { name: member.name };
};
