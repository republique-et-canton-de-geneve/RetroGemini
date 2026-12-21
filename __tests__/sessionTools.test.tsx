import React, { useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render, screen, fireEvent, within } from '@testing-library/react';
import SessionTools, { type ToolsSession } from '../components/session/tools/SessionTools';
import type { SessionKudos, SessionPoll } from '../types';
import { KUDOS_PER_SESSION_MAX } from '../utils/kudos.js';
import LanguageProvider from '../i18n/LanguageProvider';

/**
 * Kudos and quick polls, two tools of the session tools dialog
 * (docs/agents/session-tools.md), one component for a retrospective and a
 * health check: the button says what needs the viewer, a kudos thanks
 * someone else (never oneself, three times at most), a poll is answered once
 * and changed until closed, its results hidden until revealed and never by
 * person, and an anonymous session never says who sent a kudos.
 */

vi.mock('../services/dataService', () => ({
  dataService: { writeAgreements: vi.fn() }
}));

type Session = ToolsSession & { settings?: { isAnonymous?: boolean; kudosDisabled?: boolean } };

const people = [{ id: 'fac', name: 'Fatima' }, { id: 'ana', name: 'Ana' }, { id: 'ben', name: 'Ben' }, { id: 'gone', name: 'Gaston' }];
const members = [{ id: 'fac', name: 'Fatima' }, { id: 'ana', name: 'Ana' }, { id: 'ben', name: 'Ben' }, { id: 'zoe', name: 'Zoé' }];

const poll = (id: string, extra: Partial<SessionPoll> = {}): SessionPoll => ({
  id,
  authorId: 'ben',
  question: `Ship on Friday ${id}?`,
  preset: 'yesNo',
  options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }],
  createdAt: 1,
  ...extra
});

const kudos = (id: string, fromId: string, toId: string, extra: Partial<SessionKudos> = {}): SessionKudos => ({
  id, kind: 'greatJob', fromId, toId, createdAt: 1, ...extra
});

// A session held in state, written through the same updater shape both
// session screens pass down; `sent` keeps every state written.
const Harness: React.FC<{
  initial: Session;
  userId: string;
  facilitator?: boolean;
  sent?: Session[];
  live?: boolean;
  ready?: boolean;
  kind?: 'retrospective' | 'healthcheck';
  onSession?: (set: (session: Session) => void) => void;
}> = ({ initial, userId, facilitator = false, sent = [], live = true, ready = true, kind = 'retrospective', onSession }) => {
  const [session, setSession] = useState<Session>(initial);
  onSession?.(setSession);
  return (
    <SessionTools
      session={session}
      sessionKind={kind}
      teamAgreements={[]}
      members={members}
      currentUserId={userId}
      people={people}
      isFacilitator={facilitator}
      isLive={live}
      ready={ready}
      updateSession={(updater) => {
        const draft = structuredClone(session);
        updater(draft);
        sent.push(draft);
        setSession(draft);
      }}
    />
  );
};

const base = (extra: Partial<Session> = {}): Session => ({ id: 's1', name: 'Sprint 12', settings: { isAnonymous: false }, leftUsers: ['gone'], ...extra });

const openTools = () => {
  fireEvent.click(screen.getByRole('button', { name: /^Session tools/ }));
  return screen.getByRole('dialog', { name: 'Session tools' });
};
const openTab = (name: 'Polls' | 'Kudos' | 'Agreements') => {
  const dialog = openTools();
  fireEvent.click(within(dialog).getByRole('tab', { name: new RegExp(`${name}$`) }));
  return dialog;
};

afterEach(() => {
  vi.useRealTimers();
});

