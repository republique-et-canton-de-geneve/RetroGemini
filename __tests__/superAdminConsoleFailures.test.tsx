import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SuperAdmin from '../components/SuperAdmin';
import type { BackupEntry, ServerLogEntry } from '../types';

/**
 * What the console shows when an answer is not the one it asked for.
 *
 *  - The Logs tab's filters loaded the list with the filter shown *before* the
 *    change: the handler set the new filter, then called a loader whose
 *    closure still held the old one. And of two loads in flight, the slower
 *    answer won, whichever filter it was for.
 *  - The logs and backups loads, the protect toggle, clearing the logs and
 *    deleting a backup dropped a refused answer without a word: the list
 *    stayed as it was, or read "No logs" / "No backups yet", and the switch
 *    did not move, with nothing said.
 *  - The whole-store restore from a file started on the click, with no
 *    confirmation of what it replaces, unlike every other restore.
 */

type Reply = { status?: number; body?: unknown; raw?: boolean };
type Handler = Reply | ((body: Record<string, unknown>) => Reply | Promise<Reply>);

let replies: Record<string, Handler>;
let requests: { url: string; body: Record<string, unknown> }[];

const log = (id: string, message: string): ServerLogEntry => ({
  id,
  timestamp: '2026-11-01T10:00:00.000Z',
  level: 'error',
  source: 'server',
  message
});

const backup = (overrides: Partial<BackupEntry> = {}): BackupEntry => ({
  id: 'backup-1',
  filename: 'manual.json.gz',
  type: 'manual',
  label: 'Before the migration',
  createdAt: '2026-11-01T10:00:00.000Z',
  sizeBytes: 2048,
  teamCount: 2,
  protected: false,
  ...overrides
});

const BACKUP_CONFIG = { enabled: true, intervalHours: 24, maxCount: 7, onStartup: true };

beforeEach(() => {
  vi.clearAllMocks();
  requests = [];
  replies = {
    '/api/super-admin/teams': { body: { teams: [] } },
    '/api/super-admin/feedbacks': { body: { feedbacks: [] } },
    '/api/super-admin/admin-email': { body: { adminEmail: '', notifyNewTeam: false } },
    '/api/super-admin/ai-settings': { body: { ai: { enabled: false, apiUrl: '', allowSelfSignedCerts: false, apiKeySet: false } } },
    '/api/super-admin/jira-settings': { body: { enabled: false, baseUrl: null, allowSelfSignedCerts: false } },
    '/api/info-message': { body: { infoMessage: '' } },
    '/api/super-admin/logs': { body: { logs: [] } },
    '/api/super-admin/backups/list': { body: { backups: [backup()], config: BACKUP_CONFIG } }
  };
  global.fetch = vi.fn(async (url: string, init?: Parameters<typeof fetch>[1]) => {
    let body: Record<string, unknown> = {};
    if (typeof init?.body === 'string') {
      try { body = JSON.parse(init.body); } catch { body = {}; }
    }
    requests.push({ url, body });
    const handler = replies[url];
    const reply: Reply = typeof handler === 'function' ? await handler(body) : handler ?? { body: {} };
    const status = reply.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => {
        if (reply.raw) throw new SyntaxError('Unexpected token <');
        return reply.body ?? {};
      }
    } as unknown as Response;
  }) as unknown as typeof fetch;
});

afterEach(() => {
  vi.restoreAllMocks();
});

const renderConsole = async () => {
  render(<SuperAdmin sessionToken="admin-token" onExit={vi.fn()} />);
  await screen.findByRole('heading', { name: /Teams \(0\)/ });
};

const openTab = async (name: RegExp) => {
  await act(async () => { fireEvent.click(screen.getByRole('button', { name })); });
};

const logRequests = () => requests.filter((r) => r.url === '/api/super-admin/logs');

