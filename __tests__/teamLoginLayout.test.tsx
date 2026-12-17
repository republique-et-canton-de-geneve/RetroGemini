import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TeamLogin from '../components/TeamLogin';
import LanguageProvider from '../i18n/LanguageProvider';
import { InviteAutoJoinError } from '../services/dataService';
import type { Team, TeamSummary } from '../types';
import { breakStorage } from './helpers/brokenStorage';

/**
 * The layout of the team picker, read from its classes: jsdom lays out
 * nothing, so what a browser makes of them is measured by
 * `e2e/login-team-picker.spec.ts` (and, at 150% zoom under the account's
 * panel, by `e2e-prod/sso.spec.ts`). These pin which views and which lists
 * carry the wide classes, which never do, and how the meta line is built.
 *
 * Every view lies on the page itself: no card frames it, and the team list
 * never scrolls in a box of its own, the page does. The product's name and
 * the language sit in the page's top bar. From `lg`, a list of six teams or
 * more (the search field's threshold) takes the Dashboard's width and shows its
 * teams as tiles, two per row. Every form keeps the narrow column, and so do a
 * short, loading, empty or failed list.
 */

const mocks = vi.hoisted(() => ({
  listTeams: vi.fn(),
  importTeam: vi.fn(),
  verifyResetToken: vi.fn(),
  autoJoinFromInvite: vi.fn(),
}));

vi.mock('../services/dataService', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('../services/dataService');
  return { ...actual, dataService: { ...mocks } };
});

const teamsOf = (count: number): TeamSummary[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `team-${i}`,
    name: `Team ${String.fromCharCode(65 + i)}`,
    memberCount: 7,
    lastConnectionDate: new Date().toISOString(),
  }));

const fullTeam = {
  id: 'team-0',
  name: 'Team A',
  passwordHash: 'hash',
  members: [
    { id: 'u1', name: 'Alice', color: 'bg-indigo-500', role: 'facilitator' },
    { id: 'u2', name: 'Bob', color: 'bg-emerald-500', role: 'participant' },
  ],
  customTemplates: [],
  retrospectives: [],
  healthChecks: [],
  globalActions: [],
} as unknown as Team;

// The classes only the wide list carries: its column's, its frames' and its
// tiles'. A team's name is not one of them: it takes two lines in every list.
const WIDE_ONLY = ['lg:max-w-6xl', 'lg:grid-cols-2', 'lg:border'];

const classTokens = (): Set<string> =>
  new Set(
    Array.from(document.body.querySelectorAll('[class]')).flatMap((element) =>
      (element.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
    )
  );

/** The column the view takes: the main's one child. */
const columnOf = () => screen.getByRole('main').firstElementChild as HTMLElement;

/**
 * No card frames the view: nothing between its heading and the main draws a
 * border, a shadow or the card's corners.
 */
const expectNoCard = (heading: HTMLElement) => {
  const main = screen.getByRole('main');
  expect(main.contains(heading)).toBe(true);
  for (let node = heading.parentElement; node && node !== main; node = node.parentElement) {
    const frame = node.className.split(/\s+/).filter((token) => /^(border|shadow|rounded)/.test(token));
    expect(frame, `${node.tagName.toLowerCase()}.${node.className}`).toEqual([]);
  }
};

/**
 * What the view starts with: its heading, or the Back of the one view that has
 * none (an invite link whose team could not be read).
 */
const viewAnchor = () => {
  const main = screen.getByRole('main');
  return within(main).queryAllByRole('heading', { level: 2 })[0] ?? within(main).getAllByRole('button')[0];
};

const expectNarrow = () => {
  const tokens = classTokens();
  for (const token of WIDE_ONLY) expect(tokens.has(token), token).toBe(false);
  // The column keeps the forms' width, and no card frames the view.
  expect(columnOf().className.split(/\s+/)).toContain('max-w-md');
  expectNoCard(viewAnchor());
};

/** The team rows: buttons that open a team, named by it. */
const teamButton = (name: string) => screen.getByText(name, { selector: 'span' }).closest('button')!;

/** A team's tile: its button and its favourite star, side by side. */
const tileOf = (name: string) => teamButton(name).parentElement!;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  window.history.replaceState({}, '', '/');
  mocks.listTeams.mockResolvedValue(teamsOf(8));
  mocks.verifyResetToken.mockResolvedValue({ valid: true });
  mocks.importTeam.mockResolvedValue({ ...fullTeam });
  mocks.autoJoinFromInvite.mockImplementation(() => {
    throw new InviteAutoJoinError('not verified');
  });
  global.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ infoMessage: '' }) })) as unknown as typeof fetch;
});

