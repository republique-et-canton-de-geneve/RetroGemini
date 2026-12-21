import type { RetroSession } from '../../types';
import { isOpenBoard } from '../../utils/openBoard';
import { DEFAULT_MOOD_QUESTION, moodQuestionOf, type MoodQuestionId } from '../../utils/moodQuestions.js';

/**
 * The opening question a new retrospective starts with in the "Start New
 * Retrospective" dialog (docs/agents/mood.md): the one the team's latest
 * guided retrospective asked, so a team that follows its energy from one
 * retrospective to the next keeps the series going in the Insights tab. An
 * open board asks none and is skipped; with no guided retrospective yet, the
 * sprint question. The list is the team record's, newest first.
 */
export const initialMoodQuestion = (retrospectives: readonly RetroSession[]): MoodQuestionId => {
  const latest = retrospectives.find((retro) => !isOpenBoard(retro));
  return latest ? moodQuestionOf(latest) : DEFAULT_MOOD_QUESTION;
};