describe('the Logs tab', () => {
  it('loads the list of the filter on screen', async () => {
    replies['/api/super-admin/logs'] = (body) => {
      const level = (body.filter as { level?: string } | undefined)?.level;
      return { body: { logs: [log(`log-${level ?? 'all'}`, level ? `only ${level}` : 'every level')] } };
    };
    await renderConsole();
    await openTab(/^Server Logs/);
    await screen.findByText('every level');

    await act(async () => {
      fireEvent.change(screen.getByLabelText('Level:'), { target: { value: 'error' } });
    });

    await waitFor(() => expect(logRequests().at(-1)?.body.filter).toEqual({ level: 'error' }));
    expect(await screen.findByText('only error')).toBeInTheDocument();
    expect(screen.queryByText('every level')).toBeNull();

    // The source filter keeps the level beside it.
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Source:'), { target: { value: 'server' } });
    });
    await waitFor(() => expect(logRequests().at(-1)?.body.filter).toEqual({ level: 'error', source: 'server' }));
  });

  it('shows the answer of the last load, whatever order the answers come in', async () => {
    let releaseFirst: () => void = () => undefined;
    replies['/api/super-admin/logs'] = (body) => {
      const level = (body.filter as { level?: string } | undefined)?.level;
      if (level === 'warn') {
        // The earlier load answers last.
        return new Promise<Reply>((resolve) => {
          releaseFirst = () => resolve({ body: { logs: [log('log-warn', 'stale warnings')] } });
        });
      }
      return { body: { logs: [log(`log-${level ?? 'all'}`, level ? `only ${level}` : 'every level')] } };
    };
    await renderConsole();
    await openTab(/^Server Logs/);
    await screen.findByText('every level');

    await act(async () => {
      fireEvent.change(screen.getByLabelText('Level:'), { target: { value: 'warn' } });
    });
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Level:'), { target: { value: 'error' } });
    });
    expect(await screen.findByText('only error')).toBeInTheDocument();

    await act(async () => { releaseFirst(); });
    expect(screen.queryByText('stale warnings')).toBeNull();
    expect(screen.getByText('only error')).toBeInTheDocument();
  });

  it.each([
    ['a server error', { status: 500, body: { error: 'failed_to_load' } }, 'The server logs could not be loaded. Try again.'],
    ['an expired console session', { status: 401, body: { error: 'unauthorized' } }, 'Super admin session expired. Please log in again.'],
    ['an answer that is not JSON', { status: 502, raw: true }, 'The server logs could not be loaded. Try again.']
  ])('says when the logs cannot be loaded: %s', async (_label, reply, text) => {
    await renderConsole();
    replies['/api/super-admin/logs'] = reply;
    await openTab(/^Server Logs/);

    expect(await screen.findByText(text)).toBeInTheDocument();
    // Said in place of the list, never as "nothing was logged".
    expect(screen.queryByText('No logs to display')).toBeNull();
  });

  it('drops the entries of another filter when the load for the new one fails', async () => {
    replies['/api/super-admin/logs'] = (body) => {
      const level = (body.filter as { level?: string } | undefined)?.level;
      return level ? { status: 500, body: { error: 'failed_to_load' } } : { body: { logs: [log('log-all', 'every level')] } };
    };
    await renderConsole();
    await openTab(/^Server Logs/);
    await screen.findByText('every level');

    await act(async () => {
      fireEvent.change(screen.getByLabelText('Level:'), { target: { value: 'error' } });
    });

    expect(await screen.findByText('The server logs could not be loaded. Try again.')).toBeInTheDocument();
    expect(screen.queryByText('every level')).toBeNull();
  });

  it('says when the logs cannot be cleared', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    replies['/api/super-admin/logs'] = { body: { logs: [log('log-1', 'kept entry')] } };
    replies['/api/super-admin/clear-logs'] = { status: 500, body: { error: 'failed_to_clear' } };
    await renderConsole();
    await openTab(/^Server Logs/);
    await screen.findByText('kept entry');

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Clear Logs/ })); });

    expect(await screen.findByText('The server logs could not be cleared. Try again.')).toBeInTheDocument();
    expect(screen.getByText('kept entry')).toBeInTheDocument();
  });
});

describe('the Backups tab', () => {
  it('says when the backups cannot be loaded', async () => {
    replies['/api/super-admin/backups/list'] = { status: 500, body: { error: 'list_failed' } };
    await renderConsole();
    await openTab(/^Backups/);

    expect(await screen.findByText('The backups could not be loaded. Try again.')).toBeInTheDocument();
    // Not "No backups yet": nothing says there are none.
    expect(screen.queryByText('No backups yet')).toBeNull();
  });

  it('says when a backup cannot be deleted', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    replies['/api/super-admin/backups/delete'] = { status: 500, body: { error: 'delete_failed' } };
    await renderConsole();
    await openTab(/^Backups/);

    const remove = await screen.findByRole('button', { name: 'Delete backup' });
    await act(async () => { fireEvent.click(remove); });

    expect(await screen.findByText('Failed to delete backup')).toBeInTheDocument();
  });

  it.each([
    ['a server error', { status: 500, body: { error: 'update_failed' } }, 'Failed to update backup'],
    ['a backup gone meanwhile', { status: 404, body: { error: 'backup_not_found' } }, 'Failed to update backup'],
    ['an expired console session', { status: 401, body: { error: 'unauthorized' } }, 'Super admin session expired. Please log in again.']
  ])('says when a backup cannot be protected: %s', async (_label, reply, text) => {
    replies['/api/super-admin/backups/update'] = reply;
    await renderConsole();
    await openTab(/^Backups/);

    const toggle = await screen.findByTitle('Click to protect from auto-cleanup');
    await act(async () => { fireEvent.click(toggle); });

    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(requests.find((r) => r.url === '/api/super-admin/backups/update')?.body).toMatchObject({ backupId: 'backup-1', protected: true });
  });
});

describe('the whole-store restore from a file', () => {
  const chooseFile = async () => {
    const input = screen.getByLabelText('Backup file to restore') as HTMLInputElement;
    const file = new File(['{"teams":[]}'], 'retro-backup.json', { type: 'application/json' });
    await act(async () => { fireEvent.change(input, { target: { files: [file] } }); });
  };

  it('asks first, in a dialog that says what is replaced, and sends nothing on Cancel', async () => {
    await renderConsole();
    await chooseFile();

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Upload & Restore/ })); });

    const dialog = await screen.findByRole('dialog', { name: 'Replace all data with this file?' });
    expect(within(dialog).getByText(/retro-backup\.json/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Every team, its sessions and its settings, and every session in progress/)).toBeInTheDocument();
    expect(requests.some((r) => r.url === '/api/super-admin/restore')).toBe(false);

    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' })); });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(requests.some((r) => r.url === '/api/super-admin/restore')).toBe(false);
  });

  it('restores once confirmed', async () => {
    replies['/api/super-admin/restore'] = { body: { success: true } };
    await renderConsole();
    await chooseFile();

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Upload & Restore/ })); });
    const dialog = await screen.findByRole('dialog', { name: 'Replace all data with this file?' });
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Replace all data' })); });

    await waitFor(() => expect(requests.some((r) => r.url === '/api/super-admin/restore')).toBe(true));
    expect(await screen.findByText(/Backup restored/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