describe('the screen on the page itself', () => {
  it('names the product, and offers the language, in the top bar of the page', async () => {
    render(<TeamLogin onLogin={vi.fn()} />);
    await screen.findByText('Team A');
    const banner = screen.getByRole('banner');
    // Above the main, not in it: one row that every view shares.
    expect(banner.compareDocumentPosition(screen.getByRole('main')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(banner).getByRole('heading', { level: 1, name: 'RetroGemini' })).toBeTruthy();
    expect(within(banner).getByText(/Collaborative retrospectives/)).toBeTruthy();
    expect(within(banner).getByRole('group', { name: 'Language' })).toBeTruthy();
    expect(within(screen.getByRole('main')).queryByRole('heading', { level: 1 })).toBeNull();
  });

  it("keeps the console's entry in the top bar, beside the language, while the list shows", async () => {
    render(<TeamLogin onLogin={vi.fn()} onSuperAdminLogin={vi.fn()} />);
    await screen.findByText('Team A');
    const entry = within(screen.getByRole('banner')).getByRole('button', { name: 'Super Admin Access' });
    // In the bar's flow: pinned to the window's corner, it lay over the teams
    // of a list the page scrolls.
    expect(entry.className.split(/\s+/).filter((token) => /^(fixed|absolute|sticky)$/.test(token))).toEqual([]);
    // Before the switcher, which keeps its spot when the entry goes.
    const switcher = within(screen.getByRole('banner')).getByRole('group', { name: 'Language' });
    expect(entry.compareDocumentPosition(switcher) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.click(screen.getByText('Team A'));
    await screen.findByLabelText('Password');
    expect(screen.queryByRole('button', { name: 'Super Admin Access' })).toBeNull();
  });
});

describe('the team picker of six teams or more', () => {
  it('takes the Dashboard width from lg, on the page itself: no card, and no box of its own that scrolls', async () => {
    render(<TeamLogin onLogin={vi.fn()} />);
    await screen.findByText('Team A');

    // Narrow below lg, wide from lg, and never capped at the window.
    const column = columnOf().className.split(/\s+/);
    expect(column).toEqual(expect.arrayContaining(['w-full', 'max-w-md', 'lg:max-w-6xl']));
    expect(column.filter((token) => token.includes('max-h-'))).toEqual([]);
    expectNoCard(screen.getByRole('heading', { name: 'Your Teams' }));

    // Between a team and the main, nothing scrolls nor caps a height: at 150%
    // zoom, under the account's panel, a capped box was left no room at all.
    const main = screen.getByRole('main');
    for (let node = teamButton('Team A').parentElement; node && node !== main; node = node.parentElement) {
      const capped = node.className.split(/\s+/).filter((token) => /(^|:)(overflow-(y-)?(auto|scroll)|max-h-)/.test(token));
      expect(capped, node.className).toEqual([]);
    }
  });

  it('shows its teams as tiles in two columns from lg, in DOM order, their names on two lines', async () => {
    localStorage.setItem('retro-favorite-teams', JSON.stringify(['team-3']));
    render(<TeamLogin onLogin={vi.fn()} />);
    await screen.findByText('Team A');

    const frames = Array.from(screen.getByRole('main').querySelectorAll('.divide-y'));
    // The favourites' frame and the other teams'.
    expect(frames).toHaveLength(2);
    for (const frame of frames) {
      expect(frame.className.split(/\s+/)).toEqual(
        expect.arrayContaining(['lg:grid', 'lg:grid-cols-2', 'lg:gap-2', 'lg:border-0', 'lg:divide-y-0'])
      );
    }

    const tile = tileOf('Team A');
    expect(tile.className.split(/\s+/)).toEqual(expect.arrayContaining(['lg:rounded-xl', 'lg:border', 'lg:border-slate-200']));
    const name = within(tile).getByText('Team A').className.split(/\s+/);
    // Whole on up to two lines, then an ellipsis, as a row's name.
    expect(name).toEqual(expect.arrayContaining(['line-clamp-2', 'wrap-break-word']));
    expect(name).not.toContain('truncate');

    // Reading order is the DOM order: nothing reorders a tile.
    const tokens = [...classTokens()];
    expect(tokens.filter((token) => /(^|:)(grid-flow-(row-|col-)?dense|-?order-)/.test(token))).toEqual([]);
  });

  it('caps the search field at the narrow width', async () => {
    render(<TeamLogin onLogin={vi.fn()} />);
    const search = await screen.findByPlaceholderText('Search teams...');
    expect(search.parentElement!.className.split(/\s+/)).toContain('lg:max-w-md');
  });

  it('stays wide while a search narrows the list, since the width follows the teams, not the matches', async () => {
    render(<TeamLogin onLogin={vi.fn()} />);
    fireEvent.change(await screen.findByPlaceholderText('Search teams...'), { target: { value: 'Team A' } });
    expect(screen.queryByText('Team B')).toBeNull();
    expect(columnOf().className.split(/\s+/)).toContain('lg:max-w-6xl');
  });
});

describe('every other state of the screen keeps the narrow column, with no card', () => {
  it('keeps five teams or fewer in one frame, in the narrow column', async () => {
    mocks.listTeams.mockResolvedValue(teamsOf(5));
    render(<TeamLogin onLogin={vi.fn()} />);
    await screen.findByText('Team E');
    expectNarrow();
  });

  it('keeps the loading, the empty and the failed list narrow', async () => {
    let answer: (teams: TeamSummary[] | null) => void = () => {};
    mocks.listTeams.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    const { unmount } = render(<TeamLogin onLogin={vi.fn()} />);
    expect(screen.getByRole('status').textContent).toContain('Loading teams');
    expectNarrow();
    answer(null);
    await screen.findByRole('alert');
    expectNarrow();
    unmount();

    mocks.listTeams.mockResolvedValueOnce([]);
    render(<TeamLogin onLogin={vi.fn()} />);
    await screen.findByText(/No teams found/);
    expectNarrow();
  });

  it('never widens a form, though the list behind it was wide', async () => {
    render(<TeamLogin onLogin={vi.fn()} onSuperAdminLogin={vi.fn()} />);
    await screen.findByText('Team A');
    expect(columnOf().className.split(/\s+/)).toContain('lg:max-w-6xl');

    // Signing in to a team, then the reset request it offers.
    fireEvent.click(screen.getByText('Team A'));
    await screen.findByLabelText('Password');
    expectNarrow();
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
    await screen.findByLabelText('Recovery Email');
    expectNarrow();

    // Back to the list, which is wide again.
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }));
    await screen.findByRole('heading', { name: 'Your Teams' });
    expect(columnOf().className.split(/\s+/)).toContain('lg:max-w-6xl');

    // Creating a team.
    fireEvent.click(screen.getByRole('button', { name: '+ New Team' }));
    await screen.findByRole('heading', { name: 'Create New Team' });
    expectNarrow();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await screen.findByRole('heading', { name: 'Your Teams' });

    // The super administrator's sign-in.
    fireEvent.click(screen.getByRole('button', { name: 'Super Admin Access' }));
    await screen.findByRole('heading', { name: 'Super Admin Login' });
    expectNarrow();
  });

  it('keeps the reset form narrow', async () => {
    window.history.replaceState({}, '', `/?reset=${'a'.repeat(64)}`);
    render(<TeamLogin onLogin={vi.fn()} />);
    await screen.findByLabelText('New Password');
    expectNarrow();
  });

  it('keeps both join screens of an invite link narrow', async () => {
    const invite = { id: 'team-0', name: 'Team A', inviteCredential: 'cred' } as never;
    const { unmount } = render(<TeamLogin onLogin={vi.fn()} onJoin={vi.fn()} inviteData={invite} />);
    await screen.findByRole('group', { name: 'Select Your Name' });
    expectNarrow();
    unmount();

    mocks.importTeam.mockRejectedValueOnce(new Error('The server could not be reached. Check your connection, then try again.'));
    render(<TeamLogin onLogin={vi.fn()} onJoin={vi.fn()} inviteData={invite} />);
    await screen.findByText(/could not be reached/);
    expectNarrow();
  });
});

