import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LanguageProvider from '../i18n/LanguageProvider';
import InsightsTab from '../components/dashboard/insights/InsightsTab';
import { AXIS_LINE, AXIS_TEXT, BAR_LOOK, SERIES_LOOK, WORD_BAR } from '../components/dashboard/insights/insightsLook';
import { effectivePair, tokenContrast } from './helpers/tailwindTheme';
import { insightsTeam, NOW } from './helpers/insightsFixture';

/**
 * The Insights tab's colours, measured rather than judged by eye: every mark
 * of a chart clears 3:1 on the white card (WCAG 1.4.11), every text 4.5:1
 * where it lands (1.4.3), the tables and the sr-only words included.
 */

const TEXT = 4.5;
const GRAPHIC = 3;

/** The colour token a class list paints with a prefix (`stroke-`, `fill-`, `bg-`): `'indigo-600'`. */
const tokenOf = (classes: string, prefix: string): string => {
  const token = classes
    .split(/\s+/)
    .find((name) => name.startsWith(prefix) && /^[a-z]+-\d{2,3}$|^white$/.test(name.slice(prefix.length)));
  if (!token) throw new Error(`no ${prefix} colour in "${classes}"`);
  return token.slice(prefix.length);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the marks of the charts', () => {
  it('clear 3:1 on the white card, each series and the baseline', () => {
    for (const kind of ['retro', 'healthCheck'] as const) {
      expect(tokenContrast(tokenOf(SERIES_LOOK[kind].line, 'stroke-'), 'white'), kind).toBeGreaterThanOrEqual(GRAPHIC);
      expect(tokenContrast(tokenOf(SERIES_LOOK[kind].mark, 'fill-'), 'white'), kind).toBeGreaterThanOrEqual(GRAPHIC);
    }
    expect(tokenContrast(tokenOf(BAR_LOOK.created, 'fill-'), 'white')).toBeGreaterThanOrEqual(GRAPHIC);
    expect(tokenContrast(tokenOf(BAR_LOOK.closed, 'stroke-'), 'white')).toBeGreaterThanOrEqual(GRAPHIC);
    expect(tokenContrast(tokenOf(BAR_LOOK.closedThin, 'fill-'), 'white')).toBeGreaterThanOrEqual(GRAPHIC);
    expect(tokenContrast(tokenOf(AXIS_LINE, 'stroke-'), 'white')).toBeGreaterThanOrEqual(GRAPHIC);
    expect(tokenContrast(tokenOf(WORD_BAR, 'bg-'), 'white')).toBeGreaterThanOrEqual(GRAPHIC);
  });

  it('tell the two series apart by more than their colour', () => {
    expect(SERIES_LOOK.retro.dash).toBeUndefined();
    expect(SERIES_LOOK.healthCheck.dash).toBeTruthy();
    // A closed bar is outlined, a created one solid.
    expect(BAR_LOOK.closed).toMatch(/\bstroke-/);
    expect(BAR_LOOK.created).not.toMatch(/\bstroke-/);
  });

  it('write their axes in a text colour, never in a series colour', () => {
    expect(tokenContrast(tokenOf(AXIS_TEXT, 'fill-'), 'white')).toBeGreaterThanOrEqual(TEXT);
    expect(tokenOf(AXIS_TEXT, 'fill-')).toMatch(/^slate-/);
  });
});

describe('the words of the tab', () => {
  it('clear 4.5:1 wherever they land, with every table open', () => {
    const { container } = render(
      <LanguageProvider initialLanguage="en">
        <InsightsTab team={insightsTeam()} />
      </LanguageProvider>
    );
    for (const toggle of screen.getAllByRole('button', { name: 'Show as a table' })) fireEvent.click(toggle);

    const texts = [...container.querySelectorAll('*')].filter(
      (element) =>
        !(element instanceof SVGElement) &&
        [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())
    );
    expect(texts.length).toBeGreaterThan(80);
    for (const element of texts) {
      const pair = effectivePair(element);
      expect(pair.ratio, `“${element.textContent}”: ${pair.fg} on ${pair.bg}`).toBeGreaterThanOrEqual(TEXT);
    }
  });
});
