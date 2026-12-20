import { describe, expect, it } from 'vitest';
import { cardWords, rankWords, WORD_LIST_LENGTH } from '../components/dashboard/insights/insightsWords';
import { STOP_WORDS } from '../components/dashboard/insights/insightsStopWords';

/**
 * What the team writes about (the Insights tab): the words of the cards, each
 * counted once per card, without the language's common words, numbers and
 * one-letter words. The stop words are chosen by each retrospective's template
 * language, never by the reader's interface language.
 */

const words = (text: string, language: 'en' | 'fr' | 'unknown' = 'en') => [...cardWords(text, language)].sort();

describe('the words of one card', () => {
  it('folds the case and leaves out the common English words', () => {
    expect(words('The Deploy pipeline is SLOW and the tests are flaky')).toEqual(['deploy', 'flaky', 'pipeline', 'slow', 'tests']);
  });

  it('leaves out numbers and one-letter words, and keeps a word that holds a digit', () => {
    expect(words('3 bugs in v2, 10% of builds failed: x 2026 a')).toEqual(['bugs', 'builds', 'failed', 'v2']);
  });

  it('counts a word once per card, however often the card repeats it', () => {
    expect(words('deploy, deploy and deploy again')).toEqual(['deploy']);
  });

  it('keeps a hyphenated word whole', () => {
    expect(words('A follow-up on the stand-up')).toEqual(['follow-up', 'stand-up']);
  });

  it('reads an English possessive as its word and leaves out a contraction', () => {
    expect(words("The team's backlog: we don't groom it, it's huge")).toEqual(['backlog', 'groom', 'huge', 'team']);
    expect(words('The team’s backlog')).toEqual(['backlog', 'team']);
  });

  it('strips a French elision and leaves out the common French words', () => {
    expect(words("L'équipe n'a pas assez de temps pour l’intégration qu'on attend", 'fr')).toEqual([
      'attend',
      'intégration',
      'temps',
      'équipe'
    ]);
    expect(words("Aujourd'hui, c'est-à-dire jamais", 'fr')).toEqual([]);
  });

  it('keeps the accents of a word and folds its case', () => {
    expect(words('ÉQUIPE Déploiement', 'fr')).toEqual(['déploiement', 'équipe']);
  });

  it('chooses the stop words by the language it is given, not by the words themselves', () => {
    // "the" is no French word: on a French retrospective it is a word like any other.
    expect(words('the plan', 'fr')).toEqual(['plan', 'the']);
    expect(words('le plan', 'en')).toEqual(['le', 'plan']);
  });

  it('leaves out ordinal numbers, links and email addresses', () => {
    expect(words('1st sprint, 2nd sprint')).toEqual(['sprint']);
    expect(words('2e sprint, 1er jour', 'fr')).toEqual(['jour', 'sprint']);
    expect(words('See https://wiki.example.org/deploy and mail ops@example.org')).toEqual(['mail']);
  });

  it('leaves out a hyphenated word made of common words only', () => {
    expect(words('so-so planning')).toEqual(['planning']);
  });

  it('reads an accent typed as two characters as the same letter', () => {
    expect(words('E\u0301QUIPE équipe', 'fr')).toEqual(['équipe']);
  });

  it('applies both languages to a retrospective that stores no language', () => {
    expect(words("Le déploiement est trop lent, the deploy too, l'équipe n'a pas don't", 'unknown')).toEqual([
      'deploy',
      'déploiement',
      'lent',
      'équipe'
    ]);
  });

  it('reads anything but text as no words', () => {
    expect(words(undefined as unknown as string)).toEqual([]);
    expect(words(42 as unknown as string)).toEqual([]);
    expect(words('')).toEqual([]);
  });
});

describe('the ranked list', () => {
  it('ranks the words by the number of cards they appear in, then alphabetically', () => {
    const ranked = rankWords([
      { text: 'zebra crossing', language: 'en' },
      { text: 'apple pipeline', language: 'en' },
      { text: 'pipeline pipeline crossing', language: 'en' },
      { text: 'pipeline', language: 'en' }
    ]);
    expect(ranked).toEqual([
      { word: 'pipeline', cards: 3 },
      { word: 'crossing', cards: 2 },
      { word: 'apple', cards: 1 },
      { word: 'zebra', cards: 1 }
    ]);
  });

  it('sorts accented words where a reader looks for them, not after z', () => {
    const ranked = rankWords([
      { text: 'zèbre', language: 'fr' },
      { text: 'équipe', language: 'fr' },
      { text: 'outil', language: 'fr' }
    ]);
    expect(ranked.map((entry) => entry.word)).toEqual(['équipe', 'outil', 'zèbre']);
  });

  it('applies each card’s own language', () => {
    const ranked = rankWords([
      { text: 'le déploiement', language: 'fr' },
      { text: 'the déploiement', language: 'en' }
    ]);
    expect(ranked).toEqual([{ word: 'déploiement', cards: 2 }]);
  });

  it(`keeps the first ${WORD_LIST_LENGTH} words`, () => {
    const cards = Array.from({ length: WORD_LIST_LENGTH + 5 }, (_, index) => ({
      text: `word${String.fromCharCode(97 + (index % 26))}${index}`,
      language: 'en' as const
    }));
    expect(rankWords(cards)).toHaveLength(WORD_LIST_LENGTH);
    expect(rankWords(cards, 3)).toHaveLength(3);
  });

  it('gives no word for no card', () => {
    expect(rankWords([])).toEqual([]);
  });
});

describe('the stop words', () => {
  it('are written in lower case, one word each, in both languages', () => {
    for (const language of ['en', 'fr'] as const) {
      for (const word of STOP_WORDS[language]) {
        expect(word, `${language}: ${word}`).toBe(word.toLocaleLowerCase(language));
        expect(word, `${language}: ${word}`).not.toMatch(/\s/);
      }
    }
  });

  it('leave out the words that top every retrospective without naming a topic', () => {
    for (const word of ['the', 'and', 'good', 'need', 'things']) expect(STOP_WORDS.en.has(word), word).toBe(true);
    for (const word of ['le', 'est', 'bien', 'besoin', 'choses']) expect(STOP_WORDS.fr.has(word), word).toBe(true);
  });

  it('leave out « ça », and « ca » as a keyboard without a cedilla writes it, which would top every French list', () => {
    for (const word of ['ça', 'ca']) expect(STOP_WORDS.fr.has(word), word).toBe(true);
    const ranked = rankWords(
      ['Ça marche bien', 'ça manque de tests', 'Le déploiement, ça bloque', 'La CI ca va', 'Les revues de code'].map((text) => ({
        text,
        language: 'fr' as const
      }))
    );
    expect(ranked.map((entry) => entry.word)).not.toContain('ça');
    expect(ranked.map((entry) => entry.word)).not.toContain('ca');
  });
});
