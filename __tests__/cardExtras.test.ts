import { describe, expect, it } from 'vitest';
import { deleteCard, kudosByCard, mayEmptyCard, ownCardWords, withoutHiddenCards, writeCardWords } from '../components/session/tools/cardExtras';
import type { RetroSession, SessionKudos, SessionPoll } from '../types';
import { POLL_QUESTION_MAX_LENGTH } from '../utils/polls.js';

/**
 * What a card carries: the kudos it gives and the poll its author asked with
 * it (docs/agents/session-tools.md, *Written with the card*). A card and what
 * it carries are one thing to its author: rewording the card rewords them, and
 * deleting it takes them back.
 */

type Board = Pick<RetroSession, 'tickets' | 'kudos' | 'polls'>;

const ticket = (id: string, text: string, authorId = 'ana'): RetroSession['tickets'][number] => ({ id, colId: 'c', text, authorId, groupId: null, votes: [] });
const kudos = (over: Partial<SessionKudos> = {}): SessionKudos => ({ id: 'k1', kind: 'thanks', fromId: 'ana', toId: 'ben', createdAt: 1, ticketId: 't1', message: 'Well done.', ...over });
const poll = (over: Partial<SessionPoll> = {}): SessionPoll => ({
  id: 'p1', authorId: 'ana', question: 'Keep the daily?', preset: 'yesNo', options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }], createdAt: 1, revealed: true, ticketId: 't1', ...over
});
const kudosBoard = (over: Partial<Board> = {}): Board => ({ tickets: [ticket('t1', 'To Ben: Thank you.\nWell done.'), ticket('t2', 'Other')], kudos: [kudos()], polls: [], ...over });
const pollBoard = (over: Partial<Board> = {}): Board => ({ tickets: [ticket('t1', 'Keep the daily?'), ticket('t2', 'Other')], kudos: [], polls: [poll()], ...over });
const textOf = (board: Board, id = 't1') => board.tickets.find((entry) => entry.id === id)?.text;

describe('kudosByCard', () => {
  it('finds the kudos each card gives', () => {
    const byCard = kudosByCard({ kudos: [kudos(), kudos({ id: 'k2', ticketId: 't2' }), kudos({ id: 'k3', ticketId: undefined })] });
    // The third was sent from the side panel: it names no card.
    expect([...byCard].map(([ticketId, entry]) => [ticketId, entry.id])).toEqual([['t1', 'k1'], ['t2', 'k2']]);
  });

  it('reads the stored list as data', () => {
    expect(kudosByCard({ kudos: undefined }).size).toBe(0);
    expect(kudosByCard({ kudos: [null, 'x', kudos({ ticketId: 7 as unknown as string })] as unknown as SessionKudos[] }).size).toBe(0);
  });
});

describe('ownCardWords and mayEmptyCard', () => {
  it('are the message of a kudos, which may be taken away', () => {
    expect(ownCardWords('To Ben: Thank you.\nWell done.', kudos())).toBe('Well done.');
    expect(ownCardWords('To Ben: Thank you', kudos())).toBe('');
    expect(mayEmptyCard('To Ben: Thank you.\nWell done.', kudos())).toBe(true);
  });

  it('are the whole of any other card, which always says something', () => {
    expect(ownCardWords('Other', undefined)).toBe('Other');
    expect(mayEmptyCard('Other', undefined)).toBe(false);
    // Its first line reworded by an older client: the card is its own words.
    expect(ownCardWords('Thanks to Ben, really', kudos())).toBe('Thanks to Ben, really');
    expect(mayEmptyCard('Thanks to Ben, really', kudos())).toBe(false);
  });
});

