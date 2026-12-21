import { describe, it, expect } from 'vitest';
import {
  DISCUSS_TOP_COUNTS,
  type DiscussScope,
  discussScopeFromValue,
  discussScopeSettings,
  discussScopeValue,
  discussTopCountChoices,
  readDiscussScope,
  selectDiscussedTopics,
  writeDiscussScope,
} from '../utils/discussScope';
import type { RetroSettings } from '../types';

/**
 * What the Discuss step takes up (utils/discussScope.ts): every topic, the
 * topics with votes, or the N most voted. The facilitator's choice is stored
 * in the settings, so every screen reads the same; the others stay listed,
 * said to be set aside.
 */

const topic = (id: string, votes: number) => ({ id, votes });
const ids = (items: ReadonlyArray<{ id: string }>) => items.map((item) => item.id);

describe('readDiscussScope', () => {
  it('reads every topic when nothing is stored: the Discuss step as it always was', () => {
    expect(readDiscussScope({})).toEqual({ kind: 'all' });
    expect(readDiscussScope({ discussScope: 'all', discussTopCount: 3 })).toEqual({ kind: 'all' });
  });

  it('reads the topics with votes, and the most voted N', () => {
    expect(readDiscussScope({ discussScope: 'voted' })).toEqual({ kind: 'voted' });
    expect(readDiscussScope({ discussScope: 'top', discussTopCount: 5 })).toEqual({ kind: 'top', count: 5 });
    // A number a later release offers is honoured as it is.
    expect(readDiscussScope({ discussScope: 'top', discussTopCount: 7 })).toEqual({ kind: 'top', count: 7 });
  });

  it('reads anything else as every topic: written by any client, it is data', () => {
    for (const count of [0, -1, 2.5, Number.NaN, Number.POSITIVE_INFINITY, '5', null, undefined]) {
      expect(readDiscussScope({ discussScope: 'top', discussTopCount: count as number }), String(count)).toEqual({ kind: 'all' });
    }
    for (const scope of ['bogus', 42, null, {}]) {
      expect(readDiscussScope({ discussScope: scope as 'all' }), JSON.stringify(scope)).toEqual({ kind: 'all' });
    }
  });
});

describe('the choice as the select offers it', () => {
  it('offers the numbers the product owner asked for', () => {
    expect([...DISCUSS_TOP_COUNTS]).toEqual([1, 2, 3, 4, 5, 10, 15, 20]);
  });

  it('goes to the select and back unchanged', () => {
    const scopes: DiscussScope[] = [{ kind: 'all' }, { kind: 'voted' }, ...DISCUSS_TOP_COUNTS.map((count): DiscussScope => ({ kind: 'top', count }))];
    for (const scope of scopes) {
      expect(discussScopeFromValue(discussScopeValue(scope))).toEqual(scope);
    }
  });

  it('reads a value it does not know as every topic', () => {
    for (const value of ['', 'top-', 'top-0', 'top--3', 'top-2.5', 'top-x', 'everything']) {
      expect(discussScopeFromValue(value), value).toEqual({ kind: 'all' });
    }
  });

  it('writes the settings that say it, and no count but for the most voted', () => {
    expect(discussScopeSettings({ kind: 'all' })).toEqual({ discussScope: 'all', discussTopCount: undefined });
    expect(discussScopeSettings({ kind: 'voted' })).toEqual({ discussScope: 'voted', discussTopCount: undefined });
    expect(discussScopeSettings({ kind: 'top', count: 3 })).toEqual({ discussScope: 'top', discussTopCount: 3 });
    expect(readDiscussScope(discussScopeSettings({ kind: 'top', count: 10 }))).toEqual({ kind: 'top', count: 10 });
  });

  it('stores a choice in the settings, and removes the count with any other', () => {
    const settings = { maxVotes: 5, discussScope: 'top', discussTopCount: 3 } as RetroSettings;
    writeDiscussScope(settings, { kind: 'top', count: 15 });
    expect(settings).toMatchObject({ maxVotes: 5, discussScope: 'top', discussTopCount: 15 });
    writeDiscussScope(settings, { kind: 'voted' });
    expect(settings.discussScope).toBe('voted');
    expect('discussTopCount' in settings).toBe(false);
  });

  it('keeps a stored number the list does not offer among the choices, in its place', () => {
    expect(discussTopCountChoices({ kind: 'all' })).toEqual([...DISCUSS_TOP_COUNTS]);
    expect(discussTopCountChoices({ kind: 'top', count: 5 })).toEqual([...DISCUSS_TOP_COUNTS]);
    expect(discussTopCountChoices({ kind: 'top', count: 7 })).toEqual([1, 2, 3, 4, 5, 7, 10, 15, 20]);
  });
});

describe('selectDiscussedTopics', () => {
  // The Discuss order: most votes first (discussTopics.ts).
  const ordered = [topic('a', 5), topic('b', 4), topic('c', 3), topic('d', 3), topic('e', 1), topic('f', 0), topic('g', 0)];

  it('takes up every topic by default', () => {
    expect(selectDiscussedTopics(ordered, { kind: 'all' })).toEqual({ discussed: ordered, setAside: [] });
  });

  it('sets aside the topics no one voted for', () => {
    const { discussed, setAside } = selectDiscussedTopics(ordered, { kind: 'voted' });
    expect(ids(discussed)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(ids(setAside)).toEqual(['f', 'g']);
  });

  // Exactly N: between equal votes, the Discuss order decides, the same on
  // every screen (the board's order). A tied topic is taken up by a wider
  // choice, never by a count that changes with the votes.
  it('takes up exactly the N most voted, in the Discuss order', () => {
    expect(ids(selectDiscussedTopics(ordered, { kind: 'top', count: 1 }).discussed)).toEqual(['a']);
    const top3 = selectDiscussedTopics(ordered, { kind: 'top', count: 3 });
    expect(ids(top3.discussed)).toEqual(['a', 'b', 'c']);
    expect(ids(top3.setAside)).toEqual(['d', 'e', 'f', 'g']);
  });

  it('never takes up a topic without a vote among the most voted', () => {
    const top10 = selectDiscussedTopics(ordered, { kind: 'top', count: 10 });
    expect(ids(top10.discussed)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(ids(top10.setAside)).toEqual(['f', 'g']);
  });

  it('sets every topic aside when no one voted, unless every topic is taken up', () => {
    const unvoted = [topic('x', 0), topic('y', 0)];
    expect(selectDiscussedTopics(unvoted, { kind: 'voted' })).toEqual({ discussed: [], setAside: unvoted });
    expect(selectDiscussedTopics(unvoted, { kind: 'top', count: 3 })).toEqual({ discussed: [], setAside: unvoted });
    expect(selectDiscussedTopics(unvoted, { kind: 'all' })).toEqual({ discussed: unvoted, setAside: [] });
    expect(selectDiscussedTopics([], { kind: 'top', count: 3 })).toEqual({ discussed: [], setAside: [] });
  });

  // The topics' numbers are their places in the Discuss order: the ones taken
  // up are always the first numbers, so no topic is renumbered by the choice.
  it('keeps the order it is given in both lists, and changes nothing it is given', () => {
    const given = Object.freeze([topic('a', 5), topic('b', 0), topic('c', 2)]);
    const { discussed, setAside } = selectDiscussedTopics(given, { kind: 'voted' });
    expect(ids(discussed)).toEqual(['a', 'c']);
    expect(ids(setAside)).toEqual(['b']);
    const ranked = selectDiscussedTopics(ordered, { kind: 'top', count: 4 });
    expect([...ranked.discussed, ...ranked.setAside]).toEqual(ordered);
  });
});
