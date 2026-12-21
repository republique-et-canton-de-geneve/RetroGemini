import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Dashboard from '../components/Dashboard';
import type { Team, User } from '../types';
import {
  HEALTH_CHECK_DIMENSION_DESCRIPTION_MAX_LENGTH,
  HEALTH_CHECK_DIMENSION_NAME_MAX_LENGTH,
  HEALTH_CHECK_TEMPLATE_MAX_DIMENSIONS,
  HEALTH_CHECK_TEMPLATE_NAME_MAX_LENGTH
} from '../utils/healthCheckTemplate.js';

/**
 * The health-check template editor says the limits the save route stores
 * with (utils/healthCheckTemplate.js) before anything is sent. Without them
 * the fields took any length and the list any number of dimensions, and what
 * the route cut showed up only after a reload.
 */

vi.mock('../services/dataService', async () => {
  const actual = await vi.importActual<typeof import('../services/dataService')>('../services/dataService');
  return {
    TEAM_DELETE_FAILED: actual.TEAM_DELETE_FAILED,
    dataService: {
      getHealthCheckTemplates: vi.fn(() => []),
      saveHealthCheckTemplate: vi.fn(),
      getAuthenticatedPassword: vi.fn(() => 'pw'),
      getSessionToken: vi.fn(() => 'token')
    }
  };
});

const facilitator: User = { id: 'fac-1', name: 'Facilitator', color: 'bg-indigo-500', role: 'facilitator' };
const team: Team = {
  id: 'team-1',
  name: 'Produit',
  passwordHash: 'hash',
  members: [facilitator],
  customTemplates: [],
  retrospectives: [],
  globalActions: []
};

const openEditor = () => {
  render(
    <Dashboard
      team={team}
      currentUser={facilitator}
      onOpenSession={vi.fn()}
      onOpenHealthCheck={vi.fn()}
      onRefresh={vi.fn()}
      onDeleteTeam={vi.fn()}
      initialTab="SETTINGS"
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Create Health Check Template' }));
  return screen.getByRole('dialog', { name: 'Create Template' });
};

describe('Dashboard — the health-check template editor’s limits', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('gives each field the length the route stores', () => {
    const dialog = openEditor();

    expect(within(dialog).getByLabelText('Template Name')).toHaveAttribute('maxLength', String(HEALTH_CHECK_TEMPLATE_NAME_MAX_LENGTH));
    expect(within(dialog).getByPlaceholderText('Dimension name')).toHaveAttribute('maxLength', String(HEALTH_CHECK_DIMENSION_NAME_MAX_LENGTH));
    for (const placeholder of [/^Good description/, /^Bad description/]) {
      expect(within(dialog).getByPlaceholderText(placeholder)).toHaveAttribute('maxLength', String(HEALTH_CHECK_DIMENSION_DESCRIPTION_MAX_LENGTH));
    }
  });

  it('stops adding dimensions at the limit, and says why', () => {
    const dialog = openEditor();
    const add = within(dialog).getByRole('button', { name: 'Add Dimension' });

    expect(within(dialog).queryByText(/at most/)).toBeNull();
    for (let added = 1; added < HEALTH_CHECK_TEMPLATE_MAX_DIMENSIONS; added += 1) fireEvent.click(add);

    expect(within(dialog).getAllByPlaceholderText('Dimension name')).toHaveLength(HEALTH_CHECK_TEMPLATE_MAX_DIMENSIONS);
    expect(add).toBeDisabled();
    expect(within(dialog).getByText(`A template holds at most ${HEALTH_CHECK_TEMPLATE_MAX_DIMENSIONS} dimensions.`)).toBeInTheDocument();
    fireEvent.click(add);
    expect(within(dialog).getAllByPlaceholderText('Dimension name')).toHaveLength(HEALTH_CHECK_TEMPLATE_MAX_DIMENSIONS);
  });
});
