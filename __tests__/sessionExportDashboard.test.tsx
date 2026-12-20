import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import SessionExportButton from '../components/sessionExport/SessionExportButton';
import TeamActionsCsvButton from '../components/sessionExport/TeamActionsCsvButton';
import { forgetSummaryMailAvailability } from '../components/sessionExport/useSummaryMailAvailable';
import LanguageProvider from '../i18n/LanguageProvider';
import { sendSummaryMail, summaryMailAvailable } from '../services/sessionSummaryMail';
import type { HealthCheckSession, RetroSession, Team, User } from '../types';

/**
 * The dashboard's side of the export (docs/agents/export-share.md): a
 * "Download or share" control on each closed retrospective and health check,
 * its dialog with the same controls as the session screens and the e-mail
 * form in place, and the Actions tab's CSV of every action of the team.
 */

vi.mock('../services/dataService', () => ({
  dataService: { getTeam: vi.fn(() => null) }
}));

vi.mock('../services/sessionSummaryMail', () => ({
  summaryMailAvailable: vi.fn(async () => true),
  sendSummaryMail: vi.fn(async () => ({ ok: true, sent: 1, failed: 0, skipped: 0 }))
}));

const facilitator: User = { id: 'ada', name: 'Ada', color: 'bg-indigo-500', role: 'facilitator' };

const closedRetro = {
  id: 'retro-1',
  teamId: 'team-1',
  name: 'Sprint 42',
  date: '20/12/2026',
  status: 'CLOSED',
  phase: 'CLOSE',
  participants: [facilitator],
  icebreakerQuestion: '',
  columns: [],
  settings: { isAnonymous: false, maxVotes: 5, oneVotePerTicket: false, revealBrainstorm: true, revealHappiness: false, revealRoti: false },
  tickets: [],
  groups: [],
  actions: [
    { id: 'a1', text: 'Keep the pipeline green', assigneeId: 'ada', done: true, type: 'new', proposalVotes: {}, createdAt: '2026-12-01T12:00:00.000Z', closedAt: '2026-12-10T12:00:00.000Z' },
    { id: 'a2', text: '=HYPERLINK("http://x")', assigneeId: null, done: false, type: 'new', proposalVotes: {}, priority: 'high', dueDate: '2027-01-15' },
    { id: 'p1', text: 'A proposal nobody took', assigneeId: null, done: false, type: 'proposal', proposalVotes: {} }
  ],
  happiness: {},
  roti: {},
  finishedUsers: []
} as unknown as RetroSession;

const closedHealthCheck = {
  id: 'hc-1',
  teamId: 'team-1',
  name: 'Q4 health',
  date: '20/12/2026',
  templateId: 'tpl',
  templateName: 'Team health',
  dimensions: [{ id: 'd1', name: 'Speed', goodDescription: '', badDescription: '' }],
  status: 'CLOSED',
  phase: 'CLOSE',
  participants: [facilitator],
  settings: { isAnonymous: true, revealRoti: false },
  ratings: {},
  actions: [],
  roti: {}
} as unknown as HealthCheckSession;

const team = {
  id: 'team-1',
  name: 'Platform',
  passwordHash: 'hash',
  members: [{ ...facilitator, email: 'ada@example.org' }],
  customTemplates: [],
  retrospectives: [closedRetro],
  healthChecks: [closedHealthCheck],
  globalActions: [{ id: 'g1', text: 'Book the review room', assigneeId: null, done: false, type: 'new', proposalVotes: {}, jira: { key: 'OPS-12' } }]
} as unknown as Team;

const captureDownloads = () => {
  const blobs: Blob[] = [];
  const names: string[] = [];
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    blobs.push(blob as Blob);
    return `blob:export-${blobs.length}`;
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    names.push(this.download);
  });
  return { names, text: (index: number) => blobs[index].text() };
};

