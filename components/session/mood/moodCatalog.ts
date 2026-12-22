import type { MessageKey } from '../../../i18n/translate';
import type { MoodQuestionId } from '../../../utils/moodQuestions.js';

/**
 * The words and the faces of each opening question (docs/agents/mood.md),
 * the one place a screen finds them. The ids, the default and how a session
 * stores the question and its answers are in `utils/moodQuestions.js`.
 *
 * Every question has five choices, worst to best, each an emoji and words.
 * The emoji is decoration (aria-hidden where it is drawn): the words name the
 * choice, on screen and to a screen reader. The sprint question keeps the
 * title, the question and the faces it always had.
 */

export interface MoodChoice {
  emoji: string;
  label: MessageKey;
}

export interface MoodQuestionCopy {
  id: MoodQuestionId;
  /** What the pickers, the Insights tab and the meeting export call it. */
  name: MessageKey;
  /** The Welcome step's heading. */
  title: MessageKey;
  /** The question itself. */
  text: MessageKey;
  /** The participants panel's line under the list, "{done} / {total} …". */
  footer: MessageKey;
  choices: readonly [MoodChoice, MoodChoice, MoodChoice, MoodChoice, MoodChoice];
}

export const MOOD_CATALOG: Readonly<Record<MoodQuestionId, MoodQuestionCopy>> = {
  sprint: {
    id: 'sprint',
    name: 'mood.question.sprint.name',
    title: 'phases.welcome.title',
    text: 'phases.welcome.question',
    footer: 'phases.participants.footerHappiness',
    choices: [
      { emoji: '⛈️', label: 'mood.question.sprint.choice1' },
      { emoji: '🌧️', label: 'mood.question.sprint.choice2' },
      { emoji: '☁️', label: 'mood.question.sprint.choice3' },
      { emoji: '🌤️', label: 'mood.question.sprint.choice4' },
      { emoji: '☀️', label: 'mood.question.sprint.choice5' }
    ]
  },
  energy: {
    id: 'energy',
    name: 'mood.question.energy.name',
    title: 'mood.question.energy.title',
    text: 'mood.question.energy.text',
    footer: 'mood.participants.footer',
    choices: [
      { emoji: '😫', label: 'mood.question.energy.choice1' },
      { emoji: '😪', label: 'mood.question.energy.choice2' },
      { emoji: '😐', label: 'mood.question.energy.choice3' },
      { emoji: '🙂', label: 'mood.question.energy.choice4' },
      { emoji: '⚡', label: 'mood.question.energy.choice5' }
    ]
  },
  safety: {
    id: 'safety',
    name: 'mood.question.safety.name',
    title: 'mood.question.safety.title',
    text: 'mood.question.safety.text',
    footer: 'mood.participants.footer',
    choices: [
      { emoji: '😰', label: 'mood.question.safety.choice1' },
      { emoji: '😟', label: 'mood.question.safety.choice2' },
      { emoji: '😐', label: 'mood.question.safety.choice3' },
      { emoji: '🙂', label: 'mood.question.safety.choice4' },
      { emoji: '😌', label: 'mood.question.safety.choice5' }
    ]
  },
  collaboration: {
    id: 'collaboration',
    name: 'mood.question.collaboration.name',
    title: 'mood.question.collaboration.title',
    text: 'mood.question.collaboration.text',
    footer: 'mood.participants.footer',
    choices: [
      { emoji: '💔', label: 'mood.question.collaboration.choice1' },
      { emoji: '😕', label: 'mood.question.collaboration.choice2' },
      { emoji: '😐', label: 'mood.question.collaboration.choice3' },
      { emoji: '🤝', label: 'mood.question.collaboration.choice4' },
      { emoji: '🙌', label: 'mood.question.collaboration.choice5' }
    ]
  },
  workload: {
    id: 'workload',
    name: 'mood.question.workload.name',
    title: 'mood.question.workload.title',
    text: 'mood.question.workload.text',
    footer: 'mood.participants.footer',
    choices: [
      { emoji: '🤯', label: 'mood.question.workload.choice1' },
      { emoji: '😓', label: 'mood.question.workload.choice2' },
      { emoji: '😐', label: 'mood.question.workload.choice3' },
      { emoji: '🙂', label: 'mood.question.workload.choice4' },
      { emoji: '😎', label: 'mood.question.workload.choice5' }
    ]
  },
  confidence: {
    id: 'confidence',
    name: 'mood.question.confidence.name',
    title: 'mood.question.confidence.title',
    text: 'mood.question.confidence.text',
    footer: 'mood.participants.footer',
    choices: [
      { emoji: '😨', label: 'mood.question.confidence.choice1' },
      { emoji: '🤔', label: 'mood.question.confidence.choice2' },
      { emoji: '😐', label: 'mood.question.confidence.choice3' },
      { emoji: '🙂', label: 'mood.question.confidence.choice4' },
      { emoji: '💪', label: 'mood.question.confidence.choice5' }
    ]
  }
};
