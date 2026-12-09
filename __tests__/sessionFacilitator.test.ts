import { describe, expect, it } from 'vitest';
import {
  isFacilitatorIdValue,
  isSessionFacilitator,
  mayChooseSessionFacilitator,
  sessionFacilitatorIdOf,
  sessionRoleOf
} from '../utils/sessionFacilitator.js';

/**
 * Who facilitates one retrospective or health check (51.0): the rules the
 * server's guard and the screens share. A session names its facilitator by
 * member id, or names nobody and the team's facilitator facilitates it, as
 * before. The team's facilitator may always choose again; so may the member
 * the session names; nobody else.
 */

const TEAM_FACILITATOR = { id: 'fac1', role: 'facilitator' };
const ALICE = { id: 'm-alice', role: 'participant' };
const BOB = { id: 'm-bob', role: 'participant' };

describe('the facilitator of one session', () => {
  it('reads the member a session names, and nothing that is not a member id', () => {
    expect(sessionFacilitatorIdOf({ facilitatorId: 'm-alice' })).toBe('m-alice');
    for (const value of [undefined, null, '', '__proto__', 'constructor', 'a b', 'x'.repeat(65), 42, {}, ['m-alice']]) {
      expect(sessionFacilitatorIdOf({ facilitatorId: value }), String(value)).toBeNull();
    }
    expect(sessionFacilitatorIdOf(null)).toBeNull();
    expect(sessionFacilitatorIdOf(undefined)).toBeNull();
  });

  it('stores nobody (the team’s facilitator) or a member id, nothing else', () => {
    expect(isFacilitatorIdValue(null)).toBe(true);
    expect(isFacilitatorIdValue(undefined)).toBe(true);
    expect(isFacilitatorIdValue('m-alice')).toBe(true);
    for (const value of ['', '__proto__', 'a b', 42, {}, [], true]) {
      expect(isFacilitatorIdValue(value), String(value)).toBe(false);
    }
  });

  it('leaves a session that names nobody to the team’s facilitator, as before', () => {
    const session = {};
    expect(sessionRoleOf({ session, userId: 'fac1', teamRole: 'facilitator' })).toBe('facilitator');
    expect(sessionRoleOf({ session, userId: 'm-alice', teamRole: 'participant' })).toBe('participant');
    expect(isSessionFacilitator(session, TEAM_FACILITATOR)).toBe(true);
    expect(isSessionFacilitator(session, ALICE)).toBe(false);
  });

  it('gives a session that names a member to that member, and to nobody else', () => {
    const session = { facilitatorId: 'm-alice' };
    expect(sessionRoleOf({ session, userId: 'm-alice', teamRole: 'participant' })).toBe('facilitator');
    expect(sessionRoleOf({ session, userId: 'm-bob', teamRole: 'participant' })).toBe('participant');
    // The team's facilitator facilitates it no more, and may still choose again.
    expect(sessionRoleOf({ session, userId: 'fac1', teamRole: 'facilitator' })).toBe('team-facilitator');
    expect(isSessionFacilitator(session, ALICE)).toBe(true);
    expect(isSessionFacilitator(session, TEAM_FACILITATOR)).toBe(false);
    expect(isSessionFacilitator(session, BOB)).toBe(false);
  });

  it('lets the team’s facilitator and the session’s choose who facilitates, and nobody else', () => {
    const named = { facilitatorId: 'm-alice' };
    expect(mayChooseSessionFacilitator(named, ALICE)).toBe(true);
    expect(mayChooseSessionFacilitator(named, TEAM_FACILITATOR)).toBe(true);
    expect(mayChooseSessionFacilitator(named, BOB)).toBe(false);
    expect(mayChooseSessionFacilitator({}, TEAM_FACILITATOR)).toBe(true);
    expect(mayChooseSessionFacilitator({}, ALICE)).toBe(false);
  });

  it('reads a role from the team only when it is the team’s facilitator', () => {
    const session = {};
    for (const teamRole of [undefined, null, 'admin', 'Facilitator', {}]) {
      expect(sessionRoleOf({ session, userId: 'fac1', teamRole }), String(teamRole)).toBe('participant');
    }
    // Nor does a user without an id facilitate a session that names one.
    expect(sessionRoleOf({ session: { facilitatorId: 'm-alice' }, userId: undefined, teamRole: 'participant' })).toBe('participant');
    expect(isSessionFacilitator({ facilitatorId: 'm-alice' }, null)).toBe(false);
  });
});
