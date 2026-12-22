import React, { useId } from 'react';
import type { Language } from '../../i18n/languages';
import { useTranslation } from '../../i18n/I18nContext';
import { getRetroTemplateWords } from '../../i18n/content/retroTemplates';
import {
  CHOICE_CARD,
  CHOICE_CARD_OFF,
  CHOICE_CARD_ON,
  CHOICE_TICK_ICON,
  FIELD,
  FIELD_LABEL,
  SECTION_LABEL,
  SETTING_ICON,
  SETTING_TITLE,
} from '../dashboard/dashboardLook';
import { RETRO_TEMPLATE_GROUP_LABEL } from './retroTemplateGroups';
import {
  type RetroFormat,
  type SavedRetroTemplate,
  isHiddenBySearch,
  retroFormatLabel,
  savedIndexOf,
  savedTemplateColumns,
  shownBuiltInGroups,
  shownSavedTemplates,
} from './retroFormats';

interface Props {
  /** The retro's template language: the words of every built-in template, and what the search reads of them. */
  templateLanguage: Language;
  /** The team's saved templates, in the order the team record holds them. */
  savedTemplates: readonly SavedRetroTemplate[];
  /** The chosen format. */
  value: RetroFormat;
  /** Another format was chosen. Choosing creates nothing: the dialog's button does. */
  onChange: (format: RetroFormat) => void;
  /** The search, held by the dialog: its footer says when the search hides the chosen format. */
  query: string;
  onQueryChange: (query: string) => void;
  /** The custom template's editor, drawn under its card while that card is chosen. */
  customEditor?: React.ReactNode;
}

interface ChoiceProps {
  /** Unique within the picker: the ids of the card's words are made from it. */
  id: string;
  radioName: string;
  name: string;
  description: string;
  chosen: boolean;
  onChoose: () => void;
  testId: string;
}

/**
 * One format, a native radio drawn as a card: the radio says its state and
 * takes the keyboard, its name is the card's title and its description the
 * words below it. The chosen card takes the brand's edge and a tick
 * (`CHOICE_*` in dashboardLook.ts).
 */
const FormatChoice: React.FC<ChoiceProps> = ({ id, radioName, name, description, chosen, onChoose, testId }) => (
  <label className={`${CHOICE_CARD} ${chosen ? CHOICE_CARD_ON : CHOICE_CARD_OFF}`} data-testid={testId}>
    <input
      type="radio"
      name={radioName}
      value={id}
      checked={chosen}
      onChange={onChoose}
      aria-labelledby={`${id}-name`}
      aria-describedby={`${id}-text`}
      className="mt-0.5 size-4 shrink-0 accent-indigo-600"
    />
    <span className="min-w-0">
      <span id={`${id}-name`} className="block font-semibold text-slate-900 wrap-break-word">{name}</span>
      <span id={`${id}-text`} className="mt-0.5 block text-xs text-slate-600 wrap-break-word">{description}</span>
    </span>
    {chosen && <span className={CHOICE_TICK_ICON} aria-hidden="true">check_circle</span>}
  </label>
);

const CARD_GRID = 'grid grid-cols-1 sm:grid-cols-2 gap-3';

/**
 * The formats of the "Start New Retrospective" dialog: a search field, the
 * built-in templates sorted by kind under a heading each, the team's saved
 * templates, then the custom template (docs/agents/content-library.md). One
 * group of native radios: choosing a card selects it and creates nothing, the
 * dialog's Create button starts the retrospective with it. Nothing here
 * scrolls in a box of its own: the dialog's body is the one scroll region.
 *
 * The search reads what the cards show — a built-in template's name,
 * description and column titles in the template language and its kind's
 * name, a saved template's name and column titles — and its result is said
 * in a status line the field is described by. The custom template is never
 * searched out. A search that hides the chosen format leaves it chosen, and
 * the status line says so.
 *
 * Escape in a field that holds a search clears the search and stops there:
 * the dialog closes on the next one, as it does from anywhere else.
 */