describe("a team's name", () => {
  // Two lines, then an ellipsis, and a long word breaks rather than overflow:
  // on a phone, in a short list and on a tile alike. A row's name was cut on
  // its first line ("Équipe Plateforme…" at 390px) where a tile's took two;
  // `e2e/login-team-picker.spec.ts` measures a long one on a phone.
  const nameClasses = (name: string) => screen.getByText(name, { selector: 'span' }).className.split(/\s+/);

  it('takes two lines in a short list, by the rule a tile follows', async () => {
    mocks.listTeams.mockResolvedValue(teamsOf(5));
    const { unmount } = render(<TeamLogin onLogin={vi.fn()} />);
    await screen.findByText('Team A');
    const row = nameClasses('Team A');
    expect(row).toEqual(expect.arrayContaining(['line-clamp-2', 'wrap-break-word']));
    expect(row).not.toContain('truncate');
    // Nothing of its own at a breakpoint: the same rule at every width.
    expect(row.filter((token) => token.includes(':'))).toEqual([]);
    unmount();

    mocks.listTeams.mockResolvedValue(teamsOf(8));
    render(<TeamLogin onLogin={vi.fn()} />);
    await screen.findByText('Team A');
    expect(nameClasses('Team A')).toEqual(row);
  });
});

describe("a team's meta line", () => {
  it('keeps each part whole: the count, and the last activity with its value', async () => {
    render(<TeamLogin onLogin={vi.fn()} />);
    await screen.findByText('Team A');
    const row = teamButton('Team A');

    // The count never breaks inside ("7 / members").
    const count = within(row).getByText('7 members');
    expect(count.className.split(/\s+/)).toContain('whitespace-nowrap');

    // From sm the last activity is one unit beside the count, and wraps whole.
    const lastActive = within(row).getByText(/Last active/);
    expect(lastActive.className.split(/\s+/)).toContain('sm:whitespace-nowrap');
    const meta = count.parentElement!;
    expect(meta).toBe(lastActive.parentElement);
    expect(meta.className.split(/\s+/)).toEqual(expect.arrayContaining(['block', 'sm:flex', 'sm:flex-wrap']));

    // On a phone the line breaks between the label and its value, never inside
    // the value — except at 320px, where it may, rather than overflow.
    const value = within(lastActive).getByText('Today');
    expect(value).not.toBe(lastActive);
    expect(value.className.split(/\s+/)).toContain('min-[22.5rem]:whitespace-nowrap');
  });

  it('carries its separator with the part it introduces, so a wrapped line never ends on it', async () => {
    render(<TeamLogin onLogin={vi.fn()} />);
    await screen.findByText('Team A');
    const row = teamButton('Team A');
    const lastActive = within(row).getByText(/Last active/);
    const separator = within(row).getByText('·');
    expect(separator.getAttribute('aria-hidden')).toBe('true');
    // Inside the last activity, at its start: a part that wraps to the start of
    // a line carries it into the clipped margin before the line.
    expect(separator.parentElement).toBe(lastActive);
    expect(lastActive.firstElementChild).toBe(separator);
    expect(lastActive.parentElement!.className.split(/\s+/)).toContain('sm:overflow-hidden');
  });

  it('reads the same way in French', async () => {
    render(
      <LanguageProvider initialLanguage="fr">
        <TeamLogin onLogin={vi.fn()} />
      </LanguageProvider>
    );
    await screen.findByText('Team A');
    const row = teamButton('Team A');
    expect(within(row).getByText('7 membres').className.split(/\s+/)).toContain('whitespace-nowrap');
    const lastActive = within(row).getByText(/Dernière activité/);
    expect(lastActive.className.split(/\s+/)).toContain('sm:whitespace-nowrap');
    expect(within(lastActive).getByText('aujourd’hui').className.split(/\s+/)).toContain('min-[22.5rem]:whitespace-nowrap');
  });
});

