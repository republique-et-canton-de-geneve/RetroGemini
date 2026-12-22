import { isLanguage, SUPPORTED_LANGUAGES, type Language } from '../../../i18n/languages';
import { STOP_WORDS } from './insightsStopWords';

/**
 * "What the team writes about" (the Insights tab): the words of the cards,
 * ranked by the number of cards they appear in.
 *
 * - A word counts once per card, however often the card repeats it, so one
 *   long card cannot outweigh the rest of the board.
 * - The case is folded and the accents are kept: « équipe » and « Équipe »
 *   are one word, « été » and « ete » are two.
 * - Numbers ("3", "2026", "1st", « 2e ») and one-letter words are left out;
 *   a word holding a digit ("v2", "e2e") is a word.
 * - A hyphenated word stays whole ("follow-up", « peut-être »); it is left out
 *   when every part of it is a common word or a single letter ("so-so").
 * - The common words are those of the card's language (`insightsStopWords.ts`):
 *   its retrospective's template language. A retrospective from before
 *   templates had a language (33.0) carries none; its template was English,
 *   but its cards were written in whatever the team speaks, so both lists
 *   apply to it rather than leaving « de », « la » and « les » at the top.
 * - No stemming: "test" and "tests" are two words. A stemmer per language is
 *   more code than the list is worth, and it would show words nobody wrote.
 * - A link or an email address is no word.
 *
 * Authors are never read: an anonymous session counts like any other.
 */

/** The language a card is read in, or `unknown` when its retrospective stores none. */
export type CardLanguage = Language | 'unknown';

export interface CardText {
  /** The words typed on the card, as stored: anything a client wrote. */
  text: unknown;
  language: CardLanguage;
}

export interface RankedWord {
  word: string;
  /** How many cards hold it. */
  cards: number;
}

/** How many words the ranked list keeps. */
export const WORD_LIST_LENGTH = 20;

const TOKEN = /[\p{L}\p{M}\p{N}]+(?:['-][\p{L}\p{M}\p{N}]+)*/gu;
const LINK_OR_ADDRESS = /(?:https?:\/\/|www\.)\S*|\S+@\S+/giu;
const TYPOGRAPHIC_APOSTROPHE = /[\u2018\u2019\u02bc]/gu;
const TYPOGRAPHIC_HYPHEN = /[\u2010\u2011]/gu;
const FRENCH_ELISION = /^(?:qu|jusqu|lorsqu|puisqu|quoiqu|presqu|[cdjlmnst])'/u;
const ENGLISH_POSSESSIVE = /'s$/u;
const ENGLISH_CONTRACTION = /(?:n't|'re|'m|'ve|'ll|'d)$/u;
const LETTER = /\p{L}/u;
const ORDINAL = /^\p{N}+(?:st|nd|rd|th|er|re|e|es|ème|èmes|eme|emes)$/u;

const stopListsFor = (language: CardLanguage): readonly ReadonlySet<string>[] =>
  isLanguage(language) ? [STOP_WORDS[language]] : SUPPORTED_LANGUAGES.map((each) => STOP_WORDS[each]);

const readsFrench = (language: CardLanguage) => language === 'fr' || !isLanguage(language);
const readsEnglish = (language: CardLanguage) => language === 'en' || !isLanguage(language);

/** The word a token stands for once its apostrophes are read, or null for a contraction. */
const withoutApostrophes = (token: string, language: CardLanguage): string | null => {
  let word = token;
  if (readsFrench(language)) word = word.replace(FRENCH_ELISION, '');
  if (readsEnglish(language)) {
    word = word.replace(ENGLISH_POSSESSIVE, '');
    if (ENGLISH_CONTRACTION.test(word)) return null;
  }
  return word;
};

const negligible = (part: string, stopLists: readonly ReadonlySet<string>[]): boolean =>
  [...part].length < 2 || !LETTER.test(part) || ORDINAL.test(part) || stopLists.some((list) => list.has(part));

/** The distinct words of one card, in the card's language. */
export const cardWords = (text: unknown, language: CardLanguage): Set<string> => {
  const words = new Set<string>();
  if (typeof text !== 'string' || text.length === 0) return words;

  const stopLists = stopListsFor(language);
  const normalized = text
    .normalize('NFC')
    .replace(LINK_OR_ADDRESS, ' ')
    .replace(TYPOGRAPHIC_APOSTROPHE, "'")
    .replace(TYPOGRAPHIC_HYPHEN, '-')
    .toLowerCase();

  for (const [token] of normalized.matchAll(TOKEN)) {
    const word = withoutApostrophes(token, language);
    if (word == null || negligible(word, stopLists)) continue;
    if (word.includes('-') && word.split('-').every((part) => negligible(part, stopLists))) continue;
    words.add(word);
  }
  return words;
};

const collator = new Intl.Collator('en');

/**
 * The words of the cards, most frequent first; words held by as many cards
 * are listed alphabetically, accented letters beside their base letter.
 */
export const rankWords = (cards: readonly CardText[], limit: number = WORD_LIST_LENGTH): RankedWord[] => {
  const counts = new Map<string, number>();
  for (const card of cards) {
    for (const word of cardWords(card.text, card.language)) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return [...counts]
    .map(([word, count]) => ({ word, cards: count }))
    .sort((a, b) => b.cards - a.cards || collator.compare(a.word, b.word) || (a.word < b.word ? -1 : 1))
    .slice(0, Math.max(0, Math.floor(limit)));
};
