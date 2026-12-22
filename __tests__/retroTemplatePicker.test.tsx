import React, { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import RetroTemplatePicker from '../components/library/RetroTemplatePicker';
import {
  RETRO_TEMPLATE_GROUPS,
  RETRO_TEMPLATE_GROUP_OF,
  foldForSearch,
  matchesSearch,
} from '../components/library/retroTemplateGroups';
import {
  DEFAULT_RETRO_FORMAT,
  type RetroFormat,
  type SavedRetroTemplate,
  readSavedTemplates,
  savedIndexOf,
} from '../components/library/retroFormats';
import { RETRO_TEMPLATES } from '../i18n/content/retroTemplates';
import LanguageProvider from '../i18n/LanguageProvider';
import type { Language } from '../i18n/languages';
import type { Column } from '../types';

/**
 * The formats of the "Start New Retrospective" dialog
 * (docs/agents/content-library.md): the 26 built-in templates sorted by kind
 * under headings, the team's saved templates, then the custom template — one
 * group of native radios. A card selects its format and creates nothing; the
 * dialog's Create button does (newRetroDialog.test.tsx). The search reads the
 * built-in templates in the retro's template language and the saved ones by
 * name and columns. The kinds are chrome (the reader's language), the
 * templates content (the template language, marked with `lang`).
 */

const column = (id: string, title: string): Column => ({
  id, title, color: 'bg-slate-50', border: 'border-slate-300', icon: 'star', text: 'text-slate-700', ring: 'focus:ring-slate-200', customColor: '#64748B',
});

const OUR_FORMAT: SavedRetroTemplate = { name: 'Our format', cols: [column('a', 'Zebras'), column('b', 'Giraffes')] };

interface HarnessProps {
  templateLanguage?: Language;
  pageLanguage?: Language;
  savedTemplates?: SavedRetroTemplate[];
  onChange?: (format: RetroFormat) => void;
}

/** The dialog's part: it holds the chosen format and the search. */
const renderPicker = ({ templateLanguage = 'en', pageLanguage = 'en', savedTemplates = [], onChange = vi.fn() }: HarnessProps = {}) => {
  const Harness = () => {
    const [value, setValue] = useState<RetroFormat>(DEFAULT_RETRO_FORMAT);
    const [query, setQuery] = useState('');
    return (
      <RetroTemplatePicker
        templateLanguage={templateLanguage}
        savedTemplates={savedTemplates}
        value={value}
        onChange={(format) => {
          onChange(format);
          setValue(format);
        }}
        query={query}
        onQueryChange={setQuery}
        customEditor={<p>The custom template’s editor</p>}
      />
    );
  };
  const view = render(
    <LanguageProvider initialLanguage={pageLanguage}>
      <Harness />
    </LanguageProvider>
  );
  return { onChange, container: view.container };
};

const BUILT_IN_IDS = new Set(RETRO_TEMPLATES.map(template => `retro-template-${template.id}`));
/** The built-in templates shown, by test id, in the order they are drawn. */
const builtInCards = () => screen.queryAllByTestId(/^retro-template-/).filter(card => BUILT_IN_IDS.has(card.dataset.testid ?? ''));
const groupHeadings = () => screen.queryAllByRole('heading', { level: 4 }).map(heading => heading.textContent);
const status = () => screen.getByRole('status');
const checkedRadio = () => screen.queryAllByRole('radio').find(radio => (radio as HTMLInputElement).checked) ?? null;

describe('the kinds of template', () => {
  it('gives every built-in template exactly one kind', () => {
    expect(Object.keys(RETRO_TEMPLATE_GROUP_OF).sort()).toEqual(RETRO_TEMPLATES.map(template => template.id).sort());
    for (const group of Object.values(RETRO_TEMPLATE_GROUP_OF)) expect(RETRO_TEMPLATE_GROUPS).toContain(group);
  });

  it('puts no kind in the dialog with fewer than four templates', () => {
    for (const group of RETRO_TEMPLATE_GROUPS) {
      expect(Object.values(RETRO_TEMPLATE_GROUP_OF).filter(of => of === group).length, group).toBeGreaterThanOrEqual(4);
    }
  });

  it('opens on the first quick format', () => {
    const firstQuick = RETRO_TEMPLATES.find(template => RETRO_TEMPLATE_GROUP_OF[template.id] === 'quick');
    expect(DEFAULT_RETRO_FORMAT).toEqual({ kind: 'builtIn', id: firstQuick?.id });
    expect(DEFAULT_RETRO_FORMAT).toEqual({ kind: 'builtIn', id: 'start_stop_continue' });
  });
});

describe('the template search', () => {
  it('folds case, accents and punctuation', () => {
    expect(foldForSearch('Pré-mortem')).toBe('pre mortem');
    expect(foldForSearch('Quoi\u202f? Et alors\u202f?')).toBe('quoi et alors');
    expect(foldForSearch("4 L's")).toBe('4 l s');
  });

  it('finds every word, spaced or not, and lets an empty query through', () => {
    expect(matchesSearch(['Pré-mortem', 'Imaginer l’échec'], 'pre mortem')).toBe(true);
    expect(matchesSearch(['Pré-mortem'], 'premortem')).toBe(true);
    expect(matchesSearch(["4 L's", 'Liked, Learned'], '4l')).toBe(true);
    expect(matchesSearch(['Sailboat', 'Wind (Helps Us)'], 'wind sail')).toBe(true);
    expect(matchesSearch(['Sailboat'], 'wind')).toBe(false);
    expect(matchesSearch(['Sailboat'], '   ')).toBe(true);
  });
});

describe('the saved templates, as the dialog reads them', () => {
  it('reads a name and columns from each entry, whatever the record holds', () => {
    expect(readSavedTemplates(undefined)).toEqual([]);
    expect(readSavedTemplates([OUR_FORMAT, null, { name: 3 }])).toEqual([OUR_FORMAT, { name: '', cols: [] }, { name: '', cols: [] }]);
  });

  it('finds a chosen saved template by its place, guarded by its name', () => {
    const other: SavedRetroTemplate = { name: 'Other', cols: [] };
    const chosen: RetroFormat = { kind: 'saved', index: 0, name: 'Our format', cols: OUR_FORMAT.cols };
    expect(savedIndexOf([OUR_FORMAT, other], chosen)).toBe(0);
    // A template inserted before it: found by its name.
    expect(savedIndexOf([other, OUR_FORMAT], chosen)).toBe(1);
    // Deleted meanwhile: gone, never another template at its place.
    expect(savedIndexOf([other], chosen)).toBe(-1);
    expect(savedIndexOf([OUR_FORMAT], DEFAULT_RETRO_FORMAT)).toBe(-1);
  });

  // Two templates may share a name (the server's save allows it): the one
  // chosen is its name and its columns, as the server's delete finds it, so a
  // twin whose columns Create would not use is never ticked in its place.
  it('tells two templates of one name apart by their columns', () => {
    const twin: SavedRetroTemplate = { name: 'Our format', cols: [column('c', 'Keep'), column('d', 'Drop')] };
    const other: SavedRetroTemplate = { name: 'Other', cols: [] };
    const chosen: RetroFormat = { kind: 'saved', index: 1, name: 'Our format', cols: OUR_FORMAT.cols };
    expect(savedIndexOf([other, OUR_FORMAT, twin], chosen)).toBe(1);
    // The one before it deleted elsewhere: its twin now holds its place.
    expect(savedIndexOf([OUR_FORMAT, twin], chosen)).toBe(0);
    // The chosen one deleted, its twin left: gone.
    expect(savedIndexOf([other, twin], chosen)).toBe(-1);
    // The team record read again holds copies, its keys in any order: still the same template.
    const reread = OUR_FORMAT.cols.map(({ title, id, ...rest }) => ({ ...rest, title, id }));
    expect(savedIndexOf([other, { name: 'Our format', cols: reread }], chosen)).toBe(1);
  });
});

describe('the template picker', () => {
  it('lists every built-in template once, under the heading of its kind, in the reader’s language', () => {
    renderPicker({ templateLanguage: 'fr', pageLanguage: 'en' });
    expect(builtInCards()).toHaveLength(RETRO_TEMPLATES.length);
    expect(screen.getByRole('group', { name: 'Format' })).toBeInTheDocument();
    // Then the custom template, always; no saved group for a team without one.
    expect(groupHeadings()).toEqual(['Quick formats', 'Metaphors', 'Looking ahead', 'Digging deeper', 'Build your own']);
    // A kind's templates follow its heading, in catalogue order.
    const quick = screen.getByRole('group', { name: 'Quick formats' });
    const ids = within(quick).getAllByTestId(/^retro-template-/).map(card => card.dataset.testid);
    expect(ids).toEqual(RETRO_TEMPLATES.filter(template => RETRO_TEMPLATE_GROUP_OF[template.id] === 'quick').map(template => `retro-template-${template.id}`));
    // The templates are content in the template language; the headings are not.
    expect(screen.getByTestId('retro-template-sailboat').closest('[lang]')).toHaveAttribute('lang', 'fr');
    expect(screen.getByTestId('retro-template-sailboat')).toHaveTextContent('Voilier');
    expect(screen.getByRole('heading', { name: 'Metaphors' }).closest('[lang="fr"]')).toBeNull();
  });

  it('draws each format as a radio of one group, named by its title and described by its words', () => {
    renderPicker({ savedTemplates: [OUR_FORMAT] });
    const radios = screen.getAllByRole('radio') as HTMLInputElement[];
    expect(radios).toHaveLength(RETRO_TEMPLATES.length + 2);
    expect(new Set(radios.map(radio => radio.name)).size).toBe(1);
    const sailboat = screen.getByRole('radio', { name: 'Sailboat' });
    expect(within(screen.getByTestId('retro-template-sailboat')).getByRole('radio')).toBe(sailboat);
    expect(sailboat).toHaveAccessibleDescription(/wind/i);
    expect(screen.getByRole('radio', { name: 'Our format' })).toHaveAccessibleDescription('Columns: Zebras, Giraffes');
    expect(screen.getByRole('radio', { name: 'Custom template' })).toHaveAccessibleDescription(/your own columns/i);
  });

  it('marks the first quick format chosen as it opens', () => {
    renderPicker();
    expect(checkedRadio()).toBe(screen.getByRole('radio', { name: 'Start, Stop, Continue' }));
    expect(within(screen.getByTestId('retro-template-start_stop_continue')).getByText('check_circle')).toHaveAttribute('aria-hidden', 'true');
  });

  it('selects the format clicked, one at a time, and asks for nothing more', () => {
    const { onChange } = renderPicker({ savedTemplates: [OUR_FORMAT] });
    fireEvent.click(screen.getByTestId('retro-template-swot'));
    expect(onChange).toHaveBeenLastCalledWith({ kind: 'builtIn', id: 'swot' });
    expect(checkedRadio()).toBe(screen.getByRole('radio', { name: 'SWOT' }));
    // The tick follows the choice; the card left keeps its words where they were.
    expect(within(screen.getByTestId('retro-template-swot')).queryByText('check_circle')).not.toBeNull();
    expect(within(screen.getByTestId('retro-template-start_stop_continue')).queryByText('check_circle')).toBeNull();

    fireEvent.click(screen.getByTestId('retro-template-saved-0'));
    expect(onChange).toHaveBeenLastCalledWith({ kind: 'saved', index: 0, name: 'Our format', cols: OUR_FORMAT.cols });
    expect(checkedRadio()).toBe(screen.getByRole('radio', { name: 'Our format' }));
  });

  it('draws the custom template’s editor under its card while it is chosen, and only then', () => {
    const { onChange } = renderPicker();
    expect(screen.queryByText('The custom template’s editor')).toBeNull();
    fireEvent.click(screen.getByTestId('retro-template-custom'));
    expect(onChange).toHaveBeenLastCalledWith({ kind: 'custom' });
    expect(screen.getByRole('group', { name: 'Build your own' })).toContainElement(screen.getByText('The custom template’s editor'));
    fireEvent.click(screen.getByTestId('retro-template-sailboat'));
    expect(screen.queryByText('The custom template’s editor')).toBeNull();
  });

  it('narrows the list as the facilitator types, by name, description or column, and says how many match', () => {
    renderPicker();
    const search = screen.getByRole('searchbox', { name: 'Find a template' });
    expect(status()).toHaveTextContent('');

    fireEvent.change(search, { target: { value: 'swot' } });
    expect(builtInCards().map(card => card.dataset.testid)).toEqual(['retro-template-swot']);
    expect(status()).toHaveTextContent(/^1 template matches\./);
    // Only the kinds that still hold a template keep their heading; the custom template stays.
    expect(groupHeadings()).toEqual(['Looking ahead', 'Build your own']);

    // A column title finds its template too.
    fireEvent.change(search, { target: { value: 'anchors' } });
    expect(builtInCards().map(card => card.dataset.testid)).toEqual(['retro-template-sailboat']);

    fireEvent.change(search, { target: { value: 'risks' } });
    expect(builtInCards().length).toBeGreaterThan(1);
    expect(status()).toHaveTextContent(new RegExp(`^${builtInCards().length} templates match\\.`));
  });

  it('searches the team’s saved templates by name and column, and counts them', () => {
    renderPicker({ savedTemplates: [OUR_FORMAT] });
    expect(groupHeadings()).toContain('Saved templates');
    const search = screen.getByRole('searchbox', { name: 'Find a template' });
    fireEvent.change(search, { target: { value: 'giraffes' } });
    expect(builtInCards()).toHaveLength(0);
    expect(screen.getByTestId('retro-template-saved-0')).toHaveTextContent('Our format');
    expect(groupHeadings()).toEqual(['Saved templates', 'Build your own']);
    expect(status()).toHaveTextContent(/^1 template matches\./);
    fireEvent.change(search, { target: { value: 'sailboat' } });
    expect(screen.queryByTestId('retro-template-saved-0')).toBeNull();
  });

  it('searches the template language, accents and punctuation aside', () => {
    renderPicker({ templateLanguage: 'fr', pageLanguage: 'fr' });
    const search = screen.getByRole('searchbox', { name: 'Trouver un modèle' });
    fireEvent.change(search, { target: { value: 'pre mortem' } });
    expect(builtInCards().map(card => card.dataset.testid)).toEqual(['retro-template-pre_mortem']);
    expect(status()).toHaveTextContent(/^1 modèle correspond\./);
    fireEvent.change(search, { target: { value: 'et maintenant' } });
    expect(builtInCards().map(card => card.dataset.testid)).toEqual(['retro-template-what_so_what']);
  });

  it('keeps the chosen format while the search shows it, and says so when the search hides it', () => {
    renderPicker();
    fireEvent.click(screen.getByTestId('retro-template-swot'));
    const search = screen.getByRole('searchbox', { name: 'Find a template' });

    fireEvent.change(search, { target: { value: 'opportunities' } });
    expect(checkedRadio()).toBe(screen.getByRole('radio', { name: 'SWOT' }));
    expect(status()).not.toHaveTextContent('hidden');

    fireEvent.change(search, { target: { value: 'sailboat' } });
    expect(checkedRadio()).toBeNull();
    expect(status()).toHaveTextContent('1 template matches. The format you chose, SWOT, is hidden by this search.');

    // Back in view, still chosen.
    fireEvent.change(search, { target: { value: '' } });
    expect(checkedRadio()).toBe(screen.getByRole('radio', { name: 'SWOT' }));
    expect(status()).toHaveTextContent('');
  });

  it('names a hidden built-in choice in the template language, and never hides the custom template', () => {
    renderPicker({ templateLanguage: 'fr', pageLanguage: 'en' });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a template' }), { target: { value: 'voilier' } });
    expect(status()).toHaveTextContent('The format you chose, Commencer, Arrêter, Continuer, is hidden by this search.');
    expect(within(status()).getByText('Commencer, Arrêter, Continuer')).toHaveAttribute('lang', 'fr');

    fireEvent.click(screen.getByTestId('retro-template-custom'));
    expect(status()).not.toHaveTextContent('hidden');
  });

  it('says so when nothing matches, and offers the custom template instead', () => {
    renderPicker();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a template' }), { target: { value: 'zzzz' } });
    expect(builtInCards()).toHaveLength(0);
    expect(status()).toHaveTextContent('No template matches “zzzz”. Try another word, or create a custom template below.');
    expect(groupHeadings()).toEqual(['Build your own']);
    expect(screen.getByRole('radio', { name: 'Custom template' })).toBeInTheDocument();
  });

  it('clears a search with Escape before Escape can close the dialog around it', () => {
    renderPicker();
    const closeDialog = vi.fn();
    document.addEventListener('keydown', closeDialog);
    try {
      const search = screen.getByRole('searchbox', { name: 'Find a template' });
      fireEvent.change(search, { target: { value: 'swot' } });
      fireEvent.keyDown(search, { key: 'Escape' });
      expect(search).toHaveValue('');
      expect(builtInCards()).toHaveLength(RETRO_TEMPLATES.length);
      expect(closeDialog).not.toHaveBeenCalled();
      // With nothing left to clear, Escape is the dialog's again.
      fireEvent.keyDown(search, { key: 'Escape' });
      expect(closeDialog).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener('keydown', closeDialog);
    }
  });

  it('describes the search field with its result, for a screen reader', () => {
    renderPicker();
    const search = screen.getByRole('searchbox', { name: 'Find a template' });
    expect(search).toHaveAttribute('aria-describedby', status().id);
  });

  it('scrolls nothing in a box of its own: the dialog’s body is the one scroll region', () => {
    const { container } = renderPicker({ savedTemplates: [OUR_FORMAT] });
    fireEvent.click(screen.getByTestId('retro-template-custom'));
    const boxes = Array.from(container.querySelectorAll<HTMLElement>('*')).filter(element =>
      element.className.toString().split(/\s+/).some(token => /^(?:[\w-]+:)*(?:overflow(?:-[xy])?-(?:auto|scroll)|max-h-)/.test(token))
    );
    expect(boxes).toEqual([]);
  });
});
