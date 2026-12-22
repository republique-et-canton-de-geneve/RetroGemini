import type { RetroTemplateId } from '../../i18n/content/retroTemplates';
import type { MessageKey } from '../../i18n/translate';

/**
 * How the "Start New Retrospective" dialog sorts the built-in templates, and
 * how it searches them (docs/agents/content-library.md). Chrome, not content:
 * a kind's name follows the reader's interface language, the templates
 * themselves the retro's template language.
 */

export type RetroTemplateGroup = 'quick' | 'metaphor' | 'future' | 'deeper';

/** The order the dialog lists the kinds in. */
export const RETRO_TEMPLATE_GROUPS: readonly RetroTemplateGroup[] = ['quick', 'metaphor', 'future', 'deeper'];

/**
 * The kind of every built-in template. A `Record`, so a template added to the
 * catalogue without a kind fails `npm run type-check` instead of vanishing
 * from the dialog.
 */
export const RETRO_TEMPLATE_GROUP_OF: Record<RetroTemplateId, RetroTemplateGroup> = {
  // Short formats any team can run without explanation.
  start_stop_continue: 'quick',
  '4l': 'quick',
  mad_sad_glad: 'quick',
  went_well: 'quick',
  kalm: 'quick',
  daki: 'quick',
  starfish: 'quick',
  lean_coffee: 'quick',
  plus_delta: 'quick',
  wrap: 'quick',
  energy: 'quick',
  // A picture that carries the questions.
  sailboat: 'metaphor',
  hot_air_balloon: 'metaphor',
  speed_car: 'metaphor',
  three_little_pigs: 'metaphor',
  rose_thorn_bud: 'metaphor',
  mountain: 'metaphor',
  // Before a project, a release or a new period.
  hopes_fears: 'future',
  pre_mortem: 'future',
  remember_future: 'future',
  swot: 'future',
  // After an incident or a long stretch: causes rather than impressions.
  after_action_review: 'deeper',
  flap: 'deeper',
  what_so_what: 'deeper',
  circles_soup: 'deeper',
  iceberg: 'deeper',
};

export const RETRO_TEMPLATE_GROUP_LABEL: Record<RetroTemplateGroup, MessageKey> = {
  quick: 'library.templates.group.quick',
  metaphor: 'library.templates.group.metaphor',
  future: 'library.templates.group.future',
  deeper: 'library.templates.group.deeper',
};

/**
 * Text as the search compares it: lower case, accents and punctuation
 * dropped, so "pre mortem" finds "Pré-mortem" and "quoi" finds "Quoi ?".
 */
export const foldForSearch = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/**
 * True when every word of the query is found in the texts, spaced or not
 * ("4l" finds "4 L's", "premortem" finds "Pré-mortem"). An empty query
 * matches everything.
 */
export const matchesSearch = (texts: readonly string[], query: string): boolean => {
  const words = foldForSearch(query).split(' ').filter(Boolean);
  if (words.length === 0) return true;
  const spaced = foldForSearch(texts.join(' '));
  const joined = spaced.replace(/ /g, '');
  return words.every(word => spaced.includes(word) || joined.includes(word));
};
