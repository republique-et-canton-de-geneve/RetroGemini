import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * express-rate-limit 8 deprecates its default export: calling it prints a
 * `WRN_ERL_DEPRECATED_DEFAULT_EXPORT` deprecation warning at start-up, and the
 * next major removes it. Every limiter of the server is built from the named
 * export, `import { rateLimit } from 'express-rate-limit'`
 * (docs/agents/dependencies.md).
 */

const SERVER = path.resolve(__dirname, '../server');

const serverFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : serverFiles(full);
    return /\.(js|mjs)$/.test(entry.name) ? [full] : [];
  });

/** The files that import express-rate-limit's default export. */
const defaultImports = (): string[] =>
  serverFiles(SERVER).filter((file) => {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, false);
    return source.statements.some((statement) =>
      ts.isImportDeclaration(statement)
      && ts.isStringLiteral(statement.moduleSpecifier)
      && statement.moduleSpecifier.text === 'express-rate-limit'
      && Boolean(statement.importClause?.name));
  }).map((file) => path.relative(SERVER, file));

describe('express-rate-limit', () => {
  it('exports the named rateLimit the server uses', async () => {
    const module = await import('express-rate-limit');
    expect(typeof module.rateLimit).toBe('function');
  });

  it('is never imported through its deprecated default export', () => {
    expect(serverFiles(SERVER).length).toBeGreaterThan(10);
    expect(defaultImports()).toEqual([]);
  });
});
