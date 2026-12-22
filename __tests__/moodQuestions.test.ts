import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MOOD_QUESTION,
  MOOD_QUESTION_IDS,
  isMoodQuestion,
  moodAnswersOf,
  moodQuestionNameKey,
  moodQuestionOf,
  writeMoodAnswer,
  writeMoodQuestion
} from '../utils/moodQuestions.js';

/**
 * The opening question of the Welcome step (docs/agents/mood.md), as every
 * reader takes it: the step, the participants panel and the header, the
 * Insights tab and the meeting export. Absent, today's sprint question, which
 * writes `happiness` exactly as before the setting existed.
 */

const session = (fields: Record<string, unknown> = {}) => ({
  settings: { revealHappiness: false },
  happiness: {},
  ...fields
});

describe('the question in force', () => {
  it('is today’s sprint question when the session names none, or one this release does not know', () => {
    expect(DEFAULT_MOOD_QUESTION).toBe('sprint');
    expect(moodQuestionOf(session())).toBe('sprint');
    expect(moodQuestionOf(session({ settings: { moodQuestion: 'weather' } }))).toBe('sprint');
    expect(moodQuestionOf(session({ settings: { moodQuestion: 42 } }))).toBe('sprint');
    expect(moodQuestionOf({})).toBe('sprint');
    expect(moodQuestionOf(null)).toBe('sprint');
    expect(moodQuestionOf({ settings: 'energy' })).toBe('sprint');
  });

  it('is the one the facilitator chose', () => {
    expect(moodQuestionOf(session({ settings: { moodQuestion: 'energy' } }))).toBe('energy');
  });

  it('is one of six, the sprint question first', () => {
    expect(MOOD_QUESTION_IDS).toEqual(['sprint', 'energy', 'safety', 'collaboration', 'workload', 'confidence']);
    for (const id of MOOD_QUESTION_IDS) expect(isMoodQuestion(id)).toBe(true);
    expect(isMoodQuestion('toString')).toBe(false);
    expect(isMoodQuestion(undefined)).toBe(false);
  });

  it('names its words in the mood dictionary', () => {
    expect(moodQuestionNameKey('workload')).toBe('mood.question.workload.name');
  });
});

describe('the answers to a question', () => {
  it('are the happiness votes for the sprint question', () => {
    const retro = session({ happiness: { ana: 4, ben: 2 }, moodAnswers: { ana: { sprint: 1 } } });
    expect(moodAnswersOf(retro)).toEqual({ ana: 4, ben: 2 });
  });

  it('are the answers given to that question, and never an answer to another one', () => {
    const retro = session({
      settings: { moodQuestion: 'energy' },
      happiness: { ana: 4, carl: 5 },
      moodAnswers: { ana: { energy: 2, safety: 5 }, ben: { safety: 3 }, dora: { energy: 5 } }
    });
    expect(moodAnswersOf(retro)).toEqual({ ana: 2, dora: 5 });
    expect(moodAnswersOf(retro, 'safety')).toEqual({ ana: 5, ben: 3 });
    expect(moodAnswersOf(retro, 'sprint')).toEqual({ ana: 4, carl: 5 });
  });

  it('leave out what is not a score from 1 to 5, whatever a client wrote', () => {
    const retro = session({
      settings: { moodQuestion: 'energy' },
      happiness: { ana: 0, ben: '3', carl: 6, dora: 3 },
      moodAnswers: { ana: { energy: 7 }, ben: 'energy', carl: { energy: Number.NaN }, dora: { energy: 1 }, eve: null }
    });
    expect(moodAnswersOf(retro)).toEqual({ dora: 1 });
    expect(moodAnswersOf(retro, 'sprint')).toEqual({ dora: 3 });
    expect(moodAnswersOf(session({ happiness: 'none', moodAnswers: [] }))).toEqual({});
    expect(moodAnswersOf(null)).toEqual({});
  });
});

describe('writing an answer', () => {
  it('writes the happiness vote for the sprint question, exactly as before', () => {
    const draft = session({ happiness: { ben: 2 } }) as Record<string, unknown>;
    writeMoodAnswer(draft, 'ana', 4);
    expect(draft.happiness).toEqual({ ben: 2, ana: 4 });
    expect(draft).not.toHaveProperty('moodAnswers');
  });

  it('writes another question’s answer beside the person’s answers to the others', () => {
    const draft = session({ settings: { moodQuestion: 'safety' }, happiness: { ana: 4 }, moodAnswers: { ana: { energy: 2 } } }) as Record<string, unknown>;
    writeMoodAnswer(draft, 'ana', 5);
    expect(draft.moodAnswers).toEqual({ ana: { energy: 2, safety: 5 } });
    expect(draft.happiness).toEqual({ ana: 4 });
    writeMoodAnswer(draft, 'ben', 1);
    expect(draft.moodAnswers).toEqual({ ana: { energy: 2, safety: 5 }, ben: { safety: 1 } });
  });
});

describe('choosing the question', () => {
  it('stores another question, and the sprint question as no setting at all', () => {
    const draft = session() as { settings: Record<string, unknown> };
    writeMoodQuestion(draft, 'confidence');
    expect(draft.settings.moodQuestion).toBe('confidence');
    writeMoodQuestion(draft, 'sprint');
    expect(draft.settings).not.toHaveProperty('moodQuestion');
    writeMoodQuestion(draft, 'weather');
    expect(draft.settings).not.toHaveProperty('moodQuestion');
  });
});
