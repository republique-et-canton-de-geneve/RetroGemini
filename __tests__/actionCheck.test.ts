import { describe, expect, it } from 'vitest';
import {
  ACTION_CHECK_REASON_MAX_LENGTH,
  ACTION_CHECK_VERDICTS,
  actionTextKey,
  currentActionCheck,
  isActionCheckVerdict,
  normaliseActionText,
  readActionCheck
} from '../utils/actionCheck.js';

// The rules the server and every screen read the AI's check of an action with
// (49.0). The key travels in the session: a screen that hashed differently
// from the server would see no verdict for any text, so its values are pinned
// here, from the published FNV-1a test vectors and from Python's UTF-8 bytes.

describe('the three verdicts', () => {
  it('are concrete, vague and not an action, in that order', () => {
    expect(ACTION_CHECK_VERDICTS).toEqual(['concrete', 'vague', 'not_an_action']);
    expect(Object.isFrozen(ACTION_CHECK_VERDICTS)).toBe(true);
  });

  it('accepts only those three words, never a key of Object.prototype', () => {
    for (const verdict of ACTION_CHECK_VERDICTS) expect(isActionCheckVerdict(verdict)).toBe(true);
    for (const other of ['Concrete', 'pending', '', '__proto__', 'toString', null, undefined, 1, {}, []]) {
      expect(isActionCheckVerdict(other)).toBe(false);
    }
  });
});

describe('the text a verdict belongs to', () => {
  it('reads the text trimmed, with its spaces collapsed and its accents composed', () => {
    expect(normaliseActionText('  Faire   un\tpoint \n')).toBe('Faire un point');
    // "é" written as e + combining acute is the same text as the composed "é".
    expect(normaliseActionText('équipe')).toBe('équipe');
    for (const notText of [null, undefined, 42, {}, []]) expect(normaliseActionText(notText)).toBe('');
  });

  it('keys a text by the FNV-1a hash of its UTF-8 bytes, eight hex digits', () => {
    expect(actionTextKey('')).toBe('811c9dc5');
    expect(actionTextKey('a')).toBe('e40c292c');
    expect(actionTextKey('foobar')).toBe('bf9cf968');
    expect(actionTextKey("Faire un point avec l'équipe ✓")).toBe('16357c7c');
    expect(actionTextKey('Mettre à jour le wiki 🚀')).toBe('a35d99b9');
  });

  it('gives the same key to texts that differ only in spacing or composition', () => {
    expect(actionTextKey('  Faire  un point ')).toBe(actionTextKey('Faire un point'));
    expect(actionTextKey('équipe')).toBe(actionTextKey('équipe'));
  });

  it('gives another key to another wording, a change of case included', () => {
    expect(actionTextKey('Faire un point')).not.toBe(actionTextKey('Faire deux points'));
    expect(actionTextKey('faire un point')).not.toBe(actionTextKey('Faire un point'));
  });

  it('keys a lone surrogate without throwing', () => {
    expect(actionTextKey('\ud83d')).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe('readActionCheck, the tolerant reader of the stored field', () => {
  const at = '2026-12-07T10:00:00.000Z';

  it('reads a check in progress, a finished one and a failed one', () => {
    expect(readActionCheck({ state: 'pending', key: 'bf9cf968', at, claim: 'c1' }))
      .toEqual({ state: 'pending', key: 'bf9cf968', at, claim: 'c1' });
    expect(readActionCheck({ state: 'done', key: 'bf9cf968', at, verdict: 'vague', reason: 'Too broad.' }))
      .toEqual({ state: 'done', key: 'bf9cf968', at, verdict: 'vague', reason: 'Too broad.' });
    expect(readActionCheck({ state: 'failed', key: 'bf9cf968', at }))
      .toEqual({ state: 'failed', key: 'bf9cf968', at });
  });

  it('keeps only the fields it knows, on a plain object', () => {
    const read = readActionCheck({ state: 'done', key: 'bf9cf968', at, verdict: 'concrete', reason: 'Clear.', extra: 'x', __proto__: { polluted: true } });
    expect(read).toEqual({ state: 'done', key: 'bf9cf968', at, verdict: 'concrete', reason: 'Clear.' });
    expect(Object.getPrototypeOf(read)).toBe(Object.prototype);
    expect((read as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('reads nothing from a value of any other shape', () => {
    const shapes: unknown[] = [
      null, undefined, 'done', 42, [], [{ state: 'done' }],
      {},
      { state: 'done', key: 'bf9cf968', at },                       // no verdict
      { state: 'done', key: 'bf9cf968', at, verdict: 'great' },     // unknown verdict
      { state: 'later', key: 'bf9cf968', at },                      // unknown state
      { state: 'pending', key: 'BF9CF968', at },                    // not the key's form
      { state: 'pending', key: 'bf9cf96', at },
      { state: 'pending', key: 42, at },
      { state: 'pending', at }
    ];
    for (const shape of shapes) expect(readActionCheck(shape)).toBeNull();
  });

  it('reads a missing or unreadable time as none, and a reason that is not text as empty', () => {
    expect(readActionCheck({ state: 'failed', key: 'bf9cf968' })).toEqual({ state: 'failed', key: 'bf9cf968', at: null });
    expect(readActionCheck({ state: 'failed', key: 'bf9cf968', at: 'yesterday' })).toEqual({ state: 'failed', key: 'bf9cf968', at: null });
    expect(readActionCheck({ state: 'done', key: 'bf9cf968', at, verdict: 'concrete', reason: { text: 'x' } }))
      .toEqual({ state: 'done', key: 'bf9cf968', at, verdict: 'concrete', reason: '' });
  });

  it('cuts a reason longer than the limit without halving an emoji', () => {
    const long = `${'a'.repeat(ACTION_CHECK_REASON_MAX_LENGTH - 1)}🚀`;
    const read = readActionCheck({ state: 'done', key: 'bf9cf968', at, verdict: 'vague', reason: long });
    expect(read && read.state === 'done' ? read.reason : null).toBe('a'.repeat(ACTION_CHECK_REASON_MAX_LENGTH - 1));
  });

  it('drops a claim that is not text', () => {
    expect(readActionCheck({ state: 'pending', key: 'bf9cf968', at, claim: 7 })).toEqual({ state: 'pending', key: 'bf9cf968', at });
  });
});

describe('currentActionCheck: the check that belongs to the action as it reads now', () => {
  const at = '2026-12-07T10:00:00.000Z';
  const done = (text: string) => ({ state: 'done', key: actionTextKey(text), at, verdict: 'concrete', reason: 'Clear.' });
  const verdictOf = (action: unknown) => {
    const check = currentActionCheck(action);
    return check && check.state === 'done' ? check.verdict : null;
  };

  it('is the stored check while the text is the one it was given', () => {
    expect(verdictOf({ text: 'foobar', aiReview: done('foobar') })).toBe('concrete');
    expect(verdictOf({ text: '  foobar ', aiReview: done('foobar') })).toBe('concrete');
  });

  it('is none once the text changed, and for an action with no check or no text', () => {
    expect(currentActionCheck({ text: 'foobar, then more', aiReview: done('foobar') })).toBeNull();
    expect(currentActionCheck({ text: 'foobar' })).toBeNull();
    expect(currentActionCheck({ aiReview: done('') })).toBeNull();
    for (const notAnAction of [null, undefined, 'foobar', 42, []]) expect(currentActionCheck(notAnAction)).toBeNull();
  });
});
