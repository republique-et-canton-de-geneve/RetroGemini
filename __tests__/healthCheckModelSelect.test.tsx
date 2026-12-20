import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import HealthCheckModelSelect from '../components/library/HealthCheckModelSelect';
import LanguageProvider from '../i18n/LanguageProvider';
import type { Language } from '../i18n/languages';
import type { HealthCheckTemplate } from '../types';

/**
 * The model list of the New Health Check dialog, since the content library
 * added eight models in two languages (docs/agents/content-library.md): the
 * built-in models grouped by language, the reader's first, the team's own
 * after them, and a description of the chosen model under the list.
 */

const BUILT_IN: HealthCheckTemplate[] = [
  { id: 'team_health_en', name: 'Team Health Check', isDefault: true, dimensions: [
    { id: 'autonomy', name: 'Autonomy', goodDescription: 'g', badDescription: 'b' },
    { id: 'purpose', name: 'Purpose', goodDescription: 'g', badDescription: 'b' },
  ] },
  { id: 'team_health_fr', name: 'Bilan de santé (FR)', isDefault: true, dimensions: [
    { id: 'autonomie', name: 'Autonomie', goodDescription: 'g', badDescription: 'b' },
  ] },
  { id: 'scrum_values_en', name: 'Scrum Values', isDefault: true, dimensions: [
    { id: 'commitment', name: 'Commitment to Our Goals', goodDescription: 'g', badDescription: 'b' },
    { id: 'courage', name: 'Courage to Speak and Act', goodDescription: 'g', badDescription: 'b' },
  ] },
  { id: 'scrum_values_fr', name: 'Valeurs Scrum', isDefault: true, dimensions: [
    { id: 'commitment', name: 'Engagement envers nos objectifs', goodDescription: 'g', badDescription: 'b' },
    { id: 'courage', name: "Courage de dire et d'agir", goodDescription: 'g', badDescription: 'b' },
  ] },
];

const CUSTOM: HealthCheckTemplate = {
  id: 'custom-1',
  name: 'Our Own Check',
  isDefault: false,
  dimensions: [{ id: 'x', name: 'Coffee', goodDescription: 'g', badDescription: 'b' }],
};

const renderSelect = (templates: HealthCheckTemplate[], value: string, pageLanguage: Language = 'en', onChange = vi.fn()) => {
  render(
    <LanguageProvider initialLanguage={pageLanguage}>
      <HealthCheckModelSelect templates={templates} value={value} onChange={onChange} />
    </LanguageProvider>
  );
  return onChange;
};

const groups = (select: HTMLElement) =>
  [...select.querySelectorAll('optgroup')].map(group => ({
    label: group.label,
    options: [...group.querySelectorAll('option')].map(option => option.textContent),
  }));

describe('the health check model list', () => {
  it('keeps the field the dialog always had: its id and its label', () => {
    renderSelect(BUILT_IN, 'team_health_en');
    const select = screen.getByLabelText('Template');
    expect(select).toHaveAttribute('id', 'healthcheck-template');
    expect(select.tagName).toBe('SELECT');
    expect(select).toHaveValue('team_health_en');
  });

  it('groups the built-in models by language, the reader’s first, then the team’s own', () => {
    renderSelect([...BUILT_IN, CUSTOM], 'team_health_en');
    expect(groups(screen.getByLabelText('Template'))).toEqual([
      { label: 'Built-in models in English', options: ['Team Health Check (2 dimensions)', 'Scrum Values (2 dimensions)'] },
      { label: 'Built-in models in French', options: ['Bilan de santé (FR) (1 dimension)', 'Valeurs Scrum (2 dimensions)'] },
      { label: 'Your team’s models', options: ['Our Own Check (1 dimension)'] },
    ]);
  });

  it('puts the French models first for a French reader, and leaves out an empty group', () => {
    renderSelect(BUILT_IN, 'team_health_fr', 'fr');
    expect(groups(screen.getByLabelText('Modèle')).map(group => group.label)).toEqual([
      'Modèles intégrés en français',
      'Modèles intégrés en anglais',
    ]);
  });

  it('hands back the model chosen', () => {
    const onChange = renderSelect(BUILT_IN, 'team_health_en');
    fireEvent.change(screen.getByLabelText('Template'), { target: { value: 'scrum_values_fr' } });
    expect(onChange).toHaveBeenCalledWith('scrum_values_fr');
  });

  it('describes the chosen built-in model in its own language, and the field points to it', () => {
    renderSelect(BUILT_IN, 'scrum_values_fr', 'en');
    const select = screen.getByLabelText('Template');
    const description = document.getElementById(select.getAttribute('aria-describedby') ?? '');
    expect(description).not.toBeNull();
    const sentence = within(description!).getByText("Comment l'équipe vit au quotidien les cinq valeurs de Scrum.");
    expect(sentence).toHaveAttribute('lang', 'fr');
    // The label is the reader's, the dimension names the model's.
    expect(description).toHaveTextContent("Dimensions: Engagement envers nos objectifs, Courage de dire et d'agir");
    expect(within(description!).getByText("Engagement envers nos objectifs, Courage de dire et d'agir")).toHaveAttribute('lang', 'fr');
  });

  it('lists a team model’s dimensions, in no language it could guess', () => {
    renderSelect([...BUILT_IN, CUSTOM], 'custom-1');
    const select = screen.getByLabelText('Template');
    const description = document.getElementById(select.getAttribute('aria-describedby') ?? '')!;
    expect(description).toHaveTextContent('Dimensions: Coffee');
    expect(within(description).getByText('Coffee')).not.toHaveAttribute('lang');
    expect(description.querySelectorAll('p')).toHaveLength(1);
  });
});
