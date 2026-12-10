import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import SessionFacilitatorDialog from '../components/session/SessionFacilitatorDialog';
import SessionFacilitatorBand from '../components/session/SessionFacilitatorBand';
import SessionFacilitation from '../components/session/SessionFacilitation';
import SessionParticipantsPanel from '../components/session/SessionParticipantsPanel';
import SessionFacilitatorField from '../components/dashboard/SessionFacilitatorField';
import { facilitatorChoices, facilitatorNameOf } from '../components/session/sessionFacilitatorChoices';
import { memberJoinedChange, mergeRosterIntoParticipants } from '../components/session/sessionRoster';
import { User } from '../types';
import { effectivePair, tokenContrast } from './helpers/tailwindTheme';

/**
 * Who facilitates one session (51.0, *Session-shared*): the choices the
 * dialog offers, the dialog, the band under the header and the panel's role
 * lines. The server's side is `socketSessionAuthorization.test.ts` → "a
 * facilitator for one session"; the screens', `sessionFacilitatorScreens.test.tsx`.
 */

const person = (id: string, name: string, role: User['role'] = 'participant'): User => ({ id, name, color: 'bg-indigo-500', role });
const fran = person('fac', 'Fran', 'facilitator');
const paul = person('par1', 'Paul');
const pia = person('par2', 'Pia');
const zoe = person('par3', 'Zoé');

afterEach(cleanup);

