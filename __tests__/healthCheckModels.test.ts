import { describe, expect, it } from 'vitest';
import {
  HEALTH_CHECK_LIBRARY_MODELS,
  getHealthCheckModelDescription,
} from '../i18n/content/healthCheckModels';
import {
  BUILT_IN_HEALTH_CHECK_MODEL_LANGUAGES,
  builtInHealthCheckModelLanguage,
  defaultHealthCheckModelId,
} from '../utils/healthCheckModelLanguages.js';
import { issueContentLanguage } from '../utils/jiraIssueContent.js';
import { buildCheckContext } from '../server/services/proposalReviews.js';
import { SUPPORTED_LANGUAGES } from '../i18n/languages';

/**
 * The health check models the content library adds beside the default one
 * (docs/agents/content-library.md). Each model is content written in both
 * languages, published as one template per language (`<model>_en`,
 * `<model>_fr`), exactly like `team_health_en` / `team_health_fr`: a session
 * copies its template's dimensions when it is created, so a model's words can
 * never change under a health check already run.
 */

const MODEL_IDS = [
  'team_pulse', 'scrum_values', 'psych_safety', 'team_effectiveness',
  'devops', 'remote_hybrid', 'wellbeing', 'agile_principles',
];

const templateOf = (id: string) => {
  const template = HEALTH_CHECK_LIBRARY_MODELS.find(candidate => candidate.id === id);
  if (!template) throw new Error(`no built-in model ${id}`);
  return template;
};

const builtInTemplates = async () => {
  const { dataService } = await import('../services/dataService');
  return dataService.getHealthCheckTemplates();
};

describe('the health check models of the content library', () => {
  it('publishes every model once per language, as a built-in template', () => {
    expect(HEALTH_CHECK_LIBRARY_MODELS.map(template => template.id)).toEqual(
      MODEL_IDS.flatMap(model => SUPPORTED_LANGUAGES.map(language => `${model}_${language}`))
    );
    for (const template of HEALTH_CHECK_LIBRARY_MODELS) {
      // Built in: the Settings tab lists a team's own models only.
      expect(template.isDefault, template.id).toBe(true);
    }
  });

  it('gives every model five to ten dimensions, each with a name and both ends of its scale', () => {
    for (const template of HEALTH_CHECK_LIBRARY_MODELS) {
      expect(template.dimensions.length, template.id).toBeGreaterThanOrEqual(5);
      expect(template.dimensions.length, template.id).toBeLessThanOrEqual(10);
      const ids = template.dimensions.map(dimension => dimension.id);
      expect(new Set(ids).size, template.id).toBe(ids.length);
      for (const dimension of template.dimensions) {
        for (const text of [dimension.name, dimension.goodDescription, dimension.badDescription]) {
          expect(text.trim(), `${template.id}/${dimension.id}`).not.toBe('');
        }
        expect(dimension.goodDescription, `${template.id}/${dimension.id}`).not.toBe(dimension.badDescription);
      }
    }
  });

  it('keeps the two languages of a model parallel: same dimensions, in the same order', () => {
    for (const model of MODEL_IDS) {
      const en = templateOf(`${model}_en`);
      const fr = templateOf(`${model}_fr`);
      expect(fr.dimensions.map(dimension => dimension.id), model).toEqual(en.dimensions.map(dimension => dimension.id));
      // Translated, not copied.
      expect(fr.name, model).not.toBe(en.name);
      for (const [index, dimension] of fr.dimensions.entries()) {
        expect(dimension.goodDescription, `${model}/${dimension.id}`).not.toBe(en.dimensions[index].goodDescription);
      }
    }
  });

  it('names every built-in template differently in each language', async () => {
    const templates = await builtInTemplates();
    for (const language of SUPPORTED_LANGUAGES) {
      const names = templates.filter(template => builtInHealthCheckModelLanguage(template.id) === language).map(template => template.name);
      expect(new Set(names).size, language).toBe(names.length);
    }
  });

  it('writes the French models with French typography', () => {
    for (const template of HEALTH_CHECK_LIBRARY_MODELS.filter(candidate => candidate.id.endsWith('_fr'))) {
      const texts = [template.name, getHealthCheckModelDescription(template.id) ?? '', ...template.dimensions.flatMap(dimension => [dimension.name, dimension.goodDescription, dimension.badDescription])];
      for (const text of texts) expect(text, template.id).not.toMatch(/ [?!:;»]|« /);
    }
  });

  it('describes every built-in model, the default ones included, and no team model', async () => {
    for (const template of await builtInTemplates()) {
      expect(getHealthCheckModelDescription(template.id)?.trim(), template.id).toBeTruthy();
    }
    expect(getHealthCheckModelDescription('custom-123')).toBeNull();
  });
});

