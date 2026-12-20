import { describe, expect, it } from 'vitest';
import { RETRO_TEMPLATES, getRetroTemplateColumns, getRetroTemplateWords } from '../i18n/content/retroTemplates';
import type { RetroTemplateId } from '../i18n/content/retroTemplates';
import { ICON_PICKER_ICONS } from '../components/iconPickerIcons';
import { SUPPORTED_LANGUAGES } from '../i18n/languages';

/**
 * The content library (docs/agents/content-library.md) adds well-known
 * retrospective formats to the catalogue. They are declared exactly like the
 * thirteen the product always had: one set of column ids, colours and icons,
 * and the words in both languages. `__tests__/retroTemplates.test.ts` pins the
 * older thirteen; this file pins what the library adds.
 */

const LEGACY_IDS: RetroTemplateId[] = [
  'start_stop_continue', '4l', 'mad_sad_glad', 'sailboat', 'went_well', 'kalm', 'daki',
  'starfish', 'rose_thorn_bud', 'hot_air_balloon', 'speed_car', 'lean_coffee', 'three_little_pigs',
];

const LIBRARY_IDS: RetroTemplateId[] = [
  'plus_delta', 'wrap', 'flap', 'hopes_fears', 'pre_mortem', 'remember_future', 'after_action_review',
  'swot', 'energy', 'mountain', 'what_so_what', 'circles_soup', 'iceberg',
];

const libraryTemplates = () => RETRO_TEMPLATES.filter(template => LIBRARY_IDS.includes(template.id));

describe('the retrospective templates the content library adds', () => {
  it('comes after the thirteen older templates, which keep their place', () => {
    expect(RETRO_TEMPLATES.map(template => template.id)).toEqual([...LEGACY_IDS, ...LIBRARY_IDS]);
  });

  it('gives every template its own id, and every column its own id within it', () => {
    const ids = RETRO_TEMPLATES.map(template => template.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const template of RETRO_TEMPLATES) {
      const columns = template.columns.map(column => column.id);
      expect(new Set(columns).size, template.id).toBe(columns.length);
    }
  });

  it('adds no template twice under another name: no two share a name or a set of columns', () => {
    for (const language of SUPPORTED_LANGUAGES) {
      const names = RETRO_TEMPLATES.map(template => getRetroTemplateWords(template.id, language).name.toLowerCase());
      expect(new Set(names).size, `names (${language})`).toBe(names.length);
      const columnSets = RETRO_TEMPLATES.map(template =>
        getRetroTemplateColumns(template.id, language).map(column => column.title.toLowerCase()).sort().join('|'));
      expect(new Set(columnSets).size, `column sets (${language})`).toBe(columnSets.length);
    }
  });

  it('keeps a board readable: two to five columns per template', () => {
    for (const template of libraryTemplates()) {
      expect(template.columns.length, template.id).toBeGreaterThanOrEqual(2);
      expect(template.columns.length, template.id).toBeLessThanOrEqual(5);
    }
  });

  it('draws every column with an icon the font has been measured to draw', () => {
    // e2e-prod/icon-ligatures.spec.ts measures every template icon in the
    // built application. Choosing from the picker's list (or from what the
    // older templates use) also lets a facilitator find the same icon in the
    // picker when a template is copied into a custom one.
    const measured = new Set([
      ...ICON_PICKER_ICONS.map(icon => icon.name),
      ...RETRO_TEMPLATES.filter(template => LEGACY_IDS.includes(template.id)).flatMap(template => template.columns.map(column => column.icon)),
    ]);
    for (const template of libraryTemplates()) {
      for (const column of template.columns) {
        expect(measured.has(column.icon), `${template.id}/${column.id}: ${column.icon}`).toBe(true);
      }
    }
  });

  it('writes the French words with French typography, the English ones in title case', () => {
    for (const template of libraryTemplates()) {
      const fr = template.words.fr;
      for (const text of [fr.name, fr.description, ...Object.values(fr.columns)]) {
        expect(text, `${template.id}: ${text}`).not.toMatch(/ [?!:;»]|« /);
      }
      for (const title of Object.values(template.words.en.columns)) {
        expect(title.charAt(0), `${template.id}: ${title}`).toBe(title.charAt(0).toUpperCase());
      }
    }
  });

  it('translates every column: a French title is never the English one', () => {
    for (const template of libraryTemplates()) {
      const en = getRetroTemplateColumns(template.id, 'en');
      const fr = getRetroTemplateColumns(template.id, 'fr');
      const translated = fr.filter((column, index) => column.title !== en[index].title);
      // A borrowed word ("Puzzles", "Pre-mortem") may be shared; most must not.
      expect(translated.length, template.id).toBeGreaterThanOrEqual(Math.ceil(fr.length / 2));
    }
  });

  it('asks the questions each format is known for', () => {
    expect(getRetroTemplateColumns('plus_delta', 'en').map(column => column.id)).toEqual(['plus', 'delta']);
    expect(getRetroTemplateColumns('swot', 'en').map(column => column.id)).toEqual(['strengths', 'weaknesses', 'opportunities', 'threats']);
    expect(getRetroTemplateColumns('what_so_what', 'fr').map(column => column.title)).toEqual(['Quoi\u202f?', 'Et alors\u202f?', 'Et maintenant\u202f?']);
    expect(getRetroTemplateWords('pre_mortem', 'fr').name).toBe('Pré-mortem');
  });
});
