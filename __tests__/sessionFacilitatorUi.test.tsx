import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import SessionFacilitatorDialog from '../components/session/SessionFacilitatorDialog';
import SessionFacilitatorBand from '../components/session/SessionFacilitatorBand';
import SessionFacilitation from '../components/session/SessionFacilitation';
import SessionParticipantsPanel from '../components/session/SessionParticipantsPanel';
import { facilitatorChoices, facilitatorNameOf } from '../components/session/sessionFacilitatorChoices';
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

  it('lists a name once, the session’s entry first', () => {
    const choices = facilitatorChoices({
      participants: [person('guest-1', 'paul ')],
      roster: [paul],
      leftUserIds: [],
      facilitatorId: null,
      viewerId: 'fac',
      locale: 'en'
    });
    expect(choices.map((choice) => choice.id)).toEqual(['guest-1']);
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
