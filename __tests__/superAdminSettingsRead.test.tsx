import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SuperAdmin from '../components/SuperAdmin';
import LanguageProvider from '../i18n/LanguageProvider';

/**
 * The console's info message and notification cards read their stored values
 * when the console opens. A read that failed (a server error, an expired
 * console session, the network) was dropped without a word: the cards showed
 * an empty message and no admin address, as if none were set, and Save then
 * wrote those empty values over the stored ones — the banner every visitor
 * reads went, and the notifications with the address. As the Jira and AI
 * cards do, a card now says that its values could not be read, with "Try
 * again", and nothing it would save is available until they are in.
 */

type Reply = { status?: number; body?: unknown; raw?: boolean; networkError?: boolean };
type Handler = Reply | ((body: Record<string, unknown>) => Reply | Promise<Reply>);

let replies: Record<string, Handler>;
let requests: { url: string; body: Record<string, unknown> }[];

const STORED_INFO = 'Maintenance on Sunday, 2-4 AM.';

beforeEach(() => {
  requests = [];
  replies = {
    '/api/super-admin/teams': { body: { teams: [] } },
    '/api/super-admin/feedbacks': { body: { feedbacks: [] } },
    '/api/super-admin/ai-settings': { body: { ai: { enabled: false, apiUrl: '', allowSelfSignedCerts: false, apiKeySet: false } } },
    '/api/super-admin/jira-settings': { body: { enabled: false, baseUrl: null, allowSelfSignedCerts: false } },
    '/api/info-message': { body: { infoMessage: STORED_INFO } },
    '/api/super-admin/admin-email': { body: { adminEmail: 'ops@example.com', notifyNewTeam: true } },
    '/api/super-admin/info-message': { body: { success: true } },
    '/api/super-admin/update-admin-email': { body: { success: true } },
    '/api/super-admin/update-notify-new-team': { body: { success: true } }
  };
  global.fetch = vi.fn(async (url: string, init?: Parameters<typeof fetch>[1]) => {
    let body: Record<string, unknown> = {};
    if (typeof init?.body === 'string') {
      try { body = JSON.parse(init.body); } catch { body = {}; }
    }
    requests.push({ url, body });
    const handler = replies[url];
    const reply: Reply = typeof handler === 'function' ? await handler(body) : handler ?? { body: {} };
    if (reply.networkError) throw new TypeError('Failed to fetch');
    const status = reply.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: new Headers(),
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

const sentTo = (url: string) => requests.filter((r) => r.url === url);

const renderConsole = async (language: 'en' | 'fr' = 'en') => {
  render(
    <LanguageProvider initialLanguage={language}>
      <SuperAdmin sessionToken="admin-token" onExit={vi.fn()} />
    </LanguageProvider>
  );
  await screen.findByRole('heading', { name: language === 'fr' ? /Équipes \(0\)/ : /Teams \(0\)/ });
};

const infoCard = () => screen.getByRole('region', { name: 'Info Message' });
const notificationsCard = () => screen.getByRole('region', { name: 'Feedback Notifications' });
const saveMessage = () => within(infoCard()).getByRole('button', { name: /Save Message/ });
const saveEmail = () => within(notificationsCard()).getByRole('button', { name: /Save Email/ });
const notifySwitch = () => within(notificationsCard()).getByRole('switch', { name: 'New Team Notification' });

const INFO_FAILED = 'The info message could not be read. Nothing was changed; try again.';
const NOTIFICATIONS_FAILED = 'The notification settings could not be read. Nothing was changed; try again.';

describe('the info message card', () => {
  it('shows the stored message once it is read, and saves only then', async () => {
    let release: () => void = () => undefined;
    replies['/api/info-message'] = () => new Promise<Reply>((resolve) => {
      release = () => resolve({ body: { infoMessage: STORED_INFO } });
    });
    await renderConsole();

    // Not read yet: the empty field is not the stored message.
    expect(saveMessage()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(saveMessage());
    expect(sentTo('/api/super-admin/info-message')).toHaveLength(0);

    await act(async () => { release(); });
    expect(within(infoCard()).getByRole('textbox')).toHaveValue(STORED_INFO);
    await waitFor(() => expect(saveMessage()).not.toHaveAttribute('aria-disabled'));

    fireEvent.change(within(infoCard()).getByRole('textbox'), { target: { value: 'Back on Monday.' } });
    await act(async () => { fireEvent.click(saveMessage()); });
    await waitFor(() => expect(sentTo('/api/super-admin/info-message')).toHaveLength(1));
    expect(sentTo('/api/super-admin/info-message')[0].body).toEqual({ sessionToken: 'admin-token', infoMessage: 'Back on Monday.' });
    expect(await screen.findByText('Info message updated successfully')).toBeInTheDocument();
  });

  it.each([
    ['the server fails', { status: 500, body: { error: 'failed' } }],
    ['an answer that is not JSON', { status: 200, raw: true }],
    ['the network fails', { networkError: true }]
  ] as [string, Reply][])('says the message could not be read, and Save sends nothing, when %s', async (_label, failure) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    replies['/api/info-message'] = failure;
    await renderConsole();

    const region = within(infoCard()).getByRole('status');
    await waitFor(() => expect(region).toHaveTextContent(INFO_FAILED));
    expect(saveMessage()).toHaveAttribute('aria-disabled', 'true');
    expect(saveMessage()).not.toBeDisabled();
    expect(saveMessage()).toHaveAccessibleDescription(INFO_FAILED);
    fireEvent.change(within(infoCard()).getByRole('textbox'), { target: { value: '' } });
    fireEvent.click(saveMessage());
    expect(sentTo('/api/super-admin/info-message')).toHaveLength(0);
  });

  it('reads it again on request, then gives the keyboard to the field', async () => {
    let reads = 0;
    replies['/api/info-message'] = () => (++reads === 1 ? { status: 500, body: { error: 'failed' } } : { body: { infoMessage: STORED_INFO } });
    await renderConsole();

    const retry = await within(infoCard()).findByRole('button', { name: 'Try again' });
    retry.focus();
    await act(async () => { fireEvent.click(retry); });

    await waitFor(() => expect(within(infoCard()).getByRole('textbox')).toHaveValue(STORED_INFO));
    expect(within(infoCard()).getByRole('status')).not.toHaveTextContent(INFO_FAILED);
    expect(within(infoCard()).queryByRole('button', { name: 'Try again' })).toBeNull();
    await waitFor(() => expect(within(infoCard()).getByRole('textbox')).toHaveFocus());
    expect(saveMessage()).not.toHaveAttribute('aria-disabled');
  });

  it('keeps what the admin typed when the stored message arrives after it', async () => {
    let release: () => void = () => undefined;
    replies['/api/info-message'] = () => new Promise<Reply>((resolve) => {
      release = () => resolve({ body: { infoMessage: STORED_INFO } });
    });
    await renderConsole();

    fireEvent.change(within(infoCard()).getByRole('textbox'), { target: { value: 'Typed first.' } });
    await act(async () => { release(); });

    expect(within(infoCard()).getByRole('textbox')).toHaveValue('Typed first.');
    await waitFor(() => expect(saveMessage()).not.toHaveAttribute('aria-disabled'));
  });

  it('shows no banner an answer of another shape holds', async () => {
    replies['/api/info-message'] = { body: { infoMessage: { text: 'Maintenance' } } };
    await renderConsole();

    await waitFor(() => expect(saveMessage()).not.toHaveAttribute('aria-disabled'));
    expect(within(infoCard()).getByRole('textbox')).toHaveValue('');
  });
});

describe('the notification card', () => {
  it.each([
    ['the server fails', { status: 500, body: { error: 'failed' } }, NOTIFICATIONS_FAILED],
    ['an answer that is not JSON', { status: 200, raw: true }, NOTIFICATIONS_FAILED],
    ['the network fails', { networkError: true }, NOTIFICATIONS_FAILED],
    ['the console session expired', { status: 401, body: { error: 'unauthorized' } }, 'Super admin session expired. Please log in again.']
  ] as [string, Reply, string][])('says its settings could not be read, and nothing can be saved, when %s', async (_label, failure, text) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    replies['/api/super-admin/admin-email'] = failure;
    await renderConsole();

    const region = within(notificationsCard()).getByRole('status');
    await waitFor(() => expect(region).toHaveTextContent(text));
    expect(saveEmail()).toHaveAttribute('aria-disabled', 'true');
    expect(saveEmail()).toHaveAccessibleDescription(text);
    fireEvent.click(saveEmail());
    expect(sentTo('/api/super-admin/update-admin-email')).toHaveLength(0);

    // The switch cannot be used, and does not claim that no address is set:
    // nobody knows.
    expect(notifySwitch()).toBeDisabled();
    expect(notifySwitch()).not.toHaveAttribute('title');
    expect(notifySwitch()).toHaveAccessibleDescription(new RegExp(text.replace(/[.]/g, '\\.')));
  });

  it('reads them again on request, then saves', async () => {
    let reads = 0;
    replies['/api/super-admin/admin-email'] = () => (++reads === 1
      ? { status: 500, body: { error: 'failed' } }
      : { body: { adminEmail: 'ops@example.com', notifyNewTeam: true } });
    await renderConsole();

    const retry = await within(notificationsCard()).findByRole('button', { name: 'Try again' });
    retry.focus();
    await act(async () => { fireEvent.click(retry); });

    await waitFor(() => expect(within(notificationsCard()).getByLabelText('Admin Email Address')).toHaveValue('ops@example.com'));
    expect(within(notificationsCard()).queryByRole('button', { name: 'Try again' })).toBeNull();
    await waitFor(() => expect(within(notificationsCard()).getByLabelText('Admin Email Address')).toHaveFocus());
    expect(notifySwitch()).toBeEnabled();
    expect(notifySwitch()).toHaveAttribute('aria-checked', 'true');

    await act(async () => { fireEvent.click(saveEmail()); });
    await waitFor(() => expect(sentTo('/api/super-admin/update-admin-email')).toHaveLength(1));
    expect(sentTo('/api/super-admin/update-admin-email')[0].body).toEqual({ sessionToken: 'admin-token', adminEmail: 'ops@example.com' });
  });

  it('keeps what the admin typed when the stored address arrives after it', async () => {
    let release: () => void = () => undefined;
    replies['/api/super-admin/admin-email'] = () => new Promise<Reply>((resolve) => {
      release = () => resolve({ body: { adminEmail: 'ops@example.com', notifyNewTeam: false } });
    });
    await renderConsole();

    // Unknown yet: the switch waits, without saying that no address is set.
    expect(notifySwitch()).toBeDisabled();
    expect(notifySwitch()).not.toHaveAttribute('title');
    expect(saveEmail()).toHaveAttribute('aria-disabled', 'true');

    fireEvent.change(within(notificationsCard()).getByLabelText('Admin Email Address'), { target: { value: 'new@example.com' } });
    await act(async () => { release(); });

    expect(within(notificationsCard()).getByLabelText('Admin Email Address')).toHaveValue('new@example.com');
    await waitFor(() => expect(saveEmail()).not.toHaveAttribute('aria-disabled'));
  });

  it('says it in French', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    replies['/api/super-admin/admin-email'] = { status: 500, body: { error: 'failed' } };
    replies['/api/info-message'] = { status: 500, body: { error: 'failed' } };
    await renderConsole('fr');

    expect(await screen.findByText('Les paramètres de notification n’ont pas pu être lus. Rien n’a été modifié ; réessayez.')).toBeInTheDocument();
    expect(await screen.findByText('Le message d’information n’a pas pu être lu. Rien n’a été modifié ; réessayez.')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Réessayer' }).length).toBeGreaterThanOrEqual(2);
  });
});