describe('a search that matches nothing', () => {
  it('says so in a status that was in the list before the search', async () => {
    render(<TeamLogin onLogin={vi.fn()} />);
    const search = await screen.findByPlaceholderText('Search teams...');
    // Empty, but present: a status region added when it has something to say
    // is not reliably announced.
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');

    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.getByRole('status')).toBe(status);
    expect(status.textContent).toBe('No team matches "zzz".');
    expect(screen.queryByText('Team A')).toBeNull();

    fireEvent.change(search, { target: { value: 'Team' } });
    expect(status.textContent).toBe('');
    expect(screen.getByText('Team A')).toBeTruthy();
  });

  it('says so in French', async () => {
    render(
      <LanguageProvider initialLanguage="fr">
        <TeamLogin onLogin={vi.fn()} />
      </LanguageProvider>
    );
    fireEvent.change(await screen.findByPlaceholderText('Rechercher une équipe...'), { target: { value: 'zzz' } });
    expect(screen.getByRole('status').textContent).toBe('Aucune équipe ne correspond à «\u00a0zzz\u00a0».');
  });

  it('adds no status to a list too short to be searched', async () => {
    mocks.listTeams.mockResolvedValue(teamsOf(5));
    render(<TeamLogin onLogin={vi.fn()} />);
    await screen.findByText('Team A');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('stops filtering once the list is too short to be searched', async () => {
    // The list is read again at every change of view: a team deleted
    // meanwhile brings it under the field's threshold, and the search, left
    // with no field to clear it and no status, hid every team.
    mocks.listTeams.mockResolvedValueOnce(teamsOf(8)).mockResolvedValue(teamsOf(5));
    render(<TeamLogin onLogin={vi.fn()} />);
    fireEvent.change(await screen.findByPlaceholderText('Search teams...'), { target: { value: 'zzz' } });
    expect(screen.queryByText('Team A')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '+ New Team' }));
    await screen.findByRole('heading', { name: 'Create New Team' });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await screen.findByRole('heading', { name: 'Your Teams' });

    for (const name of ['Team A', 'Team B', 'Team C', 'Team D', 'Team E']) {
      expect(await screen.findByText(name)).toBeTruthy();
    }
    expect(screen.queryByPlaceholderText('Search teams...')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });
});

