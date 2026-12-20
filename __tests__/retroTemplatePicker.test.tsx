import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import RetroTemplatePicker from '../components/library/RetroTemplatePicker';
import {
  RETRO_TEMPLATE_GROUPS,
  RETRO_TEMPLATE_GROUP_OF,
  foldForSearch,
  matchesSearch,
} from '../components/library/retroTemplateGroups';
import { RETRO_TEMPLATES, getRetroTemplateColumns } from '../i18n/content/retroTemplates';
import LanguageProvider from '../i18n/LanguageProvider';
import type { Language } from '../i18n/languages';

/**
 * The "Start New Retrospective" dialog lists 26 built-in templates since the
 * content library (docs/agents/content-library.md): sorted by kind under
 * headings, and searchable by name, description and column title in the
 * retro's template language. The kinds are chrome (the reader's language), the
 * templates content (the template language, marked with `lang`).
 */

const renderPicker = (templateLanguage: Language = 'en', pageLanguage: Language = 'en', onPick = vi.fn()) => {
  render(
    <LanguageProvider initialLanguage={pageLanguage}>
      <RetroTemplatePicker templateLanguage={templateLanguage} onPick={onPick} />
    </LanguageProvider>
  );
  return onPick;
};

const templateButtons = () => screen.queryAllByTestId(/^retro-template-/);
const status = () => screen.getByRole('status');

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

describe('the template picker', () => {
  it('lists every built-in template once, under the heading of its kind, in the reader’s language', () => {
    renderPicker('fr', 'en');
    expect(templateButtons()).toHaveLength(RETRO_TEMPLATES.length);
    const headings = screen.getAllByRole('heading', { level: 3 }).map(heading => heading.textContent);
    expect(headings).toEqual(['Quick formats', 'Metaphors', 'Looking ahead', 'Digging deeper']);
    // A kind's templates follow its heading, in catalogue order.
    const quick = screen.getByRole('heading', { name: 'Quick formats' }).closest('section')!;
    const ids = within(quick).getAllByTestId(/^retro-template-/).map(button => button.dataset.testid);
    expect(ids).toEqual(RETRO_TEMPLATES.filter(template => RETRO_TEMPLATE_GROUP_OF[template.id] === 'quick').map(template => `retro-template-${template.id}`));
    // The templates are content in the template language; the headings are not.
    expect(screen.getByTestId('retro-template-sailboat').closest('[lang]')).toHaveAttribute('lang', 'fr');
    expect(screen.getByTestId('retro-template-sailboat')).toHaveTextContent('Voilier');
    expect(screen.getByRole('heading', { name: 'Metaphors' }).closest('[lang="fr"]')).toBeNull();
  });

  it('starts the template clicked, with its columns in the template language', () => {
    const onPick = renderPicker('fr');
    fireEvent.click(screen.getByTestId('retro-template-swot'));
    expect(onPick).toHaveBeenCalledWith(getRetroTemplateColumns('swot', 'fr'));
  });

  it('narrows the list as the facilitator types, by name, description or column, and says how many match', () => {
    renderPicker('en');
    const search = screen.getByRole('searchbox', { name: 'Find a template' });
    expect(status()).toHaveTextContent('');

    fireEvent.change(search, { target: { value: 'swot' } });
    expect(templateButtons().map(button => button.dataset.testid)).toEqual(['retro-template-swot']);
    expect(status()).toHaveTextContent('1 template matches.');
    // Only the kinds that still hold a template keep their heading.
    expect(screen.getAllByRole('heading', { level: 3 }).map(heading => heading.textContent)).toEqual(['Looking ahead']);

    // A column title finds its template too.
    fireEvent.change(search, { target: { value: 'anchors' } });
    expect(templateButtons().map(button => button.dataset.testid)).toEqual(['retro-template-sailboat']);

    fireEvent.change(search, { target: { value: 'risks' } });
    expect(templateButtons().length).toBeGreaterThan(1);
    expect(status()).toHaveTextContent(`${templateButtons().length} templates match.`);
  });

  it('searches the template language, accents and punctuation aside', () => {
    renderPicker('fr', 'fr');
    const search = screen.getByRole('searchbox', { name: 'Trouver un modèle' });
    fireEvent.change(search, { target: { value: 'pre mortem' } });
    expect(templateButtons().map(button => button.dataset.testid)).toEqual(['retro-template-pre_mortem']);
    expect(status()).toHaveTextContent('1 modèle correspond.');
    fireEvent.change(search, { target: { value: 'et maintenant' } });
    expect(templateButtons().map(button => button.dataset.testid)).toEqual(['retro-template-what_so_what']);
  });

  it('says so when nothing matches, and offers the custom template instead', () => {
    renderPicker('en');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a template' }), { target: { value: 'zzzz' } });
    expect(templateButtons()).toHaveLength(0);
    expect(status()).toHaveTextContent('No template matches “zzzz”. Try another word, or create a custom template below.');
    expect(screen.queryAllByRole('heading', { level: 3 })).toHaveLength(0);
  });

  it('clears a search with Escape before Escape can close the dialog around it', () => {
    renderPicker('en');
    const closeDialog = vi.fn();
    document.addEventListener('keydown', closeDialog);
    try {
      const search = screen.getByRole('searchbox', { name: 'Find a template' });
      fireEvent.change(search, { target: { value: 'swot' } });
      fireEvent.keyDown(search, { key: 'Escape' });
      expect(search).toHaveValue('');
      expect(templateButtons()).toHaveLength(RETRO_TEMPLATES.length);
      expect(closeDialog).not.toHaveBeenCalled();
      // With nothing left to clear, Escape is the dialog's again.
      fireEvent.keyDown(search, { key: 'Escape' });
      expect(closeDialog).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener('keydown', closeDialog);
    }
  });

  it('describes the search field with its result, for a screen reader', () => {
    renderPicker('en');
    const search = screen.getByRole('searchbox', { name: 'Find a template' });
    expect(search).toHaveAttribute('aria-describedby', status().id);
  });
});
