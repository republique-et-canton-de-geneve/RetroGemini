import React, { useId } from 'react';
import type { HealthCheckTemplate } from '../../types';
import { SUPPORTED_LANGUAGES } from '../../i18n/languages';
import type { Language } from '../../i18n/languages';
import type { MessageKey } from '../../i18n/translate';
import { useTranslation } from '../../i18n/I18nContext';
import { getHealthCheckModelDescription } from '../../i18n/content/healthCheckModels';
import { builtInHealthCheckModelLanguage } from '../../utils/healthCheckModelLanguages.js';
import { FIELD, FIELD_LABEL } from '../dashboard/dashboardLook';

interface Props {
  /** Every model the team can run: the built-in ones, then the team's own. */
  templates: HealthCheckTemplate[];
  value: string;
  onChange: (templateId: string) => void;
}

const GROUP_LABEL: Record<Language, MessageKey> = {
  en: 'library.models.group.en',
  fr: 'library.models.group.fr',
};

const languageOf = (template: HealthCheckTemplate): Language | null => builtInHealthCheckModelLanguage(template.id);

/**
 * The model field of the New Health Check dialog (docs/agents/content-library.md).
 * The built-in models are grouped by the language they are written in, the
 * reader's first; the team's own models follow. Under the field, what the
 * chosen model looks at: its description and its dimensions, in the model's
 * language (content, like the dimensions the health check will copy), behind a
 * label in the reader's. The field keeps the id and the label it always had.
 */
const HealthCheckModelSelect: React.FC<Props> = ({ templates, value, onChange }) => {
  const { t, tp, tRich, language } = useTranslation();
  const descriptionId = useId();

  const languages = [language, ...SUPPORTED_LANGUAGES.filter(other => other !== language)];
  const groups = [
    ...languages.map(groupLanguage => ({
      key: groupLanguage,
      label: t(GROUP_LABEL[groupLanguage]),
      templates: templates.filter(template => languageOf(template) === groupLanguage),
    })),
    { key: 'team', label: t('library.models.group.team'), templates: templates.filter(template => languageOf(template) === null) },
  ].filter(group => group.templates.length > 0);

  const chosen = templates.find(template => template.id === value);
  const chosenLanguage = chosen ? languageOf(chosen) ?? undefined : undefined;
  const description = chosen ? getHealthCheckModelDescription(chosen.id) : null;

  return (
    <div>
      <label htmlFor="healthcheck-template" className={`${FIELD_LABEL} mb-1.5`}>{t('dashboard.newHealthCheck.template')}</label>
      <select
        id="healthcheck-template"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-describedby={chosen ? descriptionId : undefined}
        className={FIELD}
      >
        {groups.map(group => (
          <optgroup key={group.key} label={group.label}>
            {group.templates.map(template => (
              <option key={template.id} value={template.id}>
                {tp('dashboard.newHealthCheck.templateOption', template.dimensions.length, { name: template.name })}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {chosen && (
        <div id={descriptionId} className="mt-2 space-y-1 text-xs text-slate-600">
          {description && <p lang={chosenLanguage}>{description}</p>}
          <p>
            {tRich('library.models.covers', {
              names: <span lang={chosenLanguage}>{chosen.dimensions.map(dimension => dimension.name).join(', ')}</span>,
            })}
          </p>
        </div>
      )}
    </div>
  );
};

export default HealthCheckModelSelect;
