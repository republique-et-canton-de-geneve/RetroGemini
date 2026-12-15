import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import TeamLogin from '../components/TeamLogin';
import { TeamSummary } from '../types';

// Generate mock teams
const generateTeams = (count: number): TeamSummary[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `team-${i}`,
    name: `Team ${String.fromCharCode(65 + i)}`, // Team A, Team B, etc.
    memberCount: i + 1,
    lastConnectionDate: new Date().toISOString(),
  }));

// Mock dataService
vi.mock('../services/dataService', () => ({
  dataService: {
    listTeams: vi.fn(),
  },
}));

// Mock fetch for info-message
global.fetch = vi.fn(() =>
  Promise.resolve({
    ok: true,
    json: () => Promise.resolve({ infoMessage: '' }),
  })
) as unknown as typeof fetch;

describe('TeamLogin search', () => {
  const mockOnLogin = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('does not show search when there are 5 or fewer teams', async () => {
    const teams = generateTeams(5);
    const { dataService } = await import('../services/dataService');
    vi.mocked(dataService.listTeams).mockResolvedValue(teams);

    render(<TeamLogin onLogin={mockOnLogin} />);

    await waitFor(() => {
      expect(screen.getByText('Team A')).toBeTruthy();
    });

    expect(screen.queryByPlaceholderText('Search teams...')).toBeNull();
  });

  it('shows search input when there are more than 5 teams', async () => {
    const teams = generateTeams(6);
    const { dataService } = await import('../services/dataService');
    vi.mocked(dataService.listTeams).mockResolvedValue(teams);

    render(<TeamLogin onLogin={mockOnLogin} />);

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Search teams...')).toBeTruthy();
    });
  });

  it('filters teams by search query', async () => {
    const teams = generateTeams(8);
    const { dataService } = await import('../services/dataService');
    vi.mocked(dataService.listTeams).mockResolvedValue(teams);

    render(<TeamLogin onLogin={mockOnLogin} />);

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Search teams...')).toBeTruthy();
    });

    // All teams visible initially
    expect(screen.getByText('Team A')).toBeTruthy();
    expect(screen.getByText('Team B')).toBeTruthy();

    // Type search query
    const searchInput = screen.getByPlaceholderText('Search teams...');
    fireEvent.change(searchInput, { target: { value: 'Team A' } });

    // Only matching team visible
    expect(screen.getByText('Team A')).toBeTruthy();
    expect(screen.queryByText('Team B')).toBeNull();
  });

  it('search is case-insensitive', async () => {
    const teams = generateTeams(6);
    const { dataService } = await import('../services/dataService');
    vi.mocked(dataService.listTeams).mockResolvedValue(teams);

    render(<TeamLogin onLogin={mockOnLogin} />);

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Search teams...')).toBeTruthy();
    });

    const searchInput = screen.getByPlaceholderText('Search teams...');
    fireEvent.change(searchInput, { target: { value: 'team a' } });

    expect(screen.getByText('Team A')).toBeTruthy();
    expect(screen.queryByText('Team B')).toBeNull();
  });

  it('clears search when clear button is clicked', async () => {
    const teams = generateTeams(6);
    const { dataService } = await import('../services/dataService');
    vi.mocked(dataService.listTeams).mockResolvedValue(teams);

    render(<TeamLogin onLogin={mockOnLogin} />);

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Search teams...')).toBeTruthy();
    });

    const searchInput = screen.getByPlaceholderText('Search teams...');
    fireEvent.change(searchInput, { target: { value: 'Team A' } });

    expect(screen.queryByText('Team B')).toBeNull();

    // Click clear button
    const clearButton = searchInput.parentElement!.querySelector('button');
    expect(clearButton).toBeTruthy();
    fireEvent.click(clearButton!);

    // All teams visible again
    expect(screen.getByText('Team A')).toBeTruthy();
    expect(screen.getByText('Team B')).toBeTruthy();
  });
});

