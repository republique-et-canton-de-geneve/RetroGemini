// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  KUDOS_KINDS,
  KUDOS_MESSAGE_MAX_LENGTH,
  KUDOS_PER_RECIPIENT_MAX,
  KUDOS_PER_SESSION_MAX,
  cleanKudosMessage,
  kudosDisabled,
  kudosReceivedCounts,
  kudosRefusal,
  readKudos
} from '../utils/kudos.js';
import {
  POLL_OPTIONS_MAX,
  POLL_PRESETS,
  POLL_PRESET_IDS,
  POLL_QUESTION_MAX_LENGTH,
  answerOf,
  cleanPollOptions,
  cleanPollQuestion,
  pollOptionsFor,
  pollPlace,
  pollTally,
  pollsAt,
  pollsAwaiting,
  pollsInOrder,
  readPolls
} from '../utils/polls.js';

/**
 * The rules kudos and quick polls share between the session screens, the
 * meeting export and the Dashboard (docs/agents/session-tools.md). Every
 * client writes the session, so these read what is stored as data.
 */

const kudos = (id: string, fromId: string, toId: string, extra: Record<string, unknown> = {}) => ({
  id, kind: 'thanks', fromId, toId, createdAt: 1, ...extra
});

const poll = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  authorId: 'ana',
  question: 'Ship on Friday?',
  preset: 'yesNo',
  options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }],
  createdAt: 1,
  ...extra
});

describe('kudos', () => {
  it('offers six kinds', () => {
    expect(KUDOS_KINDS).toEqual(['thanks', 'greatJob', 'proud', 'congrats', 'impressive', 'happy']);
  });

  it('reads only well-formed kudos, never one given to oneself, and keeps them as stored', () => {
    const stored = [
      kudos('k1', 'ana', 'ben', { message: '  Thanks   for the demo ' }),
      kudos('k2', 'ana', 'ana'),
      kudos('k3', 'ana', 'ben', { kind: 'hug' }),
      { id: 'k4', kind: 'thanks', fromId: 'ana', toId: 'ben' },
      kudos('bad id!', 'ana', 'ben'),
      kudos('k5', 'ana', 'ben', { message: 42 }),
      null,
      'k6'
    ];
    expect(readKudos(stored)).toEqual([stored[0]]);
    expect(readKudos({ k1: stored[0] })).toEqual([]);
    expect(readKudos(undefined)).toEqual([]);
  });

  it('cleans a message into one bounded line, never halving an emoji', () => {
    expect(cleanKudosMessage('  Thanks\n\tfor the   demo  ')).toBe('Thanks for the demo');
    expect(cleanKudosMessage('a'.repeat(KUDOS_MESSAGE_MAX_LENGTH + 20))).toHaveLength(KUDOS_MESSAGE_MAX_LENGTH);
    const emoji = `${'a'.repeat(KUDOS_MESSAGE_MAX_LENGTH - 1)}🎉`;
    expect(cleanKudosMessage(emoji)).toBe('a'.repeat(KUDOS_MESSAGE_MAX_LENGTH - 1));
    expect(cleanKudosMessage(undefined)).toBe('');
  });

  it('refuses oneself, a fourth kudos to the same person, and a full session', () => {
    const given = [kudos('k1', 'ana', 'ben'), kudos('k2', 'ana', 'ben'), kudos('k3', 'cleo', 'ben')];
    expect(kudosRefusal(given, 'ana', 'ana')).toBe('self');
    expect(kudosRefusal(given, 'ana', 'ben')).toBeNull();
    const three = [...given, kudos('k4', 'ana', 'ben')];
    expect(KUDOS_PER_RECIPIENT_MAX).toBe(3);
    expect(kudosRefusal(three, 'ana', 'ben')).toBe('limit');
    // Another sender, or another recipient, is not limited by it.
    expect(kudosRefusal(three, 'cleo', 'ben')).toBeNull();
    expect(kudosRefusal(three, 'ana', 'cleo')).toBeNull();
    const full = Array.from({ length: KUDOS_PER_SESSION_MAX }, (_, index) => kudos(`f${index}`, `p${index}`, 'dan'));
    expect(kudosRefusal(full, 'ana', 'ben')).toBe('full');
  });

  it('reads the facilitator switch as on unless it says off', () => {
    expect(kudosDisabled({ settings: { kudosDisabled: true } })).toBe(true);
    expect(kudosDisabled({ settings: {} })).toBe(false);
    expect(kudosDisabled({ settings: { kudosDisabled: 'yes' } })).toBe(false);
    expect(kudosDisabled(null)).toBe(false);
  });

  it('counts what each person received across the team’s retrospectives and health checks', () => {
    const team = {
      retrospectives: [{ kudos: [kudos('k1', 'ana', 'ben'), kudos('k2', 'cleo', 'ben'), kudos('k3', 'ben', 'ana')] }, { kudos: 'broken' }, null],
      healthChecks: [{ kudos: [kudos('k4', 'ana', 'ben'), kudos('k5', 'ana', 'ana')] }]
    };
    const counts = kudosReceivedCounts(team);
    expect(counts.get('ben')).toBe(3);
    expect(counts.get('ana')).toBe(1);
    expect(counts.get('cleo')).toBeUndefined();
    expect(kudosReceivedCounts(null).size).toBe(0);
  });
});

