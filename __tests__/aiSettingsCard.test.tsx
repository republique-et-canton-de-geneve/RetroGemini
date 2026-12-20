import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import AiSettingsCard from '../components/admin/AiSettingsCard';
import { readAiSettings, saveAiSettings } from '../components/admin/aiSettingsApi';
import { installJiraFetch, ok, refused, type RouteHandler } from './helpers/jiraClientFetch';
import { orphanLabels } from './helpers/formLabels';

/**
 * The console's AI card. The key is write-only: the console is told whether
 * one is saved, never the key, and sends one only to replace it (a string) or
 * remove it (`null`). A key is never kept for another server. The card never
 * calls the previous release's save routes, which replace the settings whole
 * and would erase a key they are not sent (docs/agents/api.md, the AI rows).
 */

const STORED = { enabled: true, apiUrl: 'https://llm.internal.example/v1', model: 'llama', allowSelfSignedCerts: false, apiKeySet: true };

const setup = (routes: Record<string, RouteHandler> = {}, stored: unknown = STORED) => {
  const fetch = installJiraFetch({
    '/api/super-admin/ai-settings': () => ok({ ai: stored }),
    '/api/super-admin/ai-settings/save': (body) => ok({ success: true, ai: { ...(stored as object), ...body, apiKeySet: body.apiKey === null ? false : true } }),
    ...routes
  });
  const view = render(<AiSettingsCard sessionToken="admin-token" />);
  return { ...fetch, ...view };
};

const saveButton = () => screen.getByRole('button', { name: /Save Settings/ });
const testButton = () => screen.getByRole('button', { name: /Test Connection/ });
const urlField = () => screen.getByLabelText(/API URL/);
const loaded = () => waitFor(() => expect(saveButton()).not.toHaveAttribute('aria-disabled'));
const saves = (callsTo: (suffix: string) => { body: Record<string, unknown> }[]) => callsTo('/api/super-admin/ai-settings/save');

