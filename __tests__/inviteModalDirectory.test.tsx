import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import InviteModal from '../components/InviteModal';
import { dataService } from '../services/dataService';
import type { Team } from '../types';

/**
 * The company directory in the invitation dialog (`docs/agents/directory.md`):
 * offered only when the server says this session may search one; a name finds
 * people, each a toggle that puts them on the invitation; and whatever the
 * directory answers — nobody, or nothing at all — the typed addresses stay.
 */

vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn(async () => 'data:image/png;base64,stub') } }));

vi.mock('../services/dataService', () => ({
  dataService: {
    createSessionInvite: vi.fn(async () => ({ inviteLink: 'https://retro.example/?join=stub' })),
    createMemberInvite: vi.fn(async (_teamId: string, email: string, _sessionId?: string, name?: string) => ({
      user: { id: `id-${email}`, name: name ?? email },
      inviteLink: `https://retro.example/?join=${email}`
    })),
    sendInviteEmail: vi.fn(async () => undefined),
    getAuthenticatedPassword: vi.fn(() => 'team-password'),
    getSessionToken: vi.fn(() => 'rg1.team-session-token')
  }
}));

const team: Team = {
  id: 'team-1',
  name: 'Rocket Squad',
  passwordHash: 'scrypt$stub',
  members: [
    { id: 'u1', name: 'Alice Martin', color: 'bg-rose-500', role: 'facilitator', email: 'alice@example.org' }
  ],
  customTemplates: [],
  retrospectives: [],
  globalActions: []
};

const JEAN = { name: 'Jean Dupont', email: 'jean.dupont@example.org' };
const JEANNE = { name: 'Jeanne Dupuis', email: 'jeanne.dupuis@example.org' };
const ALICE = { name: 'Alice Martin', email: 'alice@example.org' };

type Json = Record<string, any>;
type FetchInput = Parameters<typeof fetch>[0];
type FetchInit = NonNullable<Parameters<typeof fetch>[1]>;
const answer = (status: number, body: Json) => ({ ok: status < 400, status, json: async () => body });

/** The server: whether a directory is offered, and what each query finds. */
const serve = ({ available = true, find = (_query: string) => answer(200, { people: [JEAN, JEANNE] }) }: {
  available?: boolean;
  find?: (query: string) => ReturnType<typeof answer>;
} = {}) => {
  const searches: Json[] = [];
  globalThis.fetch = vi.fn(async (input: FetchInput, init?: FetchInit) => {
    const url = String(input);
    if (url.endsWith('/api/directory/status')) return answer(200, { available });
    if (url.endsWith('/api/directory/search')) {
      const body = JSON.parse(String(init?.body));
      searches.push(body);
      return find(body.query);
    }
    return answer(404, {});
  }) as unknown as typeof fetch;
  return searches;
};

const directoryField = () => screen.findByRole('searchbox', { name: 'Search the directory' });
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });

describe('InviteModal — the company directory', () => {
  beforeEach(() => {
    vi.mocked(dataService.createMemberInvite).mockClear();
    vi.mocked(dataService.sendInviteEmail).mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('is not offered when the server says this session cannot search one, and the addresses stay as they were', async () => {
    serve({ available: false });
    render(<InviteModal team={team} onClose={vi.fn()} />);
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledWith(expect.stringMatching(/\/api\/directory\/status$/), expect.anything()));
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByText('Or type email addresses')).toBeNull();
    expect(screen.getByPlaceholderText('e.g. teammate@example.com, other@company.com')).toBeTruthy();
  });

  it('finds people by name once two letters are typed, asking with the team credential', async () => {
    const searches = serve();
    render(<InviteModal team={team} onClose={vi.fn()} />);
    const field = await directoryField();
    // The typed addresses stay, under their own label.
    expect(screen.getByLabelText('Or type email addresses')).toBeTruthy();

    type(field, 'j');
    expect(screen.getByRole('status', { name: '' }).textContent).toBe('Type at least two letters.');
    type(field, 'jean');
    expect(field.getAttribute('aria-describedby')).toBeTruthy();
    expect(document.getElementById(field.getAttribute('aria-describedby') as string)?.textContent).toBe('Searching the directory…');
    expect(await screen.findByText('2 people found. Choose who to invite.')).toBeTruthy();
    expect(searches).toEqual([{ teamId: 'team-1', password: 'team-password', sessionToken: 'rg1.team-session-token', query: 'jean' }]);

    const results = within(screen.getByRole('list', { name: 'Search the directory' })).getAllByRole('button');
    expect(results.map((result) => result.textContent)).toEqual([
      'Jean Dupontjean.dupont@example.org',
      'Jeanne Dupuisjeanne.dupuis@example.org'
    ]);
    expect(results.map((result) => result.getAttribute('aria-pressed'))).toEqual(['false', 'false']);
  });

  it('puts the chosen person on the invitation, under their name, and sends it to them', async () => {
    serve();
    render(<InviteModal team={team} onClose={vi.fn()} />);
    type(await directoryField(), 'jean');
    fireEvent.click(await screen.findByRole('button', { name: /^Jean Dupont/ }));

    expect(screen.getByRole('button', { name: /^Jean Dupont/ }).getAttribute('aria-pressed')).toBe('true');
    const chosen = screen.getByRole('list', { name: 'From the directory' });
    expect(within(chosen).getByText('Jean Dupont')).toBeTruthy();

    // A new search keeps the choice.
    type(screen.getByRole('searchbox'), 'zz');
    expect(within(screen.getByRole('list', { name: 'From the directory' })).getByText('Jean Dupont')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Send invites' }));
    await waitFor(() => expect(dataService.sendInviteEmail).toHaveBeenCalledTimes(2));
    const invited = vi.mocked(dataService.createMemberInvite).mock.calls.map(([, email, , name]) => [email, name]);
    expect(invited).toEqual([['alice@example.org', 'Alice Martin'], ['jean.dupont@example.org', 'Jean Dupont']]);
    expect(vi.mocked(dataService.sendInviteEmail).mock.calls[1][1]).toMatchObject({ email: 'jean.dupont@example.org', name: 'Jean Dupont' });
    // Sent: the choice is cleared, as the typed addresses are.
    expect(screen.queryByRole('list', { name: 'From the directory' })).toBeNull();
  });

  it('takes someone back off the invitation from their result or from the chosen list', async () => {
    serve();
    render(<InviteModal team={team} onClose={vi.fn()} />);
    type(await directoryField(), 'jean');
    const jean = await screen.findByRole('button', { name: /^Jean Dupont/ });
    fireEvent.click(jean);
    fireEvent.click(jean);
    expect(jean.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByRole('list', { name: 'From the directory' })).toBeNull();

    fireEvent.click(jean);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Jean Dupont (jean.dupont@example.org)' }));
    expect(jean.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByRole('list', { name: 'From the directory' })).toBeNull();
  });

  it('shows a person whose address is typed as chosen only once picked, and invites them once', async () => {
    serve();
    render(<InviteModal team={team} onClose={vi.fn()} />);
    // Typed with other capitals than the directory's.
    const typed = await screen.findByLabelText('Or type email addresses');
    fireEvent.change(typed, { target: { value: 'Jean.Dupont@Example.org' } });
    type(await directoryField(), 'jean');
    const jean = await screen.findByRole('button', { name: /^Jean Dupont/ });
    // The toggle says what a click on it does: typed is not picked.
    expect(jean.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(jean);
    expect(jean.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(jean);
    expect(jean.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByRole('list', { name: 'From the directory' })).toBeNull();

    // Typed and picked: one invitation, not one per spelling.
    fireEvent.click(jean);
    fireEvent.click(screen.getByRole('button', { name: 'Send invites' }));
    await waitFor(() => expect((typed as HTMLTextAreaElement).value).toBe(''));
    const invited = vi.mocked(dataService.createMemberInvite).mock.calls.map(([, email, , name]) => [email.toLowerCase(), name]);
    expect(invited).toEqual([['alice@example.org', 'Alice Martin'], ['jean.dupont@example.org', 'Jean Dupont']]);
    expect(dataService.sendInviteEmail).toHaveBeenCalledTimes(2);
  });

  it('shows a team member found in the directory as that member\'s own toggle', async () => {
    serve({ find: () => answer(200, { people: [ALICE] }) });
    render(<InviteModal team={team} onClose={vi.fn()} />);
    // Before any search, the only button naming that address is the member's.
    const member = screen.getByRole('button', { name: /alice@example\.org/ });
    expect(member.getAttribute('aria-pressed')).toBe('true');
    type(await directoryField(), 'alice');
    const [result] = within(await screen.findByRole('list', { name: 'Search the directory' })).getAllByRole('button');
    expect(result.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(result);
    expect(member.getAttribute('aria-pressed')).toBe('false');
    expect(result.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByRole('list', { name: 'From the directory' })).toBeNull();
  });

  it('says when nobody is found, or when the directory cannot be searched, and the typed addresses still invite', async () => {
    serve({ find: (query) => (query === 'zz' ? answer(200, { people: [] }) : answer(502, { error: 'directory_unavailable' })) });
    render(<InviteModal team={team} onClose={vi.fn()} />);
    const field = await directoryField();
    type(field, 'zz');
    expect(await screen.findByText('Nobody found for “zz”. You can type their address below.')).toBeTruthy();
    type(field, 'jean');
    expect(await screen.findByText('The directory cannot be searched right now. You can type the address below.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Or type email addresses'), { target: { value: 'typed@example.org' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send invites' }));
    await waitFor(() => expect(dataService.sendInviteEmail).toHaveBeenCalledTimes(2));
    expect(vi.mocked(dataService.createMemberInvite).mock.calls.map(([, email]) => email)).toEqual(['alice@example.org', 'typed@example.org']);
  });

  it('never sends the invitations on Enter in the search field, and walks the results with the arrows', async () => {
    serve();
    render(<InviteModal team={team} onClose={vi.fn()} />);
    const field = await directoryField();
    type(field, 'jean');
    await screen.findByText('2 people found. Choose who to invite.');

    const enter = fireEvent.keyDown(field, { key: 'Enter' });
    expect(enter).toBe(false);
    expect(dataService.createMemberInvite).not.toHaveBeenCalled();

    const [first, second] = within(screen.getByRole('list', { name: 'Search the directory' })).getAllByRole('button');
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(second, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(second, { key: 'ArrowUp' });
    fireEvent.keyDown(first, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(field);
  });

  it('waits for a pause in the typing, and shows only the answer to what the field holds', async () => {
    vi.useFakeTimers();
    const searches = serve({ find: (query) => answer(200, { people: query === 'jean' ? [JEAN] : [JEANNE] }) });
    render(<InviteModal team={team} onClose={vi.fn()} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    const field = screen.getByRole('searchbox', { name: 'Search the directory' });
    type(field, 'je');
    type(field, 'jea');
    type(field, 'jean');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(299);
    });
    expect(searches).toEqual([]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(searches.map((search) => search.query)).toEqual(['jean']);
    expect(screen.getByText('1 person found. Choose who to invite.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Jean Dupont/ })).toBeTruthy();

    // Another word: the earlier answer is not shown for it.
    type(field, 'jeanne');
    expect(screen.queryByRole('button', { name: /^Jean Dupont/ })).toBeNull();
    expect(screen.getByText('Searching the directory…')).toBeTruthy();
  });
});
