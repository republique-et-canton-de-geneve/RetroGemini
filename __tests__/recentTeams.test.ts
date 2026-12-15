import { beforeEach, describe, expect, it } from 'vitest';
import {
  RECENT_TEAMS_KEPT,
  RECENT_TEAMS_SHOWN,
  RECENT_TEAMS_STORAGE_KEY,
  forgetRecentTeams,
  readRecentTeamIds,
  recentTeamsToShow,
  rememberRecentTeam,
} from '../components/login/recentTeams';
import type { TeamSummary } from '../types';
import { breakStorage } from './helpers/brokenStorage';

/**
 * The teams this browser opened last (`retro-recent-teams`, a JSON array of
 * team ids, the latest first), which the login screen's team list shows under
 * the favourites. They are read as data, as the favourites are: another tab,
 * an older release or a hand edit can leave anything under the key, and a
 * storage that refuses (a private window, blocked site data) reads as none and
 * keeps none, without an error.
 */

const stored = (): unknown => JSON.parse(localStorage.getItem(RECENT_TEAMS_STORAGE_KEY) ?? 'null');
const summary = (id: string): TeamSummary => ({ id, name: `Team ${id}`, memberCount: 3 });
const ids = (teams: TeamSummary[]) => teams.map((team) => team.id);

beforeEach(() => {
  localStorage.clear();
});

describe('rememberRecentTeam', () => {
  it('puts the team it opens first, and keeps each team once', () => {
    rememberRecentTeam('a');
    rememberRecentTeam('b');
    rememberRecentTeam('c');
    expect(stored()).toEqual(['c', 'b', 'a']);

    rememberRecentTeam('a');
    expect(stored()).toEqual(['a', 'c', 'b']);
  });

  it(`keeps the last ${RECENT_TEAMS_KEPT} teams, more than the list shows`, () => {
    expect(RECENT_TEAMS_KEPT).toBeGreaterThan(RECENT_TEAMS_SHOWN);
    for (let i = 0; i < RECENT_TEAMS_KEPT + 3; i += 1) rememberRecentTeam(`t${i}`);
    const kept = stored() as string[];
    expect(kept).toHaveLength(RECENT_TEAMS_KEPT);
    expect(kept[0]).toBe(`t${RECENT_TEAMS_KEPT + 2}`);
    expect(kept).not.toContain('t0');
  });

  it('writes over a value that is not a list', () => {
    localStorage.setItem(RECENT_TEAMS_STORAGE_KEY, '{"a":1}');
    rememberRecentTeam('a');
    expect(stored()).toEqual(['a']);
  });

  it('keeps nothing, and never throws, when storage refuses', () => {
    const restore = breakStorage();
    try {
      expect(() => rememberRecentTeam('a')).not.toThrow();
      expect(readRecentTeamIds()).toEqual([]);
    } finally {
      restore();
    }
    expect(localStorage.getItem(RECENT_TEAMS_STORAGE_KEY)).toBeNull();
  });
});

// "Sign out of your account", the door for leaving a shared computer, forgets
// them: the next person does not find this person's teams at the top.
describe('forgetRecentTeams', () => {
  it('forgets every team this browser opened', () => {
    rememberRecentTeam('a');
    rememberRecentTeam('b');
    forgetRecentTeams();
    expect(localStorage.getItem(RECENT_TEAMS_STORAGE_KEY)).toBeNull();
    expect(readRecentTeamIds()).toEqual([]);
  });

  it('never throws when storage refuses', () => {
    rememberRecentTeam('a');
    const restore = breakStorage();
    try {
      expect(() => forgetRecentTeams()).not.toThrow();
    } finally {
      restore();
    }
  });
});

describe('readRecentTeamIds', () => {
  it.each([
    ['nothing', null],
    ['an object', '{"a":1}'],
    ['a string', '"team-1"'],
    ['a number', '7'],
    ['text that is not JSON', 'team-1,team-2'],
  ])('reads %s as no team', (_, value) => {
    if (value !== null) localStorage.setItem(RECENT_TEAMS_STORAGE_KEY, value);
    expect(readRecentTeamIds()).toEqual([]);
  });

  it('keeps the ids of a list, each once and in their order, and drops what is not one', () => {
    localStorage.setItem(RECENT_TEAMS_STORAGE_KEY, '["b", 1, "a", null, "", "b", {"id":"c"}]');
    expect(readRecentTeamIds()).toEqual(['b', 'a']);
  });

  it(`reads ${RECENT_TEAMS_KEPT} teams at most`, () => {
    localStorage.setItem(RECENT_TEAMS_STORAGE_KEY, JSON.stringify(Array.from({ length: 40 }, (_, i) => `t${i}`)));
    expect(readRecentTeamIds()).toEqual(Array.from({ length: RECENT_TEAMS_KEPT }, (_, i) => `t${i}`));
  });
});

describe('recentTeamsToShow', () => {
  const teams = ['a', 'b', 'c', 'd', 'e'].map(summary);

  it('shows the teams of the list this browser opened, the latest first', () => {
    expect(ids(recentTeamsToShow(teams, ['c', 'a'], []))).toEqual(['c', 'a']);
  });

  it('leaves out the favourites, listed just above, and lets the next team in', () => {
    expect(ids(recentTeamsToShow(teams, ['c', 'a', 'd', 'b'], ['a']))).toEqual(['c', 'd', 'b']);
  });

  it(`shows ${RECENT_TEAMS_SHOWN} teams at most`, () => {
    expect(RECENT_TEAMS_SHOWN).toBe(3);
    expect(ids(recentTeamsToShow(teams, ['e', 'd', 'c', 'b', 'a'], []))).toEqual(['e', 'd', 'c']);
  });

  it('skips a team the server no longer lists (deleted, or merged into another)', () => {
    expect(ids(recentTeamsToShow(teams, ['gone', 'b'], []))).toEqual(['b']);
  });

  it('shows none when nothing was opened, or when every team opened is a favourite', () => {
    expect(recentTeamsToShow(teams, [], [])).toEqual([]);
    expect(recentTeamsToShow(teams, ['a', 'b'], ['b', 'a'])).toEqual([]);
  });
});