describe('quick polls', () => {
  it('offers seven presets, then options of one’s own', () => {
    expect(POLL_PRESET_IDS).toEqual(['yesNo', 'agreeDisagree', 'agreement', 'likelihood', 'satisfaction', 'tshirt', 'zeroToFive', 'custom']);
    expect(POLL_PRESETS.agreement).toHaveLength(5);
    expect(POLL_PRESETS.zeroToFive).toEqual(['0', '1', '2', '3', '4', '5']);
  });

  it('cleans a question into one bounded line', () => {
    expect(cleanPollQuestion('  Ship\non Friday? ')).toEqual({ ok: true, text: 'Ship on Friday?' });
    expect(cleanPollQuestion('   ')).toEqual({ ok: false, reason: 'empty' });
    expect(cleanPollQuestion('a'.repeat(POLL_QUESTION_MAX_LENGTH + 1))).toEqual({ ok: false, reason: 'too_long' });
    expect(cleanPollQuestion(3)).toEqual({ ok: false, reason: 'empty' });
  });

  it('takes two to ten options of one’s own, each distinct, blank ones left out', () => {
    expect(cleanPollOptions(['Pizza', ' ', 'Sushi '])).toEqual({ ok: true, labels: ['Pizza', 'Sushi'] });
    expect(cleanPollOptions(['Pizza', ''])).toEqual({ ok: false, reason: 'few' });
    expect(cleanPollOptions(Array.from({ length: POLL_OPTIONS_MAX + 1 }, (_, i) => `Option ${i}`))).toEqual({ ok: false, reason: 'many' });
    expect(cleanPollOptions(['Pizza', 'pizza'])).toEqual({ ok: false, reason: 'duplicate' });
    expect(cleanPollOptions(['Pizza', 'a'.repeat(61)])).toEqual({ ok: false, reason: 'too_long' });
  });

  it('writes a preset’s labels in the language given, and numbers options of one’s own', () => {
    expect(pollOptionsFor('yesNo', [], (preset, id) => `${preset}.${id}`)).toEqual([
      { id: 'yes', label: 'yesNo.yes' },
      { id: 'no', label: 'yesNo.no' }
    ]);
    expect(pollOptionsFor('custom', ['Pizza', 'Sushi'], () => 'unused')).toEqual([
      { id: 'o1', label: 'Pizza' },
      { id: 'o2', label: 'Sushi' }
    ]);
  });

  it('reads only well-formed polls, and keeps them as stored', () => {
    const stored = [
      poll('p1', { answers: { ana: 'yes' }, revealed: true }),
      poll('p2', { preset: 'bogus' }),
      poll('p3', { options: [{ id: 'yes', label: 'Yes' }] }),
      poll('p4', { options: [{ id: 'yes', label: 'Yes' }, { id: 'yes', label: 'Again' }] }),
      poll('p5', { answers: ['ana'] }),
      poll('p6', { closed: 'yes' }),
      poll('p7', { question: '' }),
      null
    ];
    expect(readPolls(stored)).toEqual([stored[0]]);
  });

  it('reads an answer only when it names one of the poll’s options', () => {
    const p = poll('p1', { answers: { ana: 'yes', ben: 'maybe', cleo: 3 } });
    expect(answerOf(p, 'ana')).toBe('yes');
    expect(answerOf(p, 'ben')).toBeUndefined();
    expect(answerOf(p, 'cleo')).toBeUndefined();
    expect(answerOf(p, 'dan')).toBeUndefined();
  });

  it('tallies the answers that count, with each option’s share', () => {
    const p = poll('p1', { answers: { ana: 'yes', ben: 'yes', cleo: 'no', dan: 'no', eve: 'maybe' } });
    expect(pollTally(p)).toEqual({
      answered: 4,
      options: [
        { id: 'yes', label: 'Yes', count: 2, share: 0.5 },
        { id: 'no', label: 'No', count: 2, share: 0.5 }
      ]
    });
    // Someone who left the session is not counted.
    const left = new Set(['dan']);
    expect(pollTally(p, (id) => !left.has(id)).answered).toBe(3);
    expect(pollTally(poll('p2')).options.map((option) => option.share)).toEqual([0, 0]);
  });

  it('says which open polls still wait for a person', () => {
    const polls = [poll('p1', { answers: { ana: 'yes' } }), poll('p2'), poll('p3', { closed: true })];
    expect(pollsAwaiting(polls, 'ana').map((entry) => entry.id)).toEqual(['p2']);
    expect(pollsAwaiting(polls, 'ben').map((entry) => entry.id)).toEqual(['p1', 'p2']);
  });

  it('lists the open polls first, then the closed ones, each newest first', () => {
    const polls = [poll('p1', { createdAt: 1 }), poll('p2', { createdAt: 3, closed: true }), poll('p3', { createdAt: 2 }), poll('p4', { createdAt: 4, closed: true })];
    expect(pollsInOrder(polls).map((entry) => entry.id)).toEqual(['p3', 'p1', 'p4', 'p2']);
  });
});