describe('the list of built-in health check templates', () => {
  it('keeps the default model first, then its French twin, then the library', async () => {
    const ids = (await builtInTemplates()).map(template => template.id);
    expect(ids.slice(0, 2)).toEqual(['team_health_en', 'team_health_fr']);
    expect(ids.slice(2)).toEqual(HEALTH_CHECK_LIBRARY_MODELS.map(template => template.id));
  });

  it('knows the language of every built-in template, and of nothing else', async () => {
    const templates = await builtInTemplates();
    expect(Object.keys(BUILT_IN_HEALTH_CHECK_MODEL_LANGUAGES).sort()).toEqual(templates.map(template => template.id).sort());
    for (const template of templates) {
      expect(builtInHealthCheckModelLanguage(template.id), template.id).toBe(template.id.endsWith('_fr') ? 'fr' : 'en');
    }
    for (const notBuiltIn of ['custom-1', '', undefined, null, 42, 'toString', '__proto__']) {
      expect(builtInHealthCheckModelLanguage(notBuiltIn)).toBeNull();
    }
  });

  it('names, for every language of the screens, a built-in default model written in it', async () => {
    // The Start Health Check dialog offers it to a team with none run yet. It
    // used to build the id from the language (`team_health_${language}`): a
    // renamed template made it fall back, without a word, to the list's first.
    const templates = await builtInTemplates();
    for (const language of SUPPORTED_LANGUAGES) {
      const id = defaultHealthCheckModelId(language);
      expect(templates.some(template => template.id === id), language).toBe(true);
      expect(builtInHealthCheckModelLanguage(id), language).toBe(language);
    }
    for (const notALanguage of ['de', '', undefined, null, 'toString']) {
      expect(defaultHealthCheckModelId(notALanguage)).toBeNull();
    }
  });
});

describe('what is written from a health check of a library model', () => {
  const healthCheck = (templateId: string) => ({
    id: 'h1',
    teamId: 'teamA',
    name: 'Health',
    templateId,
    templateName: 'Model',
    phase: 'DISCUSS',
    dimensions: [{ id: 'd1', name: 'Focus', goodDescription: 'Good', badDescription: 'Bad' }],
    ratings: { u1: { d1: { rating: 2, comment: 'Too many meetings' } } },
    actions: [{ id: 'a1', text: 'Fewer meetings', assigneeId: null, done: false, type: 'proposal', linkedTicketId: 'd1', proposalVotes: {} }],
  });

  it('opens a Jira issue in the language of the model', () => {
    const team = { id: 'teamA', retrospectives: [{ id: 'r1', templateLanguage: 'en' }] };
    expect(issueContentLanguage({ session: { id: 'hc', templateId: 'scrum_values_fr' }, sessionKind: 'healthcheck', team, fallbackLanguage: 'en' })).toBe('fr');
    expect(issueContentLanguage({ session: { id: 'hc', templateId: 'devops_en' }, sessionKind: 'healthcheck', team, fallbackLanguage: 'fr' })).toBe('en');
  });

  it('has the AI review an action in the language of the model', () => {
    expect(buildCheckContext(healthCheck('psych_safety_fr'), 'a1')?.language).toBe('fr');
    expect(buildCheckContext(healthCheck('wellbeing_en'), 'a1')?.language).toBe('en');
    expect(buildCheckContext(healthCheck('custom-1'), 'a1')?.language).toBeNull();
  });
});
