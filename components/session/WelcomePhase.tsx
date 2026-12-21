import React, { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import { RetroSession, User } from '../../types';
import { moodAnswersOf, moodQuestionOf, writeMoodAnswer, writeMoodQuestion } from '../../utils/moodQuestions.js';
import { LINK_BUTTON } from '../dashboard/dashboardLook';
import { MOOD_CATALOG } from './mood/moodCatalog';
import MoodChoices from './mood/MoodChoices';
import MoodQuestionDialog from './mood/MoodQuestionDialog';
import MoodResults from './mood/MoodResults';

interface Props {
  session: RetroSession;
  currentUser: User;
  participantsCount: number;
  isFacilitator: boolean;
  updateSession: (updater: (session: RetroSession) => void) => void;
  onNext: () => void;
}

const WelcomePhase: React.FC<Props> = ({
  session,
  currentUser,
  participantsCount,
  isFacilitator,
  updateSession,
  onNext
}) => {
  const { t } = useTranslation();
  const questionId = `${useId().replace(/:/g, '')}-question`;
  const [choosingQuestion, setChoosingQuestion] = useState(false);
  // The opening question in force and the answers given to it alone
  // (docs/agents/mood.md): an answer to another question, or the sprint
  // question's from an older release, is not one of them.
  const question = moodQuestionOf(session);
  const copy = MOOD_CATALOG[question];
  const answers = moodAnswersOf(session, question);
  // Votes from participants marked as having left the retro are not counted:
  // the session should never wait on (or report) someone who is gone.
  const leftSet = new Set(session.leftUsers ?? []);
  const scores = Object.entries(answers).filter(([userId]) => !leftSet.has(userId)).map(([, score]) => score);
  const voterCount = scores.length;
  const revealed = session.settings.revealHappiness;
  // Only the facilitator changes the question, and only until the results
  // are revealed: what is shown then is the result of one question.
  const mayChangeQuestion = isFacilitator && !revealed;
  const headingRef = useRef<HTMLHeadingElement>(null);

  // The right can go while the dialog is open (the results revealed from the
  // facilitator's other screen, the role handed on): the dialog goes with it,
  // and does not come back by itself should the right return. Its link went
  // too, so the focus it would have gone back to lands on the step's heading.
  useEffect(() => {
    if (!choosingQuestion || mayChangeQuestion) return;
    setChoosingQuestion(false);
    if (!document.activeElement || document.activeElement === document.body) headingRef.current?.focus();
  }, [choosingQuestion, mayChangeQuestion]);

  return (
    // Positioned, as every phase box that scrolls on its own: nothing
    // absolutely positioned in it scrolls the page around it
    // (__tests__/phaseScrollBoxes.test.ts). `my-auto` centres the content
    // only while there is room to spare: centred by `justify-center`, a step
    // taller than the screen (a phone, its answers listed one per line) lost
    // its top, where no scroll reaches.
    <div className="relative flex flex-col items-center h-full p-8 overflow-y-auto bg-slate-50">
      <div className="my-auto w-full flex flex-col items-center">
        <h2 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight text-slate-900 mb-2 text-center outline-hidden">{t(copy.title)}</h2>
        {/* Polite: a participant hears the new question when the facilitator changes it. */}
        <p id={questionId} aria-live="polite" className="text-slate-600 mb-8 text-center">{t(copy.text)}</p>
        {mayChangeQuestion && (
          <button type="button" onClick={() => setChoosingQuestion(true)} className={`${LINK_BUTTON} -mt-5 mb-8`}>
            <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">edit</span>
            {t('mood.change.open')}
          </button>
        )}

        <MoodChoices
          copy={copy}
          selected={answers[currentUser.id]}
          labelledBy={questionId}
          onChoose={(score) => updateSession((draft) => writeMoodAnswer(draft, currentUser.id, score))}
        />

        {!revealed ? (
          <div className="mb-8 text-center">
            <div className="text-lg font-semibold tabular-nums text-slate-700 mb-3">
              {t('phases.welcome.votedCount', { voted: voterCount, total: participantsCount })}
            </div>
            {isFacilitator && (
              <button
                onClick={() =>
                  updateSession((draft) => {
                    draft.settings.revealHappiness = true;
                  })
                }
                className="bg-indigo-600 text-white px-6 py-2 rounded-lg font-semibold hover:bg-indigo-700 btn-brand-glow transition"
              >
                {t('phases.shared.revealResults')}
              </button>
            )}
          </div>
        ) : (
          <MoodResults copy={copy} scores={scores} participantsCount={participantsCount} />
        )}
        {isFacilitator && (
          <button
            onClick={onNext}
            className="mt-12 bg-white text-slate-700 border border-slate-200 px-6 py-2 rounded-lg font-semibold hover:border-slate-300 hover:bg-slate-50 transition"
          >
            {t('phases.shared.nextPhase')}
          </button>
        )}
      </div>

      {choosingQuestion && mayChangeQuestion && (
        <MoodQuestionDialog
          current={question}
          answeredCount={voterCount}
          onCancel={() => setChoosingQuestion(false)}
          onChoose={(next) => {
            setChoosingQuestion(false);
            // Checked again on the session the write is built on: results
            // revealed meanwhile keep the question they were counted on.
            if (next !== question) {
              updateSession((draft) => {
                if (!draft.settings.revealHappiness) writeMoodQuestion(draft, next);
              });
            }
          }}
        />
      )}
    </div>
  );
};

export default WelcomePhase;
