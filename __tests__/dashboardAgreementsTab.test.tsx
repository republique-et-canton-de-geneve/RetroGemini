import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import DashboardAgreementsTab from '../components/dashboard/agreements/DashboardAgreementsTab';
import DashboardTabs from '../components/dashboard/DashboardTabs';
import { dataService } from '../services/dataService';
import type { Team, TeamAgreement } from '../types';

/**
 * The Dashboard's Agreements tab (docs/agents/agreements.md): the
 * facilitator adds, edits, archives, restores and deletes — after a
 * confirmation — the team's agreements, each through its route; archived ones
 * are listed apart, and an empty team is told what an agreement is.
 */

vi.mock('../services/dataService', () => ({
  dataService: { writeAgreements: vi.fn() }
}));
const write = vi.mocked(dataService.writeAgreements);

const team = (agreements: TeamAgreement[] = []): Team => ({
  id: 't1', name: 'Team', passwordHash: '', members: [], customTemplates: [], retrospectives: [], globalActions: [], agreements
});
const agreement = (id: string, extra: Partial<TeamAgreement> = {}): TeamAgreement => ({ id, text: `Rule ${id}`, createdAt: Date.UTC(2026, 11, 1), ...extra });

describe('the Agreements tab', () => {
  beforeEach(() => write.mockReset());

  it('comes right after Actions in the tab strip', () => {
    render(<DashboardTabs activeTab="AGREEMENTS" onChange={() => {}} />);
    const [first, second] = screen.getAllByRole('button');
    expect(first).toHaveAccessibleName('Actions');
    expect(second).toHaveAccessibleName('Agreements');
    expect(screen.getByRole('button', { name: /Agreements/ })).toHaveAttribute('aria-current', 'page');
  });

  it('explains what an agreement is when the team has none, and adds one through its route', async () => {
    write.mockResolvedValue({ ok: true, agreements: [agreement('a1', { text: 'Start on time' })], agreement: agreement('a1', { text: 'Start on time' }) });
    render(<DashboardAgreementsTab team={team()} canEdit />);
    expect(screen.getByText(/working norms your team commits to/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('New agreement'), { target: { value: 'Start on time' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(screen.getByText('Start on time')).toBeInTheDocument());
    expect(write).toHaveBeenCalledWith('add', { text: 'Start on time' });
    expect(screen.getByLabelText('New agreement')).toHaveValue('');
  });

  it('lists archived agreements apart, and restores one', async () => {
    write.mockResolvedValue({ ok: true, agreements: [agreement('a1'), agreement('a2')] });
    render(<DashboardAgreementsTab team={team([agreement('a1'), agreement('a2', { archivedAt: 5 })])} canEdit />);
    const archived = screen.getByRole('region', { name: 'Archived' });
    expect(within(archived).getByText('Rule a2')).toBeInTheDocument();
    fireEvent.click(within(archived).getByRole('button', { name: 'Restore the agreement “Rule a2”' }));
    await waitFor(() => expect(write).toHaveBeenCalledWith('restore', { agreementId: 'a2' }));
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'In force' })).getByText('Rule a2')).toBeInTheDocument());
  });

  it('edits the text in place and archives', async () => {
    write.mockResolvedValueOnce({ ok: true, agreements: [agreement('a1', { text: 'Rule one, revised' })] });
    render(<DashboardAgreementsTab team={team([agreement('a1')])} canEdit />);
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
    render(<DashboardAgreementsTab team={team([agreement('a1')])} canEdit />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete the agreement “Rule a1”' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete this agreement?' });
    expect(write).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(write).toHaveBeenCalledWith('delete', { agreementId: 'a1' }));
    await waitFor(() => expect(screen.queryByText('Rule a1')).not.toBeInTheDocument());
  });

  it('says why a write was refused', async () => {
    write.mockResolvedValue({ ok: false, error: 'limit' });
    render(<DashboardAgreementsTab team={team()} canEdit />);
    fireEvent.change(screen.getByLabelText('New agreement'), { target: { value: 'One more' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('maximum number of agreements');
  });

  it('only lists them for someone who cannot change them', () => {
    render(<DashboardAgreementsTab team={team([agreement('a1')])} canEdit={false} />);
    expect(screen.getByText('Rule a1')).toBeInTheDocument();
    expect(screen.queryByLabelText('New agreement')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument();
  });
});
