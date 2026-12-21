import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Dashboard from '../components/Dashboard';
import type { HealthCheckSession, RetroSession, Team, User } from '../types';
import { effectivePair } from './helpers/tailwindTheme';

/**
 * The Dashboard's Members tab says how many kudos each member received across
 * the team's sessions, retrospectives and health checks alike
 * (docs/agents/session-tools.md), and nothing for a member who received none,
 * so a team that never gave kudos sees its list as before.
 */

vi.mock('../services/dataService', () => ({
  dataService: {
    getHealthCheckTemplates: vi.fn(() => []),
    deleteCustomTemplate: vi.fn(),
    renameTeam: vi.fn(),
    getAuthenticatedPassword: vi.fn(() => 'pw'),
    getSessionToken: vi.fn(() => 'token')
  }
}));

const facilitator: User = { id: 'fac-1', name: 'Facilitator', color: 'bg-indigo-500', role: 'facilitator' };
const alice: User = { id: 'mem-1', name: 'Alice', color: 'bg-emerald-500', role: 'participant' };
const bob: User = { id: 'mem-2', name: 'Bob', color: 'bg-amber-500', role: 'participant' };

const kudos = (id: string, fromId: string, toId: string) => ({ id, kind: 'thanks' as const, fromId, toId, createdAt: 1 });

const retro = (id: string, extra: Partial<RetroSession>): RetroSession => ({
  id,
  teamId: 'team-1',
  name: `Sprint ${id}`,
  date: '6/1/2026',
  status: 'CLOSED',
  phase: 'CLOSE',
  icebreakerQuestion: '',
  columns: [],
  settings: {
    isAnonymous: false,
    maxVotes: 5,
    oneVotePerTicket: false,
    revealBrainstorm: true,
    revealHappiness: false,
    revealRoti: false,
    timerSeconds: 0,
    timerRunning: false,
    timerInitial: 0
  },
  tickets: [],
  groups: [],
  actions: [],
  happiness: {},
  roti: {},
  finishedUsers: [],
  ...extra
});

const healthCheck = (extra: Partial<HealthCheckSession>): HealthCheckSession => ({
  id: 'hc-1',
  teamId: 'team-1',
  name: 'Q4 health',
  date: '6/1/2026',
  status: 'CLOSED',
  phase: 'CLOSE',
  templateId: 'team_health_en',
  templateName: 'Team health',
  dimensions: [],
  settings: { isAnonymous: false, revealRoti: false },
  ratings: {},
  actions: [],
  roti: {},
  finishedUsers: [],
  ...extra
});

const team = (): Team => ({
  id: 'team-1',
  name: 'Coffee Team',
  passwordHash: 'hash',
  members: [facilitator, alice, bob],
  customTemplates: [],
  retrospectives: [
    retro('r1', { kudos: [kudos('k1', 'fac-1', 'mem-1'), kudos('k2', 'mem-2', 'mem-1')] }),
    // An anonymous session's kudos count too: the count names no sender.
    retro('r2', {
      settings: { ...retro('x', {}).settings, isAnonymous: true },
      // A kudos to oneself and an entry that is not one count for nobody.
      kudos: [kudos('k3', 'mem-2', 'mem-1'), kudos('k4', 'mem-1', 'mem-1'), { broken: true } as never]
    })
  ],
  healthChecks: [healthCheck({ kudos: [kudos('k5', 'mem-1', 'fac-1')] })],
  globalActions: []
});

const cardOf = (name: string) => screen.getByText(name, { selector: 'span' }).closest('div.p-4') as HTMLElement;

describe('the kudos each member received, on the Members tab', () => {
  beforeEach(() => {
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({}) }) as never;
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('counts them across the retrospectives and the health checks, and says nothing for none', () => {
    render(
      <Dashboard team={team()} currentUser={facilitator} onOpenSession={vi.fn()} onOpenHealthCheck={vi.fn()} onRefresh={vi.fn()} initialTab="MEMBERS" />
    );
    expect(within(cardOf('Alice')).getByText('3 kudos received')).toBeInTheDocument();
    expect(within(cardOf('Facilitator')).getByText('1 kudos received')).toBeInTheDocument();
    expect(within(cardOf('Bob')).queryByText(/kudos received/)).toBeNull();
    const pair = effectivePair(within(cardOf('Alice')).getByText('3 kudos received'));
    expect(pair.ratio, `${pair.fg} on ${pair.bg}`).toBeGreaterThanOrEqual(4.5);
  });

  // Kudos go to any member of the team, in the session or not: the count is
  // by id, whoever took part.
  it('counts a kudos a member received in a session they were not in', () => {
    const cleo: User = { id: 'mem-3', name: 'Cleo', color: 'bg-rose-500', role: 'participant' };
    const absent = {
      ...team(),
      members: [facilitator, alice, bob, cleo],
      retrospectives: [retro('r1', { participants: [facilitator, alice], kudos: [kudos('k1', 'mem-1', 'mem-3')] })],
      healthChecks: [healthCheck({ participants: [facilitator, bob], kudos: [kudos('k2', 'fac-1', 'mem-3')] })]
    };
    render(
      <Dashboard team={absent} currentUser={facilitator} onOpenSession={vi.fn()} onOpenHealthCheck={vi.fn()} onRefresh={vi.fn()} initialTab="MEMBERS" />
    );
    expect(within(cardOf('Cleo')).getByText('2 kudos received')).toBeInTheDocument();
    expect(within(cardOf('Alice')).queryByText(/kudos received/)).toBeNull();
  });

  // docs/agents/offline.md, rule 5: the icon rule of index.css is unlayered, so
  // a plain size class on an icon does nothing and the glyph stays 24px beside
  // the 12px count.
  it('sizes the count’s icon with the important modifier, which beats the icon font’s own 24px', () => {
    render(
      <Dashboard team={team()} currentUser={facilitator} onOpenSession={vi.fn()} onOpenHealthCheck={vi.fn()} onRefresh={vi.fn()} initialTab="MEMBERS" />
    );
    const icon = within(within(cardOf('Alice')).getByTestId('member-kudos-count')).getByText('celebration');
    expect(icon).toHaveClass('material-symbols-outlined', 'text-sm!', 'leading-none');
    expect(icon).not.toHaveClass('text-sm');
    expect(icon).toHaveAttribute('aria-hidden', 'true');
  });
});
