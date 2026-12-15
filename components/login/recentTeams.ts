import type { TeamSummary } from '../../types';

/**
 * The teams this browser opened last, which the login screen's team list shows
 * under the favourites (53.0): someone who never stars their team still finds
 * it at the top. App keeps them as a team opens, whatever the door (the team
 * list and its password, single sign-on, an invitation link, a reload that
 * restores the team).
 *
 * They stay in this browser, as the favourites do, and are read as data:
 * another tab, an older release or a hand edit can leave anything under the
 * key. Storage can throw (a private window, blocked site data), which reads as
 * no team and keeps none, without an error.
 *
 * Unlike the favourites, which someone chose, they are a trail of what the
 * person did here: "Sign out of your account" and the login screen's single
 * sign-on "Sign out", the doors for leaving a shared computer, forget them
 * (`forgetRecentTeams`). Leaving a team keeps them.
 */

/** Where this browser keeps the teams it opened: a JSON array of team ids, the latest first. */
export const RECENT_TEAMS_STORAGE_KEY = 'retro-recent-teams';

/**
 * How many teams the browser keeps: more than the list shows, so that the
 * favourites, left out of the group, do not empty it.
 */
export const RECENT_TEAMS_KEPT = 10;

/** How many the list shows. */
export const RECENT_TEAMS_SHOWN = 3;

/** The team ids kept, the latest first: each once, ids only, `RECENT_TEAMS_KEPT` at most. */
export const readRecentTeamIds = (): string[] => {
  try {
    const raw = localStorage.getItem(RECENT_TEAMS_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    const ids = parsed.filter((id): id is string => typeof id === 'string' && id !== '');
    return [...new Set(ids)].slice(0, RECENT_TEAMS_KEPT);
  } catch {
    return [];
  }
};

/** Puts the team that opens first. */
export const rememberRecentTeam = (teamId: string): void => {
  if (!teamId) return;
  try {
    const next = [teamId, ...readRecentTeamIds().filter((id) => id !== teamId)].slice(0, RECENT_TEAMS_KEPT);
    localStorage.setItem(RECENT_TEAMS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Kept nowhere: the team list shows no recent team.
  }
};

/**
 * Forgets every team this browser opened: the next person at a shared computer
 * does not find this person's teams at the top of the list.
 */
export const forgetRecentTeams = (): void => {
  try {
    localStorage.removeItem(RECENT_TEAMS_STORAGE_KEY);
  } catch {
    // Storage refused: nothing could be kept either.
  }
};

/**
 * The recent teams the list shows: teams of the server's list, the latest
 * first, without the favourites (listed just above them), `RECENT_TEAMS_SHOWN`
 * at most. A team the server no longer lists (deleted, or merged into another)
 * is skipped.
 */
export const recentTeamsToShow = (
  teams: readonly TeamSummary[],
  recentIds: readonly string[],
  favoriteIds: readonly string[]
): TeamSummary[] => {
  const byId = new Map(teams.map((team) => [team.id, team]));
  const favorites = new Set(favoriteIds);
  const shown: TeamSummary[] = [];
  for (const id of recentIds) {
    const team = byId.get(id);
    if (!team || favorites.has(id)) continue;
    shown.push(team);
    if (shown.length === RECENT_TEAMS_SHOWN) break;
  }
  return shown;
};
