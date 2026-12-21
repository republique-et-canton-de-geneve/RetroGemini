import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Column, Team } from '../types';

/**
 * A new retrospective's opening question (docs/agents/mood.md), as the data
 * layer stores it: another question is a setting, the sprint question is no
 * setting at all, as before the setting existed, and an open board, which has
 * no Welcome step, asks none.
 */

let dataService: typeof import('../services/dataService').dataService;

const columns: Column[] = [{ id: 'col', title: 'Column', color: 'bg', border: 'border', icon: 'icon', text: 'text', ring: 'ring-3' }];

const mockTeam = (): Team => ({
  id: 'team-mood',
  name: 'Moods',
  passwordHash: 'secret',
  members: [{ id: 'admin-1', name: 'Facilitator', color: 'bg-indigo-500', role: 'facilitator' }],
  archivedMembers: [],
  customTemplates: [],
  retrospectives: [],
  globalActions: []
});

describe('a new retrospective’s opening question', () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url === '/api/team/create'
          ? { ok: true, status: 201, json: async () => ({ team: mockTeam(), sessionToken: 'session-token' }) }
          : { ok: true, status: 200, json: async () => ({ success: true }) }
      )
    );
    ({ dataService } = await import('../services/dataService'));
    await dataService.createTeam('Moods', 'secret', 'fac@example.com');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('stores the question chosen', () => {
    expect(dataService.createSession('team-mood', 'Retro', columns, { moodQuestion: 'energy' }).settings.moodQuestion).toBe('energy');
  });

  it('stores no setting for the sprint question, one this release does not know, or none at all', () => {
    for (const options of [{ moodQuestion: 'sprint' }, { moodQuestion: 'weather' }, {}, undefined]) {
      expect(dataService.createSession('team-mood', 'Retro', columns, options).settings).not.toHaveProperty('moodQuestion');
    }
  });

  it('asks none on an open board, which has no Welcome step', () => {
    const board = dataService.createSession('team-mood', 'Board', columns, { openBoard: true, moodQuestion: 'energy' });
    expect(board.settings).not.toHaveProperty('moodQuestion');
  });
});
