import React, { useId, useMemo, useState } from 'react';
import type { Column } from '../../types';
import type { Language } from '../../i18n/languages';
import { useTranslation } from '../../i18n/I18nContext';
import { RETRO_TEMPLATES, getRetroTemplateColumns, getRetroTemplateWords } from '../../i18n/content/retroTemplates';
import { FIELD, FIELD_LABEL, SECTION_LABEL } from '../dashboard/dashboardLook';
import {
  RETRO_TEMPLATE_GROUPS,
  RETRO_TEMPLATE_GROUP_LABEL,
  RETRO_TEMPLATE_GROUP_OF,
  matchesSearch,
} from './retroTemplateGroups';

interface Props {
  /** The retro's template language: the words of every template, and what the search reads. */
  templateLanguage: Language;
  /** A template was chosen: its columns, in the template language. */
  onPick: (columns: Column[]) => void;
}

// The card every built-in template has been drawn with since the dialog existed.
const TEMPLATE_CARD =
  'p-4 bg-white border border-slate-200 rounded-xl shadow-xs hover:border-indigo-600 hover:bg-indigo-50 hover:shadow-md transition text-left group';

/**
 * The built-in templates of the "Start New Retrospective" dialog: a search
 * field, then the templates sorted by kind under a heading each
 * (docs/agents/content-library.md). The search reads what the cards show, in
 * the template language — name, description, column titles — and the kind's
 * name; its result is said in a status line the field is described by.
 *
 * Escape in a field that holds a search clears the search and stops there:
 * the dialog closes on the next one, as it does from anywhere else.
 */
const RetroTemplatePicker: React.FC<Props> = ({ templateLanguage, onPick }) => {
  const { t, tp } = useTranslation();
  const [query, setQuery] = useState('');
  const fieldId = useId();
  const statusId = useId();

  const groups = useMemo(
    () =>
      RETRO_TEMPLATE_GROUPS.map(group => ({
        group,
        templates: RETRO_TEMPLATES.filter(template => {
          if (RETRO_TEMPLATE_GROUP_OF[template.id] !== group) return false;
          const words = getRetroTemplateWords(template.id, templateLanguage);
          const columns = getRetroTemplateColumns(template.id, templateLanguage).map(column => column.title);
          return matchesSearch([words.name, words.description, ...columns, t(RETRO_TEMPLATE_GROUP_LABEL[group])], query);
        }),
      })).filter(entry => entry.templates.length > 0),
    [query, templateLanguage, t]
  );

  const shown = groups.reduce((sum, entry) => sum + entry.templates.length, 0);
  const searched = query.trim();
  const statusText = searched === ''
    ? ''
    : shown === 0
      ? t('library.templates.noMatch', { query: searched })
      : tp('library.templates.matches', shown);

  return (
    <div className="space-y-2">
      <div>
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
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || query === '') return;
              // The dialog listens for Escape on the document: stopped here,
              // the first Escape only clears the search.
              event.preventDefault();
              event.stopPropagation();
              setQuery('');
            }}
            className={`${FIELD} pl-9`}
          />
        </div>
        <p id={statusId} role="status" className="mt-1 min-h-4 text-xs text-slate-600">{statusText}</p>
      </div>

      {shown > 0 && (
        <div className="max-h-80 overflow-y-auto p-0.5 pr-2 space-y-4">
          {groups.map(({ group, templates }) => (
            <section key={group}>
              <h3 className={`${SECTION_LABEL} mb-2`}>{t(RETRO_TEMPLATE_GROUP_LABEL[group])}</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3" lang={templateLanguage}>
                {templates.map(template => {
                  const words = getRetroTemplateWords(template.id, templateLanguage);
                  return (
                    <button
                      key={template.id}
                      type="button"
                      onClick={() => onPick(getRetroTemplateColumns(template.id, templateLanguage))}
                      className={TEMPLATE_CARD}
                      data-testid={`retro-template-${template.id}`}
                    >
                      <div className="font-semibold text-slate-900 mb-1 group-hover:text-indigo-700">{words.name}</div>
                      <p className="text-xs text-slate-600">{words.description}</p>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};

export default RetroTemplatePicker;
