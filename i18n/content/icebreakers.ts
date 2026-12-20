import { DEFAULT_LANGUAGE, toLanguage } from '../languages';
import type { Language } from '../languages';
import { ICEBREAKER_CATEGORIES, ICEBREAKER_LIBRARY } from './icebreakerLibrary';
import type { IcebreakerCategory } from './icebreakerLibrary';

export { ICEBREAKER_CATEGORIES };
export type { IcebreakerCategory };

/**
 * Icebreaker questions, in both languages. Like the templates, this is session
 * **content**: the question is written onto the retro and everyone reads the
 * same one, so it follows the retro's template language, not the reader's
 * interface language.
 *
 * The two lists are parallel — entry N in French is the translation of entry N
 * in English — which is what lets a question carried over from the previous
 * retro switch language with the template (see `localizeIcebreaker`). Both are
 * read from the content library's entries (`icebreakerLibrary.ts`), where each
 * question also has its category.
 */
export const ICEBREAKER_QUESTIONS: Record<Language, readonly string[]> = {
  en: ICEBREAKER_LIBRARY.map(entry => entry.en),
  fr: ICEBREAKER_LIBRARY.map(entry => entry.fr),
};

// The language is often read back from a stored retro (see toLanguage): an
// unknown one draws from English rather than throwing in a click handler.
const questionsIn = (language: Language): readonly string[] =>
  ICEBREAKER_QUESTIONS[toLanguage(language, DEFAULT_LANGUAGE)];

// Matching ignores the kind of space: French questions gained no-break spaces
// before "?", and one stored with an ordinary space is still the same question.
const sameText = (a: string, b: string) => a.replace(/\s+/g, ' ') === b.replace(/\s+/g, ' ');

export const getDefaultIcebreaker = (language: Language): string => questionsIn(language)[0];

export interface IcebreakerDraw {
  /** Draw only from this category; every question when absent or null. */
  category?: IcebreakerCategory | null;
  /** The question on screen: never drawn again while the pool holds another. */
  except?: string;
}

/**
 * A question drawn at random from the language asked for, in the category
 * asked for. With no category and nothing to avoid, every question has the
 * same chance, as "Random" always gave them.
 */
export const getRandomIcebreaker = (
  language: Language,
  random: () => number = Math.random,
  { category = null, except }: IcebreakerDraw = {}
): string => {
  const questions = questionsIn(language);
  let pool = questions.filter((_question, index) => !category || ICEBREAKER_LIBRARY[index].category === category);
  if (pool.length === 0) pool = [...questions];
  if (except !== undefined && pool.length > 1) {
    const others = pool.filter(question => !sameText(question, except));
    if (others.length > 0) pool = others;
  }
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
};

/**
 * A built-in question in the requested language. A question the facilitator
 * wrote themselves is returned untouched: it is theirs, and there is nothing to
 * translate it from.
 */
export const localizeIcebreaker = (question: string, language: Language): string => {
  for (const questions of Object.values(ICEBREAKER_QUESTIONS)) {
    const index = questions.findIndex(candidate => sameText(candidate, question));
    if (index !== -1) return questionsIn(language)[index];
  }
  return question;
};

/** The category of a built-in question, in either language; `null` for one the facilitator wrote. */
export const categoryOfIcebreaker = (question: string): IcebreakerCategory | null => {
  for (const questions of Object.values(ICEBREAKER_QUESTIONS)) {
    const index = questions.findIndex(candidate => sameText(candidate, question));
    if (index !== -1) return ICEBREAKER_LIBRARY[index].category;
  }
  return null;
};

/** True when the question is one of the built-in questions of that language. */
export const isBuiltInIcebreaker = (question: string, language: Language): boolean =>
  questionsIn(language).some(candidate => sameText(candidate, question));
