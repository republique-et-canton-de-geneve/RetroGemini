import express from 'express';
import { describe, expect, it, vi } from 'vitest';
import { registerPublicRoutes } from '../server/routes/publicRoutes.js';
import { INFO_MESSAGE_MAX_LENGTH, infoMessageOfAnswer } from '../utils/infoMessage.js';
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

/**
 * The screens that draw the banner (the login screen, the dashboard, the
 * console's card) read the answer with the same rule. The route serves text,
 * but a reader does not take the wire's word for it: an answer of another
 * shape (a pod of a release older than the route's rule, a gateway's own JSON)
 * put an object into React's children, which stops the screen for everyone.
 */
describe('the info banner as a screen reads the answer', () => {
  it('reads the banner as it was served', () => {
    expect(infoMessageOfAnswer({ infoMessage: '  Maintenance on Sunday.\n' })).toBe('  Maintenance on Sunday.\n');
    expect(infoMessageOfAnswer({ infoMessage: '' })).toBe('');
  });

  it.each([
    ['an object for the banner', { infoMessage: { text: 'Maintenance' } }],
    ['a list for the banner', { infoMessage: ['Maintenance'] }],
    ['a number for the banner', { infoMessage: 42 }],
    ['no banner', {}],
    ['another field', { message: 'Maintenance' }],
    ['null', null],
    ['a list', ['Maintenance']],
    ['text', 'Maintenance'],
    ['nothing', undefined]
  ])('reads no banner from an answer holding %s', (_label, answer) => {
    expect(infoMessageOfAnswer(answer)).toBe('');
  });

  it('cuts a longer banner as the route does, never inside a character', () => {
    expect(outline(infoMessageOfAnswer({ infoMessage: `${'m'.repeat(INFO_MESSAGE_MAX_LENGTH - 5)}last🛠 then more` })))
      .toEqual({ length: INFO_MESSAGE_MAX_LENGTH - 1, end: 'last' });
  });
});
