// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  SSO_MAX_LINKS,
  findLink,
  isLinkableTeamId,
  linkStatus,
  readLinks,
  ssoIdentityId,
  withLink,
  withSignIn,
  withoutLinks
} from '../server/services/ssoLinks.js';

/**
 * The rules of a single sign-on link (`docs/agents/sso.md`), pure: what a link
 * records, which link wins, and when one still opens its team.
 */

const IDENTITY = { issuer: 'https://sso.example.org/realms/x', subject: 'sub-1', name: 'Ada', email: 'ada@example.org' };
const NOW = '2026-12-02T10:00:00.000Z';
const LATER = '2026-12-03T10:00:00.000Z';

const facilitatorLink = (record: object | null = null, epoch = 'e1') =>
  withLink(record, { identity: IDENTITY, teamId: 'team-a', role: 'facilitator', sessionEpoch: epoch, now: NOW });

describe('ssoIdentityId', () => {
  it('is one digest of the issuer and the subject, unique per issuer', () => {
    const id = ssoIdentityId(IDENTITY.issuer, IDENTITY.subject);
    expect(id).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(ssoIdentityId(IDENTITY.issuer, IDENTITY.subject)).toBe(id);
    expect(ssoIdentityId('https://other.example.org/realms/x', IDENTITY.subject)).not.toBe(id);
    // The separator keeps "a\nbc" and "ab\nc" apart.
    expect(ssoIdentityId('a', 'bc')).not.toBe(ssoIdentityId('ab', 'c'));
  });
});

describe('isLinkableTeamId', () => {
  it('takes every id a release minted, never a property every object has', () => {
    for (const id of ['0a1b2c3d4e', 'team-1', 'legacy_team.7']) expect(isLinkableTeamId(id)).toBe(true);
    for (const id of ['__proto__', 'constructor', 'prototype', '', 'a b', 'x'.repeat(129), 7, null]) {
      expect(isLinkableTeamId(id)).toBe(false);
    }
  });
});

describe('withLink', () => {
  it('creates the record on the first link, with who and when', () => {
    const { record, changed, role } = facilitatorLink();
    expect(changed).toBe(true);
    expect(role).toBe('facilitator');
    expect(record).toEqual({
      v: 1,
      issuer: IDENTITY.issuer,
      subject: IDENTITY.subject,
      name: 'Ada',
      email: 'ada@example.org',
      createdAt: NOW,
      lastSignInAt: NOW,
      teams: { 'team-a': { role: 'facilitator', sessionEpoch: 'e1', linkedAt: NOW } }
    });
  });

  it('changes nothing when the same link is made again', () => {
    const first = facilitatorLink().record;
    expect(facilitatorLink(first)).toMatchObject({ changed: false, role: 'facilitator' });
  });

  it('keeps a current facilitator link over a participant one, never the other way round', () => {
    const first = facilitatorLink().record;
    const participant = withLink(first, { identity: IDENTITY, teamId: 'team-a', role: 'participant', memberId: 'm-1', sessionEpoch: 'e1', now: LATER });
    expect(participant).toMatchObject({ changed: false, role: 'facilitator' });

    const asParticipant = withLink(null, { identity: IDENTITY, teamId: 'team-a', role: 'participant', memberId: 'm-1', sessionEpoch: 'e1', now: NOW }).record;
    const upgraded = withLink(asParticipant, { identity: IDENTITY, teamId: 'team-a', role: 'facilitator', sessionEpoch: 'e1', now: LATER });
    expect(upgraded).toMatchObject({ changed: true, role: 'facilitator' });
    expect(upgraded.record.teams['team-a']).toEqual({ role: 'facilitator', sessionEpoch: 'e1', linkedAt: LATER });
  });

  it('replaces a facilitator link the password change retired', () => {
    const first = facilitatorLink(null, 'old').record;
    const relinked = withLink(first, { identity: IDENTITY, teamId: 'team-a', role: 'participant', memberId: 'm-1', sessionEpoch: 'new', now: LATER });
    expect(relinked).toMatchObject({ changed: true, role: 'participant' });
    expect(relinked.record.teams['team-a']).toEqual({ role: 'participant', memberId: 'm-1', sessionEpoch: 'new', linkedAt: LATER });
  });

  it('follows the latest member a participant chose', () => {
    const first = withLink(null, { identity: IDENTITY, teamId: 'team-a', role: 'participant', memberId: 'm-1', sessionEpoch: 'e1', now: NOW }).record;
    const moved = withLink(first, { identity: IDENTITY, teamId: 'team-a', role: 'participant', memberId: 'm-2', sessionEpoch: 'e1', now: LATER });
    expect(moved.changed).toBe(true);
    expect(findLink(moved.record, 'team-a')).toMatchObject({ memberId: 'm-2' });
  });

  it('refuses a new team past the cap of one record, never a team already linked', () => {
    let record: object | null = null;
    for (let index = 0; index < SSO_MAX_LINKS; index += 1) {
      record = withLink(record, { identity: IDENTITY, teamId: `team-${index}`, role: 'facilitator', sessionEpoch: 'e1', now: NOW }).record;
    }
    expect(withLink(record, { identity: IDENTITY, teamId: 'one-more', role: 'facilitator', sessionEpoch: 'e1', now: NOW })).toEqual({
      record,
      changed: false,
      role: null,
      refused: 'limit'
    });
    // A team already linked is linked again (a new epoch, a new member).
    expect(withLink(record, { identity: IDENTITY, teamId: 'team-0', role: 'facilitator', sessionEpoch: 'e2', now: LATER })).toMatchObject({ changed: true, role: 'facilitator' });
  });

  it('refuses what is not a link', () => {
    type Link = Parameters<typeof withLink>[1];
    const link: Link = { identity: IDENTITY, teamId: 'team-a', role: 'facilitator', sessionEpoch: 'e1', now: NOW };
    expect(() => withLink(null, { ...link, teamId: '__proto__' })).toThrow(TypeError);
    expect(() => withLink(null, { ...link, role: 'owner' } as unknown as Link)).toThrow(TypeError);
    expect(() => withLink(null, { ...link, role: 'participant', memberId: undefined })).toThrow(TypeError);
    expect(() => withLink(null, { ...link, sessionEpoch: '' })).toThrow(TypeError);
  });
});