describe('AiSettingsCard', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('says a key is saved, in words, and never holds the key', async () => {
    const { container } = setup({}, { ...STORED, apiKeySet: undefined, apiKey: 'sk-from-a-previous-pod' });
    await loaded();

    // A pod of the previous release still sends the key: only whether there is one is kept.
    expect(screen.getByRole('group', { name: 'API Key' })).toHaveTextContent('A key is saved. It is never shown again.');
    expect(container.innerHTML).not.toContain('sk-from-a-previous-pod');
    expect(container.querySelector('input[type="password"]')).toBeNull();
    expect(urlField()).toHaveValue('https://llm.internal.example/v1');
    expect(orphanLabels(container)).toEqual([]);
  });

  it('offers a field for a key when none is saved', async () => {
    const { callsTo } = setup({}, { ...STORED, apiKeySet: false });
    await loaded();

    const field = screen.getByLabelText('API Key');
    expect(field).toHaveAttribute('type', 'password');
    expect(field).toHaveAttribute('autocomplete', 'new-password');
    fireEvent.change(field, { target: { value: '  sk-first-key  ' } });
    fireEvent.click(saveButton());

    expect(await screen.findByText('AI settings updated successfully')).toBeInTheDocument();
    expect(saves(callsTo)[0].body).toEqual({
      sessionToken: 'admin-token',
      enabled: true,
      apiUrl: 'https://llm.internal.example/v1',
      model: 'llama',
      allowSelfSignedCerts: false,
      apiKey: 'sk-first-key'
    });
    // Saved, the key is said in words: the field is gone, its value with it.
    expect(screen.getByRole('group', { name: 'API Key' })).toHaveTextContent('A key is saved.');
  });

  it('keeps the saved key when the key is not touched: the save sends no key', async () => {
    const { callsTo } = setup();
    await loaded();

    fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'mistral' } });
    fireEvent.click(saveButton());

    expect(await screen.findByText('AI settings updated successfully')).toBeInTheDocument();
    const body = saves(callsTo)[0].body;
    expect(body).not.toHaveProperty('apiKey');
    expect(body).toMatchObject({ enabled: true, model: 'mistral' });
  });

  it('replaces the key: the field opens with the keyboard on it', async () => {
    const { callsTo } = setup();
    await loaded();

    fireEvent.click(screen.getByRole('button', { name: 'Replace the key' }));
    const field = screen.getByLabelText('API Key');
    expect(field).toHaveFocus();
    expect(field).toHaveAccessibleDescription('The new key replaces the saved one when you save the settings.');

    // Empty, it asks for the key or to keep the saved one, and sends nothing.
    fireEvent.click(saveButton());
    expect(await screen.findByText('Enter the new key, or keep the saved one.')).toBeInTheDocument();
    expect(field).toHaveFocus();
    expect(saves(callsTo)).toHaveLength(0);

    fireEvent.change(field, { target: { value: 'sk-replacement' } });
    fireEvent.click(saveButton());
    expect(await screen.findByText('AI settings updated successfully')).toBeInTheDocument();
    expect(saves(callsTo)[0].body.apiKey).toBe('sk-replacement');
  });

  it('can give up a replacement and keep the saved key', async () => {
    const { callsTo } = setup();
    await loaded();

    fireEvent.click(screen.getByRole('button', { name: 'Replace the key' }));
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'sk-typo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Keep the saved key' }));
    expect(screen.getByRole('button', { name: 'Replace the key' })).toHaveFocus();

    fireEvent.click(saveButton());
    expect(await screen.findByText('AI settings updated successfully')).toBeInTheDocument();
    expect(saves(callsTo)[0].body).not.toHaveProperty('apiKey');
  });

  it('removes the key at the next save, and says so until then', async () => {
    const { callsTo } = setup();
    await loaded();

    fireEvent.click(screen.getByRole('button', { name: 'Remove the key' }));
    expect(screen.getByRole('group', { name: 'API Key' })).toHaveTextContent('The saved key is removed when you save the settings.');
    expect(screen.getByRole('button', { name: 'Keep the saved key' })).toHaveFocus();

    fireEvent.click(saveButton());
    expect(await screen.findByText('AI settings updated successfully')).toBeInTheDocument();
    expect(saves(callsTo)[0].body.apiKey).toBeNull();
    // Removed, the field to type a new one is there.
    expect(screen.getByLabelText('API Key')).toHaveValue('');
  });

  it('never keeps the saved key for another server', async () => {
    const { callsTo } = setup();
    await loaded();

    // The same server under another path or spelling keeps it.
    fireEvent.change(urlField(), { target: { value: 'https://LLM.internal.example/v2' } });
    expect(screen.queryByText(/The address now points to another server/)).toBeNull();

    fireEvent.change(urlField(), { target: { value: 'https://elsewhere.example/v1' } });
    const replace = screen.getByRole('button', { name: 'Replace the key' });
    expect(replace).toHaveAccessibleDescription(/The address now points to another server, and the saved key is never sent to another server/);

    fireEvent.click(saveButton());
    expect(await screen.findByText('The saved key belongs to another server. Enter the key for this address, or remove the saved key.')).toBeInTheDocument();
    expect(replace).toHaveFocus();
    expect(saves(callsTo)).toHaveLength(0);

    // With its own key, the new address is saved.
    fireEvent.click(replace);
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'sk-elsewhere' } });
    fireEvent.click(saveButton());
    expect(await screen.findByText('AI settings updated successfully')).toBeInTheDocument();
    expect(saves(callsTo)[0].body).toMatchObject({ apiUrl: 'https://elsewhere.example/v1', apiKey: 'sk-elsewhere' });
  });

  it.each([
    ['another scheme', 'ftp://llm.internal.example/v1'],
    ['a user name and password', 'https://admin:secret@llm.internal.example/v1'],
    ['a query string', 'https://llm.internal.example/v1?key=sk-in-the-url'],
    ['a space', 'https://llm.internal.example/v 1']
  ])('refuses an address with %s beside the field, and sends nothing', async (_label, address) => {
    const { callsTo } = setup();
    await loaded();

    fireEvent.change(urlField(), { target: { value: address } });
    fireEvent.click(saveButton());

    expect(await screen.findByText(/^Enter the base URL of the API, starting with http:\/\/ or https:\/\//)).toBeInTheDocument();
    expect(urlField()).toHaveFocus();
    expect(urlField()).toHaveAttribute('aria-invalid', 'true');
    expect(saves(callsTo)).toHaveLength(0);
  });

  it('says the server\'s own refusal of the address beside the field', async () => {
    setup({ '/api/super-admin/ai-settings/save': () => refused(400, 'invalid_ai_api_url') });
    await loaded();

    fireEvent.click(saveButton());

    expect(await screen.findByText(/^Enter the base URL of the API/)).toBeInTheDocument();
    expect(urlField()).toHaveFocus();
  });

  it('tests what is stored: it saves the form first, then sends the credential alone', async () => {
    const { callsTo, calls } = setup({
      '/api/super-admin/test-ai': () => ok({ success: true, response: 'Team wins' })
    });
    await loaded();

    fireEvent.click(testButton());

    expect(await screen.findByText('Connection successful. Response: "Team wins"')).toBeInTheDocument();
    expect(saves(callsTo)[0].body).toMatchObject({ enabled: true, apiUrl: 'https://llm.internal.example/v1' });
    expect(saves(callsTo)[0].body).not.toHaveProperty('apiKey');
    // A pod of the previous release saves a test's form whole, key included:
    // the test sends nothing but the credential.
    expect(callsTo('/api/super-admin/test-ai')[0].body).toEqual({ sessionToken: 'admin-token' });
    expect(calls.map((call) => call.path)).toEqual([
      '/api/super-admin/ai-settings',
      '/api/super-admin/ai-settings/save',
      '/api/super-admin/test-ai'
    ]);
  });

  it('does not test when the save before it fails, and says the save failed', async () => {
    const { callsTo } = setup({
      '/api/super-admin/ai-settings/save': () => refused(500, 'failed_to_save'),
      '/api/super-admin/test-ai': () => ok({ success: true, response: 'never' })
    });
    await loaded();

    fireEvent.click(testButton());

    expect(await screen.findByText('Failed to save AI settings')).toBeInTheDocument();
    expect(callsTo('/api/super-admin/test-ai')).toHaveLength(0);
  });

  it('never calls the save routes of the previous release, whatever is done', async () => {
    const { calls } = setup({ '/api/super-admin/test-ai': () => ok({ success: true, response: 'ok' }) });
    await loaded();

    fireEvent.click(screen.getByRole('button', { name: 'Remove the key' }));
    fireEvent.click(saveButton());
    await screen.findByText('AI settings updated successfully');
    fireEvent.click(testButton());
    await screen.findByText(/Connection successful/);
    await act(async () => { fireEvent.click(screen.getByRole('switch', { name: 'AI Assistant' })); });

    const paths = calls.map((call) => call.path);
    expect(paths).not.toContain('/api/super-admin/update-ai-settings');
    expect(calls.filter((call) => call.path === '/api/super-admin/test-ai').every((call) => !('apiUrl' in call.body) && !('apiKey' in call.body))).toBe(true);
  });

  it('turns the AI off at once, alone, and turns it back on when that fails', async () => {
    const { callsTo } = setup({ '/api/super-admin/ai-settings/save': () => refused(500, 'failed_to_save') });
    await loaded();

    const toggle = screen.getByRole('switch', { name: 'AI Assistant' });
    await act(async () => { fireEvent.click(toggle); });

    expect(saves(callsTo)[0].body).toEqual({ sessionToken: 'admin-token', enabled: false });
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
    expect(screen.getByText('Failed to save AI settings')).toBeInTheDocument();
  });

  it('keeps Save unavailable until the stored settings are read, and reads them again on request', async () => {
    let fail = true;
    const { callsTo } = setup({
      '/api/super-admin/ai-settings': () => (fail ? refused(500, 'failed_to_load') : ok({ ai: { ...STORED, apiKeySet: false } }))
    });

    expect(await screen.findByText('The AI settings could not be read. Nothing was changed; try again.')).toBeInTheDocument();
    // The form holds its defaults, not the deployment's settings: with the AI
    // shown off, turning it on shows Save, which stays unavailable.
    await act(async () => { fireEvent.click(screen.getByRole('switch', { name: 'AI Assistant' })); });
    fireEvent.change(urlField(), { target: { value: 'https://llm.internal.example/v1' } });
    expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(saveButton());
    expect(saves(callsTo)).toHaveLength(0);

    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await loaded();
    expect(screen.queryByText(/could not be read/)).toBeNull();
  });

  it('says a session that expired', async () => {
    setup({ '/api/super-admin/ai-settings/save': () => refused(401, 'unauthorized') });
    await loaded();

    fireEvent.click(saveButton());

    expect(await screen.findByText('Super admin session expired. Please log in again.')).toBeInTheDocument();
  });
});

