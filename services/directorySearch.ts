import { appFetch } from './publicPath';
import { dataService } from './dataService';

/**
 * The company directory, as the invitation dialog asks it
 * (`docs/agents/directory.md`): whether this session may search one, and the
 * people a query finds. The team credential this tab holds goes in the body,
 * as for the invitation mail itself.
 */

export interface DirectoryPerson {
  name: string;
  email: string;
}

/** Why a search found nobody to show: the route's code (`directory_unavailable`, …), or `network`. */
export class DirectorySearchError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.name = 'DirectorySearchError';
    this.code = code;
  }
}

const MAX_PEOPLE = 10;

const credentials = (teamId: string) => ({
  teamId,
  password: dataService.getAuthenticatedPassword() ?? undefined,
  sessionToken: dataService.getSessionToken() ?? undefined
});

const post = (path: string, body: object, signal?: AbortSignal) =>
  appFetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    ...(signal ? { signal } : {})
  });

/**
 * Whether the dialog offers the search: a directory is configured and this
 * session may search it. False whenever that cannot be told (a server of the
 * previous release, a dropped connection): the dialog then stays as it was.
 */
export const directoryAvailable = async (teamId: string): Promise<boolean> => {
  try {
    const response = await post('/api/directory/status', credentials(teamId));
    if (!response.ok) return false;
    const body = await response.json();
    return body?.available === true;
  } catch {
    return false;
  }
};

/**
 * The people the directory finds for `query`, ten at most. A search the
 * caller abandoned (`signal`) rejects with the abort as it is; any other
 * failure with a `DirectorySearchError`.
 */
export const searchDirectory = async (teamId: string, query: string, signal?: AbortSignal): Promise<DirectoryPerson[]> => {
  let response: Response;
  try {
    response = await post('/api/directory/search', { ...credentials(teamId), query }, signal);
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new DirectorySearchError('network');
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new DirectorySearchError(typeof body?.error === 'string' ? body.error : 'failed');
  const people: unknown[] = Array.isArray(body?.people) ? body.people : [];
  return people
    .filter((person): person is DirectoryPerson =>
      !!person && typeof (person as DirectoryPerson).name === 'string' && typeof (person as DirectoryPerson).email === 'string')
    .slice(0, MAX_PEOPLE)
    .map(({ name, email }) => ({ name, email }));
};
