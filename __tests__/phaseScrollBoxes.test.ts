import { readdirSync } from 'fs';
import { basename, join, resolve } from 'path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { sourceOf } from './helpers/sourceDeclarations';

/**
 * A phase that scrolls a box of its own makes that box `relative` (AGENTS.md,
 * *The look*). An absolutely positioned element in the box (the `sr-only`
 * status of a Jira control, a number's word) whose nearest positioned ancestor
 * lies outside it is not clipped by it: its place, down in the box's text,
 * adds to the scroll of the phase scroller around it, which then scrolls too, a
 * second scrollbar beside the box's own. The Close step did so in 54.0, a field
 * report: its accepted follow-up actions carried a Jira control, whose status
 * region scrolled the page by the rows below the fold. The health check's
 * Review did so since its actions had that control.
 *
 * jsdom lays nothing out, so the rule is read from the class lists, with the
 * TypeScript parser: in both session types, every box of a phase whose classes
 * let it scroll vertically (`overflow-x-auto` turns `overflow-y` to `auto`
 * too) is positioned, always, not under a variant or a condition.
 * `e2e/no-stray-scrollbars.spec.ts` measures what Chromium scrolls.
 */

const ROOT = resolve(__dirname, '..');
const RETRO_PHASES = join(ROOT, 'components', 'session');
const HEALTH_CHECK = join(ROOT, 'components', 'HealthCheckSession.tsx');

/** A utility that lets a box scroll vertically. */
const SCROLLS = /^overflow(?:-[xy])?-(?:auto|scroll)$/;
/** A position that makes the box the containing block of what is absolutely positioned in it. */
const POSITIONED = new Set(['relative', 'absolute', 'fixed', 'sticky']);

/** The utility of a class token, without its variants (`max-sm:overflow-y-auto` → `overflow-y-auto`). */
const utilityOf = (token: string): string => {
  let depth = 0;
  let last = -1;
  for (let index = 0; index < token.length; index += 1) {
    const character = token[index];
    if (character === '[') depth += 1;
    else if (character === ']') depth -= 1;
    else if (character === ':' && depth === 0) last = index;
  }
  return token.slice(last + 1);
};

const tokens = (text: string): string[] => text.split(/\s+/).filter(Boolean);

interface ClassList {
  /** Every class the attribute can give, in any branch of a condition. */
  any: string[];
  /** The classes it always gives: its literal, or a template's fixed text. */
  always: string[];
}

const classListOf = (value: ts.JsxAttributeValue): ClassList => {
  const any: string[] = [];
  const always: string[] = [];
  const gather = (node: ts.Node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) any.push(...tokens(node.text));
    else if (ts.isTemplateExpression(node)) {
      any.push(...tokens(node.head.text));
      node.templateSpans.forEach((span) => {
        gather(span.expression);
        any.push(...tokens(span.literal.text));
      });
    } else ts.forEachChild(node, gather);
  };
  gather(value);
  const fixed = ts.isJsxExpression(value) ? value.expression : value;
  if (fixed && (ts.isStringLiteral(fixed) || ts.isNoSubstitutionTemplateLiteral(fixed))) always.push(...tokens(fixed.text));
  else if (fixed && ts.isTemplateExpression(fixed)) {
    always.push(...tokens(fixed.head.text));
    fixed.templateSpans.forEach((span) => always.push(...tokens(span.literal.text)));
  }
  return { any, always };
};

interface ScrollBox {
  /** The phase it belongs to: its file in a retrospective, its function in a health check. */
  phase: string;
  line: number;
  positioned: boolean;
}

const scrollBoxesIn = (root: ts.Node, source: ts.SourceFile, phase: string): ScrollBox[] => {
  const boxes: ScrollBox[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      for (const attribute of node.attributes.properties) {
        if (!ts.isJsxAttribute(attribute) || attribute.name.getText(source) !== 'className' || !attribute.initializer) continue;
        const classes = classListOf(attribute.initializer);
        if (!classes.any.some((token) => SCROLLS.test(utilityOf(token)))) continue;
        boxes.push({
          phase,
          line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
          positioned: classes.always.some((token) => POSITIONED.has(token)),
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(root);
  return boxes;
};

/** A retrospective's phases: one component each (`components/session/*Phase.tsx`). */
const retroScrollBoxes = (): ScrollBox[] =>
  readdirSync(RETRO_PHASES)
    .filter((file) => file.endsWith('Phase.tsx'))
    .sort()
    .flatMap((file) => {
      const path = join(RETRO_PHASES, file);
      const source = sourceOf(path);
      return scrollBoxesIn(source, source, basename(file, '.tsx'));
    });

/** A health check's phases: the functions its phase scroller calls (`session.phase === 'CLOSE' && renderClose()`). */
const healthCheckScrollBoxes = (): ScrollBox[] => {
  const source = sourceOf(HEALTH_CHECK);
  const phaseFunctions: string[] = [];
  const findCalls = (node: ts.Node) => {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
      ts.isBinaryExpression(node.left) &&
      node.left.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
      node.left.left.getText(source) === 'session.phase' &&
      ts.isCallExpression(node.right) &&
      ts.isIdentifier(node.right.expression)
    ) {
      phaseFunctions.push(node.right.expression.text);
    }
    ts.forEachChild(node, findCalls);
  };
  findCalls(source);
  const declarations = new Map<string, ts.Node>();
  const findDeclarations = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && phaseFunctions.includes(node.name.text)) {
      declarations.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, findDeclarations);
  };
  findDeclarations(source);
  return phaseFunctions.flatMap((name) => {
    const declaration = declarations.get(name);
    if (!declaration) throw new Error(`HealthCheckSession.tsx calls ${name}() for a phase, and declares no such function`);
    return scrollBoxesIn(declaration, source, name);
  });
};

describe('a phase that scrolls a box of its own makes that box relative', () => {
  const boxes = [...retroScrollBoxes(), ...healthCheckScrollBoxes()];
  const where = (box: ScrollBox) => `${box.phase} (line ${box.line})`;

  it('finds the phases that scroll on their own, in both session types', () => {
    // The Close step of each, which holds the follow-up actions' Jira
    // controls, and the health check's Review, which holds its actions' own.
    expect(boxes.map((box) => box.phase)).toEqual(
      expect.arrayContaining(['ClosePhase', 'DiscussPhase', 'WelcomePhase', 'renderReview', 'renderClose'])
    );
  });

  it('positions every one of them, so that nothing in it scrolls the page around it', () => {
    expect(boxes.filter((box) => !box.positioned).map(where)).toEqual([]);
  });
});