// A poll asked from a card belongs to it: drawn and answered on it
// (docs/agents/session-tools.md, *Tools from a card*). Every client writes the
// list, so the place is data: a malformed one is no place, and the poll shows
// in the side panel only, never hidden.
describe('the place a poll was asked from', () => {
  it('reads a card or a Discuss topic’s group, each an id of 1 to 128 characters', () => {
    expect(pollPlace(poll('p1', { ticketId: 't-1' }))).toEqual({ ticketId: 't-1' });
    expect(pollPlace(poll('p1', { groupId: 'g-1' }))).toEqual({ groupId: 'g-1' });
    expect(pollPlace(poll('p1', { ticketId: 'x'.repeat(128) }))).toEqual({ ticketId: 'x'.repeat(128) });
    expect(pollPlace(poll('p1'))).toBeNull();
  });

  it.each([
    ['an empty id', { ticketId: '' }],
    ['an id past 128 characters', { groupId: 'x'.repeat(129) }],
    ['a number', { ticketId: 42 }],
    ['null', { groupId: null }],
    ['an object', { ticketId: { id: 't-1' } }],
    ['a card and a group at once', { ticketId: 't-1', groupId: 'g-1' }],
    ['a card beside a malformed group', { ticketId: 't-1', groupId: null }]
  ])('reads %s as no place', (_case, place) => {
    expect(pollPlace(poll('p1', place))).toBeNull();
  });

  it('reads no place of what is not a poll', () => {
    expect(pollPlace(null)).toBeNull();
    expect(pollPlace('p1')).toBeNull();
    expect(pollPlace(['t-1'])).toBeNull();
  });

  it('never hides a poll whose place is malformed: it is listed as before, and only there', () => {
    const stored = [poll('p1', { ticketId: '' }), poll('p2', { ticketId: 't-1', groupId: 'g-1' })];
    expect(readPolls(stored)).toEqual(stored);
    expect(pollsAt(stored, { ticketId: 't-1' })).toEqual([]);
    expect(pollsAt(stored, { groupId: 'g-1' })).toEqual([]);
  });

  it('lists the polls of one place in the order the Polls section lists them', () => {
    const polls = [
      poll('p1', { ticketId: 't-1', createdAt: 1 }),
      poll('p2', { ticketId: 't-1', createdAt: 3, closed: true }),
      poll('p3', { ticketId: 't-2', createdAt: 4 }),
      poll('p4', { ticketId: 't-1', createdAt: 2 }),
      poll('p5', { groupId: 't-1', createdAt: 5 }),
      poll('p6', { createdAt: 6 }),
      poll('p7', { ticketId: 't-1', preset: 'bogus' })
    ];
    expect(pollsAt(polls, { ticketId: 't-1' }).map((entry) => entry.id)).toEqual(['p4', 'p1', 'p2']);
    // A group's id is no card's, even when the two are spelt alike.
    expect(pollsAt(polls, { groupId: 't-1' }).map((entry) => entry.id)).toEqual(['p5']);
    expect(pollsAt(polls, { ticketId: 't-9' })).toEqual([]);
    expect(pollsAt(undefined, { ticketId: 't-1' })).toEqual([]);
  });
});
