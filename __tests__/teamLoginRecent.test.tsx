import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TeamLogin from '../components/TeamLogin';
import LanguageProvider from '../i18n/LanguageProvider';
import type { TeamSummary } from '../types';
import { breakStorage } from './helpers/brokenStorage';

/**
 * The login screen's team list in three groups (53.0): the favourites, then
 * the teams this browser opened last ("Recently opened": three at most, the
 * latest first, the favourites left out), then every team ("All Teams"), those
 * of the two groups above included. Someone who never stars their team finds
 * it at the top all the same, and the list of every team never loses one.
 *
 * Each group is a `group` named by its heading, so a team listed twice is told
 * apart by where it is. With no favourite and no team opened yet, the list
 * stands alone, without a heading, as it always did.
 */

const mocks = vi.hoisted(() => ({ listTeams: vi.fn() }));

vi.mock('../services/dataService', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('../services/dataService');
  return { ...actual, dataService: { ...mocks } };
});

const FAVORITES = 'retro-favorite-teams';
const RECENT = 'retro-recent-teams';

// Eight teams, Team A to Team H (team-0 to team-7): the search field shows.
const teamsOf = (count: number): TeamSummary[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `team-${i}`,
    name: `Team ${String.fromCharCode(65 + i)}`,
    memberCount: 4,
    lastConnectionDate: new Date().toISOString(),
  }));
const EVERY_TEAM = teamsOf(8).map((team) => team.name);

const store = (key: string, ids: string[]) => localStorage.setItem(key, JSON.stringify(ids));

/** The group a heading names. */
const group = (name: string) => screen.getByRole('group', { name });

/** The teams a group lists, by name, in order. */
const teamsIn = (name: string) =>
  within(group(name))
    .getAllByRole('button')
    .map((button) => within(button).getByText(/^Team [A-H]$/).textContent);

/** The groups' headings, as a reader hears them: the icon beside each is decoration. */
const headings = () =>
  screen.getAllByRole('heading', { level: 3 }).map((heading) =>
    Array.from(heading.childNodes)
      .filter((node) => !(node instanceof Element && node.closest('[aria-hidden="true"]')))
      .map((node) => node.textContent)
      .join('')
      .trim()
  );

const showList = async (ui: ReactElement = <TeamLogin onLogin={vi.fn()} />) => {
  render(ui);
  await screen.findAllByText('Team H');
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  window.history.replaceState({}, '', '/');
  mocks.listTeams.mockResolvedValue(teamsOf(8));
  global.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ infoMessage: '' }) })) as unknown as typeof fetch;
});

describe('the team list in three groups', () => {
  it('lists the favourites, then the teams this browser opened last, then every team', async () => {
    store(FAVORITES, ['team-0']);
    store(RECENT, ['team-3', 'team-0', 'team-5', 'team-1', 'team-6']);
    await showList();

    expect(headings()).toEqual(['Favorites', 'Recently opened', 'All Teams']);
    expect(teamsIn('Favorites')).toEqual(['Team A']);
    // The latest first, the favourite left out, three at most.
    expect(teamsIn('Recently opened')).toEqual(['Team D', 'Team F', 'Team B']);
    // Every team, those of the groups above included, in the server's order.
    expect(teamsIn('All Teams')).toEqual(EVERY_TEAM);
  });

  it('stands alone, with no heading, before any team is starred or opened', async () => {
    await showList();

    expect(screen.queryAllByRole('heading', { level: 3 })).toEqual([]);
    // The language switcher is a group of its own; the list holds none.
    expect(screen.queryAllByRole('group', { name: /Favorites|Recently opened|All Teams/ })).toEqual([]);
    expect(screen.getAllByRole('button', { name: /Team [A-H]/ })).toHaveLength(8);
  });

  it('shows the teams opened last to someone who never starred one', async () => {
    store(RECENT, ['team-2']);
    await showList();

    expect(headings()).toEqual(['Recently opened', 'All Teams']);
    expect(teamsIn('Recently opened')).toEqual(['Team C']);
    expect(teamsIn('All Teams')).toEqual(EVERY_TEAM);
  });

  it('shows no recent group when every team opened last is a favourite', async () => {
    store(FAVORITES, ['team-2']);
    store(RECENT, ['team-2']);
    await showList();

    expect(headings()).toEqual(['Favorites', 'All Teams']);
  });

  it('reads what the browser kept as data, and skips a team the server no longer lists', async () => {
    localStorage.setItem(RECENT, '["gone", 7, "team-2", "team-2", ""]');
    await showList();

    expect(teamsIn('Recently opened')).toEqual(['Team C']);
  });

  it('shows the list as before when storage refuses', async () => {
    const restore = breakStorage();
    try {
      await showList();
      expect(screen.queryAllByRole('heading', { level: 3 })).toEqual([]);
      expect(screen.getAllByRole('button', { name: /Team [A-H]/ })).toHaveLength(8);
    } finally {
      restore();
    }
  });

  it('opens a recent team as any other row: its password form', async () => {
    store(RECENT, ['team-3']);
    await showList();

    fireEvent.click(within(group('Recently opened')).getByRole('button', { name: /Team D/ }));
    expect(await screen.findByRole('heading', { name: 'Login to Team D' })).toBeTruthy();
  });

  it('narrows every group with the search, and hides a group it empties', async () => {
    store(FAVORITES, ['team-0']);
    store(RECENT, ['team-3', 'team-5']);
    await showList();
    const field = screen.getByPlaceholderText('Search teams...');

    fireEvent.change(field, { target: { value: 'team d' } });
    expect(headings()).toEqual(['Recently opened', 'All Teams']);
    expect(teamsIn('Recently opened')).toEqual(['Team D']);
    expect(teamsIn('All Teams')).toEqual(['Team D']);

    fireEvent.change(field, { target: { value: 'Team A' } });
    expect(headings()).toEqual(['Favorites', 'All Teams']);
    expect(teamsIn('Favorites')).toEqual(['Team A']);
    expect(teamsIn('All Teams')).toEqual(['Team A']);

    // A team of no group above: the list alone again, without a heading.
    fireEvent.change(field, { target: { value: 'Team H' } });
    expect(screen.queryAllByRole('heading', { level: 3 })).toEqual([]);
    expect(screen.getAllByRole('button', { name: /Team [A-H]/ }).map((button) => within(button).getByText(/^Team/).textContent)).toEqual(['Team H']);
  });

  it('names its groups in French', async () => {
    store(FAVORITES, ['team-0']);
    store(RECENT, ['team-1']);
    await showList(
      <LanguageProvider initialLanguage="fr">
        <TeamLogin onLogin={vi.fn()} />
      </LanguageProvider>
    );

    expect(headings()).toEqual(['Favoris', 'Ouvertes récemment', 'Toutes les équipes']);
    expect(within(group('Ouvertes récemment')).getByRole('switch', { name: 'Ajouter Team B aux favoris' })).toBeTruthy();
  });
});

