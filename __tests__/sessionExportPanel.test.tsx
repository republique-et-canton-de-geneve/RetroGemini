import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import SessionExportPanel from '../components/sessionExport/SessionExportPanel';
import { PRINTING_BODY_CLASS } from '../components/sessionExport/PrintableSummary';
import { forgetSummaryMailAvailability } from '../components/sessionExport/useSummaryMailAvailable';
import LanguageProvider from '../i18n/LanguageProvider';
import { sendSummaryMail, summaryMailAvailable } from '../services/sessionSummaryMail';
import { dataService } from '../services/dataService';
import type { HealthCheckSession, RetroSession, Team, User } from '../types';

/**
 * "Share the results" on the Review and Close steps (docs/agents/export-share.md):
 * every participant downloads the summary as Markdown or CSV and prints it;
 * the facilitator also mails it to the team's members who have an address,
 * when the server can send mail. The files are made in the page, from the
 * session the screen holds.
 */

vi.mock('../services/dataService', () => ({
  dataService: { getTeam: vi.fn(() => null) }
}));

vi.mock('../services/sessionSummaryMail', () => ({
  summaryMailAvailable: vi.fn(async () => true),
  sendSummaryMail: vi.fn(async () => ({ ok: true, sent: 2, failed: 0, skipped: 0 }))
}));

const facilitator: User = { id: 'ada', name: 'Ada', color: 'bg-indigo-500', role: 'facilitator' };
const participant: User = { id: 'bob', name: 'Bob', color: 'bg-rose-500', role: 'participant' };

const team = {
  id: 'team-1',
  name: 'Platform',
  passwordHash: 'hash',
  members: [
    { ...facilitator, email: 'ada@example.org' },
    { ...participant, email: 'bob@example.org' },
    { id: 'cy', name: 'Cy', color: 'bg-emerald-500', role: 'participant' }
  ],
  customTemplates: [],
  retrospectives: [],
  globalActions: []
} as unknown as Team;

const retro = (overrides: Partial<RetroSession> = {}): RetroSession => ({
  id: 'retro-1',
  teamId: 'team-1',
  name: 'Sprint 42',
  date: '20/12/2026',
  status: 'IN_PROGRESS',
  phase: 'REVIEW',
  participants: [facilitator, participant],
  icebreakerQuestion: '',
  columns: [{ id: 'well', title: 'Went well', color: '', border: '', icon: '', text: '', ring: '' }],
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
  tickets: [{ id: 't1', colId: 'well', text: 'Deploys got faster', authorId: 'bob', groupId: null, votes: ['ada', 'bob'] }],
  groups: [],
  actions: [{ id: 'a1', text: 'Keep the pipeline green', assigneeId: 'bob', done: false, type: 'new', proposalVotes: {}, linkedTicketId: 't1' }],
  happiness: {},
  roti: {},
  finishedUsers: [],
  ...overrides
} as RetroSession);

const healthCheck = (overrides: Partial<HealthCheckSession> = {}): HealthCheckSession => ({
  id: 'hc-1',
  teamId: 'team-1',
  name: 'Q4 health',
  date: '20/12/2026',
  templateId: 'tpl',
  templateName: 'Team health',
  dimensions: [{ id: 'd1', name: 'Speed', goodDescription: '', badDescription: '' }],
  status: 'IN_PROGRESS',
  phase: 'REVIEW',
  participants: [facilitator, participant],
  settings: { isAnonymous: true, revealRoti: false },
  ratings: { ada: { d1: { rating: 4, comment: 'Quick' } }, bob: { d1: { rating: 2 } } },
  actions: [],
  roti: {},
  ...overrides
} as unknown as HealthCheckSession);

/** What the page saved: each file's name and text, read back from its Blob. */
const captureDownloads = () => {
  const blobs: Blob[] = [];
  const saved: { name: string; href: string }[] = [];
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    blobs.push(blob as Blob);
    return `blob:export-${blobs.length}`;
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push({ name: this.download, href: this.getAttribute('href') ?? '' });
  });
  return {
    saved,
    // Decoding as UTF-8 drops a byte-order mark: the bytes say whether there is one.
    text: (index: number) => blobs[index].text(),
    bytes: async (index: number) => new Uint8Array(await blobs[index].arrayBuffer()),
    type: (index: number) => blobs[index].type
  };
};

beforeEach(() => {
  forgetSummaryMailAvailability();
  vi.mocked(summaryMailAvailable).mockClear().mockResolvedValue(true);
  vi.mocked(sendSummaryMail).mockClear().mockResolvedValue({ ok: true, sent: 2, failed: 0, skipped: 0 });
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.classList.remove(PRINTING_BODY_CLASS);
});