describe('facilitatorChoices', () => {
  it('offers the session’s people and the team’s members, never the team’s facilitator seat, by name', () => {
    const choices = facilitatorChoices({
      participants: [fran, zoe, paul],
      roster: [fran, paul, pia],
      leftUserIds: [],
      facilitatorId: null,
      viewerId: 'par1',
      locale: 'en'
    });
    expect(choices).toEqual([
      { id: 'par1', name: 'Paul', isViewer: true },
      { id: 'par2', name: 'Pia', isViewer: false },
      { id: 'par3', name: 'Zoé', isViewer: false }
    ]);
  });

  it('leaves out who has left, unless the session names them, and every entry that is not a person', () => {
    const choices = facilitatorChoices({
      participants: [paul, pia, { id: '__proto__', name: 'Evil', color: '', role: 'participant' }, null as unknown as User],
      roster: [{ ...person('par4', 'Paula') }, { id: 'par5', name: 7 } as unknown as User],
      leftUserIds: ['par1', 'par2'],
      facilitatorId: 'par2',
      viewerId: 'fac',
      locale: 'en'
    });
    expect(choices.map((choice) => choice.id)).toEqual(['par4', 'par2']);
  });

  it('lists a name once, as the member who bears it', () => {
    const choices = facilitatorChoices({
      participants: [person('guest-1', 'paul ')],
      roster: [paul],
      leftUserIds: [],
      facilitatorId: null,
      viewerId: 'fac',
      locale: 'en'
    });
    expect(choices.map((choice) => choice.id)).toEqual(['par1']);
  });

  // Paul once took part under another id (another device, a member removed
  // and invited again): that entry stays in the session's list for good.
  const stale = person('stale0001', 'Paul');
  const idsOf = (participants: User[], leftUserIds: string[], facilitatorId: string | null = null) =>
    facilitatorChoices({ participants, roster: [fran, paul, pia], leftUserIds, facilitatorId, viewerId: 'fac', locale: 'en' })
      .map((choice) => choice.id);

  it('offers a member whom an entry of their name that has left would hide', () => {
    expect(idsOf([stale], ['stale0001'])).toEqual(['par1', 'par2']);
    expect(idsOf([stale, paul], ['stale0001'])).toEqual(['par1', 'par2']);
  });

  it('offers the member, not another id of their name, as the participant list keeps them once they join', () => {
    expect(idsOf([stale], [])).toEqual(['par1', 'par2']);
    // When Paul joins, the participant list gives the old entry his member id.
    expect(mergeRosterIntoParticipants([stale], [{ id: 'par1', name: 'Paul' }], [fran, paul, pia])?.map((row) => row.id))
      .toEqual(['par1']);
  });

  // The facilitator marked Paul as having left, and he came back under
  // another id (a fresh link): his row takes that id, and his member row,
  // still marked as having left, is no option and claims no name.
  it('offers someone back under another id when the member of their name is marked as having left', () => {
    const change = memberJoinedChange({ participants: [fran, paul, pia], leftUsers: ['par1'] }, { id: 'guest-1', name: 'Paul' }, [fran, paul, pia]);
    const rows = change?.participants ?? [];
    expect(rows.map((row) => row.id)).toEqual(['fac', 'guest-1', 'par2']);
    expect(change?.leftUsers).toBeUndefined();
    expect(idsOf(rows, ['par1'])).toEqual(['guest-1', 'par2']);
    // The one the session names is an option, and claims its name.
    expect(idsOf(rows, ['par1'], 'par1')).toEqual(['par1', 'par2']);
  });

  it('keeps the choice in force among the options, whoever bears its name', () => {
    expect(idsOf([stale], [], 'par1')).toContain('par1');
    expect(idsOf([stale], [], 'stale0001')).toEqual(expect.arrayContaining(['stale0001', 'par1']));
  });

  // Two members may share a name (an invitation never checks it): each can be
  // named, and their addresses tell them apart.
  it('offers every member of the team, namesakes too, each told apart by their address', () => {
    const alex = { ...person('m1', 'Alex Martin'), email: 'alex.martin@example.org' };
    const namesake = { ...person('m2', 'ALEX MARTIN'), email: 'alex.martin2@example.org' };
    const choices = facilitatorChoices({
      participants: [alex],
      roster: [fran, alex, namesake, pia],
      leftUserIds: [],
      facilitatorId: null,
      viewerId: 'fac',
      locale: 'en'
    });
    expect(choices).toEqual([
      { id: 'm1', name: 'Alex Martin', isViewer: false, address: 'alex.martin@example.org' },
      { id: 'm2', name: 'ALEX MARTIN', isViewer: false, address: 'alex.martin2@example.org' },
      { id: 'par2', name: 'Pia', isViewer: false }
    ]);
  });

  // Someone who is not a member, under a name two members bear, may be either
  // of them: the name cannot say which, so it hides neither.
  it('never hides a member behind a guest of a name two members bear', () => {
    const alex = { ...person('m1', 'Alex Martin'), email: 'alex.martin@example.org' };
    const namesake = { ...person('m2', 'Alex Martin'), email: 'alex.martin2@example.org' };
    const choices = facilitatorChoices({
      participants: [person('guest-1', 'alex martin')],
      roster: [alex, namesake],
      leftUserIds: [],
      facilitatorId: null,
      viewerId: 'fac',
      locale: 'en'
    });
    expect(choices.map((choice) => [choice.id, choice.address])).toEqual([
      ['guest-1', undefined],
      ['m1', 'alex.martin@example.org'],
      ['m2', 'alex.martin2@example.org']
    ]);
  });

  // Value: protects=the team's facilitator seat never counts as a member bearing a name, so a guest of that name stays hidden behind the one member;
  // fails_when=the seat is counted among the members of a name; why_new=no test gives the seat a member's name; seam=none; no_claim=none beyond protects
  it('hides a guest behind the one member of their name, even when the seat bears it too', () => {
    const choices = facilitatorChoices({
      participants: [person('guest-1', 'Paul')],
      roster: [person('fac', 'Paul', 'facilitator'), paul],
      leftUserIds: [],
      facilitatorId: null,
      viewerId: 'fac',
      locale: 'en'
    });
    expect(choices.map((choice) => choice.id)).toEqual(['par1']);
  });

  it('gives a namesake no address the team’s row does not hold as one valid address', () => {
    const choices = facilitatorChoices({
      participants: [{ ...person('m1', 'Alex Martin'), email: 'session.copy@example.org' }],
      roster: [person('m1', 'Alex Martin'), { ...person('m2', 'Alex Martin'), email: 'alex\u202E@example.org' }],
      leftUserIds: [],
      facilitatorId: null,
      viewerId: 'fac',
      locale: 'en'
    });
    expect(choices.map((choice) => [choice.id, choice.address])).toEqual([
      ['m1', undefined],
      ['m2', undefined]
    ]);
  });

  it('names the member a session names, from its people or the team’s, and nobody else', () => {
    expect(facilitatorNameOf('par2', [paul], [pia])).toBe('Pia');
    expect(facilitatorNameOf('par1', [paul], [{ ...paul, name: 'Paul Roster' }])).toBe('Paul');
    expect(facilitatorNameOf('gone', [paul], [pia])).toBeNull();
    expect(facilitatorNameOf(null, [paul], [pia])).toBeNull();
  });
});

