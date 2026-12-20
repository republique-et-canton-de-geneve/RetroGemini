import { describe, expect, it } from 'vitest';
import {
  AI_API_KEY_MAX_LENGTH,
  AI_API_URL_MAX_LENGTH,
  aiApiOrigin,
  parseAiApiKey,
  parseAiApiUrl
} from '../utils/aiSettings.js';
import { INFO_MESSAGE_MAX_LENGTH, parseInfoMessage } from '../utils/infoMessage.js';

/**
 * The rules the console and the server share for the AI address and key
 * (utils/aiSettings.js) and the info banner (utils/infoMessage.js). The routes
 * are tested with them in superAdminRoutes.test.ts; these are the rules alone.
 */

// Assembled, as in jiraUtils.test.ts: ESLint's `no-script-url` rejects the literal.
const SCRIPT_URL = ['javascript', 'alert(1)'].join(':');

describe('the AI address', () => {
  it.each([
    ['https://api.openai.com/v1', 'https://api.openai.com/v1'],
    ['  https://llm.internal.example/v1  ', 'https://llm.internal.example/v1'],
    // Decision D20: any host, plain http included (an internal model).
    ['http://10.0.0.5:8080/openai/v1', 'http://10.0.0.5:8080/openai/v1'],
    ['http://llm/v1', 'http://llm/v1']
  ])('accepts %s', (value, expected) => {
    expect(parseAiApiUrl(value)).toBe(expected);
  });

  it.each([undefined, null, '', '   '])('reads %j as no address', (value) => {
    expect(parseAiApiUrl(value)).toBe('');
  });

  it.each([
    ['another scheme', 'ftp://llm.internal/v1'],
    ['a script', SCRIPT_URL],
    ['a user name and password', 'https://user:pass@llm.internal/v1'],
    ['a user name alone', 'https://user@llm.internal/v1'],
    ['a query', 'https://llm.internal/v1?key=sk-in-the-url'],
    ['a fragment', 'https://llm.internal/v1#top'],
    ['a space inside', 'https://llm.internal/v 1'],
    ['a tab inside', 'https://llm.internal/\tv1'],
    ['a line break inside', 'https://llm.internal/v1\nHost: other'],
    ['no scheme', 'llm.internal/v1'],
    ['too long', `https://llm.internal/${'a'.repeat(AI_API_URL_MAX_LENGTH)}`],
    ['a number', 42],
    ['an object', { href: 'https://llm.internal/v1' }]
  ])('refuses an address with %s', (_label, value) => {
    expect(parseAiApiUrl(value)).toBeNull();
  });

  it('reads the server a key goes to: scheme, host and port, whatever the path or the spelling', () => {
    expect(aiApiOrigin('https://LLM.internal.example/v1')).toBe('https://llm.internal.example');
    expect(aiApiOrigin('https://llm.internal.example:443/v2')).toBe('https://llm.internal.example');
    expect(aiApiOrigin('http://llm.internal.example/v1')).toBe('http://llm.internal.example');
    expect(aiApiOrigin('https://llm.internal.example:8443/v1')).toBe('https://llm.internal.example:8443');
    expect(aiApiOrigin('')).toBeNull();
    expect(aiApiOrigin('ftp://llm.internal.example')).toBeNull();
  });
});

describe('the AI key', () => {
  it('accepts visible ASCII, trimmed', () => {
    expect(parseAiApiKey('  sk-abc_DEF.123~  ')).toBe('sk-abc_DEF.123~');
    expect(parseAiApiKey('k'.repeat(AI_API_KEY_MAX_LENGTH))).toHaveLength(AI_API_KEY_MAX_LENGTH);
  });

  it.each([
    ['blank', '   '],
    ['empty', ''],
    ['a space inside', 'sk abc'],
    ['a line break', 'sk-abc\nX-Other: 1'],
    ['not ASCII', 'sk-clé'],
    ['too long', 'k'.repeat(AI_API_KEY_MAX_LENGTH + 1)],
    ['a number', 123],
    ['null', null],
    ['absent', undefined]
  ])('refuses a key that is %s', (_label, value) => {
    expect(parseAiApiKey(value)).toBeNull();
  });
});

describe('the info banner', () => {
  it('keeps a banner as typed, up to the limit', () => {
    expect(parseInfoMessage('  Maintenance on Sunday  ')).toEqual({ ok: true, message: '  Maintenance on Sunday  ' });
    expect(parseInfoMessage('x'.repeat(INFO_MESSAGE_MAX_LENGTH))).toEqual({ ok: true, message: 'x'.repeat(INFO_MESSAGE_MAX_LENGTH) });
  });

  it.each([undefined, null, ''])('reads %j as a cleared banner', (value) => {
    expect(parseInfoMessage(value)).toEqual({ ok: true, message: '' });
  });

  it.each([
    ['an object', { text: 'hello' }],
    ['a list', ['hello']],
    ['a number', 7],
    ['a boolean', true],
    ['text over the limit', 'x'.repeat(INFO_MESSAGE_MAX_LENGTH + 1)]
  ])('refuses %s', (_label, value) => {
    expect(parseInfoMessage(value)).toEqual({ ok: false });
  });
});
