import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LanguageProvider from '../i18n/LanguageProvider';
import Dashboard from '../components/Dashboard';
import { dataService } from '../services/dataService';
import type { Language } from '../i18n/languages';
import type { RetroSession, Team, User } from '../types';

/**
 * The opening question chosen as the retrospective is created
 * (docs/agents/mood.md): the "Start New Retrospective" dialog offers it among
 * the new session's settings, on the sprint question each time it opens, the
 * default the owner's brief names: a question chosen once for one
 * retrospective is not carried into the next. An open board has no Welcome
 * step, and the field steps aside for it.
 */

vi.mock('../services/dataService', () => ({
  dataService: {
    getHealthCheckTemplates: vi.fn(() => []),
    createSession: vi.fn(() => ({ id: 'new-retro' })),
    saveTemplate: vi.fn(),
    createHealthCheckSession: vi.fn(() => ({ id: 'new-hc' })),
    getAuthenticatedPassword: vi.fn(() => 'pw'),
    getSessionToken: vi.fn(() => 'token')
  }
}));

const facilitator: User = { id: 'fac-1', name: 'Facilitator', color: 'bg-indigo-500', role: 'facilitator' };

const retro = (id: string, overrides: Partial<RetroSession> = {}, settings: Partial<RetroSession['settings']> = {}): RetroSession => ({
  id,
  teamId: 'team-1',
  name: id,
  date: '6/1/2026',
  status: 'CLOSED',
  phase: 'CLOSE',
  icebreakerQuestion: '',
  columns: [],
  templateLanguage: 'en',
  settings: {
    isAnonymous: false,
    maxVotes: 5,
    oneVotePerTicket: false,
    revealBrainstorm: true,
    revealHappiness: false,
    revealRoti: false,
    timerSeconds: 0,
    timerRunning: false,
    timerInitial: 0,
    ...settings
  },
  tickets: [],
  groups: [],
  actions: [],
  happiness: {},
  roti: {},
  finishedUsers: [],
  ...overrides
});

const buildTeam = (retrospectives: RetroSession[] = []): Team => ({
  id: 'team-1',
  name: 'Coffee Team',
  passwordHash: 'hash',
  members: [facilitator],
  customTemplates: [],
  retrospectives,
  globalActions: []
});

const renderDashboard = (team: Team, language: Language = 'en') =>
  render(
    <LanguageProvider initialLanguage={language}>
      <Dashboard team={team} currentUser={facilitator} onOpenSession={vi.fn()} onOpenHealthCheck={vi.fn()} onRefresh={vi.fn()} initialTab="ACTIONS" />
    </LanguageProvider>
  );

const openDialog = (label: RegExp) => {
  fireEvent.click(screen.getByRole('button', { name: label }));
  return screen.getByRole('dialog');
};

describe('Start New Retrospective — opening question', () => {
  beforeEach(() => {
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({}) }) as never;
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('offers the six questions, the sprint question first, with a hint that says where it can change', () => {
    renderDashboard(buildTeam());
    const dialog = openDialog(/New Retrospective$/);
    const field = within(dialog).getByRole('combobox', { name: 'Opening question' });
    expect(field).toHaveValue('sprint');
    expect(within(field).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Happiness check',
      'Energy level',
      'Psychological safety',
      'Team collaboration',
      'Workload',
      'Confidence'
    ]);
    expect(field).toHaveAccessibleDescription('Asked at the Welcome step, where you can change it until the results are revealed.');
  });

  it('starts the retrospective with the question chosen', () => {
    renderDashboard(buildTeam());
    const dialog = openDialog(/New Retrospective$/);
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Opening question' }), { target: { value: 'confidence' } });
    fireEvent.click(within(dialog).getByTestId('retro-template-start_stop_continue'));
    expect(vi.mocked(dataService.createSession).mock.calls[0][3]).toEqual({ isAnonymous: false, templateLanguage: 'en', moodQuestion: 'confidence' });
  });

  it('starts on the sprint question whatever the latest retrospective asked, and asks it without a setting', () => {
    renderDashboard(buildTeam([retro('r2', {}, { moodQuestion: 'energy' })]));
    const dialog = openDialog(/New Retrospective$/);
    expect(within(dialog).getByRole('combobox', { name: 'Opening question' })).toHaveValue('sprint');
    fireEvent.click(within(dialog).getByTestId('retro-template-start_stop_continue'));
    expect(vi.mocked(dataService.createSession).mock.calls[0][3]).toEqual({ isAnonymous: false, templateLanguage: 'en' });
  });

  it('starts on the sprint question again each time the dialog opens', () => {
    renderDashboard(buildTeam());
    const dialog = openDialog(/New Retrospective$/);
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Opening question' }), { target: { value: 'workload' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close new retrospective dialog' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    const again = openDialog(/New Retrospective$/);
    expect(within(again).getByRole('combobox', { name: 'Opening question' })).toHaveValue('sprint');
  });

  it('steps aside for an open board, which asks no opening question', () => {
    renderDashboard(buildTeam([retro('r2', {}, { moodQuestion: 'energy' })]));
    const dialog = openDialog(/New Retrospective$/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Open board' }));
    expect(within(dialog).queryByRole('combobox', { name: 'Opening question' })).toBeNull();
    fireEvent.click(within(dialog).getByTestId('retro-template-lean_coffee'));
    expect(vi.mocked(dataService.createSession).mock.calls[0][3]).not.toHaveProperty('moodQuestion');
  });

  it('is offered in French', () => {
    renderDashboard(buildTeam(), 'fr');
    const dialog = openDialog(/Nouvelle rétrospective$/);
    const field = within(dialog).getByRole('combobox', { name: "Question d'ouverture" });
    expect(within(field).getByRole('option', { name: 'Charge de travail' })).toBeInTheDocument();
  });
});
