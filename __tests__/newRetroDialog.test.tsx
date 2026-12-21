import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LanguageProvider from '../i18n/LanguageProvider';
import Dashboard from '../components/Dashboard';
import { dataService } from '../services/dataService';
import { getCustomTemplateStarterColumns, getRetroTemplateColumns } from '../i18n/content/retroTemplates';
import type { Language } from '../i18n/languages';
import type { Column, Team, User } from '../types';

/**
 * "Start New Retrospective": choose, then create (docs/agents/content-library.md).
 * A format card only selects its format — the first quick format is chosen as
 * the dialog opens — and the footer's Create button, with the chosen format
 * named beside it, starts the retrospective. Built-in, saved and custom
 * templates all go through that button, and Enter in the session's name
 * submits it too. The dialog's body is its one scroll region.
 */

vi.mock('../services/dataService', () => ({
  dataService: {
    getHealthCheckTemplates: vi.fn(() => []),
    createSession: vi.fn(() => ({ id: 'new-retro' })),
    saveTemplate: vi.fn(),
    getAuthenticatedPassword: vi.fn(() => 'pw'),
    getSessionToken: vi.fn(() => 'token')
  }
}));

const facilitator: User = { id: 'fac-1', name: 'Facilitator', color: 'bg-indigo-500', role: 'facilitator' };

const column = (id: string, title: string): Column => ({
  id, title, color: 'bg-slate-50', border: 'border-slate-300', icon: 'star', text: 'text-slate-700', ring: 'focus:ring-slate-200', customColor: '#64748B',
});

const OUR_COLUMNS = [column('a', 'Wins'), column('b', 'Snags')];

const buildTeam = (overrides: Partial<Team> = {}): Team => ({
  id: 'team-1',
  name: 'Choosers',
  passwordHash: 'hash',
  members: [facilitator],
  customTemplates: [],
  retrospectives: [],
  globalActions: [],
  ...overrides
});

const renderDashboard = (team: Team = buildTeam(), language: Language = 'en') => {
  const onOpenSession = vi.fn();
  const onRefresh = vi.fn();
  render(
    <LanguageProvider initialLanguage={language}>
      <Dashboard
        team={team}
        currentUser={facilitator}
        onOpenSession={onOpenSession}
        onOpenHealthCheck={vi.fn()}
        onRefresh={onRefresh}
      />
    </LanguageProvider>
  );
  return { onOpenSession, onRefresh };
};

// The opener's name carries its icon ligature ("add New Retrospective"), so match on the label's end.
const openDialog = (label = 'New Retrospective') => {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`${label}$`) }));
  return screen.getByRole('dialog');
};

const createButton = (dialog: HTMLElement) => within(dialog).getByTestId('new-retro-create');
const chosenFormat = (dialog: HTMLElement) => within(dialog).getByTestId('new-retro-chosen-format');
const created = () => vi.mocked(dataService.createSession).mock.calls;