describe('TeamLogin favorites', () => {
  const mockOnLogin = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('shows star toggle on each team card', async () => {
    const teams = generateTeams(3);
    const { dataService } = await import('../services/dataService');
    vi.mocked(dataService.listTeams).mockResolvedValue(teams);

    render(<TeamLogin onLogin={mockOnLogin} />);

    await waitFor(() => {
      expect(screen.getByText('Team A')).toBeTruthy();
    });

    const stars = screen.getAllByRole('switch');
    expect(stars.length).toBe(3);
    // All should be unchecked initially
    stars.forEach(star => {
      expect(star.getAttribute('aria-checked')).toBe('false');
    });
  });

  it('toggles favorite and persists to localStorage', async () => {
    const teams = generateTeams(3);
    const { dataService } = await import('../services/dataService');
    vi.mocked(dataService.listTeams).mockResolvedValue(teams);

    render(<TeamLogin onLogin={mockOnLogin} />);

    await waitFor(() => {
      expect(screen.getByText('Team A')).toBeTruthy();
    });

    // Click star for Team A
    const starA = screen.getByLabelText('Add Team A to favorites');
    fireEvent.click(starA);

    // Checked now, in the favourites and among all teams alike (re-query after re-render)
    await waitFor(() => {
      expect(screen.getAllByLabelText('Remove Team A from favorites')).toHaveLength(2);
    });
    for (const star of screen.getAllByLabelText('Remove Team A from favorites')) {
      expect(star.getAttribute('aria-checked')).toBe('true');
    }

    // localStorage should be updated
    const stored = JSON.parse(localStorage.getItem('retro-favorite-teams') || '[]');
    expect(stored).toContain('team-0');
  });

  it('removes favorite on second click', async () => {
    localStorage.setItem('retro-favorite-teams', JSON.stringify(['team-0']));
    const teams = generateTeams(3);
    const { dataService } = await import('../services/dataService');
    vi.mocked(dataService.listTeams).mockResolvedValue(teams);

    render(<TeamLogin onLogin={mockOnLogin} />);

    await waitFor(() => {
      expect(screen.getAllByText('Team A').length).toBeGreaterThan(0);
    });

    // Team A is listed in the favourites and among all teams, each star checked
    const starsA = screen.getAllByLabelText('Remove Team A from favorites');
    expect(starsA).toHaveLength(2);
    for (const star of starsA) expect(star.getAttribute('aria-checked')).toBe('true');

    // Click the favourites' star to remove it
    fireEvent.click(starsA[0]);

    // Should be unchecked now (re-query after re-render)
    await waitFor(() => {
      expect(screen.getByLabelText('Add Team A to favorites')).toBeTruthy();
    });
    expect(screen.getByLabelText('Add Team A to favorites').getAttribute('aria-checked')).toBe('false');

    const stored = JSON.parse(localStorage.getItem('retro-favorite-teams') || '[]');
    expect(stored).not.toContain('team-0');
  });

  it('displays favorites section when favorites exist', async () => {
    localStorage.setItem('retro-favorite-teams', JSON.stringify(['team-0']));
    const teams = generateTeams(6);
    const { dataService } = await import('../services/dataService');
    vi.mocked(dataService.listTeams).mockResolvedValue(teams);

    render(<TeamLogin onLogin={mockOnLogin} />);

    await waitFor(() => {
      expect(screen.getAllByText('Team A').length).toBeGreaterThan(0);
    });

    // Should show Favorites and All Teams sections
    expect(screen.getByText('Favorites')).toBeTruthy();
    expect(screen.getByText('All Teams')).toBeTruthy();
  });

  it('does not show Favorites section when no favorites', async () => {
    const teams = generateTeams(6);
    const { dataService } = await import('../services/dataService');
    vi.mocked(dataService.listTeams).mockResolvedValue(teams);

    render(<TeamLogin onLogin={mockOnLogin} />);

    await waitFor(() => {
      expect(screen.getByText('Team A')).toBeTruthy();
    });

    expect(screen.queryByText('Favorites')).toBeNull();
    expect(screen.queryByText('All Teams')).toBeNull();
  });

  it('shows favorite teams at the top of the list', async () => {
    // Favorite Team C (index 2)
    localStorage.setItem('retro-favorite-teams', JSON.stringify(['team-2']));
    const teams = generateTeams(6);
    const { dataService } = await import('../services/dataService');
    vi.mocked(dataService.listTeams).mockResolvedValue(teams);

    render(<TeamLogin onLogin={mockOnLogin} />);

    await waitFor(() => {
      expect(screen.getAllByText('Team C').length).toBeGreaterThan(0);
    });

    // Team C appears in the Favorites section (before "All Teams"), and again
    // among all teams, which list every team
    const favoritesLabel = screen.getByText('Favorites');
    const allTeamsLabel = screen.getByText('All Teams');
    const [favoriteC, listedC] = screen.getAllByText('Team C').map((name) => name.closest('button')!);

    // Favorites label, then Team C, then All Teams, then Team C again
    const container = favoritesLabel.closest('.overflow-y-auto')!;
    const allElements = Array.from(container.querySelectorAll('*'));
    const favIdx = allElements.indexOf(favoritesLabel);
    const teamCIdx = allElements.indexOf(favoriteC);
    const allTeamsIdx = allElements.indexOf(allTeamsLabel);

    expect(favIdx).toBeLessThan(teamCIdx);
    expect(teamCIdx).toBeLessThan(allTeamsIdx);
    expect(allTeamsIdx).toBeLessThan(allElements.indexOf(listedC));
  });

  it('loads favorites from localStorage on mount', async () => {
    localStorage.setItem('retro-favorite-teams', JSON.stringify(['team-1']));
    const teams = generateTeams(3);
    const { dataService } = await import('../services/dataService');
    vi.mocked(dataService.listTeams).mockResolvedValue(teams);

    render(<TeamLogin onLogin={mockOnLogin} />);

    await waitFor(() => {
      expect(screen.getAllByText('Team B').length).toBeGreaterThan(0);
    });

    // Team B's stars, in the favourites and among all teams, are checked
    const starsB = screen.getAllByLabelText('Remove Team B from favorites');
    expect(starsB).toHaveLength(2);
    for (const star of starsB) expect(star.getAttribute('aria-checked')).toBe('true');
  });

  it('clicking star does not navigate to login', async () => {
    const teams = generateTeams(3);
    const { dataService } = await import('../services/dataService');
    vi.mocked(dataService.listTeams).mockResolvedValue(teams);

    render(<TeamLogin onLogin={mockOnLogin} />);

    await waitFor(() => {
      expect(screen.getByText('Team A')).toBeTruthy();
    });

    // Click star for Team A
    const starA = screen.getByLabelText('Add Team A to favorites');
    fireEvent.click(starA);

    // Should still be on the list view, not the login view
    expect(screen.getByText('Your Teams')).toBeTruthy();
    expect(screen.queryByText('Enter the team password to continue.')).toBeNull();
  });

  it('favorites work with search filter', async () => {
    localStorage.setItem('retro-favorite-teams', JSON.stringify(['team-0', 'team-2']));
    const teams = generateTeams(8);
    const { dataService } = await import('../services/dataService');
    vi.mocked(dataService.listTeams).mockResolvedValue(teams);

    render(<TeamLogin onLogin={mockOnLogin} />);

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Search teams...')).toBeTruthy();
    });

    // Search for "Team C"
    const searchInput = screen.getByPlaceholderText('Search teams...');
    fireEvent.change(searchInput, { target: { value: 'Team C' } });

    // Only Team C visible (it's a favorite): in the favourites and among all teams
    expect(screen.getAllByText('Team C')).toHaveLength(2);
    expect(screen.queryByText('Team A')).toBeNull();
    expect(screen.queryByText('Team B')).toBeNull();

    // Favorites section should show since Team C is a favorite and matches search
    expect(screen.getByText('Favorites')).toBeTruthy();
  });
  // The list used to render its "no teams yet" invitation while the request was
  // still in flight, so every page load started by telling the user there were
  // no teams. It now says it is loading, and only an answer can say "empty".
  it('says the list is loading until the teams arrive, never that there are none', async () => {
    let resolveTeams: (teams: TeamSummary[]) => void = () => {};
    const { dataService } = await import('../services/dataService');
    vi.mocked(dataService.listTeams).mockReturnValue(new Promise((resolve) => { resolveTeams = resolve; }));

    render(<TeamLogin onLogin={mockOnLogin} />);

    expect(screen.getByRole('status').textContent).toContain('Loading teams');
    expect(screen.queryByText('No teams found. Create one to get started!')).toBeNull();

    resolveTeams(generateTeams(2));
    await waitFor(() => {
      expect(screen.getByText('Team A')).toBeTruthy();
    });
    expect(screen.queryByText('Loading teams...')).toBeNull();
  });

  // An office shares one address, and the read limiter counts per address: a
  // refused or failed load used to read as "no team" and invite the user to
  // create one, which is how a team gets a twin.
  it('says the list could not be loaded, never that there is no team, and retries on demand', async () => {
    const { dataService } = await import('../services/dataService');
    vi.mocked(dataService.listTeams).mockResolvedValueOnce(null).mockResolvedValueOnce(generateTeams(2));

    render(<TeamLogin onLogin={mockOnLogin} />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('The team list could not be loaded.');
    expect(screen.queryByText('No teams found. Create one to get started!')).toBeNull();

    const retry = screen.getByRole('button', { name: 'Try again' });
    retry.focus();
    fireEvent.click(retry);
    await waitFor(() => {
      expect(screen.getByText('Team A')).toBeTruthy();
    });
    expect(screen.queryByRole('alert')).toBeNull();
    // The button that held focus is gone: focus lands on the list, not the page.
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Your Teams' }));
  });

  it('keeps focus on the retry button while a retry is in flight or fails again', async () => {
    const { dataService } = await import('../services/dataService');
    let answer: (teams: TeamSummary[] | null) => void = () => {};
    vi.mocked(dataService.listTeams)
      .mockResolvedValueOnce(null)
      .mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));

    render(<TeamLogin onLogin={mockOnLogin} />);
    const retry = await screen.findByRole('button', { name: 'Try again' });
    retry.focus();
    fireEvent.click(retry);

    expect(document.activeElement).toBe(retry);
    expect(retry.getAttribute('aria-disabled')).toBe('true');
    answer(null);
    await waitFor(() => {
      expect(retry.getAttribute('aria-disabled')).toBe('false');
    });
    expect(document.activeElement).toBe(retry);
    expect(retry.textContent).toBe('Try again');
  });

  it('keeps a list already shown when a later reload fails', async () => {
    const { dataService } = await import('../services/dataService');
    vi.mocked(dataService.listTeams).mockResolvedValueOnce(generateTeams(2)).mockResolvedValue(null);

    render(<TeamLogin onLogin={mockOnLogin} />);
    await waitFor(() => {
      expect(screen.getByText('Team A')).toBeTruthy();
    });

    // Opening a team and coming back reloads the list.
    fireEvent.click(screen.getByText('Team A'));
    fireEvent.click(await screen.findByText('Back'));
    await waitFor(() => {
      expect(vi.mocked(dataService.listTeams).mock.calls.length).toBeGreaterThanOrEqual(3);
    });
    expect(screen.getByText('Team A')).toBeTruthy();
    expect(screen.queryByText('The team list could not be loaded.')).toBeNull();
  });

  it('shows the empty invitation once the server answered with no team', async () => {
    const { dataService } = await import('../services/dataService');
    vi.mocked(dataService.listTeams).mockResolvedValue([]);

    render(<TeamLogin onLogin={mockOnLogin} />);

    await waitFor(() => {
      expect(screen.getByText('No teams found. Create one to get started!')).toBeTruthy();
    });
    expect(screen.queryByText('Loading teams...')).toBeNull();
  });
});
