import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import Dashboard from '../components/Dashboard';
import { HealthCheckSession, RetroSession, Team, User } from '../types';

/**
 * A team record whose sessions miss a list, or hold an entry that is not an
 * object in one, as a record stored before the session persist routes
 * checked their lists could (docs/agents/data-persistence.md → *Session
 * persists*). The Dashboard's own body read those lists without a check on
 * every render, so one such session showed the error fallback in place of the
 * whole Dashboard, for every member, and its delete button with it. Rendered
 * here without a boundary: in the unit tests a boundary lets the error
 * through anyway.
 */
vi.mock('../services/dataService', () => ({
  dataService: {
    getHealthCheckTemplates: vi.fn(() => []),
    addGlobalAction: vi.fn(),
    toggleGlobalAction: vi.fn(),
    updateGlobalAction: vi.fn(),
    setActionImpactRatingEnabled: vi.fn(),
    updateMember: vi.fn(),
    removeMember: vi.fn(),
    updateSessionName: vi.fn(),
    updateHealthCheckName: vi.fn(),
    createSession: vi.fn(),
    saveTemplate: vi.fn(),
    deleteTeam: vi.fn(),
    deleteRetrospective: vi.fn(),
    createHealthCheckSession: vi.fn(),
    deleteHealthCheck: vi.fn(),
    saveHealthCheckTemplate: vi.fn(),
    deleteHealthCheckTemplate: vi.fn(),
    changeTeamPassword: vi.fn(),
    renameTeam: vi.fn(),
    getTeam: vi.fn(),
    getAuthenticatedPassword: vi.fn(() => 'pw')
  }
}));

const facilitator: User = { id: 'fac-1', name: 'Facilitator', color: 'bg-indigo-500', role: 'facilitator' };

// What a stored session may hold, whatever the types say.
const loose = <T,>(value: Record<string, unknown>): T => value as unknown as T;

const team = (): Team => ({
  id: 'team-1',
  name: 'Test Team',
  passwordHash: 'hash',
  members: [facilitator],
  customTemplates: [],
  globalActions: [null as never, { id: 'g1', text: 'Team action', assigneeId: null, done: false, type: 'new', proposalVotes: {} }],
  retrospectives: [
    // No list at all: what one POST of `{ name }` used to store.
    loose<RetroSession>({ id: 'r-bare', teamId: 'team-1', name: 'Planted retro', date: '10.01.2026', status: 'IN_PROGRESS', phase: 'BRAINSTORM' }),
    // Entries that are not objects, and an action pointing at a card.
    loose<RetroSession>({
      id: 'r-nulls', teamId: 'team-1', name: 'Sprint 3', date: '09.01.2026', status: 'CLOSED', phase: 'CLOSE',
      settings: {}, roti: {}, columns: [], groups: [null], tickets: [null, { id: 't1', text: 'The card' }],
      actions: [null, { id: 'a1', text: 'Fix the build', assigneeId: null, done: false, type: 'new', proposalVotes: {}, linkedTicketId: 't1' }]
    })
  ],
  healthChecks: [
    loose<HealthCheckSession>({ id: 'h-bare', teamId: 'team-1', name: 'Planted check', date: '08.01.2026', status: 'IN_PROGRESS', phase: 'SURVEY', templateId: 'team_health_en', templateName: 'Team Health' }),
    loose<HealthCheckSession>({
      id: 'h-nulls', teamId: 'team-1', name: 'Health 2', date: '07.01.2026', status: 'CLOSED', phase: 'CLOSE', templateId: 'team_health_en', templateName: 'Team Health',
      dimensions: [null, { id: 'd1', name: 'Fun' }], ratings: { p1: null, p2: { d1: { rating: 4 } } }, actions: [null]
    })
  ]
});

const renderDashboard = (initialTab: 'ACTIONS' | 'RETROS' | 'HEALTH_CHECKS') =>
  render(
    <Dashboard
      team={team()}
      currentUser={facilitator}
      onOpenSession={vi.fn()}
      onOpenHealthCheck={vi.fn()}
      onRefresh={vi.fn()}
      initialTab={initialTab}
    />
  );

describe('the Dashboard, over sessions that miss a list or hold an entry that is not an object', () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ enabled: false }) }) as never;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('lists every readable action, with the card it answers', () => {
    renderDashboard('ACTIONS');
    expect(screen.getByDisplayValue('Team action')).toBeTruthy();
    expect(screen.getByDisplayValue('Fix the build')).toBeTruthy();
    expect(screen.getByText('Re: The card')).toBeTruthy();
  });

  it('still offers to delete the malformed retrospective', () => {
    renderDashboard('RETROS');
    expect(screen.getByText('Planted retro')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Delete retrospective' })).toHaveLength(2);
  });

  it('still shows the health checks, and offers to delete the malformed one', () => {
    renderDashboard('HEALTH_CHECKS');
    expect(screen.getAllByText('Planted check').length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Delete health check' })).toHaveLength(2);
  });
});