beforeEach(() => {
  forgetSummaryMailAvailability();
  vi.mocked(summaryMailAvailable).mockClear().mockResolvedValue(true);
  vi.mocked(sendSummaryMail).mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the dashboard row control', () => {
  it('is on a closed retrospective and health check only, named after the session', () => {
    const { rerender } = render(<SessionExportButton kind="retrospective" session={closedRetro} team={team} currentUser={facilitator} />);
    const button = screen.getByRole('button', { name: 'Download or share Sprint 42' });
    expect(button).toHaveAttribute('title', 'Download or share Sprint 42');

    rerender(<SessionExportButton kind="retrospective" session={{ ...closedRetro, status: 'IN_PROGRESS', phase: 'REVIEW' }} team={team} currentUser={facilitator} />);
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<SessionExportButton kind="retrospective" session={{ ...closedRetro, phase: 'OPEN_BOARD' }} team={team} currentUser={facilitator} />);
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<SessionExportButton kind="healthCheck" session={closedHealthCheck} team={team} currentUser={facilitator} />);
    expect(screen.getByRole('button', { name: 'Download or share Q4 health' })).toBeInTheDocument();
  });

  it('opens a dialog with the downloads, the print and the e-mail, and closes it', async () => {
    const downloads = captureDownloads();
    render(<SessionExportButton kind="healthCheck" session={closedHealthCheck} team={team} currentUser={facilitator} />);
    fireEvent.click(screen.getByRole('button', { name: 'Download or share Q4 health' }));

    const dialog = screen.getByRole('dialog', { name: 'Download or share' });
    expect(dialog).toHaveTextContent('Q4 health');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Download CSV' }));
    expect(downloads.names).toEqual(['Q4-health_20-12-2026.csv']);
    expect(await downloads.text(0)).toContain('Health check,Q4 health');
    expect(await within(dialog).findByRole('button', { name: 'Send by e-mail' })).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the e-mail form in the same dialog, its title focused, and comes back to the e-mail button', async () => {
    render(<SessionExportButton kind="retrospective" session={closedRetro} team={team} currentUser={facilitator} />);
    fireEvent.click(screen.getByRole('button', { name: 'Download or share Sprint 42' }));
    const dialog = screen.getByRole('dialog');

    fireEvent.click(await within(dialog).findByRole('button', { name: 'Send by e-mail' }));
    const title = within(dialog).getByRole('heading', { name: 'Send the summary by e-mail' });
    await waitFor(() => expect(title).toHaveFocus());
    expect(dialog).toHaveAccessibleName('Send the summary by e-mail');
    expect(within(dialog).getByRole('checkbox', { name: 'Ada (ada@example.org)' })).toBeChecked();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Send by e-mail' })).toHaveFocus());
    expect(dialog).toHaveAccessibleName('Download or share');
    expect(sendSummaryMail).not.toHaveBeenCalled();
  });

  it('offers no e-mail when the server cannot send mail', async () => {
    vi.mocked(summaryMailAvailable).mockResolvedValue(false);
    render(<SessionExportButton kind="retrospective" session={closedRetro} team={team} currentUser={facilitator} />);
    fireEvent.click(screen.getByRole('button', { name: 'Download or share Sprint 42' }));
    await waitFor(() => expect(summaryMailAvailable).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Send by e-mail' })).toBeNull();
  });

  it('is named in French', () => {
    render(
      <LanguageProvider initialLanguage="fr">
        <SessionExportButton kind="retrospective" session={closedRetro} team={team} currentUser={facilitator} />
      </LanguageProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Télécharger ou partager Sprint 42' }));
    expect(screen.getByRole('dialog', { name: 'Télécharger ou partager' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fermer' })).toBeInTheDocument();
  });
});

describe('the Actions tab CSV', () => {
  it('saves every action of the team, open and closed, proposals left out, formulas defused', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 20, 9, 30));
    const downloads = captureDownloads();
    render(<TeamActionsCsvButton team={team} />);
    fireEvent.click(screen.getByRole('button', { name: 'Download actions (CSV)' }));
    vi.useRealTimers();

    expect(downloads.names).toEqual(['Platform-Actions_2026-12-20.csv']);
    const rows = (await downloads.text(0)).split('\r\n');
    expect(rows[0]).toBe('Action,Status,Assignee,Created,Closed,Origin,Priority,Due date,Jira issue');
    expect(rows).toContain('Book the review room,Open,Unassigned,,,Global backlog,,,OPS-12');
    expect(rows).toContain('Keep the pipeline green,Done,Ada,2026-12-01,2026-12-10,Sprint 42,,,');
    expect(rows).toContain('"\'=HYPERLINK(""http://x"")",Open,Unassigned,,,Sprint 42,High,2027-01-15,');
    expect(rows.join('\n')).not.toContain('A proposal nobody took');
  });

  it('says it in French, the file included', async () => {
    const downloads = captureDownloads();
    render(
      <LanguageProvider initialLanguage="fr">
        <TeamActionsCsvButton team={team} />
      </LanguageProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Télécharger les actions (CSV)' }));
    expect((await downloads.text(0)).split('\r\n')[0]).toBe('Action,Statut,Responsable,Création,Clôture,Origine,Priorité,Échéance,Ticket Jira');
  });
});
