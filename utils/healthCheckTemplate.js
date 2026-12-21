/**
 * A custom health-check template: the rule the template routes
 * (server/routes/teamTemplateRoutes.js) store with, and the limits the
 * Dashboard's template editor shows before anything is sent. Plain JS because
 * the browser and the server both use it; `vitest.config.ts` measures
 * `utils/**`, so it sits inside the coverage gate. See
 * docs/agents/content-library.md, "A team's own model has one rule".
 *
 * A saved template is `{ id, name, dimensions }`, each dimension
 * `{ id, name, goodDescription, badDescription }`, and nothing else: the save
 * route used to store any field it was sent, and a stray `isDefault: true` hid
 * the template from the Settings list (which lists what is not built in) while
 * the start dialog still offered it.
 *
 * Text longer than its limit is cut, not refused, and so is a list of more
 * dimensions than the limit: the previous release's editor had no limit, its
 * tabs stay open through a rolling update and cannot show a refusal, and a
 * refused template was lost whole. The editor's fields carry the same limits,
 * so the new screen never sends what this cuts. What no screen ever sends — a
 * template or a dimension without an id or a name, two dimensions with one id
 * (the ratings are keyed by dimension id), text that is not text — is refused,
 * and so is a built-in model's id, which the screens never give a team's
 * template ('custom_…'): the start dialog listed both under one key, and
 * starting it started the model.
 */

import { builtInHealthCheckModelLanguage } from './healthCheckModelLanguages.js';
import { cutCodeUnits } from './textCut.js';

/** A template's name, in UTF-16 units as the field's `maxLength` counts them. The built-in models' longest is 30. */
export const HEALTH_CHECK_TEMPLATE_NAME_MAX_LENGTH = 100;

/** A dimension's name. The built-in models' longest is 34. */
export const HEALTH_CHECK_DIMENSION_NAME_MAX_LENGTH = 100;

/** Each of a dimension's two descriptions. The built-in models' longest is 247. */
export const HEALTH_CHECK_DIMENSION_DESCRIPTION_MAX_LENGTH = 1000;

/** Dimensions one template holds; every participant rates each. The built-in models hold 5 to 11. */
export const HEALTH_CHECK_TEMPLATE_MAX_DIMENSIONS = 50;

// Ids the screens mint ('custom_' and a random base-36 string, '1', 'dim_3')
// and the built-in models' ('team_health_en', 'autonomie'). A dimension id is
// a key of every participant's ratings, so it may not name a member every
// object inherits: `ratings.__proto__ = …` replaces the object's prototype
// instead of storing a rating.
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const isTemplateId = (value) => typeof value === 'string' && ID_PATTERN.test(value) && !(value in Object.prototype);

/**
 * Text as one stored line: a control character becomes a space, half a
 * character (a lone surrogate) is dropped, every run of whitespace is one
 * space, and the ends are trimmed. PostgreSQL's `::jsonb` refuses the escapes
 * Node writes for a NUL and for a lone surrogate, and one such row fails every
 * read that projects the team records (docs/agents/data-persistence.md). The
 * screens draw a description on one line already. The same rule as
 * `utils/agreements.js`.
 */
const oneLine = (value) => {
  let kept = '';
  // By code point: a pair of surrogates comes out whole, a lone one alone.
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (codePoint <= 0x1f || codePoint === 0x7f) kept += ' ';
    else if (codePoint < 0xd800 || codePoint > 0xdfff) kept += character;
  }
  return kept.replace(/\s+/g, ' ').trim();
};

// The text as stored, cut at `max`, or null when the value is not text. The
// cut can leave a space at the end, trimmed like the rest.
const storedText = (value, max) => (typeof value === 'string' ? cutCodeUnits(oneLine(value), max).trim() : null);

// A description is optional: the editor saves an empty one, and a missing one reads as empty.
const storedDescription = (value) =>
  value === undefined || value === null ? '' : storedText(value, HEALTH_CHECK_DIMENSION_DESCRIPTION_MAX_LENGTH);

const toStoredDimension = (value) => {
  if (!isPlainObject(value) || !isTemplateId(value.id)) return null;
  const name = storedText(value.name, HEALTH_CHECK_DIMENSION_NAME_MAX_LENGTH);
  const goodDescription = storedDescription(value.goodDescription);
  const badDescription = storedDescription(value.badDescription);
  if (!name || goodDescription === null || badDescription === null) return null;
  return { id: value.id, name, goodDescription, badDescription };
};

/**
 * The template a save stores, or null when the value does not describe one.
 *
 * @param {unknown} value
 * @returns {{ id: string, name: string, dimensions: Array<{ id: string, name: string, goodDescription: string, badDescription: string }> } | null}
 */
export const toStoredHealthCheckTemplate = (value) => {
  if (!isPlainObject(value) || !isTemplateId(value.id) || builtInHealthCheckModelLanguage(value.id)) return null;
  const name = storedText(value.name, HEALTH_CHECK_TEMPLATE_NAME_MAX_LENGTH);
  if (!name || !Array.isArray(value.dimensions) || value.dimensions.length === 0) return null;
  const dimensions = [];
  const ids = new Set();
  for (const entry of value.dimensions.slice(0, HEALTH_CHECK_TEMPLATE_MAX_DIMENSIONS)) {
    const dimension = toStoredDimension(entry);
    if (!dimension || ids.has(dimension.id)) return null;
    ids.add(dimension.id);
    dimensions.push(dimension);
  }
  return { id: value.id, name, dimensions };
};

/**
 * The team's own templates as the screens read them from the team record.
 * What is stored stays as it is — the rule above applies to what is saved, not
 * to what was — except a stray `isDefault`, which would hide the template from
 * the Settings list, and an entry no screen can draw (not an object, no id, no
 * list of dimensions), which is skipped rather than allowed to break one.
 *
 * @template T
 * @param {readonly T[] | null | undefined} list
 * @returns {T[]}
 */
export const readCustomHealthCheckTemplates = (list) => {
  if (!Array.isArray(list)) return [];
  return list
    .filter((entry) => isPlainObject(entry) && typeof entry.id === 'string' && Array.isArray(entry.dimensions))
    .map(({ isDefault: _stored, ...template }) => template);
};
