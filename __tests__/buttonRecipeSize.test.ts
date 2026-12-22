import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join, relative } from 'path';
import ts from 'typescript';
import * as look from '../components/dashboard/dashboardLook';
import { declarationOf, sourceOf } from './helpers/sourceDeclarations';

/**
 * A button recipe of `dashboardLook.ts` sets a button's colours, corners and
 * weight, and leaves its size to the call site. One named alone draws its
 * words against its own edge, as the Agreements tab's buttons, its delete
 * dialog's and the error screen's did until 56.3. No other check sees it: axe
 * reads names and contrasts, never the room around the words.
 *
 * So this one reads every place such a recipe is named, with the TypeScript
 * parser (AGENTS.md: never a regular expression over JSX), and wants room
 * written beside it both ways: a padding, or a size of the button's own. A
 * variant (`sm:px-4`) is not enough: it leaves the other widths bare.
 */

const ROOT = join(__dirname, '..');

/** Room across: a padding, a width, or a share of the row. Room down: a padding or a height. */
const ACROSS = /^(?:(?:p|px|w|size)-\S+|flex-1|grow)$/;
const DOWN = /^(?:p|py|h|size)-\S+$/;
const hasRoom = (classes: string): boolean => {
  const tokens = classes.split(/\s+/);
  return tokens.some((token) => ACROSS.test(token)) && tokens.some((token) => DOWN.test(token));
};

/** The recipes that draw an edge or a fill, at rest or under the pointer, and no size. A text link draws neither. */
const RECIPES = new Map(
  (Object.entries(look) as Array<[string, unknown]>).filter((entry): entry is [string, string] =>
    entry[0].endsWith('_BUTTON') && typeof entry[1] === 'string' && /(?:^|[\s:])(?:bg-|border)/.test(entry[1]) && !hasRoom(entry[1]))
);

/** Every class list an expression can draw, constants followed: each branch of a condition gives its own. */
const classLists = (node: ts.Expression, file: string): string[] => {
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isParenthesizedExpression(node)) return classLists(node.expression, file);
  if (ts.isConditionalExpression(node)) return [...classLists(node.whenTrue, file), ...classLists(node.whenFalse, file)];
  if (ts.isTemplateExpression(node)) {
    return node.templateSpans.reduce(
      (lists, span) => lists.flatMap((list) => classLists(span.expression, file).map((next) => list + next + span.literal.text)),
      [node.head.text]
    );
  }
  const declared = ts.isIdentifier(node) ? declarationOf(node.text, file) : null;
  return declared ? classLists(declared.expression, declared.file) : [''];
};

const files = (readdirSync(join(ROOT, 'components'), { recursive: true }) as string[])
  .map((name) => join(ROOT, 'components', name))
  .concat(join(ROOT, 'App.tsx'))
  .filter((file) => /\.tsx?$/.test(file) && !file.endsWith('dashboardLook.ts') && readFileSync(file, 'utf8').includes('dashboardLook'));

/** Each place a recipe is named, with the class lists drawn there. */
const sites = files.flatMap((file) => {
  const found: Array<{ at: string; recipe: string; lists: string[] }> = [];
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isIdentifier(node) && declarationOf(node.text, file)?.file.endsWith('dashboardLook.ts') && RECIPES.has(node.text)) {
      let whole: ts.Expression = node;
      let above: ts.Node = node.parent;
      while (ts.isTemplateSpan(above) || ts.isTemplateExpression(above) || ts.isConditionalExpression(above) || ts.isParenthesizedExpression(above)) {
        if (!ts.isTemplateSpan(above)) whole = above;
        above = above.parent;
      }
      const recipe = RECIPES.get(node.text) as string;
      const { line } = sourceOf(file).getLineAndCharacterOfPosition(node.getStart());
      found.push({ at: `${relative(ROOT, file)}:${line + 1} ${node.text}`, recipe, lists: classLists(whole, file).filter((list) => list.includes(recipe)) });
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceOf(file));
  return found;
});

describe('a button recipe that sets no size', () => {
  it('is found by what it draws: these five, and any added later', () => {
    expect([...RECIPES.keys()]).toEqual(expect.arrayContaining(['PRIMARY_BUTTON', 'SECONDARY_BUTTON', 'DANGER_SECONDARY_BUTTON', 'DANGER_BUTTON', 'GHOST_BUTTON']));
  });

  it('is given room both ways, wherever a button is drawn with it', () => {
    // Every screen draws some (117 at 56.3): an empty read would prove nothing.
    expect(sites.length).toBeGreaterThan(80);
    expect(sites.filter((site) => site.lists.length === 0).map((site) => site.at)).toEqual([]);

    const bare = sites.filter((site) => site.lists.some((list) => !hasRoom(list.replace(site.recipe, ' '))));
    expect(bare.map((site) => site.at)).toEqual([]);
  });
});