describe('writeCardWords', () => {
  it('writes a plain card’s words', () => {
    const board = kudosBoard();
    writeCardWords(board, 't2', 'Reworded');
    expect(textOf(board, 't2')).toBe('Reworded');
    expect(board.kudos).toEqual([kudos()]);
  });

  it('writes the message of a kudos on the card and on the kudos', () => {
    const board = kudosBoard({ kudos: [kudos(), kudos({ id: 'k2', ticketId: 't2', message: 'Else' })] });
    writeCardWords(board, 't1', 'You saved\nthe release.');
    expect(textOf(board)).toBe('To Ben: Thank you.\nYou saved\nthe release.');
    // One line there, as every kudos message is.
    expect(board.kudos).toEqual([kudos({ message: 'You saved the release.' }), kudos({ id: 'k2', ticketId: 't2', message: 'Else' })]);
  });

  it('takes the message of a kudos away', () => {
    const board = kudosBoard();
    writeCardWords(board, 't1', '');
    expect(textOf(board)).toBe('To Ben: Thank you');
    expect(board.kudos).toEqual([{ id: 'k1', kind: 'thanks', fromId: 'ana', toId: 'ben', createdAt: 1, ticketId: 't1' }]);
  });

  it('never empties another card, and writes nothing on one that is gone', () => {
    const board = kudosBoard();
    writeCardWords(board, 't2', '');
    writeCardWords(board, 'gone', 'x');
    expect(board).toEqual(kudosBoard());
  });

  it('rewords the question of the poll asked with the card', () => {
    const board = pollBoard();
    writeCardWords(board, 't1', 'Keep the daily stand-up?\nOr move it');
    expect(textOf(board)).toBe('Keep the daily stand-up?\nOr move it');
    expect(board.polls?.[0].question).toBe('Keep the daily stand-up? Or move it');
    // Cut to a question's length, as when it was asked.
    writeCardWords(board, 't1', 'x'.repeat(POLL_QUESTION_MAX_LENGTH + 50));
    expect(board.polls?.[0].question).toBe('x'.repeat(POLL_QUESTION_MAX_LENGTH));
  });

  it('leaves alone a question that says something else, and one asked by someone else', () => {
    const others = [
      poll({ id: 'p2', question: 'In the morning?' }),
      poll({ id: 'p3', authorId: 'ben' }),
      poll({ id: 'p4', ticketId: 't2' }),
      poll({ id: 'p5', ticketId: undefined })
    ];
    const board = pollBoard({ polls: [poll(), ...others] });
    writeCardWords(board, 't1', 'Drop the daily?');
    expect(board.polls).toEqual([poll({ question: 'Drop the daily?' }), ...others]);
  });

  it('keeps the entries this release cannot read', () => {
    const strange = [{ id: 'new', kind: 'wow', ticketId: 't1' }] as unknown as SessionKudos[];
    const board = kudosBoard({ kudos: [...strange, kudos()] });
    writeCardWords(board, 't1', 'Yes');
    expect(board.kudos).toEqual([...strange, kudos({ message: 'Yes' })]);
  });
});

describe('deleteCard', () => {
  it('takes back the kudos of the card, and the polls its author asked on it', () => {
    const board = {
      tickets: [ticket('t1', 'Keep the daily?'), ticket('t2', 'Other')],
      groups: [],
      kudos: [kudos(), kudos({ id: 'k2', ticketId: 't2' }), kudos({ id: 'k3', ticketId: undefined })],
      polls: [poll(), poll({ id: 'p2', authorId: 'ben' }), poll({ id: 'p3', ticketId: 't2' }), poll({ id: 'p4', ticketId: undefined })]
    } as unknown as RetroSession;
    expect(deleteCard(board, 't1')).toBe(true);
    expect(board.tickets.map((entry) => entry.id)).toEqual(['t2']);
    expect(board.kudos?.map((entry) => entry.id)).toEqual(['k2', 'k3']);
    // Ben's poll was asked by Ben, not written with the card: it stays, in the
    // side panel, where he can delete it.
    expect(board.polls?.map((entry) => entry.id)).toEqual(['p2', 'p3', 'p4']);
  });

  it('writes no list on a session that holds none, and nothing for a card already gone', () => {
    const board = { tickets: [ticket('t1', 'x')], groups: [] } as unknown as RetroSession;
    expect(deleteCard(board, 'gone')).toBe(false);
    expect(deleteCard(board, 't1')).toBe(true);
    expect(board).toEqual({ tickets: [], groups: [] });
  });
});

describe('withoutHiddenCards', () => {
  const hidden = (place: { ticketId: string } | { groupId: string }) => 'ticketId' in place && place.ticketId === 't1';

  it('leaves out what a hidden card carries, and nothing else', () => {
    const session = {
      kudos: [kudos(), kudos({ id: 'k2', ticketId: 't2' }), kudos({ id: 'k3', ticketId: undefined })],
      polls: [poll(), poll({ id: 'p2', ticketId: 't2' }), poll({ id: 'p3', ticketId: undefined }), poll({ id: 'p4', ticketId: undefined, groupId: 't1' })]
    };
    const listed = withoutHiddenCards(session, hidden);
    expect(listed.kudos.map((entry) => entry.id)).toEqual(['k2', 'k3']);
    expect(listed.polls.map((entry) => entry.id)).toEqual(['p2', 'p3', 'p4']);
    // The stored session is left as it is: the limits read it whole.
    expect(session.kudos).toHaveLength(3);
    expect(session.polls).toHaveLength(4);
  });

  it('reads the stored lists as data', () => {
    expect(withoutHiddenCards({ kudos: 'x', polls: [null, 3] } as unknown as { kudos: SessionKudos[]; polls: SessionPoll[] }, hidden)).toEqual({ kudos: 'x', polls: [null, 3] });
    expect(withoutHiddenCards({}, hidden)).toEqual({});
  });
});