describe('readLinks and findLink', () => {
  it('read a record as data: a malformed link is no link', () => {
    const record = {
      teams: {
        good: { role: 'facilitator', sessionEpoch: 'e1', linkedAt: NOW },
        member: { role: 'participant', memberId: 'm-1', sessionEpoch: 'e1' },
        noEpoch: { role: 'facilitator' },
        badRole: { role: 'admin', sessionEpoch: 'e1' },
        noMember: { role: 'participant', sessionEpoch: 'e1' },
        notObject: 'facilitator'
      }
    };
    expect(readLinks(record).map((link) => link.teamId)).toEqual(['good', 'member']);
    expect(findLink(record, 'member')).toEqual({ teamId: 'member', role: 'participant', memberId: 'm-1', sessionEpoch: 'e1', linkedAt: null });
    expect(findLink(record, 'noEpoch')).toBeNull();
    expect(findLink(record, 'toString')).toBeNull();
    expect(readLinks(null)).toEqual([]);
    expect(readLinks({ teams: [] })).toEqual([]);
  });
});

describe('withoutLinks', () => {
  it('removes links, and says when none is left', () => {
    let { record } = facilitatorLink();
    record = withLink(record, { identity: IDENTITY, teamId: 'team-b', role: 'participant', memberId: 'm-1', sessionEpoch: 'e1', now: NOW }).record;
    const one = withoutLinks(record, ['team-a']);
    expect(one?.empty).toBe(false);
    expect(Object.keys(one?.record.teams ?? {})).toEqual(['team-b']);
    expect(withoutLinks(one?.record ?? null, ['team-b'])?.empty).toBe(true);
    expect(withoutLinks(record, ['team-z'])).toBeNull();
    expect(withoutLinks(null, ['team-a'])).toBeNull();
  });
});

describe('withSignIn', () => {
  it('refreshes what the provider said, and stores nobody before their first link', () => {
    const { record } = facilitatorLink();
    expect(withSignIn(record, { name: 'Ada L.', email: null, now: LATER })).toMatchObject({ name: 'Ada L.', email: null, lastSignInAt: LATER, createdAt: NOW });
    expect(withSignIn(null, { name: 'Ada', email: 'ada@example.org', now: LATER })).toBeNull();
  });
});

describe('linkStatus', () => {
  const facilitator = { teamId: 't', role: 'facilitator' as const, memberId: null, sessionEpoch: 'e1', linkedAt: NOW };
  const participant = { ...facilitator, role: 'participant' as const, memberId: 'm-1' };
  const members = [{ id: 'admin-1', role: 'facilitator' }, { id: 'm-1', role: 'participant' }];

  it('opens a team only while its epoch is the link\'s', () => {
    expect(linkStatus(facilitator, { authState: { exists: true, sessionEpoch: 'e1' }, members })).toBe('ok');
    expect(linkStatus(facilitator, { authState: { exists: true, sessionEpoch: 'e2' }, members })).toBe('revoked');
    expect(linkStatus(facilitator, { authState: { exists: false, sessionEpoch: 'e1' }, members })).toBe('team_not_found');
    expect(linkStatus(facilitator, { authState: null, members })).toBe('team_not_found');
  });

  it('needs a participant\'s member on the roster, and not as the facilitator row', () => {
    const current = { exists: true, sessionEpoch: 'e1' };
    expect(linkStatus(participant, { authState: current, members })).toBe('ok');
    expect(linkStatus(participant, { authState: current, members: members.slice(0, 1) })).toBe('member_removed');
    expect(linkStatus(participant, { authState: current, members: [{ id: 'm-1', role: 'facilitator' }] })).toBe('member_removed');
    expect(linkStatus(participant, { authState: current, members: undefined })).toBe('member_removed');
  });
});
