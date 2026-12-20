import React from 'react';
import { readFileSync } from 'fs';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import SessionExportPanel from '../components/sessionExport/SessionExportPanel';
import { EXPORT_BUTTON, EXPORT_PANEL } from '../components/sessionExport/exportLook';
import { forgetSummaryMailAvailability } from '../components/sessionExport/useSummaryMailAvailable';
import { CARD, DIALOG_PANEL, SECONDARY_BUTTON } from '../components/dashboard/dashboardLook';
import { effectivePair } from './helpers/tailwindTheme';
import type { RetroSession, Team, User } from '../types';

/**
 * The look of the export (*The look*, docs/agents/look.md): the dashboard's
 * recipes on the light screens, their measured twin on the Close step's dark
 * screen, and a print view that prints the summary alone, dark on white,
 * never cut inside an item.
 */

vi.mock('../services/dataService', () => ({
  dataService: { getTeam: vi.fn(() => null) }
}));

vi.mock('../services/sessionSummaryMail', () => ({
  summaryMailAvailable: vi.fn(async () => true),
  sendSummaryMail: vi.fn()
}));

const facilitator: User = { id: 'ada', name: 'Ada', color: 'bg-indigo-500', role: 'facilitator' };

const team = {
  id: 'team-1',
  name: 'Platform',
  members: [{ ...facilitator, email: 'ada@example.org' }],
  retrospectives: [],
  globalActions: []
} as unknown as Team;

const session = {
  id: 'retro-1',
  teamId: 'team-1',
  name: 'Sprint 42',
  date: '20/12/2026',
  status: 'IN_PROGRESS',
  phase: 'CLOSE',
  participants: [facilitator],
  columns: [],
  settings: { isAnonymous: false, revealRoti: false },
  tickets: [],
  groups: [],
  actions: [],
  roti: {}
} as unknown as RetroSession;

/** The panel where the screen draws it: on the Close step's slate-900 page, or the Review step's slate-50. */
const renderOn = (tone: 'light' | 'dark') =>
  render(
    <div className={tone === 'dark' ? 'bg-slate-900 text-white' : 'bg-slate-50'}>
      <SessionExportPanel kind="retrospective" session={session} team={team} currentUser={facilitator} isFacilitator tone={tone} />
    </div>
  );

beforeEach(() => forgetSummaryMailAvailability());
afterEach(() => vi.restoreAllMocks());

describe('the export panel', () => {
  it.each(['light', 'dark'] as const)('reads at 4.5:1 or more on the %s screen, title, hint and every control', async (tone) => {
    renderOn(tone);
    const panel = screen.getByRole('region', { name: 'Share the results' });
    await within(panel).findByRole('button', { name: 'Send by e-mail' });
    const texts = [
      within(panel).getByRole('heading', { name: 'Share the results' }),
      within(panel).getByText('Download this summary, print it or save it as a PDF.'),
      ...within(panel).getAllByRole('button')
    ];
    expect(texts).toHaveLength(6);
    for (const element of texts) expect(effectivePair(element).ratio).toBeGreaterThanOrEqual(4.5);
  });

  it('is a dashboard card with its secondary buttons on a light screen', () => {
    expect(EXPORT_PANEL.light).toContain(CARD);
    expect(EXPORT_BUTTON.light).toContain(SECONDARY_BUTTON);
  });

  it('keeps the dark screen’s own card, so the exit stays the one white button there', async () => {
    renderOn('dark');
    const panel = screen.getByRole('region', { name: 'Share the results' });
    expect(panel).toHaveClass('bg-slate-800', 'border-slate-700');
    for (const button of await within(panel).findAllByRole('button')) {
      expect(button).toHaveClass('bg-slate-800', 'text-white');
      expect(button).not.toHaveClass('bg-white');
    }
  });
});

describe('the e-mail dialog', () => {
  it('is a dashboard dialog, its boxes in the brand colour, its rows readable', async () => {
    renderOn('dark');
    fireEvent.click(await screen.findByRole('button', { name: 'Send by e-mail' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.className).toContain(DIALOG_PANEL);
    // Light text of the dark page must not leak into the white dialog.
    expect(dialog).toHaveClass('text-slate-900');
    const box = within(dialog).getByRole('checkbox', { name: 'Ada (ada@example.org)' });
    expect(box).toHaveClass('accent-indigo-600');
    expect(effectivePair(box.closest('label')!).ratio).toBeGreaterThanOrEqual(4.5);
    expect(effectivePair(within(dialog).getByText(/Each member ticked below/)).ratio).toBeGreaterThanOrEqual(4.5);
  });
});

describe('the print stylesheet', () => {
  const css = readFileSync(join(__dirname, '..', 'index.css'), 'utf8');
  const printBlock = (() => {
    const start = css.indexOf('@media print');
    expect(start).toBeGreaterThan(-1);
    let depth = 0;
    let end = css.indexOf('{', start);
    for (let index = end; index < css.length; index += 1) {
      if (css[index] === '{') depth += 1;
      else if (css[index] === '}') {
        depth -= 1;
        if (depth === 0) {
          end = index;
          break;
        }
      }
    }
    return css.slice(start, end + 1);
  })();

  it('never draws the print view on screen', () => {
    expect(css.slice(0, css.indexOf('@media print'))).toMatch(/\.print-summary\s*\{\s*display:\s*none;\s*\}/);
  });

  it('prints the summary alone, dark on white, never cut inside an item, only while it prints', () => {
    expect(printBlock).toMatch(/body\.printing-summary\s*>\s*:not\(\.print-summary\)\s*\{\s*display:\s*none\s*!important;/);
    expect(printBlock).toMatch(/body\.printing-summary\s*>\s*\.print-summary\s*\{[^}]*display:\s*block;[^}]*color:\s*var\(--color-slate-900\);[^}]*background:\s*#fff;/);
    expect(printBlock).toMatch(/\.print-summary li,\s*\.print-summary p\s*\{\s*break-inside:\s*avoid;/);
    // Any other page prints as it always did: every rule is scoped to the summary's print.
    for (const selector of printBlock.slice(printBlock.indexOf('{') + 1).split('}').map((rule) => rule.split('{')[0].trim()).filter(Boolean)) {
      expect(selector).toMatch(/printing-summary|print-summary/);
    }
  });
});
