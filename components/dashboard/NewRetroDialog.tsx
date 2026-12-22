import React, { useMemo, useState } from 'react';
import type { Column, Team, User } from '../../types';
import { dataService } from '../../services/dataService';
import { useTranslation } from '../../i18n/I18nContext';
import { type Language, LANGUAGE_NATIVE_NAMES, SUPPORTED_LANGUAGES } from '../../i18n/languages';
import {
  getCustomTemplateStarterColumns,
  getDefaultRetroName,
  getRetroTemplateColumns,
  initialTemplateLanguage,
} from '../../i18n/content/retroTemplates';
import { countsUpFor, nameParts, nextSessionName } from '../../utils/sessionName';
import { DEFAULT_MOOD_QUESTION, type MoodQuestionId } from '../../utils/moodQuestions.js';
import ModalDialog from '../common/ModalDialog';
import RetroTemplatePicker from '../library/RetroTemplatePicker';
import {
  DEFAULT_RETRO_FORMAT,
  type RetroFormat,
  isHiddenBySearch,
  readSavedTemplates,
  retroFormatLabel,
} from '../library/retroFormats';
import { getSuggestedName, isDateLike } from './dashboardUtils';
import NameNumbersPicker from './NameNumbersPicker';
import NewRetroCustomTemplate from './NewRetroCustomTemplate';
import NewRetroMoodQuestionField from './NewRetroMoodQuestionField';
import SessionFacilitatorField from './SessionFacilitatorField';
import {
  DIALOG_OVERLAY,
  DIALOG_PANEL,
  DIALOG_TITLE,
  FIELD,
  FIELD_LABEL,
  ICON_BUTTON,
  PRIMARY_BUTTON,
  SECONDARY_BUTTON,
  SEGMENTED,
  SEGMENT_OFF,
  SEGMENT_ON,
  SETTING_ICON,
  SETTING_TITLE,
  SWITCH_KNOB,
  SWITCH_OFF,
  SWITCH_ON,
  SWITCH_TRACK,
} from './dashboardLook';

interface Props {
  team: Team;
  currentUser: User;
  onClose: () => void;
  /** The retrospective was created: its id, to open it. */
  onCreated: (sessionId: string) => void;
}

/** The settings column is a form: Enter in the session's name submits it, as the footer's Create button does. */
const FORM_ID = 'new-retro-form';
const CHOSEN_FORMAT_ID = 'new-retro-chosen-format';

/**
 * "Start New Retrospective" (docs/agents/content-library.md). From `lg` two
 * columns, the settings beside the formats; one column below. The dialog's
 * body is its one scroll region: the panel takes the screen's height (up to
 * 64rem) whatever the search leaves in it, so the header and the footer stay
 * put; on a screen too short for both (a phone held sideways) the panel
 * scrolls instead and the footer stays stuck to its bottom.
 *
 * Choose, then create: a format card selects that format (the first quick
 * format when the dialog opens), and the footer's Create button, named with
 * the chosen format beside it, starts the retrospective. A saved template and
 * the custom template go through the same button; the custom template is
 * saved under its name when it has one.
 *
 * Each opening starts afresh: the dialog is mounted when it opens, so its
 * state is the proposal for this retrospective, never what an earlier opening
 * left behind.
 */