describe('the session tools button', () => {
  it('says in its name, and on a badge, how many open polls await the viewer, and opens on the polls', () => {
    const sent: Session[] = [];
    render(<Harness initial={base({ polls: [poll('p1'), poll('p2', { closed: true }), poll('p3', { answers: { ana: 'yes' } })] })} userId="ana" sent={sent} />);
    const button = screen.getByTestId('session-agreements-button');
    expect(button).toHaveAccessibleName('Session tools: team agreements, polls and kudos. 1 poll awaits your answer');
    expect(screen.getByTestId('session-tools-badge')).toHaveTextContent('1');
    expect(screen.getByTestId('session-tools-badge')).toHaveAttribute('aria-hidden', 'true');

    const dialog = openTools();
    expect(within(dialog).getByRole('tab', { name: /Polls$/ })).toHaveAttribute('aria-selected', 'true');
    const group = within(dialog).getByRole('group', { name: 'Your answer to “Ship on Friday p1?”' });
    fireEvent.click(within(group).getByRole('radio', { name: 'No' }));
    expect(sent.at(-1)!.polls![0].answers).toEqual({ ana: 'no' });
    expect(button).toHaveAccessibleName('Session tools: team agreements, polls and kudos');
    expect(screen.queryByTestId('session-tools-badge')).not.toBeInTheDocument();
  });

  it('opens on the tool viewed last once nothing awaits the viewer', () => {
    render(<Harness initial={base()} userId="ana" />);
    const dialog = openTab('Kudos');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(within(openTools()).getByRole('tab', { name: /Kudos$/ })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('kudos', () => {
  it('thanks someone else in the room, never oneself nor someone who left, and lists it newest first', () => {
    const sent: Session[] = [];
    render(<Harness initial={base({ kudos: [kudos('k0', 'ben', 'fac', { createdAt: 0 })] })} userId="ana" sent={sent} />);
    const dialog = openTab('Kudos');
    const recipient = within(dialog).getByLabelText('Recipient');
    const offered = within(recipient).getAllByRole('option').map((option) => option.textContent);
    expect(offered).toEqual(['Choose a person', 'Ben', 'Fatima']);

    fireEvent.click(within(dialog).getByRole('radio', { name: 'Impressive' }));
    expect(within(dialog).getByRole('radio', { name: 'Impressive' })).toBeChecked();
    fireEvent.change(recipient, { target: { value: 'ben' } });
    fireEvent.change(within(dialog).getByLabelText('Message (optional)'), { target: { value: '  Great   demo ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send kudos' }));

    const given = sent.at(-1)!.kudos!;
    expect(given).toHaveLength(2);
    expect(given[1]).toMatchObject({ kind: 'impressive', fromId: 'ana', toId: 'ben', message: 'Great demo' });
    expect(within(dialog).getByRole('status')).toHaveTextContent('Kudos sent to Ben.');
    const items = within(within(dialog).getByTestId('session-kudos')).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Impressive for Ben');
    expect(items[0]).toHaveTextContent('Great demo');
    expect(items[0]).toHaveTextContent('From you');
    expect(items[1]).toHaveTextContent('Great job for Fatima');
    expect(items[1]).toHaveTextContent('From Ben');
  });

  it('says in words when the viewer gave someone three kudos, and sends no fourth', () => {
    const sent: Session[] = [];
    const three = [kudos('k1', 'ana', 'ben'), kudos('k2', 'ana', 'ben'), kudos('k3', 'ana', 'ben')];
    render(<Harness initial={base({ kudos: three })} userId="ana" sent={sent} />);
    const dialog = openTab('Kudos');
    fireEvent.change(within(dialog).getByLabelText('Recipient'), { target: { value: 'ben' } });
    expect(within(dialog).getByTestId('kudos-limit')).toHaveTextContent('You have given Ben three kudos in this session');
    expect(within(dialog).getByRole('button', { name: 'Send kudos' })).toBeDisabled();
    // Someone else still can be thanked.
    fireEvent.change(within(dialog).getByLabelText('Recipient'), { target: { value: 'fac' } });
    expect(within(dialog).queryByTestId('kudos-limit')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Send kudos' })).toBeEnabled();
    expect(sent).toHaveLength(0);
  });

  it.each(['retrospective', 'healthcheck'] as const)('never says who sent a kudos in an anonymous %s, and thanks the team rather than the room', (kind) => {
    render(<Harness kind={kind} initial={base({ settings: { isAnonymous: true }, kudos: [kudos('k1', 'ben', 'fac')] })} userId="fac" facilitator />);
    const dialog = openTab('Kudos');
    expect(within(dialog).getByText(/This session is anonymous/)).toBeInTheDocument();
    const item = within(within(dialog).getByTestId('session-kudos')).getByRole('listitem');
    expect(item).toHaveTextContent('Great job for you');
    expect(item).not.toHaveTextContent('Ben');
    expect(item).not.toHaveTextContent(/From/);
    const offered = within(within(dialog).getByLabelText('Recipient')).getAllByRole('option').map((option) => option.textContent);
    expect(offered).toEqual(['Choose a person', 'Ana', 'Ben', 'Zoé']);
  });

  it('lets the facilitator turn kudos off, after which everyone reads the kudos given and nobody sends one', () => {
    const sent: Session[] = [];
    const { unmount } = render(<Harness initial={base({ kudos: [kudos('k1', 'ben', 'ana')] })} userId="fac" facilitator sent={sent} />);
    let dialog = openTab('Kudos');
    const toggle = within(dialog).getByRole('switch', { name: 'Kudos in this session' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(toggle);
    expect(sent.at(-1)!.settings!.kudosDisabled).toBe(true);
    expect(within(dialog).getByRole('switch', { name: 'Kudos in this session' })).toHaveAttribute('aria-checked', 'false');
    unmount();

    render(<Harness initial={sent.at(-1)!} userId="ana" />);
    dialog = openTab('Kudos');
    expect(within(dialog).getByTestId('kudos-off')).toHaveTextContent('The facilitator turned kudos off for this session.');
    expect(within(dialog).queryByRole('button', { name: 'Send kudos' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('switch')).not.toBeInTheDocument();
    expect(within(dialog).getByTestId('session-kudos')).toHaveTextContent('Great job for you');
  });

  it('says a kudos the viewer receives in a polite live region, once the session is live and past its quiet seconds', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(10_000);
    let setSession: (session: Session) => void = () => undefined;
    render(<Harness initial={base({ kudos: [kudos('k0', 'ben', 'ana')] })} userId="ana" onSession={(set) => { setSession = set; }} />);
    const announcer = screen.getByTestId('kudos-announcer');
    expect(announcer).toHaveAttribute('aria-live', 'polite');
    // What the first state holds is no news.
    expect(announcer).toBeEmptyDOMElement();
    // Nor what arrives in the quiet seconds after it.
    act(() => setSession(base({ kudos: [kudos('k0', 'ben', 'ana'), kudos('k1', 'fac', 'ana')] })));
    expect(announcer).toBeEmptyDOMElement();
    vi.setSystemTime(20_000);
    act(() => setSession(base({ kudos: [kudos('k0', 'ben', 'ana'), kudos('k1', 'fac', 'ana'), kudos('k2', 'ben', 'ana', { kind: 'thanks' }), kudos('k3', 'ana', 'ben')] })));
    expect(announcer).toHaveTextContent('Ben sent you kudos: Thank you');
  });

  // A live region speaks when its content changes, and the same words set
  // again change nothing: in an anonymous session two kudos of one kind read
  // alike, as do a sender's repeats. Each kudos replaces the line instead.
  it('says a kudos that reads like the one before it again: the line is replaced, not left as it was', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(10_000);
    let setSession: (session: Session) => void = () => undefined;
    const anonymous = { settings: { isAnonymous: true } };
    render(<Harness initial={base(anonymous)} userId="ana" onSession={(set) => { setSession = set; }} />);
    vi.setSystemTime(20_000);
    const announcer = screen.getByTestId('kudos-announcer');
    act(() => setSession(base({ ...anonymous, kudos: [kudos('k1', 'ben', 'ana')] })));
    expect(announcer).toHaveTextContent('You received kudos: Great job');
    const first = announcer.firstChild;
    act(() => setSession(base({ ...anonymous, kudos: [kudos('k1', 'ben', 'ana'), kudos('k2', 'fac', 'ana')] })));
    expect(announcer).toHaveTextContent(/^You received kudos: Great job$/);
    expect(announcer.firstChild).not.toBe(first);
  });

  it('says again that the session holds as many kudos as it can when the viewer tries again', () => {
    const full = Array.from({ length: KUDOS_PER_SESSION_MAX }, (_, index) => kudos(`k${index}`, 'ben', 'fac'));
    const sent: Session[] = [];
    render(<Harness initial={base({ kudos: full })} userId="ana" sent={sent} />);
    const dialog = openTab('Kudos');
    fireEvent.change(within(dialog).getByLabelText('Recipient'), { target: { value: 'ben' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send kudos' }));
    const alert = within(dialog).getByRole('alert');
    expect(alert).toHaveTextContent('This session holds as many kudos as it can.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send kudos' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('This session holds as many kudos as it can.');
    expect(within(dialog).getByRole('alert')).not.toBe(alert);
    expect(sent).toHaveLength(0);
  });

  it('keeps the sender out of the announcement in an anonymous session', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(10_000);
    let setSession: (session: Session) => void = () => undefined;
    const anonymous = { settings: { isAnonymous: true } };
    render(<Harness initial={base(anonymous)} userId="ana" onSession={(set) => { setSession = set; }} />);
    vi.setSystemTime(20_000);
    act(() => setSession(base({ ...anonymous, kudos: [kudos('k1', 'ben', 'ana')] })));
    expect(screen.getByTestId('kudos-announcer')).toHaveTextContent('You received kudos: Great job');
    expect(screen.getByTestId('kudos-announcer')).not.toHaveTextContent('Ben');
  });
});

describe('quick polls', () => {
  it('writes a preset’s options in the session’s template language, whatever the viewer reads', () => {
    const sent: Session[] = [];
    render(<Harness initial={base({ templateLanguage: 'fr' })} userId="ana" sent={sent} />);
    const dialog = openTab('Polls');
    fireEvent.click(within(dialog).getByRole('button', { name: 'New poll' }));
    expect(within(dialog).getByLabelText('Question')).toHaveFocus();
    fireEvent.change(within(dialog).getByLabelText('Question'), { target: { value: '  Ship   on Friday? ' } });
    fireEvent.change(within(dialog).getByLabelText('Answers'), { target: { value: 'agreement' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create the poll' }));
    const created = sent.at(-1)!.polls![0];
    expect(created).toMatchObject({ authorId: 'ana', question: 'Ship on Friday?', preset: 'agreement' });
    expect(created.options.map((option) => option.label)).toEqual([
      'Tout à fait d’accord', 'D’accord', 'Ni d’accord ni pas d’accord', 'Pas d’accord', 'Pas du tout d’accord'
    ]);
    expect(within(dialog).getByRole('button', { name: 'New poll' })).toHaveFocus();
  });

  it('writes a health check’s preset in its built-in model’s language', () => {
    const sent: Session[] = [];
    render(<Harness kind="healthcheck" initial={base({ templateId: 'team_health_fr' })} userId="ana" sent={sent} />);
    const dialog = openTab('Polls');
    fireEvent.click(within(dialog).getByRole('button', { name: 'New poll' }));
    fireEvent.change(within(dialog).getByLabelText('Question'), { target: { value: 'Ready?' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create the poll' }));
    expect(sent.at(-1)!.polls![0].options.map((option) => option.label)).toEqual(['Oui', 'Non']);
  });

  it('takes options of one’s own, and says what is wrong with them', () => {
    const sent: Session[] = [];
    render(<Harness initial={base()} userId="ana" sent={sent} />);
    const dialog = openTab('Polls');
    fireEvent.click(within(dialog).getByRole('button', { name: 'New poll' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create the poll' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Write a question.');
    fireEvent.change(within(dialog).getByLabelText('Question'), { target: { value: 'Lunch?' } });
    fireEvent.change(within(dialog).getByLabelText('Answers'), { target: { value: 'custom' } });
    fireEvent.change(within(dialog).getByLabelText('Option 1'), { target: { value: 'Pizza' } });
    fireEvent.change(within(dialog).getByLabelText('Option 2'), { target: { value: 'pizza' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create the poll' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Two options say the same thing.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add an option' }));
    fireEvent.change(within(dialog).getByLabelText('Option 2'), { target: { value: 'Sushi' } });
    fireEvent.change(within(dialog).getByLabelText('Option 3'), { target: { value: 'Salad' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove option 3' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create the poll' }));
    expect(sent.at(-1)!.polls![0]).toMatchObject({ preset: 'custom', options: [{ id: 'o1', label: 'Pizza' }, { id: 'o2', label: 'Sushi' }] });
    expect(sent).toHaveLength(1);
  });

  it('counts who answered among the participants still here, and keeps the results hidden until revealed', () => {
    const answers = { fac: 'yes', ben: 'no', gone: 'yes' };
    render(<Harness initial={base({ polls: [poll('p1', { answers })] })} userId="ana" />);
    const dialog = openTab('Polls');
    // Gaston left: neither his answer nor his place counts.
    expect(within(dialog).getByTestId('poll-answered')).toHaveTextContent('2 of 3 participants answered');
    expect(within(dialog).getByText('Results hidden')).toBeInTheDocument();
    expect(within(dialog).queryByTestId('poll-results')).not.toBeInTheDocument();
    // Not the author, nor the facilitator: no control.
    expect(within(dialog).queryByRole('button', { name: /Show results/ })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument();
  });

  it('lets the author reveal the results, said in words and never by person, then close and delete the poll', () => {
    const sent: Session[] = [];
    render(<Harness initial={base({ polls: [poll('p1', { authorId: 'ana', answers: { fac: 'yes', ben: 'yes', ana: 'no' } })] })} userId="ana" sent={sent} />);
    const dialog = openTab('Polls');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show results of the poll “Ship on Friday p1?”' }));
    expect(sent.at(-1)!.polls![0].revealed).toBe(true);
    const results = within(dialog).getByRole('list', { name: 'Results of “Ship on Friday p1?”' });
    const rows = within(results).getAllByRole('listitem').map((row) => row.textContent);
    expect(rows).toEqual(['Yes2 answers, 67%', 'No1 answer, 33%']);
    expect(results).not.toHaveTextContent(/Fatima|Ben|Ana/);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close poll “Ship on Friday p1?”' }));
    expect(sent.at(-1)!.polls![0].closed).toBe(true);
    expect(within(dialog).getByText('Closed')).toBeInTheDocument();
    expect(within(dialog).getByRole('radio', { name: 'No' })).toBeDisabled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete the poll “Ship on Friday p1?”' }));
    const confirm = screen.getByRole('dialog', { name: 'Delete this poll?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(sent.at(-1)!.polls).toHaveLength(1);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete the poll “Ship on Friday p1?”' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete this poll?' })).getByRole('button', { name: 'Delete' }));
    expect(sent.at(-1)!.polls).toEqual([]);
    expect(within(dialog).getByText('No polls yet.')).toBeInTheDocument();
  });

  // French: "répondre" takes "à", so a poll is never "répondu"; the reader is
  // addressed as "vous" (docs/agents/i18n.md).
  it('says offline, in both languages, that polls can be asked and answered again once back online', () => {
    const { unmount } = render(<Harness initial={base()} userId="ana" live={false} />);
    let dialog = openTab('Polls');
    expect(within(dialog).getByText('Polls can be asked and answered again once the session is back online.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'New poll' })).toBeDisabled();
    unmount();

    render(<LanguageProvider initialLanguage="fr"><Harness initial={base()} userId="ana" live={false} /></LanguageProvider>);
    fireEvent.click(screen.getByRole('button', { name: /^Outils de la session/ }));
    dialog = screen.getByRole('dialog', { name: 'Outils de la session' });
    fireEvent.click(within(dialog).getByRole('tab', { name: /Sondages$/ }));
    expect(within(dialog).getByText('Vous pourrez de nouveau lancer des sondages et y répondre dès que la session sera de retour en ligne.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Nouveau sondage' })).toBeDisabled();
  });

  // "Close poll" goes once the poll is closed, and the newest of two open
  // polls moves below the other: either drops the focus to the page unless it
  // is put back once the closed poll is drawn (docs/agents/accessibility.md).
  it('keeps the focus on a poll it closes, on that poll’s results button, never on the page', () => {
    const polls = [poll('p1', { authorId: 'ana', createdAt: 1 }), poll('p2', { authorId: 'ana', createdAt: 2 })];
    render(<Harness initial={base({ polls })} userId="ana" />);
    const dialog = openTab('Polls');
    const close = within(dialog).getByRole('button', { name: 'Close poll “Ship on Friday p2?”' });
    close.focus();
    fireEvent.click(close);
    expect(within(dialog).getAllByRole('article').map((card) => card.getAttribute('data-poll-id'))).toEqual(['p1', 'p2']);
    expect(within(dialog).getByRole('button', { name: 'Show results of the poll “Ship on Friday p2?”' })).toHaveFocus();
  });

  it('lets the facilitator control a poll someone else asked, and names its author outside an anonymous session', () => {
    const { unmount } = render(<Harness initial={base({ polls: [poll('p1')] })} userId="fac" facilitator />);
    let dialog = openTab('Polls');
    expect(within(dialog).getByText(/Asked by Ben/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Show results/ })).toBeInTheDocument();
    unmount();
    render(<Harness initial={base({ settings: { isAnonymous: true }, polls: [poll('p1')] })} userId="fac" facilitator />);
    dialog = openTab('Polls');
    expect(within(dialog).queryByText(/Asked by/)).not.toBeInTheDocument();
  });

  it('keeps an entry this release cannot read when it writes the list', () => {
    const sent: Session[] = [];
    const future = { id: 'p9', kind: 'ranking', question: 'Order these' } as unknown as SessionPoll;
    render(<Harness initial={base({ polls: [future, poll('p1')] })} userId="ana" sent={sent} />);
    const dialog = openTab('Polls');
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Yes' }));
    expect(sent.at(-1)!.polls![0]).toEqual(future);
    expect(sent.at(-1)!.polls![1].answers).toEqual({ ana: 'yes' });
  });
});
