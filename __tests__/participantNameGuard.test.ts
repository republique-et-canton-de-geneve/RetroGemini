// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { needsMemberRows, vouchParticipantNames } from '../server/services/participantNameGuard.js';

// A participant entry's `nameAt` makes its name win over the roster and the
// team record (sessionRoster.ts, memberName.js). Every client of a session
// writes the participant list, dates included, so the server keeps a date
// only when it can vouch for it: the stored session already holds that entry
// as it is (the own-name route's patch), or the team record's member row holds
// the same name and date. AGENTS.md, *Avatars*, "Your own name".

type Blob = Record<string, unknown>;

const session = (participants: unknown[], extra: Blob = {}): Blob => ({
  id: 's1',
  teamId: 'teamA',
  phase: 'BRAINSTORM',
  participants,
  ...extra
});

describe('vouchParticipantNames', () => {
  it('drops a date that neither the stored session nor the team record holds, and keeps the name', () => {
    const stored = session([{ id: 'u1', name: 'Ann', color: 'bg-rose-500' }]);
    const incoming = session([{ id: 'u1', name: 'Planted', color: 'bg-rose-500', nameAt: 5 }]);
    const members = [{ id: 'u1', name: 'Ann' }];

    const { blob, dropped } = vouchParticipantNames(incoming, stored, members);

    expect(dropped).toEqual(['u1']);
    expect((blob as Blob).participants).toEqual([{ id: 'u1', name: 'Planted', color: 'bg-rose-500' }]);
    expect((blob as Blob).phase).toBe('BRAINSTORM');
  });

  it('keeps a name and date the team record holds for that member', () => {
    // A client that took the record's later rename (the roster merge, the
    // retrospective's first-state reconcile) before the route's patch landed.
    const stored = session([{ id: 'u1', name: 'Ann' }]);
    const incoming = session([{ id: 'u1', name: 'Annie', nameAt: 10 }]);
    const members = [{ id: 'u1', name: 'Annie', nameAt: 10 }];

    const result = vouchParticipantNames(incoming, stored, members);

    expect(result.dropped).toEqual([]);
    expect(result.blob).toBe(incoming);
  });

  it('keeps an entry the stored session already holds as it is, with no member rows to read', () => {
    const stored = session([{ id: 'u1', name: 'Annie', nameAt: 10 }]);
    const incoming = session([{ id: 'u1', name: 'Annie', nameAt: 10 }], { phase: 'GROUP' });

    expect(needsMemberRows(incoming, stored)).toBe(false);
    const result = vouchParticipantNames(incoming, stored, null);
    expect(result.dropped).toEqual([]);
    expect(result.blob).toBe(incoming);
  });

  it('drops a date the record holds with another name, or a later date with the record\'s name', () => {
    const stored = session([{ id: 'u1', name: 'Annie', nameAt: 10 }, { id: 'u2', name: 'Bob', nameAt: 20 }]);
    const incoming = session([
      { id: 'u1', name: 'Planted', nameAt: 10 },
      { id: 'u2', name: 'Bob', nameAt: 9_999_999_999_999 }
    ]);
    const members = [{ id: 'u1', name: 'Annie', nameAt: 10 }, { id: 'u2', name: 'Bob', nameAt: 20 }];

    const { blob, dropped } = vouchParticipantNames(incoming, stored, members);

    expect(dropped).toEqual(['u1', 'u2']);
    expect((blob as Blob).participants).toEqual([{ id: 'u1', name: 'Planted' }, { id: 'u2', name: 'Bob' }]);
  });

  it('drops a date that another member\'s row holds', () => {
    const incoming = session([{ id: 'u1', name: 'Bob', nameAt: 20 }]);
    const members = [{ id: 'u1', name: 'Ann' }, { id: 'u2', name: 'Bob', nameAt: 20 }];

    expect(vouchParticipantNames(incoming, session([]), members).dropped).toEqual(['u1']);
  });

  it('fails closed: with no member rows, a date the stored session does not hold is dropped', () => {
    const incoming = session([{ id: 'u1', name: 'Annie', nameAt: 10 }]);

    expect(vouchParticipantNames(incoming, session([{ id: 'u1', name: 'Ann' }]), null).dropped).toEqual(['u1']);
    // Session creation: nothing is stored yet.
    expect(vouchParticipantNames(incoming, null, null).dropped).toEqual(['u1']);
  });

  it('counts an archived member\'s row like an active one', () => {
    // The retrospective's reconcile reads both lists; the caller passes both.
    const incoming = session([{ id: 'u9', name: 'Former', nameAt: 30 }]);
    const rows = [{ id: 'u1', name: 'Ann' }, { id: 'u9', name: 'Former', nameAt: 30 }];

    expect(vouchParticipantNames(incoming, session([]), rows).dropped).toEqual([]);
  });

  it('leaves an entry with no date, or with a value that is not one, as it was sent', () => {
    const incoming = session([
      { id: 'u1', name: 'Ann' },
      { id: 'u2', name: 'Bob', nameAt: '20' },
      { id: 'u3', name: 'Cid', nameAt: 0 },
      'not an entry',
      null
    ]);

    expect(needsMemberRows(incoming, session([]))).toBe(false);
    const result = vouchParticipantNames(incoming, session([]), null);
    expect(result.dropped).toEqual([]);
    expect(result.blob).toBe(incoming);
  });

  it('reads a blob with no participant list as nothing to vouch for', () => {
    const noList = { id: 's1', teamId: 'teamA' };
    const notAList = { id: 's1', participants: { u1: { id: 'u1', nameAt: 5 } } };

    expect(needsMemberRows(noList, null)).toBe(false);
    expect(needsMemberRows(notAList, null)).toBe(false);
    expect(vouchParticipantNames(noList, null, null)).toEqual({ blob: noList, dropped: [] });
    expect(vouchParticipantNames(notAList, null, null)).toEqual({ blob: notAList, dropped: [] });
    expect(vouchParticipantNames(null, null, null)).toEqual({ blob: null, dropped: [] });
  });

  it('never changes the blobs or the rows it is given', () => {
    const stored = session([{ id: 'u1', name: 'Ann', nameAt: 4 }]);
    const incoming = session([{ id: 'u1', name: 'Planted', nameAt: 5 }, { id: 'u2', name: 'Bob', nameAt: 20 }]);
    const members = [{ id: 'u2', name: 'Bob', nameAt: 20 }];
    const before = structuredClone({ stored, incoming, members });

    const { blob } = vouchParticipantNames(incoming, stored, members);

    expect({ stored, incoming, members }).toEqual(before);
    expect(blob).not.toBe(incoming);
    expect((blob as Blob).participants).toEqual([{ id: 'u1', name: 'Planted' }, { id: 'u2', name: 'Bob', nameAt: 20 }]);
  });
});

describe('needsMemberRows', () => {
  it('is true only for a dated entry the stored session does not hold as it is', () => {
    const stored = session([{ id: 'u1', name: 'Annie', nameAt: 10 }]);

    expect(needsMemberRows(session([{ id: 'u1', name: 'Annie', nameAt: 10 }]), stored)).toBe(false);
    expect(needsMemberRows(session([{ id: 'u1', name: 'Annie', nameAt: 11 }]), stored)).toBe(true);
    expect(needsMemberRows(session([{ id: 'u1', name: 'Other', nameAt: 10 }]), stored)).toBe(true);
    expect(needsMemberRows(session([{ id: 'u2', name: 'Annie', nameAt: 10 }]), stored)).toBe(true);
    expect(needsMemberRows(session([{ id: 'u1', name: 'Annie', nameAt: 10 }]), null)).toBe(true);
  });
});
