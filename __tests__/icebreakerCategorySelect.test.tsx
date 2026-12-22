import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import IcebreakerCategorySelect from '../components/library/IcebreakerCategorySelect';
import LanguageProvider from '../i18n/LanguageProvider';
import type { Language } from '../i18n/languages';
import { ICEBREAKER_CATEGORIES, type IcebreakerCategory } from '../i18n/content/icebreakers';

/**
 * The category "Random" draws the Icebreaker's question from
 * (docs/agents/content-library.md): every category, or one of them, named in
 * the reader's language. The questions stay in the retro's.
 */

const renderSelect = (value: IcebreakerCategory | null = null, pageLanguage: Language = 'en') => {
  const onChange = vi.fn();
  render(
    <LanguageProvider initialLanguage={pageLanguage}>
      <IcebreakerCategorySelect value={value} onChange={onChange} />
    </LanguageProvider>
  );
  return { onChange, select: screen.getByRole('combobox', { name: pageLanguage === 'fr' ? 'Catégorie de questions' : 'Question category' }) };
};

describe('the Icebreaker category', () => {
  it('offers every category, all of them first', () => {
    const { select } = renderSelect();
    const options = within(select).getAllByRole('option');
    expect(options.map(option => option.textContent)).toEqual([
      'All categories',
      'Getting to know each other',
      'Just for fun',
      'Team building',
      'Quick check-in',
      'About work',
      'Remote teams',
      'Deeper questions',
    ]);
    expect(options).toHaveLength(ICEBREAKER_CATEGORIES.length + 1);
    expect(select).toHaveValue('');
  });

  it('says which category is chosen', () => {
    const { select } = renderSelect('remote');
    expect(select).toHaveValue('remote');
    expect(within(select).getByRole('option', { name: 'Remote teams' })).toHaveProperty('selected', true);
  });

  it('hands back the category chosen, or none for all of them', () => {
    const { select, onChange } = renderSelect('fun');
    fireEvent.change(select, { target: { value: 'team' } });
    expect(onChange).toHaveBeenLastCalledWith('team');
    fireEvent.change(select, { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('ignores a value that is no category', () => {
    const { select, onChange } = renderSelect();
    // A stale option, say from an older page: read as every category.
    const stray = document.createElement('option');
    stray.value = 'games';
    select.appendChild(stray);
    fireEvent.change(select, { target: { value: 'games' } });
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('names the categories in French for a French reader', () => {
    const { select } = renderSelect(null, 'fr');
    expect(within(select).getAllByRole('option').map(option => option.textContent)).toEqual([
      'Toutes les catégories',
      'Faire connaissance',
      'Pour le plaisir',
      'Esprit d’équipe',
      'Météo rapide',
      'Autour du travail',
      'Équipes à distance',
      'Questions de fond',
    ]);
  });
});
