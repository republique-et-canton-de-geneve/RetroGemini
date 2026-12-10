import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LanguageProvider from '../i18n/LanguageProvider';
import Dashboard from '../components/Dashboard';
import { dataService } from '../services/dataService';
import { createTranslator } from '../i18n/translate';
import type { HealthCheckTemplate, Team, User } from '../types';

/**
 * Both creation dialogs choose who facilitates the new session (51.0,
 * *Session-shared*): the team's facilitator unless a member is named, the
 * same people as the session's own dialog offers. The session then opens
 * driven by that member (`sessionFacilitatorScreens.test.tsx`).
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

const fran: User = { id: 'fac', name: 'Fran', color: 'bg-indigo-500', role: 'facilitator' };
const paul: User = { id: 'par1', name: 'Paul', color: 'bg-rose-500', role: 'participant' };
const pia: User = { id: 'par2', name: 'Pia', color: 'bg-amber-500', role: 'participant' };

const buildTeam = (members: User[] = [fran, pia, paul]): Team => ({
  id: 'team-1',
  name: 'Coffee Team',
  passwordHash: 'hash',
  members,
  customTemplates: [],
  retrospectives: [],
  globalActions: [],
  healthChecks: []
});

const renderDashboard = (team: Team, initialTab: 'RETROS' | 'HEALTH_CHECKS' = 'RETROS') =>
  render(
    <LanguageProvider initialLanguage="en">
      <Dashboard
        team={team}
        currentUser={fran}
        onOpenSession={vi.fn()}
        onOpenHealthCheck={vi.fn()}
        onRefresh={vi.fn()}
        initialTab={initialTab}
      />
    </LanguageProvider>
  );

const openDialog = (label: string) => {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`${label}$`) }));
  return screen.getByRole('dialog');
};

const facilitatorField = (dialog: HTMLElement) =>
  within(dialog).getByRole('combobox', { name: 'Facilitator' }) as HTMLSelectElement;
const optionsOf = (select: HTMLSelectElement) => Array.from(select.options).map((option) => option.textContent);

const template: HealthCheckTemplate = {
  id: 'team_health_en',
  name: 'Team Health Check',
  isDefault: true,
  dimensions: [{ id: 'd', name: 'D', goodDescription: 'g', badDescription: 'b' }]
};

describe('Choosing who facilitates a new session', () => {
  beforeEach(() => {
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({}) }) as never;
    vi.mocked(dataService.getHealthCheckTemplates).mockReturnValue([template]);
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.mocked(dataService.getHealthCheckTemplates).mockReturnValue([]);
  });

  it('starts a retro with the member chosen, the team’s facilitator by default', () => {
    renderDashboard(buildTeam());
    let dialog = openDialog('New Retrospective');
    const field = facilitatorField(dialog);
    expect(field.value).toBe('');
    // The team's members by name, never the team's facilitator twice.
    expect(optionsOf(field)).toEqual(['The team’s facilitator', 'Paul', 'Pia']);
    expect(field).toHaveAccessibleDescription(/handed over or taken back during the session/);

    fireEvent.change(field, { target: { value: 'par2' } });
    fireEvent.click(within(dialog).getByTestId('retro-template-start_stop_continue'));
    expect(vi.mocked(dataService.createSession).mock.calls[0][3]).toMatchObject({ facilitatorId: 'par2' });

    // Opened again, it starts from the team's facilitator, whose retro names nobody.
    dialog = openDialog('New Retrospective');
    expect(facilitatorField(dialog).value).toBe('');
    fireEvent.click(within(dialog).getByTestId('retro-template-start_stop_continue'));
    expect(vi.mocked(dataService.createSession).mock.calls[1][3]).not.toHaveProperty('facilitatorId');
  });

  it('starts a health check with the member chosen', () => {
    renderDashboard(buildTeam(), 'HEALTH_CHECKS');
    const dialog = openDialog(createTranslator('en')('dashboard.healthChecks.start'));
    fireEvent.change(facilitatorField(dialog), { target: { value: 'par1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start Health Check' }));
    expect(vi.mocked(dataService.createHealthCheckSession).mock.calls[0][3]).toEqual({ isAnonymous: false, facilitatorId: 'par1' });
  });

  it('asks nothing of a team with nobody to name', () => {
    renderDashboard(buildTeam([fran]));
    const dialog = openDialog('New Retrospective');
    expect(within(dialog).queryByRole('combobox', { name: 'Facilitator' })).toBeNull();
  });
});
