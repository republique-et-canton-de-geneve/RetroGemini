/**
 * The next retrospective's name, built from the last one (46.0).
 *
 * A name is cut into its runs of digits and the text between them. A team
 * that names its sprints "AFC R&S 3/7 2703-Sprint 189" wants 3 and 189 to go
 * up and 2703 (the release) and 7 (the sprints of the release) to stay: no
 * rule can tell which is which, so the "Start New Retrospective" dialog asks
 * (`components/dashboard/NameNumbersPicker.tsx`) and the new retro stores the
 * answer as `nameIncrements`, one entry per number of its name.
 */

export interface NamePart {
  text: string;
  /** A run of digits: one of the numbers that can go up. */
  number: boolean;
}

/** The name as its numbers and the text between them; joined, they give it back. */
export const nameParts = (name: string): NamePart[] =>
  (name.match(/\d+|\D+/g) ?? []).map((text) => ({ text, number: /^\d/.test(text) }));

/**
 * One more than a run of digits, as text: the width is kept ("09" gives
 * "10") and a carry widens it ("99" gives "100"). Done on the digits, so a
 * number of any length stays exact.
 */
export const incrementDigits = (digits: string): string => {
  const out = digits.split('');
  for (let i = out.length - 1; i >= 0; i -= 1) {
    if (out[i] !== '9') {
      out[i] = String(Number(out[i]) + 1);
      return out.join('');
    }
    out[i] = '0';
  }
  return `1${out.join('')}`;
};

/** The name with each number whose entry in `countsUp` is true one higher. */
export const nextSessionName = (name: string, countsUp: readonly boolean[]): string => {
  let index = -1;
  return nameParts(name)
    .map((part) => {
      if (!part.number) return part.text;
      index += 1;
      return countsUp[index] === true ? incrementDigits(part.text) : part.text;
    })
    .join('');
};

/**
 * Which numbers of `name` go up: the choice stored with it when it still
 * holds one entry per number, else the last number only (the rule before
 * 46.0, which the dialog proposes until the facilitator says otherwise).
 */
export const countsUpFor = (name: string, stored?: readonly unknown[]): boolean[] => {
  const count = nameParts(name).filter((part) => part.number).length;
  if (Array.isArray(stored) && stored.length === count && stored.every((entry) => typeof entry === 'boolean')) {
    return [...stored] as boolean[];
  }
  return Array.from({ length: count }, (_, index) => index === count - 1);
};