describe('the export panel', () => {
  it('offers downloads and printing to a participant, and no e-mail, without asking the server', () => {
    render(<SessionExportPanel kind="retrospective" session={retro()} team={team} currentUser={participant} isFacilitator={false} />);
    const panel = screen.getByRole('region', { name: 'Share the results' });
    expect(within(panel).getAllByRole('button').map((button) => button.textContent)).toEqual([
      'descriptionDownload Markdown',
      'table_viewDownload CSV',
      'printPrint or save as PDF'
    ]);
    expect(within(panel).getByRole('button', { name: 'Download Markdown' })).toBeInTheDocument();
    expect(summaryMailAvailable).not.toHaveBeenCalled();
  });

  it('is there from the Review step on, and on a closed session, never before nor on an open board', () => {
    const { rerender } = render(<SessionExportPanel kind="retrospective" session={retro({ phase: 'DISCUSS' })} team={team} currentUser={participant} isFacilitator={false} />);
    expect(screen.queryByTestId('session-export-panel')).toBeNull();
    rerender(<SessionExportPanel kind="retrospective" session={retro({ phase: 'CLOSE' })} team={team} currentUser={participant} isFacilitator={false} />);
    expect(screen.getByTestId('session-export-panel')).toBeInTheDocument();
    rerender(<SessionExportPanel kind="retrospective" session={retro({ phase: 'BRAINSTORM', status: 'CLOSED' })} team={team} currentUser={participant} isFacilitator={false} />);
    expect(screen.getByTestId('session-export-panel')).toBeInTheDocument();
    rerender(<SessionExportPanel kind="retrospective" session={retro({ phase: 'OPEN_BOARD', status: 'CLOSED' })} team={team} currentUser={participant} isFacilitator={false} />);
    expect(screen.queryByTestId('session-export-panel')).toBeNull();
    rerender(<SessionExportPanel kind="healthCheck" session={healthCheck({ phase: 'DISCUSS' })} team={team} currentUser={participant} isFacilitator={false} />);
    expect(screen.queryByTestId('session-export-panel')).toBeNull();
  });

  it('saves the summary as Markdown and as CSV, named after the session and its date', async () => {
    const downloads = captureDownloads();
    render(<SessionExportPanel kind="retrospective" session={retro()} team={team} currentUser={participant} isFacilitator={false} />);

    fireEvent.click(screen.getByRole('button', { name: 'Download Markdown' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download CSV' }));

    expect(downloads.saved.map((file) => file.name)).toEqual(['Sprint-42_20-12-2026.md', 'Sprint-42_20-12-2026.csv']);
    expect(downloads.saved.every((file) => file.href.startsWith('blob:'))).toBe(true);
    expect(downloads.type(0)).toBe('text/markdown;charset=utf-8');
    expect(downloads.type(1)).toBe('text/csv;charset=utf-8');

    const markdown = await downloads.text(0);
    expect(markdown).toContain('# Sprint 42');
    expect(markdown).toContain('Deploys got faster');
    expect(markdown).toContain('Keep the pipeline green');
    expect(markdown).toContain('Assignee: Bob');
    expect(Array.from((await downloads.bytes(1)).slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    // Every row as wide as the widest, so a spreadsheet reads one table.
    expect((await downloads.text(1)).split('\r\n')[0]).toBe('Retrospective,Sprint 42,,,,');
    // The link is gone once clicked: nothing of the export stays in the page.
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it('reads the team this tab holds when the screen gives none', async () => {
    vi.mocked(dataService.getTeam).mockReturnValue(team);
    const downloads = captureDownloads();
    render(<SessionExportPanel kind="retrospective" session={retro()} currentUser={participant} isFacilitator={false} tone="dark" />);
    fireEvent.click(screen.getByRole('button', { name: 'Download Markdown' }));
    expect(dataService.getTeam).toHaveBeenCalledWith('team-1');
    expect(await downloads.text(0)).toContain('Team: Platform');
  });

  it('prints the summary alone: the print view, the body marked while it prints, gone after', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    render(<SessionExportPanel kind="healthCheck" session={healthCheck()} team={team} currentUser={participant} isFacilitator={false} />);

    fireEvent.click(screen.getByRole('button', { name: 'Print or save as PDF' }));

    const view = screen.getByTestId('print-summary');
    expect(view.parentElement).toBe(document.body);
    expect(within(view).getByRole('heading', { level: 1, name: 'Q4 health' })).toBeInTheDocument();
    expect(within(view).getByRole('heading', { level: 3, name: 'Speed' })).toBeInTheDocument();
    expect(view).toHaveTextContent('Average: 3.0 / 5');
    // An anonymous health check: the counts and the comments, never who.
    expect(view).not.toHaveTextContent('Ada');
    expect(document.body).toHaveClass(PRINTING_BODY_CLASS);
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));

    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
    expect(screen.queryByTestId('print-summary')).toBeNull();
    expect(document.body).not.toHaveClass(PRINTING_BODY_CLASS);
  });

  it('says it all in French, the files included', async () => {
    const downloads = captureDownloads();
    render(
      <LanguageProvider initialLanguage="fr">
        <SessionExportPanel kind="retrospective" session={retro({ settings: { ...retro().settings, revealRoti: true }, roti: { ada: 4, bob: 5 } })} team={team} currentUser={participant} isFacilitator={false} />
      </LanguageProvider>
    );
    const panel = screen.getByRole('region', { name: 'Partager les résultats' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Télécharger en Markdown' }));
    const markdown = await downloads.text(0);
    expect(markdown).toContain('Responsable\u00a0: Bob');
    expect(markdown).toContain('ROTI (retour sur le temps investi)\u00a0: 4,5 / 5 (2 votes)');
    expect(within(panel).getByRole('button', { name: 'Imprimer ou enregistrer en PDF' })).toBeInTheDocument();
  });
});

describe('the summary e-mail', () => {
  it('is offered to the facilitator when the server can send mail, and only then', async () => {
    const { unmount } = render(<SessionExportPanel kind="retrospective" session={retro()} team={team} currentUser={facilitator} isFacilitator />);
    expect(await screen.findByRole('button', { name: 'Send by e-mail' })).toBeInTheDocument();
    expect(summaryMailAvailable).toHaveBeenCalledWith('team-1');
    unmount();

    forgetSummaryMailAvailability();
    vi.mocked(summaryMailAvailable).mockResolvedValue(false);
    render(<SessionExportPanel kind="retrospective" session={retro()} team={team} currentUser={facilitator} isFacilitator />);
    await waitFor(() => expect(summaryMailAvailable).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('button', { name: 'Send by e-mail' })).toBeNull();
  });

  it('asks the server once a page for a yes', async () => {
    const first = render(<SessionExportPanel kind="retrospective" session={retro()} team={team} currentUser={facilitator} isFacilitator />);
    await screen.findByRole('button', { name: 'Send by e-mail' });
    first.unmount();
    render(<SessionExportPanel kind="retrospective" session={retro({ phase: 'CLOSE' })} team={team} currentUser={facilitator} isFacilitator tone="dark" />);
    expect(screen.getByRole('button', { name: 'Send by e-mail' })).toBeInTheDocument();
    expect(summaryMailAvailable).toHaveBeenCalledTimes(1);
  });

  it('lists the members who have an address, all ticked, and sends to those still ticked', async () => {
    render(<SessionExportPanel kind="retrospective" session={retro()} team={team} currentUser={facilitator} isFacilitator />);
    fireEvent.click(await screen.findByRole('button', { name: 'Send by e-mail' }));

    const dialog = screen.getByRole('dialog', { name: 'Send the summary by e-mail' });
    const boxes = within(dialog).getAllByRole('checkbox');
    expect(boxes.map((box) => box.closest('label')?.textContent)).toEqual(['Ada (ada@example.org)', 'Bob (bob@example.org)']);
    expect(boxes.every((box) => (box as HTMLInputElement).checked)).toBe(true);
    // Nobody can be typed in.
    expect(within(dialog).queryByRole('textbox')).toBeNull();

    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Ada (ada@example.org)' }));
    vi.mocked(sendSummaryMail).mockResolvedValue({ ok: true, sent: 1, failed: 0, skipped: 0 });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send' }));

    expect(await within(dialog).findByRole('status')).toHaveTextContent('The summary was sent to 1 member.');
    expect(sendSummaryMail).toHaveBeenCalledWith({
      teamId: 'team-1',
      sessionType: 'retrospective',
      sessionId: 'retro-1',
      memberId: 'ada',
      recipientIds: ['bob'],
      language: 'en'
    });
    expect(within(dialog).queryByRole('button', { name: 'Send' })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says why nothing left, and sends nothing with nobody ticked', async () => {
    render(<SessionExportPanel kind="healthCheck" session={healthCheck()} team={team} currentUser={facilitator} isFacilitator />);
    const opener = await screen.findByRole('button', { name: 'Send by e-mail' });
    // A click focuses the button in a browser; jsdom has to be told.
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole('dialog');

    for (const box of within(dialog).getAllByRole('checkbox')) fireEvent.click(box);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Tick at least one member.');
    expect(sendSummaryMail).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Bob (bob@example.org)' }));
    vi.mocked(sendSummaryMail).mockResolvedValue({ ok: false, error: 'facilitator_only' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send' }));
    expect(await within(dialog).findByText('Only the facilitator can send the summary.')).toHaveAttribute('role', 'alert');
    expect(vi.mocked(sendSummaryMail).mock.calls[0][0]).toMatchObject({ sessionType: 'healthcheck', recipientIds: ['bob'] });

    vi.mocked(sendSummaryMail).mockResolvedValue({ ok: true, sent: 1, failed: 1, skipped: 0 });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send' }));
    expect(await within(dialog).findByRole('status')).toHaveTextContent('The summary was sent to 1 of 2 members.');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('button', { name: 'Send by e-mail' })).toHaveFocus();
  });

  it('says so when no member has an address, with nothing to send', async () => {
    const noAddress = { ...team, members: [facilitator, participant] } as Team;
    render(<SessionExportPanel kind="retrospective" session={retro()} team={noAddress} currentUser={facilitator} isFacilitator />);
    fireEvent.click(await screen.findByRole('button', { name: 'Send by e-mail' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('checkbox')).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Send' })).toBeNull();
    expect(dialog).toHaveTextContent('No member of the team has an e-mail address yet.');
  });
});
