import { describe, expect, it } from 'vitest';
import { exportFileName } from '../utils/exportFileName.js';

/**
 * The name a download is saved under: the session's name and date, safe on
 * Windows, macOS and Linux (docs/agents/export-share.md).
 */
describe('the name of a downloaded file', () => {
  it('is the session name and date, spaces as dashes', () => {
    expect(exportFileName({ name: 'Sprint 42 retro', date: '20.12.2026', extension: 'md' })).toBe('Sprint-42-retro_20.12.2026.md');
    expect(exportFileName({ name: 'Rétro équipe', date: '12/20/2026', extension: 'csv' })).toBe('Rétro-équipe_12-20-2026.csv');
  });

  it('replaces every character a file system refuses', () => {
    expect(exportFileName({ name: 'a<b>c:d"e/f\\g|h?i*j', date: '', extension: 'md' })).toBe('a-b-c-d-e-f-g-h-i-j.md');
    expect(exportFileName({ name: 'tab\there\nnew', date: undefined, extension: 'md' })).toBe('tab-here-new.md');
  });

  it('drops invisible characters that could disguise the extension', () => {
    expect(exportFileName({ name: 'retro\u202Edm.exe', date: '', extension: 'md' })).toBe('retrodm.exe.md');
    expect(exportFileName({ name: 'a\u200Bb', date: '', extension: 'md' })).toBe('ab.md');
  });

  it('never starts with a dot nor ends with one, a space or a dash', () => {
    expect(exportFileName({ name: '..hidden. ', date: ' . ', extension: 'md' })).toBe('hidden.md');
    expect(exportFileName({ name: '--x--', date: '', extension: 'md' })).toBe('x.md');
  });

  it('falls back to a name when the session name leaves nothing', () => {
    expect(exportFileName({ name: '???', date: '2026-12-20', extension: 'md', fallback: 'Retrospective' })).toBe('Retrospective_2026-12-20.md');
    expect(exportFileName({ name: '', date: '', extension: 'csv' })).toBe('export.csv');
    expect(exportFileName({ name: null, date: null, extension: 'csv', fallback: '///' })).toBe('export.csv');
  });

  it('gives a Windows device name a leading underscore', () => {
    expect(exportFileName({ name: 'CON', date: '', extension: 'md' })).toBe('_CON.md');
    expect(exportFileName({ name: 'com1', date: '', extension: 'csv' })).toBe('_com1.csv');
    expect(exportFileName({ name: 'nul.backup', date: '', extension: 'md' })).toBe('_nul.backup.md');
    expect(exportFileName({ name: 'CONSOLE', date: '', extension: 'md' })).toBe('CONSOLE.md');
  });

  it('is cut at 150 bytes, never inside a character', () => {
    const long = exportFileName({ name: '😀'.repeat(100), date: '2026-12-20', extension: 'md' });
    expect(long).toBe(`${'😀'.repeat(37)}.md`);
    expect(new TextEncoder().encode(long.replace(/\.md$/, '')).length).toBeLessThanOrEqual(150);
    const ascii = exportFileName({ name: 'a'.repeat(149), date: 'b', extension: 'md' });
    expect(ascii).toBe(`${'a'.repeat(149)}.md`);
    expect(exportFileName({ name: 'é'.repeat(80), date: '', extension: 'md' })).toBe(`${'é'.repeat(75)}.md`);
    expect(exportFileName({ name: 'ab', date: 'c'.repeat(3), extension: 'md' })).toBe('ab_ccc.md');
    expect(exportFileName({ name: 'ä', date: '', extension: 'md' })).toBe('ä.md');
    expect(exportFileName({ name: '\u0800', date: '', extension: 'md' })).toBe('\u0800.md');
  });
});
