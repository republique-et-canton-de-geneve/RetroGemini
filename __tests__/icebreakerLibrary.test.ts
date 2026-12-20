import { describe, expect, it } from 'vitest';
import {
  ICEBREAKER_CATEGORIES,
  ICEBREAKER_QUESTIONS,
  categoryOfIcebreaker,
  getRandomIcebreaker,
  localizeIcebreaker,
} from '../i18n/content/icebreakers';
import type { IcebreakerCategory } from '../i18n/content/icebreakers';
import { SUPPORTED_LANGUAGES } from '../i18n/languages';

/**
 * The content library (docs/agents/content-library.md) brings the icebreaker
 * questions to a hundred per language, each in a category the facilitator can
 * draw from. The twenty older questions keep their place at the head of the
 * lists (retroTemplates.test.ts pins them): a question is recognised, and
 * translated with the template, by its place in the parallel lists.
 */

const LONGEST_OLDER_QUESTION = 'Si vous pouviez maîtriser instantanément une compétence, laquelle choisiriez-vous\u202f?';

describe('the icebreaker library', () => {
  it('holds a hundred questions per language, the two lists parallel and without repeats', () => {
    for (const language of SUPPORTED_LANGUAGES) {
      expect(ICEBREAKER_QUESTIONS[language], language).toHaveLength(100);
      const folded = ICEBREAKER_QUESTIONS[language].map(question => question.toLowerCase().replace(/\s+/g, ' '));
      expect(new Set(folded).size, language).toBe(folded.length);
    }
  });

  it('sorts every question into one of seven categories, each with a dozen questions or more', () => {
    expect(ICEBREAKER_CATEGORIES).toEqual(['get_to_know', 'fun', 'team', 'check_in', 'work', 'remote', 'deeper']);
    for (const category of ICEBREAKER_CATEGORIES) {
      const inCategory = ICEBREAKER_QUESTIONS.en.filter(question => categoryOfIcebreaker(question) === category);
      expect(inCategory.length, category).toBeGreaterThanOrEqual(12);
    }
    for (const language of SUPPORTED_LANGUAGES) {
      for (const question of ICEBREAKER_QUESTIONS[language]) expect(categoryOfIcebreaker(question), question).not.toBeNull();
    }
  });

  it('puts a question and its translation in the same category', () => {
    ICEBREAKER_QUESTIONS.en.forEach((question, index) => {
      expect(categoryOfIcebreaker(ICEBREAKER_QUESTIONS.fr[index]), question).toBe(categoryOfIcebreaker(question));
    });
    expect(categoryOfIcebreaker('A question the facilitator wrote?')).toBeNull();
  });

  it('asks short questions: none longer than the longest the product already had', () => {
    // The phone layout sizes the question field to the tallest built-in
    // question (IcebreakerPhase.tsx); e2e/no-stray-scrollbars.spec.ts measures
    // the tallest ones at 320px.
    expect(ICEBREAKER_QUESTIONS.fr).toContain(LONGEST_OLDER_QUESTION);
    for (const language of SUPPORTED_LANGUAGES) {
      for (const question of ICEBREAKER_QUESTIONS[language]) {
        expect(question.length, question).toBeLessThanOrEqual(LONGEST_OLDER_QUESTION.length);
      }
    }
  });

  it('writes every question in the typography of its language', () => {
    for (const question of ICEBREAKER_QUESTIONS.en) expect(question, question).not.toMatch(/\u202f|\u00a0| [?!:;]/);
    for (const question of ICEBREAKER_QUESTIONS.fr) expect(question, question).not.toMatch(/ [?!:;»]|« |[^\u202f\u00a0][?!;]|[^\u00a0]:/);
  });
});

describe('drawing a question', () => {
  it('draws from the category asked for, in the language asked for', () => {
    for (const category of ICEBREAKER_CATEGORIES) {
      for (const draw of [0, 0.37, 0.999]) {
        const question = getRandomIcebreaker('fr', () => draw, { category });
        expect(ICEBREAKER_QUESTIONS.fr).toContain(question);
        expect(categoryOfIcebreaker(question), `${category} at ${draw}`).toBe(category);
      }
    }
  });

  it('draws from every question when no category is asked for, as it always did', () => {
    expect(getRandomIcebreaker('fr', () => 0, {})).toBe(ICEBREAKER_QUESTIONS.fr[0]);
    expect(getRandomIcebreaker('en', () => 0.999, { category: null })).toBe(ICEBREAKER_QUESTIONS.en[99]);
  });

  it('never draws the question already on screen again, while there is another', () => {
    const current = ICEBREAKER_QUESTIONS.en[0];
    for (const draw of [0, 0.5, 0.999]) {
      expect(getRandomIcebreaker('en', () => draw, { except: current })).not.toBe(current);
    }
    // Only the spacing differs: still the same question.
    const french = ICEBREAKER_QUESTIONS.fr[0].replace('\u202f', ' ');
    expect(getRandomIcebreaker('fr', () => 0, { except: french })).not.toBe(ICEBREAKER_QUESTIONS.fr[0]);
    const category: IcebreakerCategory = 'check_in';
    const first = getRandomIcebreaker('en', () => 0, { category });
    expect(getRandomIcebreaker('en', () => 0, { category, except: first })).not.toBe(first);
  });

  it('translates a library question with the template, like the older ones', () => {
    expect(localizeIcebreaker(ICEBREAKER_QUESTIONS.en[57], 'fr')).toBe(ICEBREAKER_QUESTIONS.fr[57]);
    expect(localizeIcebreaker(ICEBREAKER_QUESTIONS.fr[99], 'en')).toBe(ICEBREAKER_QUESTIONS.en[99]);
  });
});
