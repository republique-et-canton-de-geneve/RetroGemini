import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HEALTH_CHECK_DIMENSION_DESCRIPTION_MAX_LENGTH,
  HEALTH_CHECK_DIMENSION_NAME_MAX_LENGTH,
  HEALTH_CHECK_TEMPLATE_MAX_DIMENSIONS,
  HEALTH_CHECK_TEMPLATE_NAME_MAX_LENGTH,
  readCustomHealthCheckTemplates,
  toStoredHealthCheckTemplate
} from '../utils/healthCheckTemplate.js';
import { mergeLegacyHealthCheckTemplates, registerTeamTemplateRoutes } from '../server/routes/teamTemplateRoutes.js';

/**
 * A custom health-check template, as the save route stores it
 * (docs/agents/api.md, docs/agents/content-library.md).
 *
 * The route used to check the id, the name and that `dimensions` was an
 * array, and stored the rest as sent: any field, any text, any number of
 * dimensions. A stray `isDefault: true` then hid the template from the
 * Settings list (which lists the templates that are not built in) while the
 * start dialog still offered it; a dimension without a name or with the id of
 * another one broke the rating screen (ratings are keyed by dimension id); and
 * a NUL or half an emoji in a text made PostgreSQL refuse every read of the
 * team record.
 */

const dimension = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  name: `Dimension ${id}`,
  goodDescription: 'Good',
  badDescription: 'Bad',
  ...overrides
});

const template = (overrides: Record<string, unknown> = {}) => ({
  id: 'custom_k3j9x0abc',
  name: 'Squad health',
  dimensions: [dimension('1'), dimension('q8w7e6r5t')],
  ...overrides
});

describe('toStoredHealthCheckTemplate', () => {
  it('keeps the fields a template has and drops every other one, isDefault included', () => {
    const stored = toStoredHealthCheckTemplate(template({
      isDefault: true,
      owner: 'someone',
      dimensions: [dimension('1', { color: 'red', isDefault: true })]
    }));

    expect(stored).toEqual({
      id: 'custom_k3j9x0abc',
      name: 'Squad health',
      dimensions: [{ id: '1', name: 'Dimension 1', goodDescription: 'Good', badDescription: 'Bad' }]
    });
  });

  it('keeps a template as the editor saves it, empty descriptions included', () => {
    const edited = template({
      dimensions: [dimension('1', { goodDescription: '', badDescription: '' }), dimension('dim_1')]
    });
    expect(toStoredHealthCheckTemplate(edited)).toEqual(edited);
  });

  it('keeps every built-in model whole, so a copy of one is a valid template', async () => {
    vi.resetModules();
    const { dataService } = await import('../services/dataService');
    const models = dataService.getHealthCheckTemplates();
    expect(models.length).toBeGreaterThan(10);
    for (const model of models) {
      // A copy takes an id of its own: a built-in model's id is refused.
      const { isDefault: _builtIn, ...fields } = model;
      const copy = { ...model, id: 'custom_copy' };
      expect(toStoredHealthCheckTemplate(copy), model.id).toEqual({ ...fields, id: 'custom_copy' });
    }
  });

  it('reads a missing description as empty', () => {
    const stored = toStoredHealthCheckTemplate(template({
      dimensions: [{ id: '1', name: 'Pace' }, { id: '2', name: 'Fun', goodDescription: null, badDescription: undefined }]
    }));
    expect(stored?.dimensions).toEqual([
      { id: '1', name: 'Pace', goodDescription: '', badDescription: '' },
      { id: '2', name: 'Fun', goodDescription: '', badDescription: '' }
    ]);
  });

  it('stores each text as one clean line: no control character, no half character, no run of spaces', () => {
    const stored = toStoredHealthCheckTemplate(template({
      name: '  Squad\u0000 health\n ',
      dimensions: [dimension('1', {
        name: 'Pa\u0007ce \ud83d',
        goodDescription: 'We ship\r\n\tweekly \ud83d\ude80',
        badDescription: '\udc00Late'
      })]
    }));
    expect(stored).toEqual({
      id: 'custom_k3j9x0abc',
      name: 'Squad health',
      dimensions: [{ id: '1', name: 'Pa ce', goodDescription: 'We ship weekly \ud83d\ude80', badDescription: 'Late' }]
    });
  });

  it('cuts a text longer than its limit, never halving an emoji', () => {
    const longName = 'n'.repeat(HEALTH_CHECK_TEMPLATE_NAME_MAX_LENGTH + 20);
    const longDimensionName = 'd'.repeat(HEALTH_CHECK_DIMENSION_NAME_MAX_LENGTH + 1);
    // The cut falls between the two halves of the rocket: it goes whole.
    const longDescription = `${'g'.repeat(HEALTH_CHECK_DIMENSION_DESCRIPTION_MAX_LENGTH - 1)}\ud83d\ude80 tail`;

    const stored = toStoredHealthCheckTemplate(template({
      name: longName,
      dimensions: [dimension('1', { name: longDimensionName, goodDescription: longDescription, badDescription: longDescription })]
    }));

    expect(stored?.name).toBe('n'.repeat(HEALTH_CHECK_TEMPLATE_NAME_MAX_LENGTH));
    expect(stored?.dimensions[0].name).toBe('d'.repeat(HEALTH_CHECK_DIMENSION_NAME_MAX_LENGTH));
    expect(stored?.dimensions[0].goodDescription).toBe('g'.repeat(HEALTH_CHECK_DIMENSION_DESCRIPTION_MAX_LENGTH - 1));
    expect(stored?.dimensions[0].badDescription).toBe('g'.repeat(HEALTH_CHECK_DIMENSION_DESCRIPTION_MAX_LENGTH - 1));
  });

  it('keeps the first dimensions up to the limit', () => {
    const many = Array.from({ length: HEALTH_CHECK_TEMPLATE_MAX_DIMENSIONS + 5 }, (_, index) => dimension(`d${index}`));
    const stored = toStoredHealthCheckTemplate(template({ dimensions: many }));
    expect(stored?.dimensions).toHaveLength(HEALTH_CHECK_TEMPLATE_MAX_DIMENSIONS);
    expect(stored?.dimensions.at(-1)?.id).toBe(`d${HEALTH_CHECK_TEMPLATE_MAX_DIMENSIONS - 1}`);
  });

  it.each([
    ['not an object', 'template'],
    ['an array', [template()]],
    ['no id', template({ id: undefined })],
    ['a blank id', template({ id: '' })],
    ['an id that is not text', template({ id: 42 })],
    ['an id with a space', template({ id: 'custom x' })],
    ['an id longer than 64 characters', template({ id: 'c'.repeat(65) })],
    ['the id __proto__', template({ id: '__proto__' })],
    // A built-in model's id: the start dialog would list the team's template
    // beside the model under one key, and starting it would start the model.
    ['the id of a built-in model', template({ id: 'team_health_en' })],
    ['the id of a content-library model', template({ id: 'devops_fr' })],
    ['a blank name', template({ name: ' \u0000 ' })],
    ['a name that is not text', template({ name: ['Squad'] })],
    ['dimensions that are not a list', template({ dimensions: { 0: dimension('1') } })],
    ['no dimension', template({ dimensions: [] })],
    ['a dimension that is not an object', template({ dimensions: [dimension('1'), null] })],
    ['a dimension without an id', template({ dimensions: [dimension('1', { id: undefined })] })],
    ['a dimension id that names an object member', template({ dimensions: [dimension('constructor')] })],
    ['a dimension id with a slash', template({ dimensions: [dimension('a/b')] })],
    ['a dimension without a name', template({ dimensions: [dimension('1', { name: '  ' })] })],
    ['two dimensions with one id', template({ dimensions: [dimension('1'), dimension('1', { name: 'Other' })] })],
    ['a description that is not text', template({ dimensions: [dimension('1', { goodDescription: { text: 'x' } })] })]
  ])('refuses %s', (_label, value) => {
    expect(toStoredHealthCheckTemplate(value)).toBeNull();
  });
});

