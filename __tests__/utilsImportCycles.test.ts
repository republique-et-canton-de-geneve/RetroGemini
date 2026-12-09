import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * The modules of `utils/` are shared by the server (Node's ES modules) and the
 * screens (the Vite bundle), which load a cycle's modules in different orders.
 * A cycle works only while neither side uses the other at the top level: the
 * first constant computed from an import would throw "cannot access before
 * initialization" in one runtime only. So the shared modules form no cycle.
 * `utils/memberId.js` holds the member-id check and imports nothing, which is
 * what lets `jira.js` and `actionImpact.js` use it without importing each other.
 */

const UTILS = path.resolve(__dirname, '../utils');
const SOURCE = /\.(js|ts|tsx)$/;

const modules = readdirSync(UTILS).filter((name) => SOURCE.test(name) && !name.endsWith('.d.ts'));

const resolveLocal = (specifier: string): string | null => {
  if (!specifier.startsWith('./')) return null;
  const bare = specifier.slice(2).replace(/\.(js|ts|tsx)$/, '');
  return modules.find((name) => name.replace(SOURCE, '') === bare) ?? null;
};

/** The sibling modules a file loads at run time (type-only imports are erased). */
const runtimeImports = (name: string): string[] => {
  const text = readFileSync(path.join(UTILS, name), 'utf8');
  const source = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, false);
  const found: string[] = [];
  for (const statement of source.statements) {
    let specifier: ts.Expression | undefined;
    if (ts.isImportDeclaration(statement) && !statement.importClause?.isTypeOnly) specifier = statement.moduleSpecifier;
    if (ts.isExportDeclaration(statement) && !statement.isTypeOnly) specifier = statement.moduleSpecifier;
    if (!specifier || !ts.isStringLiteral(specifier)) continue;
    const target = resolveLocal(specifier.text);
    if (target) found.push(target);
  }
  return found;
};

const graph = new Map(modules.map((name) => [name, runtimeImports(name)]));

/** Every cycle, each named from the module it was found on, like `a.js → b.js → a.js`. */
const cycles = (): string[] => {
  const found: string[] = [];
  const done = new Set<string>();
  const visit = (name: string, trail: string[]) => {
    const at = trail.indexOf(name);
    if (at !== -1) {
      found.push([...trail.slice(at), name].join(' → '));
      return;
    }
    if (done.has(name)) return;
    for (const next of graph.get(name) ?? []) visit(next, [...trail, name]);
    done.add(name);
  };
  for (const name of modules) visit(name, []);
  return found;
};

describe('the shared utils modules', () => {
  it('reads the imports it checks', () => {
    // The check would pass on a graph it failed to read: pin edges it must see.
    expect(graph.get('jira.js')).toContain('memberId.js');
    expect(graph.get('actionImpact.js')).toEqual(expect.arrayContaining(['jira.js', 'memberId.js']));
    expect(graph.get('memberId.js')).toEqual([]);
  });

  it('import one another without a cycle', () => {
    expect(cycles()).toEqual([]);
  });
});