/**
 * The star was a `span role="switch"` inside the team's button: no Tab reached
 * it (WCAG 2.1.1), and a control inside a button is no control to assistive
 * technology, so favourites were for the mouse alone. It is now a button of
 * its own, after its team's.
 */
describe('the favourite star', () => {
  it('is a button of its own beside the team button, never inside it', async () => {
    render(<TeamLogin onLogin={vi.fn()} />);
    await screen.findByText('Team A');
    const team = teamButton('Team A');
    const star = screen.getByRole('switch', { name: 'Add Team A to favorites' });

    expect(star.tagName).toBe('BUTTON');
    expect(star.getAttribute('type')).toBe('button');
    expect(star.getAttribute('aria-checked')).toBe('false');
    expect(team.contains(star)).toBe(false);
    expect(star.parentElement).toBe(team.parentElement);
    // After its team in DOM order, so after it in the tab order.
    expect(team.compareDocumentPosition(star) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // The team's button is named by the team, and no longer swallows the
    // star's name ("…Last active: Today Add Team A to favorites").
    expect(screen.getAllByRole('button', { name: /Team A/ })).toEqual([team]);
    expect(screen.queryAllByRole('button', { name: /favorites/ })).toHaveLength(0);
  });

  it('is reached by Tab right after its team, then the next team', async () => {
    const user = userEvent.setup();
    render(<TeamLogin onLogin={vi.fn()} />);
    await screen.findByText('Team A');

    teamButton('Team A').focus();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('switch', { name: 'Add Team A to favorites' }));
    await user.tab();
    expect(document.activeElement).toBe(teamButton('Team B'));
  });

  it('toggles from the keyboard, the focus staying on its star, whose row stays among all teams', async () => {
    const user = userEvent.setup();
    render(<TeamLogin onLogin={vi.fn()} />);
    await screen.findByText('Team A');

    // Space makes Team B a favourite: it is listed at the top of the list as
    // well (53.0), and its row among all teams stays where it is, its star
    // and the focus with it.
    const star = screen.getByRole('switch', { name: 'Add Team B to favorites' });
    star.focus();
    await user.keyboard(' ');
    expect(star.getAttribute('aria-checked')).toBe('true');
    expect(star.getAttribute('aria-label')).toBe('Remove Team B from favorites');
    expect(JSON.parse(localStorage.getItem('retro-favorite-teams') ?? '[]')).toEqual(['team-1']);
    expect(within(screen.getByRole('group', { name: 'Favorites' })).getByRole('switch', { name: 'Remove Team B from favorites' })).toBeTruthy();
    expect(star.closest('[role="group"]')).toBe(screen.getByRole('group', { name: 'All Teams' }));
    expect(document.activeElement).toBe(star);

    // Enter takes it back out, and the focus stays again.
    await user.keyboard('{Enter}');
    expect(star.getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByText('Favorites')).toBeNull();
    expect(document.activeElement).toBe(star);
  });

  it('leaves the focus to the pointer: a click does not send it after the star drawn in the favourites', async () => {
    // A pointer user starring teams: focused in its new place, a star scrolled
    // the list to the favourites at the top, away from the next team to star
    // (measured in Chromium: 906px to 0). A team opened lately leaves the
    // recent teams for the favourites when starred.
    localStorage.setItem('retro-recent-teams', JSON.stringify(['team-1']));
    const user = userEvent.setup();
    render(<TeamLogin onLogin={vi.fn()} />);
    await screen.findAllByText('Team B');

    await user.click(
      within(screen.getByRole('group', { name: 'Recently opened' })).getByRole('switch', { name: 'Add Team B to favorites' })
    );
    const drawn = within(screen.getByRole('group', { name: 'Favorites' })).getByRole('switch', { name: 'Remove Team B from favorites' });
    expect(drawn.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).not.toBe(drawn);
  });

  it('opens the team from the rest of its tile, and nothing from the star', async () => {
    render(<TeamLogin onLogin={vi.fn()} />);
    await screen.findByText('Team A');

    fireEvent.click(screen.getByRole('switch', { name: 'Add Team A to favorites' }));
    expect(screen.getByRole('heading', { name: 'Your Teams' })).toBeTruthy();

    // Team A is a favourite now, listed twice: its row among all teams.
    const listed = within(screen.getByRole('group', { name: 'All Teams' })).getByRole('button', { name: /Team A/ });
    fireEvent.click(within(listed).getByText('7 members'));
    expect(await screen.findByRole('heading', { name: 'Login to Team A' })).toBeTruthy();
  });
});

