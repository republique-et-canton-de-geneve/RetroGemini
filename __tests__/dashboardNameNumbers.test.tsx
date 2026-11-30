import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LanguageProvider from '../i18n/LanguageProvider';
import Dashboard from '../components/Dashboard';
import { dataService } from '../services/dataService';
import type { RetroSession, Team, User } from '../types';

/**
 * "Start New Retrospective" proposes the next name from the last one (46.0).
 * When that name holds several numbers, the dialog shows it with each number
 * as a toggle: pressed, it goes up by one. The choice is stored on the new
 * retro, so the next dialog opens on it.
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

const retro = (name: string, nameIncrements?: boolean[]): RetroSession => ({
  id: 'r1', teamId: 'team-1', name, date: '11/16/2026', status: 'CLOSED', phase: 'CLOSE', icebreakerQuestion: '', columns: [],
  templateLanguage: 'en',
  ...(nameIncrements ? { nameIncrements } : {}),
  settings: { isAnonymous: false, maxVotes: 5, oneVotePerTicket: false, revealBrainstorm: true, revealHappiness: false, revealRoti: false, timerSeconds: 0, timerRunning: false, timerInitial: 0 },
  tickets: [], groups: [], actions: [], happiness: {}, roti: {}, finishedUsers: []
});

const renderDashboard = (retrospectives: RetroSession[]) => {
  const team: Team = { id: 'team-1', name: 'AFC', passwordHash: 'hash', members: [facilitator], customTemplates: [], retrospectives, globalActions: [] };
  render(
    <LanguageProvider initialLanguage="en">
      <Dashboard team={team} currentUser={facilitator} onOpenSession={vi.fn()} onOpenHealthCheck={vi.fn()} onRefresh={vi.fn()} initialTab="ACTIONS" />
    </LanguageProvider>
  );
  fireEvent.click(screen.getByRole('button', { name: /New Retrospective$/ }));
  return screen.getByRole('dialog');
};

const nameField = () => document.getElementById('new-retro-name') as HTMLInputElement;
const numbers = (dialog: HTMLElement) => within(within(dialog).getByRole('group', { name: 'Numbers to increment' })).getAllByRole('button');

describe('Start New Retrospective — the numbers that go up', () => {
  beforeEach(() => {
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({}) }) as never;
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('shows the last name with a toggle per number, the last one pressed by default', () => {
    const dialog = renderDashboard([retro('AFC R&S 3/7 2703-Sprint 189')]);

    expect(nameField().value).toBe('AFC R&S 3/7 2703-Sprint 190');
    const toggles = numbers(dialog);
    expect(toggles.map((toggle) => toggle.textContent?.replace('arrow_upward', ''))).toEqual(['3', '7', '2703', '189']);
    expect(toggles.map((toggle) => toggle.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'false', 'true']);
    // Two numbers can read the same ("7/7"): the name says which one it is.
    expect(toggles[1]).toHaveAccessibleName('7 (number 2 of 4)');
  });

  it('rebuilds the name as numbers are pressed, and stores the choice on the new retro', () => {
    const dialog = renderDashboard([retro('AFC R&S 3/7 2703-Sprint 189')]);

    fireEvent.click(numbers(dialog)[0]);
    expect(nameField().value).toBe('AFC R&S 4/7 2703-Sprint 190');
    expect(numbers(dialog)[0]).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(within(dialog).getByTestId('retro-template-start_stop_continue'));
    expect(dataService.createSession).toHaveBeenCalledWith(
      'team-1',
      'AFC R&S 4/7 2703-Sprint 190',
      expect.any(Array),
      expect.objectContaining({ nameIncrements: [true, false, false, true] })
    );
  });

  // A name the facilitator typed is theirs: the toggles then only choose what
  // goes up next time, as the language switch leaves a typed name alone
  // (red team, PR #582).
  it('leaves a typed name alone, and still keeps the choice for next time', () => {
    const dialog = renderDashboard([retro('AFC R&S 7/7 2703-Sprint 193')]);
    fireEvent.change(nameField(), { target: { value: 'AFC R&S 1/7 2704-Sprint 194' } });

    fireEvent.click(numbers(dialog)[0]);
    expect(nameField().value).toBe('AFC R&S 1/7 2704-Sprint 194');
    expect(numbers(dialog)[0]).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(within(dialog).getByTestId('retro-template-start_stop_continue'));
    expect(dataService.createSession).toHaveBeenCalledWith(
      'team-1',
      'AFC R&S 1/7 2704-Sprint 194',
      expect.any(Array),
      expect.objectContaining({ nameIncrements: [true, false, false, true] })
    );
  });

  it('opens on the choice stored on the last retro', () => {
    renderDashboard([retro('AFC R&S 4/7 2703-Sprint 190', [true, false, false, true])]);
    expect(nameField().value).toBe('AFC R&S 5/7 2703-Sprint 191');
  });

  it('stores no choice when the name started has another shape', () => {
    const dialog = renderDashboard([retro('AFC R&S 3/7 2703-Sprint 189')]);
    fireEvent.change(nameField(), { target: { value: 'Release 2704 kick-off' } });
    fireEvent.click(within(dialog).getByTestId('retro-template-start_stop_continue'));

    const options = vi.mocked(dataService.createSession).mock.calls[0][3];
    expect(options).not.toHaveProperty('nameIncrements');
  });

  it('asks nothing for a name with one number, or none', () => {
    const dialog = renderDashboard([retro('Sprint 12')]);
    expect(nameField().value).toBe('Sprint 13');
    expect(within(dialog).queryByRole('group', { name: 'Numbers to increment' })).toBeNull();
  });
});