describe('readCustomHealthCheckTemplates', () => {
  it('reads a stored template flagged isDefault as the team’s own, so Settings lists it', () => {
    const stored = { id: 'custom_a', name: 'Ours', isDefault: true, dimensions: [dimension('1')] };
    expect(readCustomHealthCheckTemplates([stored])).toEqual([
      { id: 'custom_a', name: 'Ours', dimensions: [dimension('1')] }
    ]);
  });

  it('keeps what a stored template holds as it is: the rules apply to what is saved, not to what was', () => {
    const old = { id: 'custom_b', name: 'x'.repeat(300), dimensions: [] };
    expect(readCustomHealthCheckTemplates([old])).toEqual([old]);
  });

  it('skips what cannot be a template, and reads a missing list as empty', () => {
    expect(readCustomHealthCheckTemplates([null, 'x', [], { id: 'custom_c', name: 'C', dimensions: 'none' }])).toEqual([]);
    expect(readCustomHealthCheckTemplates(undefined)).toEqual([]);
    expect(readCustomHealthCheckTemplates({ length: 1 } as never)).toEqual([]);
  });
});

describe('the dashboard reads the stored templates through that rule', () => {
  beforeEach(() => {
    vi.resetModules();
    global.fetch = vi.fn().mockImplementation(async (url: string, options?: { body?: string }) => {
      const body = JSON.parse(options?.body || '{}');
      if (url === '/api/team/create') {
        return {
          ok: true,
          status: 201,
          json: async () => ({
            team: { id: 'team-hc', name: body.name, passwordHash: 'x', members: [], customTemplates: [], retrospectives: [], globalActions: [] },
            sessionToken: 'token-team-hc'
          })
        };
      }
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    }) as unknown as typeof fetch;
  });

  it('lists a custom template stored with isDefault among the team’s own, and starts it', async () => {
    const { dataService } = await import('../services/dataService');
    const team = await dataService.createTeam('Team', 'a-long-enough-password', 'fac@example.com');
    dataService.getTeam(team.id)!.customHealthCheckTemplates = [
      { id: 'custom_flagged', name: 'Ours', isDefault: true, dimensions: [dimension('1')] },
      null as never
    ];

    const custom = dataService.getHealthCheckTemplates(team.id).filter((entry) => !entry.isDefault);
    expect(custom.map((entry) => entry.id)).toEqual(['custom_flagged']);

    const session = dataService.createHealthCheckSession(team.id, 'Health', 'custom_flagged');
    expect(session.dimensions.map((entry) => entry.id)).toEqual(['1']);
  });
});