/**
 * The favourites are kept in this browser (`retro-favorite-teams`, a JSON
 * array of team ids), where another tab, an older release or a hand edit can
 * leave anything. They are read as data: a value that is not a list holds no
 * favourite, and an entry that is not an id is none. A storage that refuses
 * (a private window, blocked site data) keeps them for the visit. A stored
 * object used to blank the login screen as soon as the teams arrived, and a
 * refused write blanked it at the first star.
 */
describe('the favourites this browser keeps', () => {
  const stored = (): unknown => JSON.parse(localStorage.getItem('retro-favorite-teams') ?? 'null');

  it.each([
    ['an object', '{"a":1}'],
    ['a string', '"x"'],
  ])('reads %s as no favourite, and stars a team over it', async (_, value) => {
    localStorage.setItem('retro-favorite-teams', value);
    render(<TeamLogin onLogin={vi.fn()} />);
    await screen.findByText('Team A');
    expect(screen.queryByText('Favorites')).toBeNull();
    expect(screen.queryAllByRole('switch', { checked: true })).toEqual([]);

    fireEvent.click(screen.getByRole('switch', { name: 'Add Team B to favorites' }));
    // Its star in the favourites and its star among all teams.
    const on = screen.getAllByRole('switch', { name: 'Remove Team B from favorites' });
    expect(on).toHaveLength(2);
    for (const star of on) expect(star.getAttribute('aria-checked')).toBe('true');
    expect(stored()).toEqual(['team-1']);
  });

  it('keeps the team ids of a list, and drops what is not one', async () => {
    localStorage.setItem('retro-favorite-teams', '[1,"team-1"]');
    render(<TeamLogin onLogin={vi.fn()} />);
    await screen.findByText('Team A');
    // Team B alone, listed twice: in the favourites and among all teams.
    const checked = screen.getAllByRole('switch', { checked: true });
    expect(checked).toHaveLength(2);
    expect(checked).toEqual(screen.getAllByRole('switch', { name: 'Remove Team B from favorites' }));

    fireEvent.click(screen.getByRole('switch', { name: 'Add Team A to favorites' }));
    expect(stored()).toEqual(['team-1', 'team-0']);
  });

  it('keeps the favourites for the visit when storage refuses', async () => {
    // Every read and write throws, as in a private window or with blocked site data.
    const restore = breakStorage();
    try {
      render(<TeamLogin onLogin={vi.fn()} />);
      await screen.findByText('Team A');
      fireEvent.click(screen.getByRole('switch', { name: 'Add Team B to favorites' }));
      const on = screen.getAllByRole('switch', { name: 'Remove Team B from favorites' });
      for (const star of on) expect(star.getAttribute('aria-checked')).toBe('true');
      expect(screen.getByText('Favorites')).toBeTruthy();

      fireEvent.click(on[0]);
      expect(screen.getByRole('switch', { name: 'Add Team B to favorites' }).getAttribute('aria-checked')).toBe('false');
      expect(screen.queryByText('Favorites')).toBeNull();
    } finally {
      restore();
    }
  });
});
