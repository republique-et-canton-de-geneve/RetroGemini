import { describe, expect, it } from 'vitest';
import { countsUpFor, incrementDigits, nameParts, nextSessionName } from '../utils/sessionName';

/**
 * The next retrospective's name, from the last one (46.0). A team names its
 * sprints "AFC R&S 3/7 2703-Sprint 189": the sprint of the release (3/7) and
 * the sprint number (189) move up, the release (2703) and the sprint count of
 * the release (7) do not. Only the facilitator knows which is which, so the
 * dialog asks, and the choice is kept for the next time.
 */

const NAME = 'AFC R&S 3/7 2703-Sprint 189';

describe('nameParts', () => {
  it('cuts a name into its numbers and the text between them, nothing lost', () => {
    const parts = nameParts(NAME);
    expect(parts.filter((part) => part.number).map((part) => part.text)).toEqual(['3', '7', '2703', '189']);
    expect(parts.map((part) => part.text).join('')).toBe(NAME);
    expect(nameParts('Retro')).toEqual([{ text: 'Retro', number: false }]);
  });
});

describe('incrementDigits', () => {
  it('moves a number up by one and keeps its width', () => {
    expect(incrementDigits('3')).toBe('4');
    expect(incrementDigits('189')).toBe('190');
    expect(incrementDigits('09')).toBe('10');
    expect(incrementDigits('009')).toBe('010');
    expect(incrementDigits('99')).toBe('100');
    // Past what a JavaScript number holds exactly, still one more.
    expect(incrementDigits('9007199254740993')).toBe('9007199254740994');
  });
});

describe('nextSessionName', () => {
  it('moves up the numbers chosen, and only those', () => {
    expect(nextSessionName(NAME, [true, false, false, true])).toBe('AFC R&S 4/7 2703-Sprint 190');
    expect(nextSessionName(NAME, [false, false, false, true])).toBe('AFC R&S 3/7 2703-Sprint 190');
    expect(nextSessionName(NAME, [false, false, false, false])).toBe(NAME);
  });
});

describe('countsUpFor', () => {
  it('keeps the choice made for the last name while the name has as many numbers', () => {
    expect(countsUpFor('AFC R&S 4/7 2703-Sprint 190', [true, false, false, true])).toEqual([true, false, false, true]);
  });

  it('moves up the last number only when nothing was chosen, or the choice no longer fits', () => {
    expect(countsUpFor(NAME)).toEqual([false, false, false, true]);
    expect(countsUpFor(NAME, [true, true])).toEqual([false, false, false, true]);
    expect(countsUpFor(NAME, [true, 'yes', false, true] as unknown as boolean[])).toEqual([false, false, false, true]);
    expect(countsUpFor('Sprint 12')).toEqual([true]);
    expect(countsUpFor('Retro')).toEqual([]);
  });
});