type Handler = (req: unknown, res: unknown) => Promise<void>;

const createRouteHarness = (storedTeam: Record<string, unknown>) => {
  const routes = new Map<string, Handler>();
  const app = { post: (path: string, _limiter: unknown, handler: Handler) => routes.set(path, handler) };
  let team = structuredClone(storedTeam);
  let writes = 0;
  registerTeamTemplateRoutes({
    app,
    authenticateTeam: async () => ({}),
    atomicUpdateTeam: async (_teamId: string, updater: (current: Record<string, unknown>) => Record<string, unknown> | null) => {
      const next = updater(structuredClone(team));
      if (next) {
        team = next;
        writes += 1;
      }
      return { success: true, team };
    }
  });
  const post = async (path: string, body: unknown) => {
    const answer: { status: number; body: unknown } = { status: 200, body: undefined };
    const res = {
      status(code: number) { answer.status = code; return res; },
      json(payload: unknown) { answer.body = payload; return res; }
    };
    await routes.get(path)!({ params: { teamId: 'team-1' }, body }, res);
    return answer;
  };
  return { post, team: () => team, writes: () => writes };
};

describe('POST /api/team/:teamId/healthcheck-template/save', () => {
  const path = '/api/team/:teamId/healthcheck-template/save';

  it('stores the template with the fields a template has, so isDefault cannot hide it from Settings', async () => {
    const harness = createRouteHarness({ id: 'team-1', customHealthCheckTemplates: [] });
    const answer = await harness.post(path, { sessionToken: 't', template: template({ isDefault: true, extra: 'x' }) });

    expect(answer.status).toBe(200);
    expect(harness.team().customHealthCheckTemplates).toEqual([
      { id: 'custom_k3j9x0abc', name: 'Squad health', dimensions: [dimension('1'), dimension('q8w7e6r5t')] }
    ]);
  });

  it('stores a long description cut at the limit', async () => {
    const harness = createRouteHarness({ id: 'team-1', customHealthCheckTemplates: [] });
    const long = 'w'.repeat(HEALTH_CHECK_DIMENSION_DESCRIPTION_MAX_LENGTH * 3);
    await harness.post(path, { template: template({ dimensions: [dimension('1', { goodDescription: long })] }) });

    const [stored] = harness.team().customHealthCheckTemplates as Array<{ dimensions: Array<{ goodDescription: string }> }>;
    expect(stored.dimensions[0].goodDescription).toHaveLength(HEALTH_CHECK_DIMENSION_DESCRIPTION_MAX_LENGTH);
  });

  it.each([
    ['two dimensions with one id', template({ dimensions: [dimension('1'), dimension('1')] })],
    ['a dimension without a name', template({ dimensions: [dimension('1', { name: '' })] })],
    ['no dimension', template({ dimensions: [] })]
  ])('answers 400 to %s and writes nothing', async (_label, sent) => {
    const harness = createRouteHarness({ id: 'team-1', customHealthCheckTemplates: [] });
    const answer = await harness.post(path, { template: sent });

    expect(answer).toEqual({ status: 400, body: { error: 'invalid_template' } });
    expect(harness.writes()).toBe(0);
  });
});

describe('mergeLegacyHealthCheckTemplates (an old tab saving through /update)', () => {
  it('stores what the save route stores: no isDefault, clean text', () => {
    const { list, added } = mergeLegacyHealthCheckTemplates([], [template({ isDefault: true, name: 'Squad\u0000health' })]);
    expect(added).toBe(1);
    expect(list).toEqual([{ id: 'custom_k3j9x0abc', name: 'Squad health', dimensions: [dimension('1'), dimension('q8w7e6r5t')] }]);
  });

  it('leaves a stored template the old tab sends back unchanged as it is, even one the rules would now cut', () => {
    const old = template({ name: 'x'.repeat(HEALTH_CHECK_TEMPLATE_NAME_MAX_LENGTH + 50) });
    const { list, added, replaced } = mergeLegacyHealthCheckTemplates([old], [structuredClone(old)]);
    expect({ added, replaced }).toEqual({ added: 0, replaced: 0 });
    expect(list).toEqual([old]);
  });
});
