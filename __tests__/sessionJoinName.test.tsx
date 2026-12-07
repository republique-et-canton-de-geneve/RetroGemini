import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';

const joinSession = vi.fn();
vi.mock('../services/syncService', () => ({
  syncService: { joinSession: (...args: unknown[]) => joinSession(...args) },
}));

import { useSessionJoinName } from '../components/session/useSessionJoinName';

/**
 * The name a session screen joins under (AGENTS.md, *Avatars*, "Your own
 * name"). Both screens' join effects used to list the name in their
 * dependencies, so a rename left the session and joined it again: the person
 * was marked as gone and back, and every write still queued was dropped. The
 * hook joins the same session again under the new name instead, which is
 * what the server's roster reads, and hands the join effect the latest name.
 */
type Props = { sessionId: string; userId: string; name: string; seen?: (name: string) => void };

const Probe: React.FC<Props> = ({ sessionId, userId, name, seen }) => {
  const nameRef = useSessionJoinName(sessionId, userId, name);
  React.useEffect(() => {
    seen?.(nameRef.current);
  });
  return null;
};

describe('useSessionJoinName', () => {
  beforeEach(() => joinSession.mockClear());

  it('joins nothing on its own when the screen mounts: the join effect does', () => {
    render(<Probe sessionId="s1" userId="u1" name="Ada" />);
    expect(joinSession).not.toHaveBeenCalled();
  });

  it('joins the same session again under a new name, once, without leaving it', () => {
    const { rerender } = render(<Probe sessionId="s1" userId="u1" name="Ada" />);
    rerender(<Probe sessionId="s1" userId="u1" name="Ada Lovelace" />);
    rerender(<Probe sessionId="s1" userId="u1" name="Ada Lovelace" />);
    expect(joinSession).toHaveBeenCalledTimes(1);
    expect(joinSession).toHaveBeenCalledWith('s1', 'u1', 'Ada Lovelace');
  });

  // Another session, or another person, is the join effect's to join.
  it('leaves a change of session or of person to the join effect', () => {
    const { rerender } = render(<Probe sessionId="s1" userId="u1" name="Ada" />);
    rerender(<Probe sessionId="s2" userId="u1" name="Ada" />);
    rerender(<Probe sessionId="s2" userId="u2" name="Grace" />);
    rerender(<Probe sessionId="s3" userId="u2" name="Grace Hopper" />);
    expect(joinSession).not.toHaveBeenCalled();
  });

  it('hands the join effect the latest name, already in the commit that brings it', () => {
    const seen = vi.fn();
    const { rerender } = render(<Probe sessionId="s1" userId="u1" name="Ada" seen={seen} />);
    rerender(<Probe sessionId="s1" userId="u1" name="Ada Lovelace" seen={seen} />);
    expect(seen.mock.calls.map(([name]) => name)).toEqual(['Ada', 'Ada Lovelace']);
  });

  it('joins nothing twice under React\'s strict double run', () => {
    const { rerender } = render(<React.StrictMode><Probe sessionId="s1" userId="u1" name="Ada" /></React.StrictMode>);
    expect(joinSession).not.toHaveBeenCalled();
    rerender(<React.StrictMode><Probe sessionId="s1" userId="u1" name="Ada B" /></React.StrictMode>);
    expect(joinSession).toHaveBeenCalledTimes(1);
  });
});