describe('a team listed twice', () => {
  it('says the same state from each of its stars', async () => {
    store(RECENT, ['team-3']);
    await showList();

    fireEvent.click(within(group('All Teams')).getByRole('switch', { name: 'Add Team D to favorites' }));
    const stars = screen.getAllByRole('switch', { name: 'Remove Team D from favorites' });
    // The favourites' copy and every team's: the recent copy left with the star.
    expect(stars).toHaveLength(2);
    for (const star of stars) expect(star.getAttribute('aria-checked')).toBe('true');
    expect(stars[0].closest('[role="group"]')).toBe(group('Favorites'));
    expect(stars[1].closest('[role="group"]')).toBe(group('All Teams'));
    expect(JSON.parse(localStorage.getItem(FAVORITES) ?? '[]')).toEqual(['team-3']);
  });
});

/**
 * A star pressed from the keyboard hands the focus to its team's star in the
 * team's new place when its own row leaves its group: from the recent teams to
 * the favourites, from the favourites back to the recent teams (or to every
 * team, for a team not opened lately). A star of every team's group stays
 * where it is, its row with it.
 */
describe('a star pressed from the keyboard', () => {
  it('follows a recent team into the favourites, and back to its place', async () => {
    const user = userEvent.setup();
    store(RECENT, ['team-3', 'team-5']);
    await showList();

    within(group('Recently opened')).getByRole('switch', { name: 'Add Team D to favorites' }).focus();
    await user.keyboard(' ');
    expect(teamsIn('Favorites')).toEqual(['Team D']);
    expect(teamsIn('Recently opened')).toEqual(['Team F']);
    expect(document.activeElement).toBe(
      within(group('Favorites')).getByRole('switch', { name: 'Remove Team D from favorites' })
    );

    await user.keyboard('{Enter}');
    expect(screen.queryByRole('group', { name: 'Favorites' })).toBeNull();
    // The latest first: Team D is back before Team F.
    expect(teamsIn('Recently opened')).toEqual(['Team D', 'Team F']);
    expect(document.activeElement).toBe(
      within(group('Recently opened')).getByRole('switch', { name: 'Add Team D to favorites' })
    );
  });

  it('takes a favourite nobody opened lately back to every team', async () => {
    const user = userEvent.setup();
    store(FAVORITES, ['team-1']);
    await showList();

    within(group('Favorites')).getByRole('switch', { name: 'Remove Team B from favorites' }).focus();
    await user.keyboard(' ');
    expect(screen.queryByRole('group', { name: 'Favorites' })).toBeNull();
    // Its one row now, in the list that stands alone again.
    expect(document.activeElement).toBe(screen.getByRole('switch', { name: 'Add Team B to favorites' }));
  });

  it('stays on a star of every team, whose row stays where it is', async () => {
    const user = userEvent.setup();
    store(RECENT, ['team-3']);
    await showList();

    const star = within(group('All Teams')).getByRole('switch', { name: 'Add Team D to favorites' });
    star.focus();
    await user.keyboard(' ');
    expect(star.isConnected).toBe(true);
    expect(document.activeElement).toBe(star);
    expect(star.getAttribute('aria-checked')).toBe('true');
    expect(teamsIn('Favorites')).toEqual(['Team D']);
    expect(screen.queryByRole('group', { name: 'Recently opened' })).toBeNull();
  });
});
