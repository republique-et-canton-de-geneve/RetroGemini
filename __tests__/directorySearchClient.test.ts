import { afterEach, describe, expect, it, vi } from 'vitest';
import { DirectorySearchError, directoryAvailable, searchDirectory } from '../services/directorySearch';

/**
 * The browser's side of the company directory (`docs/agents/directory.md`):
 * a status that is false whenever it cannot be told, and a search whose every
 * failure is a code the dialog can say — except a search it abandoned itself.
 */

vi.mock('../services/dataService', () => ({
  dataService: {
    getAuthenticatedPassword: vi.fn(() => null),
    getSessionToken: vi.fn(() => 'rg1.token')
  }
}));

const respond = (status: number, body: unknown) =>
  vi.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })) as unknown as typeof fetch;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('whether the dialog offers the directory', () => {
  it('is what the server says, and false whenever the answer is not one', async () => {
    globalThis.fetch = respond(200, { available: true });
    expect(await directoryAvailable('team-1')).toBe(true);
    const [, init] = vi.mocked(globalThis.fetch).mock.calls[0];
    // The token alone: this tab holds no password.
    expect(JSON.parse(String(init?.body))).toEqual({ teamId: 'team-1', sessionToken: 'rg1.token' });

    globalThis.fetch = respond(200, { available: 'yes' });
    expect(await directoryAvailable('team-1')).toBe(false);
    // A pod of the previous release answers the route with the application's page.
    globalThis.fetch = respond(200, '<!doctype html>');
    expect(await directoryAvailable('team-1')).toBe(false);
    globalThis.fetch = respond(401, { error: 'unauthenticated' });
    expect(await directoryAvailable('team-1')).toBe(false);
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    expect(await directoryAvailable('team-1')).toBe(false);
  });
});

describe('a search', () => {
  it('keeps the people the server answered, ten at most, and nothing else of them', async () => {
    const people = Array.from({ length: 12 }, (_, index) => ({ name: `Person ${index}`, email: `p${index}@example.org`, extra: 'x' }));
    globalThis.fetch = respond(200, { people: [null, { name: 'No address' }, ...people] });
    const found = await searchDirectory('team-1', 'person');
    expect(found).toHaveLength(10);
    expect(found[0]).toEqual({ name: 'Person 0', email: 'p0@example.org' });
  });

  it('fails with the route\'s code, or `network`', async () => {
    globalThis.fetch = respond(502, { error: 'directory_unavailable' });
    await expect(searchDirectory('team-1', 'bob')).rejects.toMatchObject({ code: 'directory_unavailable' });
    globalThis.fetch = respond(500, 'oops');
    await expect(searchDirectory('team-1', 'bob')).rejects.toMatchObject({ code: 'failed' });
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    const error = await searchDirectory('team-1', 'bob').catch((err) => err);
    expect(error).toBeInstanceOf(DirectorySearchError);
    expect(error.code).toBe('network');
  });

  it('rejects with the abort itself when the dialog abandoned it', async () => {
    const controller = new AbortController();
    const abort = new DOMException('The operation was aborted.', 'AbortError');
    globalThis.fetch = vi.fn(async () => {
      controller.abort();
      throw abort;
    }) as unknown as typeof fetch;
    await expect(searchDirectory('team-1', 'bob', controller.signal)).rejects.toBe(abort);
  });
});