describe('SessionFacilitatorDialog', () => {
  const choices = [
    { id: 'par1', name: 'Paul', isViewer: false },
    { id: 'par2', name: 'Pia', isViewer: false }
  ];

  it('opens on the choice in force, and hands the session to the one picked', () => {
    const onChoose = vi.fn();
    render(
      <SessionFacilitatorDialog choices={choices} facilitatorId={null} viewerIsNamed={false} onChoose={onChoose} onClose={vi.fn()} />
    );
    const dialog = screen.getByRole('dialog', { name: 'Who facilitates this session?' });
    const team = within(dialog).getByRole('radio', { name: 'The team’s facilitator' }) as HTMLInputElement;
    expect(team.checked).toBe(true);

    fireEvent.click(within(dialog).getByRole('radio', { name: 'Pia' }));
    // The team's facilitator is told the role can come back to them.
    expect(dialog.textContent).toContain('You can take it back at any time.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    expect(onChoose).toHaveBeenCalledWith('par2');
  });

  it('gives the session back to the team’s facilitator', () => {
    const onChoose = vi.fn();
    render(
      <SessionFacilitatorDialog choices={choices} facilitatorId="par1" viewerIsNamed onChoose={onChoose} onClose={vi.fn()} />
    );
    const inForce = screen.getByRole('radio', { name: 'Paul' }) as HTMLInputElement;
    expect(inForce.checked).toBe(true);
    // The keyboard starts on the choice in force, not on the first radio.
    expect(document.activeElement).toBe(inForce);
    fireEvent.click(screen.getByRole('radio', { name: 'The team’s facilitator' }));
    // The member who facilitates is told what handing it over costs them.
    expect(screen.getByRole('dialog').textContent).toContain('You will no longer facilitate this session');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onChoose).toHaveBeenCalledWith(null);
  });

  it('closes without a write when nothing changed, and Cancel writes nothing', () => {
    const onChoose = vi.fn();
    const onClose = vi.fn();
    render(
      <SessionFacilitatorDialog choices={choices} facilitatorId="par1" viewerIsNamed={false} onChoose={onChoose} onClose={onClose} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onChoose).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onChoose).not.toHaveBeenCalled();
  });

  // Someone else may change the choice while the dialog is open (the member
  // named hands it on, another holder of the team password names someone):
  // until the viewer picks, the radios follow the choice in force, so
  // confirming untouched never writes back one that is no longer in force.
  it('follows a change made meanwhile until the viewer picks, and keeps their pick after', () => {
    const onChoose = vi.fn();
    const onClose = vi.fn();
    const dialog = (facilitatorId: string | null) => (
      <SessionFacilitatorDialog choices={choices} facilitatorId={facilitatorId} viewerIsNamed={false} onChoose={onChoose} onClose={onClose} />
    );
    const { rerender } = render(dialog('par1'));
    rerender(dialog('par2'));
    expect((screen.getByRole('radio', { name: 'Pia' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onChoose).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('radio', { name: 'Paul' }));
    rerender(dialog(null));
    expect((screen.getByRole('radio', { name: 'Paul' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onChoose).toHaveBeenCalledWith('par1');
  });

  it('tells namesakes apart by their address, in the name of each radio', () => {
    const onChoose = vi.fn();
    render(
      <SessionFacilitatorDialog
        choices={[
          { id: 'm1', name: 'Alex Martin', isViewer: true, address: 'alex.martin@example.org' },
          { id: 'm2', name: 'Alex Martin', isViewer: false, address: 'alex.martin2@example.org' }
        ]}
        facilitatorId={null}
        viewerIsNamed={false}
        onChoose={onChoose}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByRole('radio', { name: 'Alex Martin (alex.martin@example.org) (you)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Alex Martin (alex.martin2@example.org)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onChoose).toHaveBeenCalledWith('m2');
  });

  it('marks the viewer, says when nobody else can take it yet, and waits for the connection', () => {
    const onChoose = vi.fn();
    const { rerender } = render(
      <SessionFacilitatorDialog choices={[{ id: 'par1', name: 'Paul', isViewer: true }]} facilitatorId={null} viewerIsNamed={false} onChoose={onChoose} onClose={vi.fn()} />
    );
    expect(screen.getByRole('radio', { name: 'Paul (you)' })).toBeTruthy();

    rerender(<SessionFacilitatorDialog choices={[]} facilitatorId={null} viewerIsNamed={false} onChoose={onChoose} onClose={vi.fn()} />);
    expect(screen.getByRole('dialog').textContent).toContain('Nobody else can facilitate this session yet');

    rerender(<SessionFacilitatorDialog choices={choices} facilitatorId={null} viewerIsNamed={false} disabled onChoose={onChoose} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Paul' }));
    const confirm = screen.getByRole('button', { name: 'Confirm' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.click(confirm);
    expect(onChoose).not.toHaveBeenCalled();
  });
});

describe('SessionFacilitatorField', () => {
  it('offers both namesakes when a session is created, each with their address', () => {
    render(
      <SessionFacilitatorField
        id="facilitator"
        members={[
          fran,
          { ...person('m1', 'Alex Martin'), email: 'alex.martin@example.org' },
          { ...person('m2', 'Alex Martin'), email: 'alex.martin2@example.org' }
        ]}
        value=""
        onChange={vi.fn()}
        viewerId="fac"
      />
    );
    const options = within(screen.getByRole('combobox')).getAllByRole('option').map((option) => option.textContent);
    expect(options).toEqual([
      'The team’s facilitator',
      'Alex Martin (alex.martin@example.org)',
      'Alex Martin (alex.martin2@example.org)'
    ]);
  });
});

describe('SessionFacilitatorBand', () => {
  const statusOf = () => screen.getByRole('status');

  it('keeps its status region mounted and says nothing while nobody is named', () => {
    render(<SessionFacilitatorBand named={false} viewer="participant" facilitatorName={null} onHandOver={vi.fn()} onTakeBack={vi.fn()} />);
    expect(statusOf().textContent).toBe('');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('tells the member named that they facilitate, and lets them hand it over', () => {
    const onHandOver = vi.fn();
    render(<SessionFacilitatorBand named viewer="named" facilitatorName="Paul" onHandOver={onHandOver} onTakeBack={vi.fn()} />);
    expect(statusOf().textContent).toBe('You facilitate this session.');
    fireEvent.click(screen.getByRole('button', { name: 'Hand over…' }));
    expect(onHandOver).toHaveBeenCalled();
  });

  it('lets the team’s facilitator take it back, at once', () => {
    const onTakeBack = vi.fn();
    render(<SessionFacilitatorBand named viewer="team-facilitator" facilitatorName="Paul" onHandOver={vi.fn()} onTakeBack={onTakeBack} />);
    expect(statusOf().textContent).toBe('Paul facilitates this session.');
    fireEvent.click(screen.getByRole('button', { name: 'Take back facilitation' }));
    expect(onTakeBack).toHaveBeenCalled();
  });

  it('tells everyone else who facilitates, with no control, and a member it cannot name as such', () => {
    const { rerender } = render(<SessionFacilitatorBand named viewer="participant" facilitatorName="Paul" onHandOver={vi.fn()} onTakeBack={vi.fn()} />);
    expect(statusOf().textContent).toBe('Paul facilitates this session.');
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<SessionFacilitatorBand named viewer="participant" facilitatorName={null} onHandOver={vi.fn()} onTakeBack={vi.fn()} />);
    expect(statusOf().textContent).toBe('Another member facilitates this session.');
  });

  it('holds its buttons while the connection is down', () => {
    const onTakeBack = vi.fn();
    render(<SessionFacilitatorBand named viewer="team-facilitator" facilitatorName="Paul" disabled onHandOver={vi.fn()} onTakeBack={onTakeBack} />);
    const button = screen.getByRole('button', { name: 'Take back facilitation' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });
});

describe('SessionFacilitation', () => {
  const draw = (session: { facilitatorId?: string | null }, viewer: User, chooserOpen: boolean, onChooserOpenChange = vi.fn(), onChoose = vi.fn()) =>
    render(
      <SessionFacilitation
        session={session}
        participants={[fran, paul, pia]}
        roster={[fran, paul, pia, zoe]}
        currentUser={viewer}
        isLive
        chooserOpen={chooserOpen}
        onChooserOpenChange={onChooserOpenChange}
        onChoose={onChoose}
      />
    );

  it('closes the dialog of a viewer who may no longer choose, and never draws it for them', () => {
    const onChooserOpenChange = vi.fn();
    draw({ facilitatorId: 'par2' }, paul, true, onChooserOpenChange);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onChooserOpenChange).toHaveBeenCalledWith(false);
  });

  it('offers the team’s members who have not joined, and writes the choice then closes', () => {
    const onChooserOpenChange = vi.fn();
    const onChoose = vi.fn();
    draw({}, fran, true, onChooserOpenChange, onChoose);
    fireEvent.click(screen.getByRole('radio', { name: 'Zoé' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onChoose).toHaveBeenCalledWith('par3');
    expect(onChooserOpenChange).toHaveBeenLastCalledWith(false);
  });

  it('opens the dialog from the band of the member who facilitates', () => {
    const onChooserOpenChange = vi.fn();
    draw({ facilitatorId: 'par1' }, paul, false, onChooserOpenChange);
    fireEvent.click(screen.getByRole('button', { name: 'Hand over…' }));
    expect(onChooserOpenChange).toHaveBeenCalledWith(true);
  });
});

describe('the participants panel and the facilitator of one session', () => {
  const panel = (props: Partial<React.ComponentProps<typeof SessionParticipantsPanel>> = {}) =>
    render(
      <SessionParticipantsPanel
        participants={[fran, paul, pia]}
        connectedUsers={new Set(['fac', 'par1', 'par2'])}
        currentUser={fran}
        isFacilitator={false}
        isCollapsed={false}
        memberStatus={() => null}
        footer="footer"
        onToggleCollapse={vi.fn()}
        onInvite={vi.fn()}
        getMemberDisplay={(member) => ({ displayName: member.name, initials: member.name.slice(0, 2) })}
        {...props}
      />
    );
  const roleLineOf = (name: string) => {
    const row = screen.getAllByTestId('participant-row').find((candidate) => within(candidate).queryByText(name));
    if (!row) throw new Error(`no row for ${name}`);
    return row.textContent ?? '';
  };

  it('names the member a session names as its facilitator, and the seat as the team’s', () => {
    panel({ facilitatorId: 'par1' });
    expect(roleLineOf('Paul')).toContain('facilitator');
    expect(roleLineOf('Paul')).not.toContain('team');
    expect(roleLineOf('Fran')).toContain('team facilitator');
    expect(roleLineOf('Pia')).toContain('participant');
  });

  it('keeps every line as written in an anonymous session, where a marked row would name its pseudonym', () => {
    panel({ facilitatorId: 'par1', anonymous: true });
    expect(roleLineOf('Paul')).toContain('participant');
    expect(roleLineOf('Fran')).toContain('facilitator');
    expect(roleLineOf('Fran')).not.toContain('team');
  });

  it('offers the choice of facilitator to whoever may make it', () => {
    const onChooseFacilitator = vi.fn();
    const { rerender } = panel();
    expect(screen.queryByRole('button', { name: 'Choose the facilitator…' })).toBeNull();
    rerender(
      <SessionParticipantsPanel
        participants={[fran, paul]}
        connectedUsers={new Set(['fac'])}
        currentUser={fran}
        isFacilitator={false}
        isCollapsed={false}
        memberStatus={() => null}
        footer="footer"
        onToggleCollapse={vi.fn()}
        onInvite={vi.fn()}
        onChooseFacilitator={onChooseFacilitator}
        getMemberDisplay={(member) => ({ displayName: member.name, initials: member.name.slice(0, 2) })}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Choose the facilitator…' }));
    expect(onChooseFacilitator).toHaveBeenCalled();
  });
});

describe('the look of who facilitates, measured', () => {
  const TEXT = 4.5;
  const expectText = (element: Element, what: string) => {
    const pair = effectivePair(element);
    expect(pair.ratio, `${what}: ${pair.fg} on ${pair.bg}`).toBeGreaterThanOrEqual(TEXT);
  };

  it('reads the band and its buttons at 4.5:1, a held button included', () => {
    const { rerender } = render(
      <SessionFacilitatorBand named viewer="team-facilitator" facilitatorName="Paul" onHandOver={vi.fn()} onTakeBack={vi.fn()} />
    );
    expectText(screen.getByRole('status'), 'the band');
    expectText(screen.getByRole('button', { name: 'Take back facilitation' }), 'take back');
    rerender(<SessionFacilitatorBand named viewer="named" facilitatorName="Paul" disabled onHandOver={vi.fn()} onTakeBack={vi.fn()} />);
    const held = screen.getByRole('button', { name: 'Hand over…' });
    expect(held.className).not.toMatch(/opacity/);
    expectText(held, 'a held hand-over');
  });

  it('draws the dialog in the shared frame, its choices readable checked or not', () => {
    render(
      <SessionFacilitatorDialog
        choices={[{ id: 'par1', name: 'Paul', isViewer: false }]}
        facilitatorId="par1"
        viewerIsNamed
        onChoose={vi.fn()}
        onClose={vi.fn()}
      />
    );
    const dialog = screen.getByRole('dialog');
    expect((dialog.parentElement as HTMLElement).classList).toContain('bg-slate-900/45');
    expect(dialog.classList).toContain('bg-white');
    expect(dialog.classList).toContain('border-slate-200');
    expectText(within(dialog).getByText('The team’s facilitator'), 'a choice');
    expectText(within(dialog).getByText(/^The facilitator runs this session/), 'the body');
    fireEvent.click(within(dialog).getByRole('radio', { name: 'The team’s facilitator' }));
    expectText(within(dialog).getByText(/^You will no longer facilitate/), 'the hint');
    // A checked choice is tinted (has-checked:): its text on that tint.
    const option = within(dialog).getByText('Paul').closest('label') as HTMLElement;
    expect(option.className).toContain('has-checked:bg-indigo-50');
    expect(tokenContrast('slate-900', 'indigo-50')).toBeGreaterThanOrEqual(TEXT);
  });
});
