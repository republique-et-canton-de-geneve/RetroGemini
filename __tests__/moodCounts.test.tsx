import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import ParticipantsPanel from '../components/session/ParticipantsPanel';
import SessionHeader from '../components/session/SessionHeader';
import type { RetroSession, User } from '../types';

/**
 * Who has answered the opening question (docs/agents/mood.md), where the
 * Welcome step says it outside the step: the participants panel's checks and
 * its line under the list, and the header's count. Each counts the answers to
 * the question in force, whichever it is; an answer to another question, or
 * an older release's happiness vote while another question is asked, is not
 * one of them.
 */

const facilitator: User = { id: 'fac', name: 'Fran', color: 'bg-indigo-500', role: 'facilitator' };
const alice: User = { id: 'a', name: 'Alice', color: 'bg-rose-500', role: 'participant' };
const bob: User = { id: 'b', name: 'Bob', color: 'bg-emerald-500', role: 'participant' };
const carol: User = { id: 'c', name: 'Carol', color: 'bg-amber-500', role: 'participant' };

const makeSession = (overrides: Partial<RetroSession> = {}, settings: Partial<RetroSession['settings']> = {}): RetroSession => ({
  id: 's1',
  teamId: 'team-1',
  name: 'Retro',
  date: new Date().toISOString(),
  status: 'IN_PROGRESS',
  phase: 'WELCOME',
  participants: [facilitator, alice, bob, carol],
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
    timerInitial: 0,
    ...settings
  },
  tickets: [],
  groups: [],
  actions: [],
  happiness: {},
  roti: {},
  finishedUsers: [],
  ...overrides
});

const renderPanel = (session: RetroSession) =>
  render(
    <ParticipantsPanel
      session={session}
      participants={[facilitator, alice, bob, carol]}
      activityUsers={{}}
      connectedUsers={new Set(['fac', 'a', 'b', 'c'])}
      currentUser={facilitator}
      isFacilitator
      isCollapsed={false}
      onToggleCollapse={vi.fn()}
      onInvite={vi.fn()}
      getMemberDisplay={(member: User) => ({ displayName: member.name, initials: member.name.slice(0, 2).toUpperCase() })}
    />
  );

const rowOf = (name: string) => {
  const row = screen.getAllByTestId('participant-row').find((candidate) => within(candidate).queryByText(name));
  if (!row) throw new Error(`no participant row for ${name}`);
  return row;
};

const answered = (name: string) => within(rowOf(name)).queryByRole('img', { name: 'Vote recorded' }) !== null;

const renderHeaderCount = (session: RetroSession) => {
  render(
    <SessionHeader
      session={session}
      phases={['ICEBREAKER', 'WELCOME', 'OPEN_ACTIONS']}
      isFacilitator={false}
      handleExit={vi.fn()}
      setPhase={vi.fn()}
      updateSession={vi.fn()}
      localParticipantsPanelCollapsed
      participantsCount={3}
      currentUser={alice}
      onInvite={vi.fn()}
      isRetroTipsOpen={false}
      onToggleRetroTips={vi.fn()}
    />
  );
  const icon = [...document.querySelectorAll('.material-symbols-outlined')].find((element) => element.textContent === 'groups');
  if (!icon?.parentElement) throw new Error('no participants chip in the header');
  return icon.parentElement;
};

afterEach(cleanup);

describe('the participants panel during the Welcome step', () => {
  it('checks those who answered the sprint question, and says how many submitted their happiness', () => {
    renderPanel(makeSession({ happiness: { a: 4, b: 2 }, moodAnswers: { c: { energy: 3 } } }));
    expect([answered('Alice'), answered('Bob'), answered('Carol')]).toEqual([true, true, false]);
    expect(document.body.textContent).toContain('2 / 4 submitted happiness');
  });

  it('checks those who answered another question in force, and says how many answered it', () => {
    renderPanel(makeSession({ happiness: { a: 4, b: 2 }, moodAnswers: { b: { safety: 1 }, c: { energy: 3 } } }, { moodQuestion: 'energy' }));
    expect([answered('Alice'), answered('Bob'), answered('Carol')]).toEqual([false, false, true]);
    expect(document.body.textContent).toContain('1 / 4 answered');
  });

  it('leaves out an answer from someone who has left', () => {
    renderPanel(makeSession({ moodAnswers: { b: { energy: 2 }, c: { energy: 3 } }, leftUsers: ['c'] }, { moodQuestion: 'energy' }));
    expect(document.body.textContent).toContain('1 / 3 answered');
  });
});

describe('the header’s count during the Welcome step', () => {
  it('counts the answers to the question in force, and says it counts votes', () => {
    const sprint = renderHeaderCount(makeSession({ happiness: { a: 4, b: 2 }, moodAnswers: { c: { energy: 3 } } }));
    expect(sprint.textContent).toBe('groups2/3voted');
    cleanup();
    const energy = renderHeaderCount(makeSession({ happiness: { a: 4, b: 2 }, moodAnswers: { c: { energy: 3 } } }, { moodQuestion: 'energy' }));
    expect(energy.textContent).toBe('groups1/3voted');
  });
});
