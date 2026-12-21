import type { Column } from '../../types';
import type { Language } from '../../i18n/languages';
import type { Translator } from '../../i18n/translate';
import {
  RETRO_TEMPLATES,
  getRetroTemplateColumns,
  getRetroTemplateWords,
  type RetroTemplateId,
} from '../../i18n/content/retroTemplates';
import {
  RETRO_TEMPLATE_GROUPS,
  RETRO_TEMPLATE_GROUP_LABEL,
  RETRO_TEMPLATE_GROUP_OF,
  matchesSearch,
  type RetroTemplateGroup,
} from './retroTemplateGroups';

/**
 * What a new retrospective starts from, as the "Start New Retrospective"
 * dialog chooses it (docs/agents/content-library.md): one choice among the
 * built-in templates, the team's saved ones and the custom template's
 * editor. Choosing creates nothing; the dialog's button does.
 */

/** A template the team saved, as the team record stores it. */
export interface SavedRetroTemplate {
  name: string;
  cols: Column[];
}

/**
 * The chosen format. A saved template has no id: it is its place in the
 * team's list, guarded by its name, and keeps the columns it held when it was
 * chosen, so the retrospective starts from the template the facilitator saw
 * even if the list changes under the open dialog.
 */
export type RetroFormat =
  | { kind: 'builtIn'; id: RetroTemplateId }
  | { kind: 'saved'; index: number; name: string; cols: Column[] }
  | { kind: 'custom' };

const firstQuickFormat = RETRO_TEMPLATES.find(template => RETRO_TEMPLATE_GROUP_OF[template.id] === RETRO_TEMPLATE_GROUPS[0]);
if (!firstQuickFormat) throw new Error('no built-in template is a quick format');

/** The format the dialog opens on: the first quick format, so a name and Create start a retrospective at once. */
export const DEFAULT_RETRO_FORMAT: RetroFormat = { kind: 'builtIn', id: firstQuickFormat.id };

/** The team's saved templates, read as the record may hold them: a name and a list of columns each. */
export const readSavedTemplates = (stored: readonly unknown[] | null | undefined): SavedRetroTemplate[] =>
  (Array.isArray(stored) ? stored : []).map((entry) => {
    const record = (entry !== null && typeof entry === 'object' ? entry : {}) as Partial<SavedRetroTemplate>;
    return {
      name: typeof record.name === 'string' ? record.name : '',
      cols: Array.isArray(record.cols) ? record.cols : [],
    };
  });

/** The words of a saved template that the search reads, and its card shows under its name: its column titles. */
export const savedTemplateColumns = (template: SavedRetroTemplate): string[] =>
  template.cols.map(column => (typeof column?.title === 'string' ? column.title.trim() : '')).filter(Boolean);

/**
 * The built-in templates the search leaves, under their kind, in the order the
 * dialog lists them. The search reads what a card shows, in the template
 * language, and the kind's name in the reader's (`t`).
 */
export const shownBuiltInGroups = (
  query: string,
  templateLanguage: Language,
  t: Translator
): Array<{ group: RetroTemplateGroup; templates: typeof RETRO_TEMPLATES }> =>
  RETRO_TEMPLATE_GROUPS.map(group => ({
    group,
    templates: RETRO_TEMPLATES.filter(template => {
      if (RETRO_TEMPLATE_GROUP_OF[template.id] !== group) return false;
      const words = getRetroTemplateWords(template.id, templateLanguage);
      const columns = getRetroTemplateColumns(template.id, templateLanguage).map(column => column.title);
      return matchesSearch([words.name, words.description, ...columns, t(RETRO_TEMPLATE_GROUP_LABEL[group])], query);
    }),
  })).filter(entry => entry.templates.length > 0);

/** The saved templates the search leaves, each with its place in the team's list. By name and column titles. */
export const shownSavedTemplates = (
  saved: readonly SavedRetroTemplate[],
  query: string
): Array<{ template: SavedRetroTemplate; index: number }> =>
  saved
    .map((template, index) => ({ template, index }))
    .filter(({ template }) => matchesSearch([template.name, ...savedTemplateColumns(template)], query));

/**
 * Where a chosen saved template is in the team's list now: its place, while
 * that place still holds a template of its name, else the first of that name,
 * else -1 (gone: deleted from another tab while the dialog was open).
 */
export const savedIndexOf = (saved: readonly SavedRetroTemplate[], format: RetroFormat): number => {
  if (format.kind !== 'saved') return -1;
  if (saved[format.index]?.name === format.name) return format.index;
  return saved.findIndex(template => template.name === format.name);
};

/**
 * What the dialog calls the chosen format, in its footer and its search's
 * status line: a built-in template by its name in the template language (its
 * `lang`), a saved one by the name the team gave it, the custom template by
 * the words of its card.
 */
export const retroFormatLabel = (
  format: RetroFormat,
  templateLanguage: Language,
  t: Translator
): { name: string; lang?: Language } => {
  if (format.kind === 'builtIn') return { name: getRetroTemplateWords(format.id, templateLanguage).name, lang: templateLanguage };
  if (format.kind === 'saved') return { name: format.name };
  return { name: t('library.templates.custom.name') };
};

/**
 * True when the search hides the chosen format: it stays chosen, and the
 * dialog says so. The custom template is never searched, and a saved template
 * that left the list is not hidden by the search.
 */
export const isHiddenBySearch = (
  format: RetroFormat,
  query: string,
  templateLanguage: Language,
  saved: readonly SavedRetroTemplate[],
  t: Translator
): boolean => {
  if (query.trim() === '' || format.kind === 'custom') return false;
  if (format.kind === 'builtIn') {
    return !shownBuiltInGroups(query, templateLanguage, t).some(entry => entry.templates.some(template => template.id === format.id));
  }
  const index = savedIndexOf(saved, format);
  return index !== -1 && !shownSavedTemplates(saved, query).some(entry => entry.index === index);
};
