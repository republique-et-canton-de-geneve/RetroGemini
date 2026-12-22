import React, { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import Dashboard from '../components/Dashboard';
import DashboardAgreementsTab from '../components/dashboard/agreements/DashboardAgreementsTab';
import DashboardTabs from '../components/dashboard/DashboardTabs';
import { dataService } from '../services/dataService';
import type { Team, TeamAgreement, User } from '../types';

/**
 * The Dashboard's Agreements tab (docs/agents/agreements.md): the
 * facilitator adds, edits, archives, restores and deletes — after a
 * confirmation — the team's agreements, each through its route; those in
 * force are numbered, archived ones are listed apart, and an empty team is
 * told what an agreement is.
 */

vi.mock('../services/dataService', () => ({
  dataService: {
    writeAgreements: vi.fn(),
    // What the whole Dashboard reads as it is drawn.
    getHealthCheckTemplates: () => [],
    getAuthenticatedPassword: () => null,
    getSessionToken: () => 'token'
  }
}));
const write = vi.mocked(dataService.writeAgreements);

const team = (agreements: TeamAgreement[] = []): Team => ({
  id: 't1', name: 'Team', passwordHash: '', members: [], customTemplates: [], retrospectives: [], globalActions: [], agreements
});
const agreement = (id: string, extra: Partial<TeamAgreement> = {}): TeamAgreement => ({ id, text: `Rule ${id}`, createdAt: Date.UTC(2026, 11, 1), ...extra });
const three = (archived: string[] = []) => ['a1', 'a2', 'a3'].map((id) => agreement(id, archived.includes(id) ? { archivedAt: 5 } : {}));
// Each agreement of a list: its number as said, or null, and its text.
const numbers = (region: 'In force' | 'Archived') =>
  within(screen.getByRole('region', { name: region })).queryAllByRole('listitem').map((row) => [
    within(row).queryByTestId('agreement-number')?.getAttribute('title') ?? null,
    within(row).getByText(/^Rule/).textContent
  ]);

describe('the Agreements tab', () => {
  beforeEach(() => {
    write.mockReset();
  });

  it('comes right after Actions in the tab strip', () => {
    render(<DashboardTabs activeTab="AGREEMENTS" onChange={() => {}} />);
    const [first, second] = screen.getAllByRole('button');
    expect(first).toHaveAccessibleName('Actions');
    expect(second).toHaveAccessibleName('Agreements');
    expect(screen.getByRole('button', { name: /Agreements/ })).toHaveAttribute('aria-current', 'page');
  });

  it('explains what an agreement is when the team has none, and adds one through its route', async () => {
    write.mockResolvedValue({ ok: true, agreements: [agreement('a1', { text: 'Start on time' })], agreement: agreement('a1', { text: 'Start on time' }) });
    render(<DashboardAgreementsTab team={team()} canEdit onRefresh={vi.fn()} />);
    expect(screen.getByText(/working norms your team commits to/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('New agreement'), { target: { value: 'Start on time' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(screen.getByText('Start on time')).toBeInTheDocument());
    expect(write).toHaveBeenCalledWith('add', { text: 'Start on time' });
    expect(screen.getByLabelText('New agreement')).toHaveValue('');
  });

  it('lists archived agreements apart, and restores one', async () => {
    write.mockResolvedValue({ ok: true, agreements: [agreement('a1'), agreement('a2')] });
    render(<DashboardAgreementsTab team={team([agreement('a1'), agreement('a2', { archivedAt: 5 })])} canEdit onRefresh={vi.fn()} />);
    const archived = screen.getByRole('region', { name: 'Archived' });
    expect(within(archived).getByText('Rule a2')).toBeInTheDocument();
    fireEvent.click(within(archived).getByRole('button', { name: 'Restore the agreement “Rule a2”' }));
    await waitFor(() => expect(write).toHaveBeenCalledWith('restore', { agreementId: 'a2' }));
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'In force' })).getByText('Rule a2')).toBeInTheDocument());
  });

  // A number to refer to an agreement by, the same in every session
  // (docs/agents/agreements.md): its place among those in force, so an
  // archived one has none and the ones after it close the gap.
  it('numbers the agreements in force, not the archived ones, and follows an archive and a restore', async () => {
    render(<DashboardAgreementsTab team={team(three())} canEdit onRefresh={vi.fn()} />);
    expect(numbers('In force')).toEqual([['Agreement 1', 'Rule a1'], ['Agreement 2', 'Rule a2'], ['Agreement 3', 'Rule a3']]);

    write.mockResolvedValueOnce({ ok: true, agreements: three(['a2']) });
    fireEvent.click(screen.getByRole('button', { name: 'Archive the agreement “Rule a2”' }));
    await waitFor(() => expect(numbers('Archived')).toEqual([[null, 'Rule a2']]));
    expect(numbers('In force')).toEqual([['Agreement 1', 'Rule a1'], ['Agreement 2', 'Rule a3']]);

    write.mockResolvedValueOnce({ ok: true, agreements: three() });
    fireEvent.click(screen.getByRole('button', { name: 'Restore the agreement “Rule a2”' }));
    await waitFor(() => expect(numbers('In force')).toEqual([['Agreement 1', 'Rule a1'], ['Agreement 2', 'Rule a2'], ['Agreement 3', 'Rule a3']]));
  });

  // The Dashboard holds a copy of the team (App, `showLatestTeam`): a write
  // asks for a fresh one, or the tab opened again would list, and number, the
  // agreements as they were before it.
  it('lists and numbers them as last written once its tab is opened again', async () => {
    const stored = team(three());
    write.mockImplementation(async (_action, { agreementId }) => {
      stored.agreements = three([String(agreementId)]);
      return { ok: true, agreements: stored.agreements };
    });
    const facilitator: User = { id: 'fac', name: 'Fran', color: 'bg-indigo-500', role: 'facilitator' };
    const DashboardOfApp = () => {
      const [copy, setCopy] = useState(() => structuredClone(stored));
      return (
        <Dashboard
          team={copy}
          currentUser={facilitator}
          onOpenSession={vi.fn()}
          onOpenHealthCheck={vi.fn()}
          onRefresh={() => setCopy(structuredClone(stored))}
          initialTab="AGREEMENTS"
        />
      );
    };
    render(<DashboardOfApp />);
    const afterwards = [['Agreement 1', 'Rule a2'], ['Agreement 2', 'Rule a3']];
    fireEvent.click(screen.getByRole('button', { name: 'Archive the agreement “Rule a1”' }));
    await waitFor(() => expect(numbers('In force')).toEqual(afterwards));

    fireEvent.click(screen.getByRole('button', { name: 'Actions' }));
    fireEvent.click(screen.getByRole('button', { name: 'Agreements' }));
    expect(numbers('In force')).toEqual(afterwards);
  });

  it('keeps an agreement’s number in view while its text is edited', () => {
    render(<DashboardAgreementsTab team={team([agreement('a1'), agreement('a2')])} canEdit onRefresh={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit the agreement “Rule a2”' }));
    const row = screen.getByLabelText('Agreement text').closest('li')!;
    expect(within(row).getByTestId('agreement-number')).toHaveAttribute('title', 'Agreement 2');
  });

  it('edits the text in place and archives', async () => {
    write.mockResolvedValueOnce({ ok: true, agreements: [agreement('a1', { text: 'Rule one, revised' })] });
    render(<DashboardAgreementsTab team={team([agreement('a1')])} canEdit onRefresh={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit the agreement “Rule a1”' }));
    const field = screen.getByLabelText('Agreement text');
    fireEvent.change(field, { target: { value: 'Rule one, revised' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByText('Rule one, revised')).toBeInTheDocument());
    expect(write).toHaveBeenCalledWith('edit', { agreementId: 'a1', text: 'Rule one, revised' });

    write.mockResolvedValueOnce({ ok: true, agreements: [agreement('a1', { text: 'Rule one, revised', archivedAt: 9 })] });
    fireEvent.click(screen.getByRole('button', { name: 'Archive the agreement “Rule one, revised”' }));
    await waitFor(() => expect(write).toHaveBeenCalledWith('archive', { agreementId: 'a1' }));
  });

  it('deletes only after a confirmation', async () => {
    write.mockResolvedValue({ ok: true, agreements: [] });
    render(<DashboardAgreementsTab team={team([agreement('a1')])} canEdit onRefresh={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete the agreement “Rule a1”' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete this agreement?' });
    expect(write).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(write).toHaveBeenCalledWith('delete', { agreementId: 'a1' }));
    await waitFor(() => expect(screen.queryByText('Rule a1')).not.toBeInTheDocument());
  });

  it('says why a write was refused', async () => {
    write.mockResolvedValue({ ok: false, error: 'limit' });
    render(<DashboardAgreementsTab team={team()} canEdit onRefresh={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('New agreement'), { target: { value: 'One more' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('maximum number of agreements');
  });

  it('only lists them for someone who cannot change them', () => {
    render(<DashboardAgreementsTab team={team([agreement('a1')])} canEdit={false} onRefresh={vi.fn()} />);
    expect(screen.getByText('Rule a1')).toBeInTheDocument();
    expect(screen.queryByLabelText('New agreement')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument();
  });
});
