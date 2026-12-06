import { describe, it, expect } from 'vitest';
import {
  MEMBER_NAME_MAX_LENGTH,
  cleanMemberName,
  isMemberNameTaken,
  isNameTime,
  memberNameKey,
  reconciledNameAndDate
} from '../utils/memberName.js';

/**
 * A member's name as a person types it for themselves (AGENTS.md, *Avatars*,
 * "Your own name"): one rule for the rename route and the field that sends it.
 */
describe('cleanMemberName', () => {
  it('trims, joins every run of spaces into one, and keeps letters of any script', () => {
    expect(cleanMemberName('  Ada   Lovelace ')).toEqual({ ok: true, name: 'Ada Lovelace' });
    expect(cleanMemberName('Zoë\u00a0Müller')).toEqual({ ok: true, name: 'Zoë Müller' });
    expect(cleanMemberName('Łukasz 李雷 👩🏽‍💻')).toEqual({ ok: true, name: 'Łukasz 李雷 👩🏽‍💻' });
  });

  it('turns the line breaks and tabs of a paste into spaces', () => {
    expect(cleanMemberName('Ada\tLovelace\r\nKing\u0085Byron')).toEqual({ ok: true, name: 'Ada Lovelace King Byron' });
  });

  // A name is drawn in every participant's panel: a control character draws
  // nothing, and a direction override reorders what follows it, so a name
  // could read as another one.
  it('drops what draws nothing or reorders the text around it', () => {
    const name = `A\u0000d\u0007a\u007f\u0090 \u202eLove\u202clace\u2066\u2069\u200e\u200f\u061c\ufeff`;
    expect(cleanMemberName(name)).toEqual({ ok: true, name: 'Ada Lovelace' });
  });

  it('drops half a character (a lone surrogate) and keeps whole ones', () => {
    expect(cleanMemberName('Ada\ud83d')).toEqual({ ok: true, name: 'Ada' });
    expect(cleanMemberName('\ude00Ada')).toEqual({ ok: true, name: 'Ada' });
    expect(cleanMemberName('Ada 😀')).toEqual({ ok: true, name: 'Ada 😀' });
  });

  it('stores one spelling of an accented letter, whichever way it was typed', () => {
    const decomposed = 'José';
    expect(cleanMemberName(decomposed)).toEqual({ ok: true, name: 'José' });
    expect(cleanMemberName(decomposed).ok && cleanMemberName(decomposed)).toEqual(cleanMemberName('José'));
  });

  it('refuses a name that is empty once cleaned', () => {
    expect(cleanMemberName('')).toEqual({ ok: false, reason: 'empty' });
    expect(cleanMemberName('   \t ')).toEqual({ ok: false, reason: 'empty' });
    expect(cleanMemberName('\u202e\u0000')).toEqual({ ok: false, reason: 'empty' });
  });

  it('refuses what is not text', () => {
    for (const value of [undefined, null, 42, ['Ada'], { name: 'Ada' }]) {
      expect(cleanMemberName(value)).toEqual({ ok: false, reason: 'empty' });
    }
  });

  // Counted like the field's maxLength (UTF-16 units), so the server never
  // refuses a name the field let through.
  it(`refuses a name longer than ${MEMBER_NAME_MAX_LENGTH} characters once cleaned, as the field counts them`, () => {
    const longest = 'a'.repeat(MEMBER_NAME_MAX_LENGTH);
    expect(cleanMemberName(longest)).toEqual({ ok: true, name: longest });
    expect(cleanMemberName(`  ${longest}  `)).toEqual({ ok: true, name: longest });
    expect(cleanMemberName(`${longest}b`)).toEqual({ ok: false, reason: 'too_long' });
  });
});

describe('isMemberNameTaken', () => {
  const members = [
    { id: 'fac', name: 'Facilitator', role: 'facilitator' },
    { id: 'p1', name: 'Ada', role: 'participant' },
    { id: 'p2', name: '  Grace   Hopper ', role: 'participant' }
  ];

  // The participants panel lists each name once: a second person under a name
  // already listed would vanish from it.
  it('finds a name another member holds, whatever its case and spacing', () => {
    expect(isMemberNameTaken(members, 'p1', 'grace hopper')).toBe(true);
    expect(isMemberNameTaken(members, 'p2', 'ADA')).toBe(true);
  });

  it('counts a facilitator\'s name as taken', () => {
    expect(isMemberNameTaken(members, 'p1', 'facilitator')).toBe(true);
  });

  it('never counts the person\'s own name, so a change of case is a rename', () => {
    expect(isMemberNameTaken(members, 'p1', 'ada')).toBe(false);
  });

  it('reads the roster as data', () => {
    expect(isMemberNameTaken([null, 'Ada', { id: 'x' }, { id: 'y', name: 7 }] as never, 'p1', 'Ada')).toBe(false);
    expect(isMemberNameTaken(undefined as never, 'p1', 'Ada')).toBe(false);
  });
});

describe('memberNameKey', () => {
  it('compares names the way the participants panel tells people apart, and more strictly', () => {
    expect(memberNameKey(' José  Ramos ')).toBe(memberNameKey('josé ramos'));
    expect(memberNameKey(undefined as never)).toBe('');
  });
});

describe('isNameTime', () => {
  it('accepts a positive whole number of milliseconds, and nothing else', () => {
    expect(isNameTime(1)).toBe(true);
    expect(isNameTime(Date.now())).toBe(true);
    for (const value of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, Number.NaN, '1', null, undefined]) {
      expect(isNameTime(value)).toBe(false);
    }
  });
});

/**
 * The retrospective screen puts the team record's names on the participants
 * of the first state it receives (a rename made on the Dashboard). A record
 * cached before a person renamed themselves must not put their old name back.
 * The winner's date goes with its name: a copy that took the record's name but
 * kept its own older date would be put right again by the roster merge, one
 * more write, and the server would drop that date (participantNameGuard.js).
 */
describe('reconciledNameAndDate', () => {
  it("takes the team record's name and date when the session copy is not renamed later", () => {
    expect(reconciledNameAndDate({ name: 'Old' }, { name: 'Record' })).toEqual({ name: 'Record' });
    expect(reconciledNameAndDate({ name: 'Old' }, { name: 'Record', nameAt: 9 })).toEqual({ name: 'Record', nameAt: 9 });
    expect(reconciledNameAndDate({ name: 'Old', nameAt: 5 }, { name: 'Record', nameAt: 5 })).toEqual({ name: 'Record', nameAt: 5 });
    expect(reconciledNameAndDate({ name: 'Old', nameAt: 5 }, { name: 'Record', nameAt: 9 })).toEqual({ name: 'Record', nameAt: 9 });
  });

  it("keeps the session's name and date when it was renamed after the record this screen holds", () => {
    expect(reconciledNameAndDate({ name: 'New', nameAt: 9 }, { name: 'Old', nameAt: 5 })).toEqual({ name: 'New', nameAt: 9 });
    expect(reconciledNameAndDate({ name: 'New', nameAt: 9 }, { name: 'Old' })).toEqual({ name: 'New', nameAt: 9 });
  });

  it('ignores a date that is not one', () => {
    expect(reconciledNameAndDate({ name: 'New', nameAt: '9' } as never, { name: 'Record' })).toEqual({ name: 'Record' });
    expect(reconciledNameAndDate({ name: 'New', nameAt: 9 }, { name: 'Record', nameAt: 'x' } as never)).toEqual({ name: 'New', nameAt: 9 });
  });
});