describe('the AI settings calls', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('reads whether a key is saved from either release, and never the key', () => {
    expect(readAiSettings({ ai: { enabled: true, apiUrl: 'https://a.example', apiKeySet: true } })?.apiKeySet).toBe(true);
    expect(readAiSettings({ ai: { enabled: true, apiUrl: 'https://a.example', apiKey: 'sk-old' } })).toEqual({
      enabled: true,
      apiUrl: 'https://a.example',
      model: '',
      allowSelfSignedCerts: false,
      apiKeySet: true
    });
    expect(readAiSettings({ ai: { enabled: false, apiKey: '' } })?.apiKeySet).toBe(false);
    expect(readAiSettings({ success: true })).toBeNull();
    expect(readAiSettings(null)).toBeNull();
  });

  it('waits out a pod of the previous release, which does not serve the save, then says the server is updating', async () => {
    vi.useFakeTimers();
    const { callsTo } = installJiraFetch({
      '/api/super-admin/ai-settings/save': () => ({ status: 404, html: '<pre>Cannot POST /api/super-admin/ai-settings/save</pre>' })
    });

    const pending = saveAiSettings('admin-token', { enabled: false });
    await vi.advanceTimersByTimeAsync(8_000);
    const result = await pending;

    expect(result).toEqual({ status: 'failed', notice: { key: 'admin.ai.serverUpdating' }, code: null });
    // The first try and four more across the rollout window.
    expect(callsTo('/api/super-admin/ai-settings/save')).toHaveLength(5);
  });

  it('saves once a pod of this release answers during the rollout', async () => {
    vi.useFakeTimers();
    let tries = 0;
    installJiraFetch({
      '/api/super-admin/ai-settings/save': () => {
        tries += 1;
        return tries < 3
          ? { status: 404, html: 'Cannot POST' }
          : ok({ success: true, ai: { enabled: false, apiUrl: '', allowSelfSignedCerts: false, apiKeySet: false } });
      }
    });

    const pending = saveAiSettings('admin-token', { enabled: false });
    await vi.advanceTimersByTimeAsync(8_000);

    expect(await pending).toMatchObject({ status: 'ok', data: { enabled: false, apiKeySet: false } });
    expect(tries).toBe(3);
  });

  it('does not retry a refusal of the route itself', async () => {
    const { callsTo } = installJiraFetch({
      '/api/super-admin/ai-settings/save': () => refused(400, 'ai_api_key_required')
    });

    const result = await saveAiSettings('admin-token', { apiUrl: 'https://elsewhere.example' });

    expect(result).toEqual({ status: 'failed', notice: { key: 'admin.ai.keyRequired' }, code: 'ai_api_key_required' });
    expect(callsTo('/api/super-admin/ai-settings/save')).toHaveLength(1);
  });
});