const NewRetroDialog: React.FC<Props> = ({ team, currentUser, onClose, onCreated }) => {
  const { t, tRich, language } = useTranslation();
  const lastRetro = team.retrospectives[0];

  // A last name with two numbers or more ("AFC R&S 3/7 2703-Sprint 189") is
  // shown with a toggle per number, and the proposed name follows them; any
  // other keeps the rule it always had, its last number up by one.
  const lastRetroName = lastRetro?.name ?? '';
  const offersNameNumbers = !isDateLike(lastRetroName)
    && nameParts(lastRetroName).filter(part => part.number).length >= 2;

  // Language of the retro's *content* (column titles, icebreaker), chosen
  // independently of the interface language; see initialTemplateLanguage.
  const [templateLanguage, setTemplateLanguage] = useState<Language>(() => initialTemplateLanguage(lastRetro, language));
  // Which numbers of the last retro's name go up in the proposed one (utils/sessionName.ts).
  const [nameCountsUp, setNameCountsUp] = useState<boolean[]>(() => countsUpFor(lastRetroName, lastRetro?.nameIncrements));

  const suggestRetroName = (contentLanguage: Language, countsUp: boolean[] = nameCountsUp) =>
    offersNameNumbers
      ? nextSessionName(lastRetroName, countsUp)
      : getSuggestedName(lastRetroName || undefined, getDefaultRetroName(contentLanguage));

  const [retroName, setRetroName] = useState(() => suggestRetroName(templateLanguage));
  const [isAnonymous, setIsAnonymous] = useState(false);
  // Who facilitates the new retro: a member's id, or '' for the team's facilitator (51.0).
  const [facilitatorId, setFacilitatorId] = useState('');
  // A guided retrospective, or an open board (utils/openBoard.ts): every card activity on one screen, kept open.
  const [boardType, setBoardType] = useState<'guided' | 'open'>('guided');
  // The Welcome step's opening question (docs/agents/mood.md).
  const [moodQuestion, setMoodQuestion] = useState<MoodQuestionId>(DEFAULT_MOOD_QUESTION);
  const [format, setFormat] = useState<RetroFormat>(DEFAULT_RETRO_FORMAT);
  const [query, setQuery] = useState('');
  const [customCols, setCustomCols] = useState<Column[]>(() => getCustomTemplateStarterColumns(templateLanguage));
  const [templateName, setTemplateName] = useState('');

  const savedTemplates = useMemo(() => readSavedTemplates(team.customTemplates), [team.customTemplates]);
  const chosen = retroFormatLabel(format, templateLanguage, t);
  const chosenHidden = isHiddenBySearch(format, query, templateLanguage, savedTemplates, t);

  // The toggles rewrite the name only while it is still the proposed one: a
  // name the facilitator typed is theirs, as the language switch leaves it.
  const handleNameCountsUpChange = (next: boolean[]) => {
    if (retroName === nextSessionName(lastRetroName, nameCountsUp)) {
      setRetroName(nextSessionName(lastRetroName, next));
    }
    setNameCountsUp(next);
  };

  // Switching the template language re-words whatever the facilitator has not
  // touched yet — the proposed session name and the custom template's starter
  // columns — and leaves anything they typed alone.
  const handleTemplateLanguageChange = (nextLanguage: Language) => {
    if (nextLanguage === templateLanguage) return;
    if (retroName === suggestRetroName(templateLanguage)) {
      setRetroName(suggestRetroName(nextLanguage));
    }
    if (JSON.stringify(customCols) === JSON.stringify(getCustomTemplateStarterColumns(templateLanguage))) {
      setCustomCols(getCustomTemplateStarterColumns(nextLanguage));
    }
    setTemplateLanguage(nextLanguage);
  };

  /** The columns the chosen format starts the retrospective with, in the template language for a built-in one. */
  const columnsOf = (choice: RetroFormat): Column[] => {
    if (choice.kind === 'builtIn') return getRetroTemplateColumns(choice.id, templateLanguage);
    if (choice.kind === 'saved') return choice.cols;
    return customCols;
  };

  const handleCreate = (event: React.FormEvent) => {
    event.preventDefault();
    // A copy: the session must not share objects with the template it came from.
    const safeCols: Column[] = JSON.parse(JSON.stringify(columnsOf(format)));
    const finalName = retroName.trim() || getDefaultRetroName(templateLanguage);
    // The numbers chosen are kept for the next retro, while its name still
    // has one number per choice.
    const keepsNameNumbers = offersNameNumbers
      && nameParts(finalName).filter(part => part.number).length === nameCountsUp.length;
    const session = dataService.createSession(team.id, finalName, safeCols, {
      isAnonymous,
      templateLanguage,
      ...(boardType === 'open' ? { openBoard: true } : {}),
      ...(keepsNameNumbers ? { nameIncrements: nameCountsUp } : {}),
      ...(facilitatorId ? { facilitatorId } : {}),
      ...(boardType === 'guided' && moodQuestion !== DEFAULT_MOOD_QUESTION ? { moodQuestion } : {})
    });
    // The custom template is saved when it was given a name.
    if (format.kind === 'custom' && templateName) {
      dataService.saveTemplate(team.id, { name: templateName, cols: safeCols });
    }
    onCreated(session.id);
  };

  return (
    <ModalDialog
      labelledBy="dashboard-new-retro-title"
      onClose={onClose}
      // Holds unsaved input: only a deliberate Escape or Cancel closes it.
      closeOnBackdropClick={false}
      overlayClassName={DIALOG_OVERLAY}
      // On a short screen the panel scrolls under its sticky footer: a scroll
      // padding taller than the footer (a row from sm, about 71px; the line
      // over the buttons below, about 95px) keeps the control the keyboard
      // reaches above it, never under it (WCAG 2.4.7, technique C43).
      panelClassName={`${DIALOG_PANEL} max-w-5xl h-full max-h-256 flex flex-col [@media(max-height:30rem)]:overflow-y-auto sm:[@media(max-height:30rem)]:scroll-pb-24 max-sm:[@media(max-height:30rem)]:scroll-pb-36`}
    >
      <>
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-6 sm:py-4 lg:px-8">
          <h2 id="dashboard-new-retro-title" className={DIALOG_TITLE}>{t('dashboard.newRetro.title')}</h2>
          <button type="button" onClick={onClose} className={`${ICON_BUTTON} -mr-2`} aria-label={t('dashboard.newRetro.close')}>
            <span className="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>

        {/* The one scroll region; `relative`, so a visually hidden status
            inside it (a column's move) scrolls nothing else. */}
        <div
          className="relative min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-6 lg:px-8 [@media(max-height:30rem)]:flex-none [@media(max-height:30rem)]:overflow-visible"
          data-testid="new-retro-body"
        >
          <div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-10">
            <form id={FORM_ID} noValidate onSubmit={handleCreate} className="min-w-0">
              <h3 className={SETTING_TITLE}>
                <span className={SETTING_ICON} aria-hidden="true">tune</span>
                {t('dashboard.newRetro.settings')}
              </h3>

              <div className="mt-3 space-y-5">
                <div>
                  <label htmlFor="new-retro-name" className={`${FIELD_LABEL} mb-1.5`}>{t('dashboard.form.sessionName')}</label>
                  <input
                    id="new-retro-name"
                    type="text"
                    value={retroName}
                    onChange={(e) => setRetroName(e.target.value)}
                    enterKeyHint="go"
                    className={`${FIELD} font-medium`}
                  />
                  {offersNameNumbers && (
                    <NameNumbersPicker baseName={lastRetroName} countsUp={nameCountsUp} onChange={handleNameCountsUpChange} />
                  )}
                </div>

                <div className="empty:hidden">
                  <SessionFacilitatorField
                    id="new-retro-facilitator"
                    members={team.members}
                    value={facilitatorId}
                    onChange={setFacilitatorId}
                    viewerId={currentUser.id}
                  />
                </div>

                {/* The settings of the new session: one panel, hairlines
                    between them, rather than a box per setting. */}
                <div className="rounded-xl border border-slate-200 divide-y divide-slate-200">
                  <div className="p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div id="board-type-label" className="text-sm font-semibold text-slate-900">{t('dashboard.newRetro.boardTypeLabel')}</div>
                      <div
                        role="group"
                        aria-labelledby="board-type-label"
                        aria-describedby="board-type-hint"
                        className={`${SEGMENTED} max-w-full`}
                      >
                        {(['guided', 'open'] as const).map(option => (
                          <button
                            key={option}
                            type="button"
                            aria-pressed={boardType === option}
                            onClick={() => setBoardType(option)}
                            className={boardType === option ? SEGMENT_ON : SEGMENT_OFF}
                            data-testid={`board-type-${option}`}
                          >
                            {option === 'open' ? t('dashboard.newRetro.boardTypeOpen') : t('dashboard.newRetro.boardTypeGuided')}
                          </button>
                        ))}
                      </div>
                    </div>
                    <p id="board-type-hint" className="text-xs text-slate-600 mt-1.5">
                      {boardType === 'open' ? t('dashboard.newRetro.boardTypeOpenHint') : t('dashboard.newRetro.boardTypeGuidedHint')}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-3 p-4">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{t('dashboard.form.anonymousMode')}</div>
                      <p className="text-xs text-slate-600 mt-0.5">{t('dashboard.newRetro.anonymousHint')}</p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isAnonymous}
                      onClick={() => setIsAnonymous(!isAnonymous)}
                      className={`${SWITCH_TRACK} ${isAnonymous ? SWITCH_ON : SWITCH_OFF}`}
                      aria-label={t('dashboard.form.toggleAnonymous')}
                    >
                      <span className={`${SWITCH_KNOB} ${isAnonymous ? 'translate-x-5' : ''}`}></span>
                    </button>
                  </div>

                  <div className="p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div id="template-language-label" className="text-sm font-semibold text-slate-900">{t('templates.language.label')}</div>
                      <div
                        role="group"
                        aria-labelledby="template-language-label"
                        aria-describedby="template-language-hint"
                        className={`${SEGMENTED} max-w-full`}
                      >
                        {SUPPORTED_LANGUAGES.map(option => (
                          <button
                            key={option}
                            type="button"
                            lang={option}
                            aria-pressed={templateLanguage === option}
                            onClick={() => handleTemplateLanguageChange(option)}
                            className={templateLanguage === option ? SEGMENT_ON : SEGMENT_OFF}
                            data-testid={`template-language-${option}`}
                          >
                            {LANGUAGE_NATIVE_NAMES[option]}
                          </button>
                        ))}
                      </div>
                    </div>
                    <p id="template-language-hint" className="text-xs text-slate-600 mt-1.5">{t('templates.language.hint')}</p>
                  </div>
                  {/* An open board has no Welcome step to ask it at. */}
                  {boardType === 'guided' && (
                    <NewRetroMoodQuestionField id="new-retro-mood-question" value={moodQuestion} onChange={setMoodQuestion} />
                  )}
                </div>
              </div>
            </form>

            {/* Outside the form: Enter in the search or on a card creates nothing. */}
            <RetroTemplatePicker
              templateLanguage={templateLanguage}
              savedTemplates={savedTemplates}
              value={format}
              onChange={setFormat}
              query={query}
              onQueryChange={setQuery}
              customEditor={
                <NewRetroCustomTemplate
                  templateName={templateName}
                  onTemplateNameChange={setTemplateName}
                  columns={customCols}
                  onColumnsChange={setCustomCols}
                />
              }
            />
          </div>
        </div>

        <div className="flex shrink-0 flex-col gap-3 rounded-b-2xl border-t border-slate-200 bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4 lg:px-8 [@media(max-height:30rem)]:sticky [@media(max-height:30rem)]:bottom-0">
          <p id={CHOSEN_FORMAT_ID} className="min-w-0 text-sm text-slate-700 wrap-break-word" data-testid="new-retro-chosen-format">
            {tRich('dashboard.newRetro.chosenFormat', {
              name: <strong lang={chosen.lang} className="font-semibold text-slate-900">{chosen.name}</strong>,
            })}
            {chosenHidden && (
              <>
                {' '}
                <span className="text-slate-600">{t('dashboard.newRetro.chosenHidden')}</span>
              </>
            )}
          </p>
          {/* One row while both fit, Create on the right; on a narrower
              phone Create goes above Cancel, each the footer's width. */}
          <div className="flex flex-wrap-reverse gap-2 sm:shrink-0 sm:flex-nowrap">
            <button type="button" onClick={onClose} className={`${SECONDARY_BUTTON} grow px-3 py-2 text-sm sm:grow-0 sm:px-4`}>{t('common.cancel')}</button>
            <button
              type="submit"
              form={FORM_ID}
              aria-describedby={CHOSEN_FORMAT_ID}
              className={`${PRIMARY_BUTTON} grow px-3 py-2 text-sm sm:grow-0 sm:px-5`}
              data-testid="new-retro-create"
            >
              {t('dashboard.newRetro.create')}
            </button>
          </div>
        </div>
      </>
    </ModalDialog>
  );
};

export default NewRetroDialog;