const RetroTemplatePicker: React.FC<Props> = ({
  templateLanguage,
  savedTemplates,
  value,
  onChange,
  query,
  onQueryChange,
  customEditor,
}) => {
  const { t, tp, tRich } = useTranslation();
  const base = useId();
  const fieldId = `${base}-search`;
  const statusId = `${base}-status`;
  const radioName = `${base}-format`;

  const groups = shownBuiltInGroups(query, templateLanguage, t);
  const saved = shownSavedTemplates(savedTemplates, query);
  const chosenSaved = savedIndexOf(savedTemplates, value);
  const shown = groups.reduce((sum, entry) => sum + entry.templates.length, 0) + saved.length;
  const searched = query.trim();
  const hidden = isHiddenBySearch(value, query, templateLanguage, savedTemplates, t);
  const chosenLabel = retroFormatLabel(value, templateLanguage, t);

  const statusText = searched === ''
    ? ''
    : shown === 0
      ? t('library.templates.noMatch', { query: searched })
      : tp('library.templates.matches', shown);

  return (
    <fieldset className="min-w-0">
      <legend>
        <h3 className={SETTING_TITLE}>
          <span className={SETTING_ICON} aria-hidden="true">view_column</span>
          {t('library.templates.legend')}
        </h3>
      </legend>

      <div className="mt-3">
        <label htmlFor={fieldId} className={`${FIELD_LABEL} mb-1.5`}>{t('library.templates.searchLabel')}</label>
        <div className="relative">
          <span className="material-symbols-outlined pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-lg! leading-none text-slate-500" aria-hidden="true">
            search
          </span>
          <input
            id={fieldId}
            type="search"
            value={query}
            autoComplete="off"
            spellCheck={false}
            aria-describedby={statusId}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || query === '') return;
              // The dialog listens for Escape on the document: stopped here,
              // the first Escape only clears the search.
              event.preventDefault();
              event.stopPropagation();
              onQueryChange('');
            }}
            className={`${FIELD} pl-9`}
          />
        </div>
        <p id={statusId} role="status" className="mt-1 min-h-4 text-xs text-slate-600">
          {statusText}
          {hidden && (
            <>
              {statusText ? ' ' : ''}
              {tRich('library.templates.chosenHidden', {
                name: <span lang={chosenLabel.lang} className="font-semibold text-slate-900">{chosenLabel.name}</span>,
              })}
            </>
          )}
        </p>
      </div>

      <div className="mt-4 space-y-5">
        {groups.map(({ group, templates }) => {
          const headingId = `${base}-${group}`;
          return (
            <div key={group} role="group" aria-labelledby={headingId}>
              <h4 id={headingId} className={`${SECTION_LABEL} mb-2`}>{t(RETRO_TEMPLATE_GROUP_LABEL[group])}</h4>
              <div className={CARD_GRID} lang={templateLanguage}>
                {templates.map(template => {
                  const words = getRetroTemplateWords(template.id, templateLanguage);
                  return (
                    <FormatChoice
                      key={template.id}
                      id={`${base}-${template.id}`}
                      radioName={radioName}
                      name={words.name}
                      description={words.description}
                      chosen={value.kind === 'builtIn' && value.id === template.id}
                      onChoose={() => onChange({ kind: 'builtIn', id: template.id })}
                      testId={`retro-template-${template.id}`}
                    />
                  );
                })}
              </div>
            </div>
          );
        })}

        {saved.length > 0 && (
          <div role="group" aria-labelledby={`${base}-saved`}>
            <h4 id={`${base}-saved`} className={`${SECTION_LABEL} mb-2`}>{t('library.templates.group.saved')}</h4>
            <div className={CARD_GRID}>
              {saved.map(({ template, index }) => (
                <FormatChoice
                  key={index}
                  id={`${base}-saved-${index}`}
                  radioName={radioName}
                  name={template.name}
                  description={t('library.templates.savedColumns', { names: savedTemplateColumns(template).join(', ') })}
                  chosen={chosenSaved === index}
                  onChoose={() => onChange({ kind: 'saved', index, name: template.name, cols: template.cols })}
                  testId={`retro-template-saved-${index}`}
                />
              ))}
            </div>
          </div>
        )}

        <div role="group" aria-labelledby={`${base}-custom`}>
          <h4 id={`${base}-custom`} className={`${SECTION_LABEL} mb-2`}>{t('library.templates.group.custom')}</h4>
          <FormatChoice
            id={`${base}-custom-template`}
            radioName={radioName}
            name={t('library.templates.custom.name')}
            description={t('library.templates.custom.description')}
            chosen={value.kind === 'custom'}
            onChoose={() => onChange({ kind: 'custom' })}
            testId="retro-template-custom"
          />
          {value.kind === 'custom' && customEditor}
        </div>
      </div>
    </fieldset>
  );
};

export default RetroTemplatePicker;
