import express from 'express';
import { describe, expect, it, vi } from 'vitest';
import { registerPublicRoutes } from '../server/routes/publicRoutes.js';
import { INFO_MESSAGE_MAX_LENGTH } from '../utils/infoMessage.js';
import { request } from './helpers/routeTestServer';

/**
 * `/api/info-message`, the banner every visitor reads, anonymous ones
 * included: the login screen, the dashboard and the console draw it as text.
 *
 * Only this release's save checks what it stores (`utils/infoMessage.js`). The
 * row can still hold anything else: a banner saved before this release (the
 * previous route stored any JSON, and the previous console's field had no
 * bound), or one a pod of the previous release saves during a rolling update.
 * An object served as it is reached those screens as a React child and stopped
 * them for every visitor, so the read serves text only, bounded like a save.
 */

const appServing = (infoMessage: unknown) => {
  const app = express();
  app.use(express.json());
  registerPublicRoutes({
    app,
    dataStore: { loadGlobalSettings: vi.fn(async () => ({ infoMessage })) },
    teamService: { authenticateTeam: vi.fn() },
    mailerService: { smtpEnabled: false, mailer: null },
    logService: { addServerLog: vi.fn() },
    escapeHtml: (value: string) => value,
    sanitizeEmailLink: (value: string) => value
  });
  return app;
};

const served = async (infoMessage: unknown) => {
  const response = await request(appServing(infoMessage), '/api/info-message');
  expect(response.status).toBe(200);
  return (await response.json()) as { infoMessage: unknown };
};

// A long banner told by its length and its last characters: a failure then
// prints a line, not two thousand characters.
const outline = (value: unknown) =>
  typeof value === 'string' ? { length: value.length, end: value.slice(-4) } : { notText: value };

describe('the info banner as visitors read it', () => {
  it('serves a stored banner as it was typed', async () => {
    expect(await served('  Maintenance on Sunday, 2-4 AM.\nSave your work.  ')).toEqual({
      infoMessage: '  Maintenance on Sunday, 2-4 AM.\nSave your work.  '
    });
    const { infoMessage } = await served(`${'m'.repeat(INFO_MESSAGE_MAX_LENGTH - 4)}last`);
    expect(outline(infoMessage)).toEqual({ length: INFO_MESSAGE_MAX_LENGTH, end: 'last' });
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['an object', { text: 'Maintenance' }],
    ['a list', ['Maintenance']],
    ['a number', 42],
    ['a boolean', true]
  ])('serves no banner when the row holds %s', async (_label, stored) => {
    expect(await served(stored)).toEqual({ infoMessage: '' });
  });

  it('serves a longer banner cut to the bound a save keeps to', async () => {
    const { infoMessage } = await served(`${'m'.repeat(INFO_MESSAGE_MAX_LENGTH - 4)}last, not served`);
    expect(outline(infoMessage)).toEqual({ length: INFO_MESSAGE_MAX_LENGTH, end: 'last' });
  });

  it('never cuts a character in two', async () => {
    // An emoji is two UTF-16 code units: one across the bound goes whole.
    const { infoMessage } = await served(`${'m'.repeat(INFO_MESSAGE_MAX_LENGTH - 5)}last🛠 then more`);
    expect(outline(infoMessage)).toEqual({ length: INFO_MESSAGE_MAX_LENGTH - 1, end: 'last' });
  });
});