describe('Start New Retrospective — choose, then create', () => {
  beforeEach(() => {
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({}) }) as never;
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('opens on the first quick format, named in the footer, which describes the Create button', () => {
    renderDashboard();
    const dialog = openDialog();
    expect(within(dialog).getByRole('radio', { name: 'Start, Stop, Continue' })).toBeChecked();
    expect(chosenFormat(dialog)).toHaveTextContent('Format: Start, Stop, Continue');
    expect(createButton(dialog)).toHaveAccessibleName('Create retrospective');
    expect(createButton(dialog)).toHaveAccessibleDescription('Format: Start, Stop, Continue');
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  });

  it('selects the format clicked and creates nothing until Create is pressed', () => {
    const { onOpenSession, onRefresh } = renderDashboard();
    const dialog = openDialog();

    fireEvent.click(within(dialog).getByTestId('retro-template-sailboat'));
    expect(dataService.createSession).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(within(dialog).getByRole('radio', { name: 'Sailboat' })).toBeChecked();
    expect(within(dialog).getByRole('radio', { name: 'Start, Stop, Continue' })).not.toBeChecked();
    expect(createButton(dialog)).toHaveAccessibleDescription('Format: Sailboat');

    fireEvent.click(createButton(dialog));
    expect(created()).toHaveLength(1);
    expect(created()[0][2]).toEqual(getRetroTemplateColumns('sailboat', 'en'));
    expect(onRefresh).toHaveBeenCalled();
    expect(onOpenSession).toHaveBeenCalledWith('new-retro');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('creates with the chosen format’s columns in the template language, named in that language', () => {
    renderDashboard();
    const dialog = openDialog();
    fireEvent.click(within(dialog).getByTestId('template-language-fr'));
    fireEvent.click(within(dialog).getByTestId('retro-template-sailboat'));

    expect(chosenFormat(dialog)).toHaveTextContent('Format: Voilier');
    expect(within(chosenFormat(dialog)).getByText('Voilier')).toHaveAttribute('lang', 'fr');

    fireEvent.click(createButton(dialog));
    expect(dataService.createSession).toHaveBeenCalledWith(
      'team-1',
      expect.stringMatching(/^Rétrospective /),
      getRetroTemplateColumns('sailboat', 'fr'),
      { isAnonymous: false, templateLanguage: 'fr' }
    );
  });

  it('starts the retrospective with Enter in the session’s name, as a form', async () => {
    const user = userEvent.setup();
    const { onOpenSession } = renderDashboard();
    const dialog = openDialog();
    const name = within(dialog).getByLabelText('Session Name');
    expect(createButton(dialog)).toHaveAttribute('type', 'submit');
    expect(createButton(dialog)).toHaveAttribute('form', (name as HTMLInputElement).form?.id);

    await user.clear(name);
    await user.type(name, 'Planning retro{Enter}');
    expect(dataService.createSession).toHaveBeenCalledWith(
      'team-1',
      'Planning retro',
      getRetroTemplateColumns('start_stop_continue', 'en'),
      { isAnonymous: false, templateLanguage: 'en' }
    );
    expect(onOpenSession).toHaveBeenCalledWith('new-retro');
  });

  it('creates nothing on Enter in the search, nor on a format', async () => {
    const user = userEvent.setup();
    renderDashboard();
    const dialog = openDialog();
    await user.type(within(dialog).getByRole('searchbox', { name: 'Find a template' }), 'sail{Enter}');
    within(dialog).getByRole('radio', { name: 'Sailboat' }).focus();
    await user.keyboard('{Enter}');
    expect(dataService.createSession).not.toHaveBeenCalled();
  });

  it('starts a saved template through the same button, without saving it again', () => {
    renderDashboard(buildTeam({ customTemplates: [{ name: 'Our format', cols: OUR_COLUMNS }] }));
    const dialog = openDialog();

    fireEvent.click(within(dialog).getByTestId('retro-template-saved-0'));
    expect(dataService.createSession).not.toHaveBeenCalled();
    expect(createButton(dialog)).toHaveAccessibleDescription('Format: Our format');

    fireEvent.click(createButton(dialog));
    expect(created()[0][2]).toEqual(OUR_COLUMNS);
    // A copy: the session shares no object with the team's template.
    expect(created()[0][2][0]).not.toBe(OUR_COLUMNS[0]);
    expect(dataService.saveTemplate).not.toHaveBeenCalled();
  });

  it('starts the custom template through the same button, and saves it when it has a name', () => {
    renderDashboard();
    const dialog = openDialog();

    expect(within(dialog).queryByLabelText('Template Name (Optional, to save)')).toBeNull();
    fireEvent.click(within(dialog).getByTestId('retro-template-custom'));
    expect(dataService.createSession).not.toHaveBeenCalled();
    expect(createButton(dialog)).toHaveAccessibleDescription('Format: Custom template');
    // Its editor has no start button of its own any more.
    expect(within(dialog).queryByRole('button', { name: 'Start Retro' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Back' })).toBeNull();

    fireEvent.change(within(dialog).getByLabelText('Template Name (Optional, to save)'), { target: { value: 'Team format' } });
    const columns = within(within(dialog).getByRole('group', { name: 'Columns' })).getAllByRole('textbox');
    fireEvent.change(columns[0], { target: { value: 'Kept' } });
    fireEvent.click(createButton(dialog));

    const [starter, second] = getCustomTemplateStarterColumns('en');
    const expected = [{ ...starter, title: 'Kept' }, second];
    expect(created()[0][2]).toEqual(expected);
    expect(dataService.saveTemplate).toHaveBeenCalledWith('team-1', { name: 'Team format', cols: expected });
  });

  it('does not save a custom template left without a name', () => {
    renderDashboard();
    const dialog = openDialog();
    fireEvent.click(within(dialog).getByTestId('retro-template-custom'));
    fireEvent.click(createButton(dialog));
    expect(created()[0][2]).toEqual(getCustomTemplateStarterColumns('en'));
    expect(dataService.saveTemplate).not.toHaveBeenCalled();
  });

  it('keeps a choice the search hides, says so in the footer, and creates with it', () => {
    renderDashboard();
    const dialog = openDialog();
    fireEvent.click(within(dialog).getByTestId('retro-template-swot'));
    fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Find a template' }), { target: { value: 'sailboat' } });

    expect(within(dialog).queryByTestId('retro-template-swot')).toBeNull();
    expect(chosenFormat(dialog)).toHaveTextContent('Format: SWOT Hidden by the search, still chosen.');
    expect(createButton(dialog)).toHaveAccessibleDescription('Format: SWOT Hidden by the search, still chosen.');

    fireEvent.click(createButton(dialog));
    expect(created()[0][2]).toEqual(getRetroTemplateColumns('swot', 'en'));
  });

  it('closes on Cancel and creates nothing', () => {
    renderDashboard();
    const dialog = openDialog();
    fireEvent.click(within(dialog).getByTestId('retro-template-sailboat'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(dataService.createSession).not.toHaveBeenCalled();
  });

  it('opens afresh each time: a choice made before Cancel is not kept', () => {
    renderDashboard();
    let dialog = openDialog();
    fireEvent.click(within(dialog).getByTestId('retro-template-custom'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    dialog = openDialog();
    expect(within(dialog).getByRole('radio', { name: 'Start, Stop, Continue' })).toBeChecked();
    expect(within(dialog).queryByLabelText('Template Name (Optional, to save)')).toBeNull();
  });

  // A column's pickers are popovers inside the dialog, which mounts afresh on
  // each opening: an Escape meant for one closed the whole dialog and threw
  // the custom template being built away (docs/agents/content-library.md).
  it('closes an open picker on Escape, and only the picker: the custom template being built stays', async () => {
    const user = userEvent.setup();
    renderDashboard();
    const dialog = openDialog();
    await user.click(within(dialog).getByTestId('retro-template-custom'));
    await user.type(within(dialog).getByLabelText('Template Name (Optional, to save)'), 'Team format');

    // The colour picker leaves the focus on its button.
    await user.click(within(dialog).getByRole('button', { name: 'Pick colour for column 1' }));
    expect(within(dialog).getByRole('button', { name: 'Close the colour picker' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(within(dialog).queryByRole('button', { name: 'Close the colour picker' })).toBeNull();

    // The icon picker takes it to its search, and gives it back to its button.
    await user.click(within(dialog).getByRole('button', { name: 'Pick icon for column 1' }));
    expect(within(dialog).getByPlaceholderText('Search icons...')).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(within(dialog).queryByPlaceholderText('Search icons...')).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Pick icon for column 1' })).toHaveFocus();
    expect(within(dialog).getByLabelText('Template Name (Optional, to save)')).toHaveValue('Team format');
    expect(within(dialog).getByRole('radio', { name: 'Custom template' })).toBeChecked();

    // No picker open, Escape closes the dialog, as from anywhere else.
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('scrolls in one box, the body, between a header and a footer that stay put', () => {
    renderDashboard();
    const dialog = openDialog();
    const scrolls = (element: Element) =>
      element.className.toString().split(/\s+/).some(token => /^overflow(?:-y)?-(?:auto|scroll)$/.test(token));
    const boxes = [dialog, ...Array.from(dialog.querySelectorAll('*'))].filter(scrolls);
    const body = within(dialog).getByTestId('new-retro-body');
    expect(boxes).toEqual([body]);
    // The panel lays the three out as a column; only the body may shrink.
    // It takes the screen's height whatever the search leaves in it, so neither moves while one types.
    expect(dialog.className.split(/\s+/)).toEqual(expect.arrayContaining(['flex', 'flex-col', 'h-full', 'max-w-5xl']));
    const [header, middle, footer] = Array.from(dialog.children);
    expect(middle).toBe(body);
    expect(header.className.split(/\s+/)).toContain('shrink-0');
    expect(footer.className.split(/\s+/)).toContain('shrink-0');
    expect(footer).toContainElement(createButton(dialog));
    expect(header).toContainElement(within(dialog).getByRole('heading', { level: 2, name: 'Start New Retrospective' }));
  });

  // A screen too short for the body (a phone held sideways, a laptop at
  // 200 %): the panel scrolls and the footer sticks over its bottom, so a
  // control the keyboard reaches there sat under it, unseen (WCAG 2.4.7,
  // technique C43). A scroll padding taller than the footer keeps it above:
  // about 71px from sm (one row), 95px below (the line, then the buttons).
  it('keeps the control the keyboard reaches above the footer when the panel scrolls on a short screen', () => {
    renderDashboard();
    const dialog = openDialog();
    const footer = Array.from(dialog.children).at(-1)!;
    expect(footer).toContainElement(createButton(dialog));
    expect(footer.className.split(/\s+/)).toEqual(expect.arrayContaining(['[@media(max-height:30rem)]:sticky', '[@media(max-height:30rem)]:bottom-0']));
    expect(dialog.className.split(/\s+/)).toEqual(expect.arrayContaining([
      '[@media(max-height:30rem)]:overflow-y-auto',
      'sm:[@media(max-height:30rem)]:scroll-pb-24',
      'max-sm:[@media(max-height:30rem)]:scroll-pb-36',
    ]));
  });

  it('heads its two columns, the settings and the format', () => {
    renderDashboard();
    const dialog = openDialog();
    expect(within(dialog).getAllByRole('heading', { level: 3 }).map(heading => heading.textContent)).toEqual(['tuneSettings', 'view_columnFormat']);
    expect(within(dialog).getByRole('heading', { level: 3, name: 'Settings' })).toBeInTheDocument();
    expect(within(dialog).getByRole('group', { name: 'Format' })).toBeInTheDocument();
  });

  it('says it in French', () => {
    renderDashboard(buildTeam(), 'fr');
    const dialog = openDialog('Nouvelle rétrospective');
    expect(createButton(dialog)).toHaveAccessibleName('Créer la rétrospective');
    expect(createButton(dialog)).toHaveAccessibleDescription('Format\u00a0: Commencer, Arrêter, Continuer');
    expect(within(dialog).getByRole('heading', { level: 3, name: 'Paramètres' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Annuler' })).toBeInTheDocument();
  });
});
