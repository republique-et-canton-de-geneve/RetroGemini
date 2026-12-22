import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SuperAdmin from '../components/SuperAdmin';
import type { BackupEntry, ServerLogEntry, TeamFeedback } from '../types';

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
 *  - Clearing the logs, restoring or deleting a stored backup and deleting a
 *    feedback asked with the browser's `confirm()`: a prompt in the browser's
 *    language, with "OK" for a button, outside the axe audit, and silenced
 *    for the visit by its "prevent additional dialogs" box. They ask in a
 *    dialog of the page now (components/admin/ConsoleConfirmation.tsx).
 *  - Deleting a feedback its team had deleted meanwhile said "Failed to
 *    delete feedback", and the card stayed: the route answered 200 then, and
 *    404 now, which the console reads as for an update.
 *  - The page's error banner, where every row action says why it failed, had
 *    no live role: a screen reader heard nothing. Deleting and downloading a
 *    stored backup also left an earlier failure on screen as they started, so
 *    the same failure tried again changed nothing in the alert, and nothing
 *    was announced, and a later success stood beside the old failure.
 *  - The logs clear's dialog said the entries "cannot be shown again", though
 *    each server instance holds its own entries and only the one that answers
 *    is cleared.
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

const feedback = (overrides: Partial<TeamFeedback> = {}): TeamFeedback => ({
  id: 'feedback-1',
  teamId: 'team-1',
  teamName: 'Alpha',
  type: 'bug',
  title: 'The timer stops',
  description: 'It stops at zero.',
  submittedBy: 'u1',
  submittedByName: 'Alice',
  submittedAt: '2026-11-01T10:00:00.000Z',
  isRead: true,
  status: 'pending',
  comments: [],
  ...overrides
});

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

  it('says when the logs cannot be cleared, in the live region of the page', async () => {
    replies['/api/super-admin/logs'] = { body: { logs: [log('log-1', 'kept entry')] } };
    replies['/api/super-admin/clear-logs'] = { status: 500, body: { error: 'failed_to_clear' } };
    await renderConsole();
    await openTab(/^Server Logs/);
    await screen.findByText('kept entry');

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Clear Logs/ })); });
    const dialog = screen.getByRole('dialog', { name: 'Clear the server logs?' });
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Clear the logs' })); });

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The server logs could not be cleared. Try again.');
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
    replies['/api/super-admin/backups/delete'] = { status: 500, body: { error: 'delete_failed' } };
    await renderConsole();
    await openTab(/^Backups/);

    const remove = await screen.findByRole('button', { name: 'Delete backup' });
    await act(async () => { fireEvent.click(remove); });
    const dialog = screen.getByRole('dialog', { name: 'Delete the backup "Before the migration"?' });
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Delete this backup' })); });

    expect(await screen.findByText('Failed to delete backup')).toBeInTheDocument();
  });

  // The same failure said again is the same text in the same alert: React
  // changes nothing in the page, and a screen reader announces nothing. So a
  // row action clears the page's banners as it starts: a failure tried again
  // is a new alert, and a success never stands beside an earlier failure.
  const pending = () => {
    let answer: (reply: Reply) => void = () => undefined;
    const reply = new Promise<Reply>((resolve) => { answer = resolve; });
    return { reply, answer };
  };

  it('says a backup deletion that fails again in a new alert, and a later success alone', async () => {
    const retry = pending();
    const answers: (Reply | Promise<Reply>)[] = [
      { status: 500, body: { error: 'delete_failed' } },
      retry.reply,
      { body: { success: true } }
    ];
    replies['/api/super-admin/backups/delete'] = () => answers.shift() ?? { status: 500 };
    await renderConsole();
    await openTab(/^Backups/);
    const remove = async () => {
      await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Delete backup' })); });
      const dialog = screen.getByRole('dialog', { name: 'Delete the backup "Before the migration"?' });
      await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Delete this backup' })); });
    };

    await remove();
    const first = await screen.findByRole('alert');
    expect(first).toHaveTextContent('Failed to delete backup');

    await remove();
    // The earlier failure leaves as the deletion is tried again…
    expect(screen.queryByRole('alert')).toBeNull();
    await act(async () => { retry.answer({ status: 500, body: { error: 'delete_failed' } }); });
    // …so the same failure arrives in a new alert, which is announced.
    const second = await screen.findByRole('alert');
    expect(second).toHaveTextContent('Failed to delete backup');
    expect(second).not.toBe(first);

    await remove();
    expect(await screen.findByText('Backup deleted')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says a backup download that fails again in a new alert', async () => {
    const retry = pending();
    const answers: (Reply | Promise<Reply>)[] = [{ status: 500, body: { error: 'download_failed' } }, retry.reply];
    replies['/api/super-admin/backups/download'] = () => answers.shift() ?? { status: 500 };
    await renderConsole();
    await openTab(/^Backups/);
    const download = async () => {
      await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Download backup' })); });
    };

    await download();
    const first = await screen.findByRole('alert');
    expect(first).toHaveTextContent('Failed to download backup');

    await download();
    expect(screen.queryByRole('alert')).toBeNull();
    await act(async () => { retry.answer({ status: 500, body: { error: 'download_failed' } }); });
    const second = await screen.findByRole('alert');
    expect(second).toHaveTextContent('Failed to download backup');
    expect(second).not.toBe(first);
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

describe('the confirmations of the tabs', () => {
  // None of them asks the browser any more.
  let nativeConfirm: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    nativeConfirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  });
  afterEach(() => {
    expect(nativeConfirm).not.toHaveBeenCalled();
  });

  const sentTo = (url: string) => requests.filter((r) => r.url === url);

  it('clears the logs only from the dialog, and sends nothing on Cancel', async () => {
    replies['/api/super-admin/logs'] = { body: { logs: [log('log-1', 'an entry')] } };
    replies['/api/super-admin/clear-logs'] = { body: { success: true } };
    await renderConsole();
    await openTab(/^Server Logs/);
    await screen.findByText('an entry');

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Clear Logs/ })); });
    let dialog = screen.getByRole('dialog', { name: 'Clear the server logs?' });
    expect(within(dialog).getByText(/The audit trail keeps a record that they were cleared/)).toBeInTheDocument();
    // Each server instance holds its own entries, and the route clears those
    // of the one that answers: the dialog says so, and promises nothing more.
    expect(within(dialog).getByText(/the entries held by the server instance that receives the request/)).toBeInTheDocument();
    expect(within(dialog).getByText(/the others keep their own entries/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/cannot be shown again/)).toBeNull();
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' })); });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sentTo('/api/super-admin/clear-logs')).toHaveLength(0);

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Clear Logs/ })); });
    dialog = screen.getByRole('dialog', { name: 'Clear the server logs?' });
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Clear the logs' })); });

    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(sentTo('/api/super-admin/clear-logs')).toHaveLength(1));
    // Said in the status region of the page, mounted before it was needed.
    expect((await screen.findByText('Server logs cleared')).closest('[role="status"]')).not.toBeNull();
    expect(screen.queryByText('an entry')).toBeNull();
  });

  it('restores a stored backup only from the dialog, which names it and the snapshot taken first', async () => {
    replies['/api/super-admin/backups/restore'] = { body: { success: true } };
    await renderConsole();
    await openTab(/^Backups/);

    const restore = await screen.findByRole('button', { name: 'Restore backup' });
    await act(async () => { fireEvent.click(restore); });
    let dialog = screen.getByRole('dialog', { name: 'Restore the backup "Before the migration"?' });
    expect(within(dialog).getByText(/Every team, its sessions and its settings, and every session in progress/)).toBeInTheDocument();
    expect(within(dialog).getByText(/A protected snapshot of the current data is taken first/)).toBeInTheDocument();
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' })); });
    expect(sentTo('/api/super-admin/backups/restore')).toHaveLength(0);

    await act(async () => { fireEvent.click(restore); });
    dialog = screen.getByRole('dialog', { name: 'Restore the backup "Before the migration"?' });
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Restore this backup' })); });

    await waitFor(() => expect(sentTo('/api/super-admin/backups/restore')).toHaveLength(1));
    expect(sentTo('/api/super-admin/backups/restore')[0].body).toMatchObject({ backupId: 'backup-1' });
    expect(await screen.findByText('Data restored successfully')).toBeInTheDocument();
  });

  it('names a backup with no label by its date when it asks to restore it, and by its file when it asks to delete it', async () => {
    replies['/api/super-admin/backups/list'] = { body: { backups: [backup({ label: undefined })], config: BACKUP_CONFIG } };
    await renderConsole();
    await openTab(/^Backups/);

    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Restore backup' })); });
    const date = new Date('2026-11-01T10:00:00.000Z').toLocaleString('en');
    expect(screen.getByRole('dialog', { name: `Restore the backup "${date}"?` })).toBeInTheDocument();
    await act(async () => { fireEvent.keyDown(document, { key: 'Escape' }); });
    expect(screen.queryByRole('dialog')).toBeNull();

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Delete backup' })); });
    expect(screen.getByRole('dialog', { name: 'Delete the backup "manual.json.gz"?' })).toBeInTheDocument();
  });

  it('deletes a stored backup only from the dialog', async () => {
    replies['/api/super-admin/backups/delete'] = { body: { success: true } };
    await renderConsole();
    await openTab(/^Backups/);

    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Delete backup' })); });
    const dialog = screen.getByRole('dialog', { name: 'Delete the backup "Before the migration"?' });
    expect(within(dialog).getByText('It is deleted for good: it can no longer be downloaded or restored.')).toBeInTheDocument();
    expect(sentTo('/api/super-admin/backups/delete')).toHaveLength(0);
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Delete this backup' })); });

    await waitFor(() => expect(sentTo('/api/super-admin/backups/delete')).toHaveLength(1));
    expect(sentTo('/api/super-admin/backups/delete')[0].body).toMatchObject({ backupId: 'backup-1' });
    expect(await screen.findByText('Backup deleted')).toBeInTheDocument();
  });

  it('deletes a feedback only from the dialog, which names its team and its title', async () => {
    let listed = [feedback()];
    replies['/api/super-admin/feedbacks'] = () => ({ body: { feedbacks: listed } });
    replies['/api/super-admin/feedbacks/delete'] = () => {
      listed = [];
      return { body: { success: true } };
    };
    await renderConsole();
    await openTab(/^Feedback/);

    const remove = await screen.findByRole('button', { name: 'Delete' });
    await act(async () => { fireEvent.click(remove); });
    let dialog = screen.getByRole('dialog', { name: 'Delete this feedback from "Alpha"?' });
    expect(within(dialog).getByText('"The timer stops" is deleted for good, with its comments and images.')).toBeInTheDocument();
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' })); });
    expect(sentTo('/api/super-admin/feedbacks/delete')).toHaveLength(0);

    await act(async () => { fireEvent.click(remove); });
    dialog = screen.getByRole('dialog', { name: 'Delete this feedback from "Alpha"?' });
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Delete this feedback' })); });

    await waitFor(() => expect(sentTo('/api/super-admin/feedbacks/delete')).toHaveLength(1));
    expect(sentTo('/api/super-admin/feedbacks/delete')[0].body).toMatchObject({ teamId: 'team-1', feedbackId: 'feedback-1' });
    expect(await screen.findByText('Feedback deleted successfully')).toBeInTheDocument();
    expect(screen.queryByText('The timer stops')).toBeNull();
  });

  it('reads the list again and says why when the feedback was deleted meanwhile', async () => {
    let listed = [feedback()];
    replies['/api/super-admin/feedbacks'] = () => ({ body: { feedbacks: listed } });
    replies['/api/super-admin/feedbacks/delete'] = () => {
      // Its team deleted it while the console was open.
      listed = [];
      return { status: 404, body: { error: 'feedback_not_found' } };
    };
    await renderConsole();
    await openTab(/^Feedback/);

    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Delete' })); });
    const dialog = screen.getByRole('dialog', { name: 'Delete this feedback from "Alpha"?' });
    const reads = sentTo('/api/super-admin/feedbacks').length;
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Delete this feedback' })); });

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('That feedback no longer exists — its team deleted it.');
    expect(sentTo('/api/super-admin/feedbacks').length).toBe(reads + 1);
    expect(screen.queryByText('The timer stops')).toBeNull();
    expect(screen.queryByText('Failed to delete feedback')).toBeNull();
  });
});
