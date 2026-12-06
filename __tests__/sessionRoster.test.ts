import { describe, expect, it } from 'vitest';
import { memberJoinedChange, mergeRosterIntoParticipants, PARTICIPANT_COLOR_POOL, sessionParticipants } from '../components/session/sessionRoster';
import type { User } from '../types';

/**
 * Incident ISS (2026-10-12). Both session screens wrote the whole session on
 * every `member-roster` event, even when the roster named exactly the people
 * already on it, and the retro's version did so by renaming the current state's
 * participant objects in place. A reconnect wave is one roster per socket, so a
 * room of twenty sent twenty writes of nothing — each one a revision bump, a
 * database write and a broadcast, and each one a race the participants' real
 * writes then had to win.
 *
 * The merge now answers `null` for a roster that changes nothing, and never
 * touches what it was given.
 */

const alice: User = { id: 'u-alice', name: 'Alice', color: 'bg-rose-500', role: 'participant' };
const bob: User = { id: 'u-bob', name: 'Bob', color: 'bg-cyan-500', role: 'facilitator' };

const deepFreeze = <T>(value: T): T => {
  if (value && typeof value === 'object') {
    Object.values(value as Record<string, unknown>).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
};

describe('mergeRosterIntoParticipants', () => {
  it('answers null when the roster names exactly the participants already listed', () => {
    const participants = deepFreeze([alice, bob]);

    expect(mergeRosterIntoParticipants(participants, [
      { id: 'u-alice', name: 'Alice' },
      { id: 'u-bob', name: 'Bob' },
    ], [])).toBeNull();
  });

  it('answers null for a roster listing the same socket twice (two tabs of one person)', () => {
    expect(mergeRosterIntoParticipants([alice], [
      { id: 'u-alice', name: 'Alice' },
      { id: 'u-alice', name: 'Alice' },
    ], [])).toBeNull();
  });

  it('answers null for an empty roster: it never removes anyone', () => {
    expect(mergeRosterIntoParticipants([alice, bob], [], [])).toBeNull();
  });

  // Review of 48.0 (one's own name, AGENTS.md *Avatars*). The server lists one
  // roster entry per socket, never one per person. After a rename the tab that
  // made it joins again under the new name, while the person's other sockets
  // (a second tab, the projected screen, a phone, or anyone else on the
  // facilitator seat the team password shares) still carry the old one until
  // they reload. The rename route has already written the new name on the
  // session's copy, dated (`nameAt`): a roster entry is only what one socket
  // joined under. Folding each entry in turn wrote the session on every roster
  // event (incident ISS again), and put the old name back for the whole room
  // when the stale socket came last.
  describe('one id listed under two names (a rename seen from another socket)', () => {
    const renamed: User = { ...alice, name: 'Alicia', nameAt: 1_700_000_000_000 };

    it('answers null whichever socket the roster lists first', () => {
      const participants = deepFreeze([renamed, bob]);

      expect(mergeRosterIntoParticipants(participants, [
        { id: 'u-alice', name: 'Alicia' },
        { id: 'u-bob', name: 'Bob' },
        { id: 'u-alice', name: 'Alice' },
      ], [])).toBeNull();
      expect(mergeRosterIntoParticipants(participants, [
        { id: 'u-alice', name: 'Alice' },
        { id: 'u-bob', name: 'Bob' },
        { id: 'u-alice', name: 'Alicia' },
      ], [])).toBeNull();
    });

    it('never puts the old name back over the dated one, even from the stale socket alone', () => {
      expect(mergeRosterIntoParticipants(deepFreeze([renamed]), [{ id: 'u-alice', name: 'Alice' }], [])).toBeNull();
    });

    it('answers null for an undated row when one of its sockets carries its name, in either order', () => {
      const participants = deepFreeze([alice]);

      expect(mergeRosterIntoParticipants(participants, [
        { id: 'u-alice', name: 'Alice' },
        { id: 'u-alice', name: 'Ally' },
      ], [])).toBeNull();
      expect(mergeRosterIntoParticipants(participants, [
        { id: 'u-alice', name: 'Ally' },
        { id: 'u-alice', name: 'Alice' },
      ], [])).toBeNull();
    });

    it('still gives an undated row the name its sockets joined under', () => {
      expect(mergeRosterIntoParticipants([alice], [{ id: 'u-alice', name: 'Ally' }], [])).toEqual([{ ...alice, name: 'Ally' }]);
    });

    // The date was the old id's rename. The row now belongs to an id the
    // record may date otherwise, or not at all, and a row matched by name may
    // be someone else's: a date carried over would make the roster's spelling
    // win against that id's own rename.
    it('still lets a dated row pass to the new id of the person who came back under its name, without its date', () => {
      const merged = mergeRosterIntoParticipants([renamed], [{ id: 'u-alice-new-device', name: 'alicia' }], [renamed]);

      expect(merged).toEqual([{ ...alice, id: 'u-alice-new-device', name: 'alicia' }]);
      expect(merged?.[0]).not.toHaveProperty('nameAt');
    });
  });

  // The rename route dates the team record first, then the live session's
  // copy. A copy the patch never reached (a rename made from the Dashboard or
  // from another session, a patch that lost its races) stays behind, and the
  // health check has no first-state reconcile to put it right. So a row takes
  // the record's name and date whenever the record dates the member as late or
  // later than the row: the rule of the retrospective's reconcile
  // (memberName.js → reconciledNameAndDate). The server vouches for that pair
  // against the same record (participantNameGuard.js).
  describe("the team record's dated names", () => {
    const recorded: User = { ...alice, name: 'Alicia', nameAt: 2_000 };

    it('gives a dated row the name and date the record holds when the record is later', () => {
      const participants = deepFreeze([{ ...alice, name: 'Ally', nameAt: 1_000 }, bob]);

      expect(mergeRosterIntoParticipants(participants, [{ id: alice.id, name: 'Ally' }], [recorded, bob]))
        .toEqual([recorded, bob]);
    });

    it("gives an undated row the record's dated name over the name its socket joined under", () => {
      expect(mergeRosterIntoParticipants(deepFreeze([alice]), [{ id: alice.id, name: 'Alice' }], [recorded]))
        .toEqual([recorded]);
    });

    it("takes the record's name on an equal date, as the reconcile does", () => {
      expect(mergeRosterIntoParticipants(deepFreeze([{ ...alice, name: 'Ally', nameAt: 2_000 }]), [{ id: alice.id, name: 'Ally' }], [recorded]))
        .toEqual([recorded]);
    });

    it('keeps a row dated later than the record this screen holds', () => {
      expect(mergeRosterIntoParticipants(deepFreeze([{ ...alice, name: 'Ali', nameAt: 3_000 }]), [{ id: alice.id, name: 'Alice' }], [recorded]))
        .toBeNull();
    });

    it("answers null once the row holds the record's name and date", () => {
      expect(mergeRosterIntoParticipants(deepFreeze([recorded]), [{ id: alice.id, name: 'Alice' }], [recorded])).toBeNull();
    });

    it('reads a record row whose date is not one as undated: the socket\'s name, as before', () => {
      const undated = { ...alice, name: 'Alicia', nameAt: '2000' } as unknown as User;

      expect(mergeRosterIntoParticipants(deepFreeze([alice]), [{ id: alice.id, name: 'Ally' }], [undated]))
        .toEqual([{ ...alice, name: 'Ally' }]);
    });

    it("leaves a row's date that is not one where it is when nothing else changes", () => {
      const odd = { ...alice, nameAt: 'soon' } as unknown as User;

      expect(mergeRosterIntoParticipants(deepFreeze([odd]), [{ id: alice.id, name: 'Alice' }], [alice])).toBeNull();
    });
  });

  // Codex review on PR #507: the retro used to match names exactly, and the
  // shared rule matches them case-insensitively. Two team members whose names
  // only differ in case are still two people: the name fallback is for one
  // person who came back under a new id, never for merging two known members.
  it('keeps two team members whose names only differ in case apart', () => {
    const alexUpper: User = { id: 'u-alex-1', name: 'Alex', color: 'bg-rose-500', role: 'participant' };
    const alexLower: User = { id: 'u-alex-2', name: 'alex', color: 'bg-cyan-500', role: 'participant' };
    const participants = deepFreeze([alexUpper]);

    const merged = mergeRosterIntoParticipants(participants, [
      { id: 'u-alex-1', name: 'Alex' },
      { id: 'u-alex-2', name: 'alex' },
    ], [alexUpper, alexLower]);

    expect(merged).toEqual([alexUpper, alexLower]);
  });

  it('still lets one person who rejoined under a new id take over their own row', () => {
    const merged = mergeRosterIntoParticipants([alice], [
      { id: 'u-alice-new-device', name: 'alice' },
    ], [alice]);

    expect(merged).toEqual([{ ...alice, id: 'u-alice-new-device', name: 'alice' }]);
  });

  // An avatar is a member's choice, kept under their id in the team's map.
  // The row someone takes over under a new id is matched by name, and may be
  // another person's of the same name: its picture does not pass with it.
  it('leaves the avatar behind when a row passes to a new id', () => {
    const chosen = deepFreeze([{ ...alice, avatar: 'fox', avatarAt: 100 }]);

    const merged = mergeRosterIntoParticipants(chosen, [{ id: 'u-alice-new-device', name: 'alice' }], [alice]);

    expect(merged).toEqual([{ ...alice, id: 'u-alice-new-device', name: 'alice' }]);
    expect(merged?.[0]).not.toHaveProperty('avatar');
    expect(merged?.[0]).not.toHaveProperty('avatarAt');
  });

  // A row that passes to another id and back within one roster ends with its
  // id and name, but without what it left behind on the way: its picture, or
  // its date. That is a change, and the session is written (`sameRow`). Each
  // case alone, so that each part of the comparison is the one that tells.
  it('writes a row that passed to another id and back without its picture', () => {
    const chosen = deepFreeze([{ ...alice, avatar: 'fox', avatarAt: 100 }]);

    expect(mergeRosterIntoParticipants(chosen, [{ id: 'u-alice-2', name: 'Alice' }, { id: alice.id, name: 'Alice' }], []))
      .toEqual([alice]);
  });

  it('writes a row that passed to another id and back without its date', () => {
    const dated = deepFreeze([{ ...alice, nameAt: 1_000 }]);

    expect(mergeRosterIntoParticipants(dated, [{ id: 'u-alice-2', name: 'Alice' }, { id: alice.id, name: 'Alice' }], []))
      .toEqual([alice]);
  });

  it("keeps the avatar of a row that only takes the roster's spelling of its name", () => {
    const chosen = deepFreeze([{ ...alice, name: 'alice ', avatar: 'fox', avatarAt: 100 }]);

    const merged = mergeRosterIntoParticipants(chosen, [{ id: alice.id, name: 'Alice' }], [alice]);

    expect(merged).toEqual([{ ...alice, name: 'Alice', avatar: 'fox', avatarAt: 100 }]);
  });

  it('adds a newcomer, with the colour and role the team record gives them', () => {
    const carol: User = { id: 'u-carol', name: 'Carol', color: 'bg-lime-500', role: 'facilitator' };

    const merged = mergeRosterIntoParticipants([alice], [
      { id: 'u-alice', name: 'Alice' },
      { id: 'u-carol', name: 'Carol' },
    ], [carol]);

    expect(merged).toEqual([alice, { id: 'u-carol', name: 'Carol', color: 'bg-lime-500', role: 'facilitator' }]);
  });

  it('gives a newcomer the team does not know a pool colour and the participant role', () => {
    const merged = mergeRosterIntoParticipants([alice], [{ id: 'guest', name: 'Guest' }], []);

    expect(merged?.[1]).toEqual({
      id: 'guest',
      name: 'Guest',
      color: PARTICIPANT_COLOR_POOL[1 % PARTICIPANT_COLOR_POOL.length],
      role: 'participant',
    });
  });

  it('matches a known participant by name regardless of case and spacing, and adopts the roster identity', () => {
    const participants = deepFreeze([{ ...alice, id: 'old-id', name: 'alice ' }]);

    const merged = mergeRosterIntoParticipants(participants, [{ id: 'u-alice', name: 'Alice' }], []);

    expect(merged).toEqual([{ ...alice, id: 'u-alice', name: 'Alice' }]);
  });

  // Every client writes the participant list, and the server stores its
  // entries as they come: an entry that is not an object with a string id and
  // name is data no person stands behind. The merge passes it through where it
  // is, matches nobody against it and adds nobody for it, and must not throw:
  // both screens merge every roster event the server sends.
  it('passes an entry that is not a person through untouched, and matches nobody against it', () => {
    const notPeople = [null, undefined, 'Alice', 42, { id: 'u-bob' }, { name: 'alice' }, { id: 7, name: 'Bob' }, { id: 'u-x', name: 7 }];
    const participants = deepFreeze([...notPeople, alice] as unknown as User[]);

    const merged = mergeRosterIntoParticipants(participants, [
      { id: 'u-bob', name: 'Bob' },
      { id: 'u-alice-new-device', name: 'alice' },
    ], [bob]);

    expect(merged).toEqual([
      ...notPeople,
      { ...alice, id: 'u-alice-new-device', name: 'alice' },
      bob,
    ]);
  });

  it('answers null for a roster that only names the people already listed beside entries that are not people', () => {
    const participants = deepFreeze([null, { id: 'u-bob' }, alice] as unknown as User[]);

    expect(mergeRosterIntoParticipants(participants, [{ id: 'u-alice', name: 'Alice' }], [])).toBeNull();
  });

  it('gives a newcomer the pool colour that follows the people listed, not the entries that are not people', () => {
    const merged = mergeRosterIntoParticipants([null, alice] as unknown as User[], [{ id: 'guest', name: 'Guest' }], []);

    expect(merged?.[2]).toEqual({
      id: 'guest',
      name: 'Guest',
      color: PARTICIPANT_COLOR_POOL[1 % PARTICIPANT_COLOR_POOL.length],
      role: 'participant',
    });
  });

  // The roster is built from what each client sent when it joined, and the
  // server checks no more than that the id and the name are set
  // (`buildSessionRoster`): an entry is always an object, but its name or its
  // id may be something other than a string.
  it('skips a roster entry whose id or name is not a string', () => {
    const roster = [{ id: 'u-x', name: {} }, { id: 5, name: 'Five' }, { id: 'u-y', name: true }, { id: 'guest', name: 'Guest' }];

    const merged = mergeRosterIntoParticipants([alice], roster as unknown as { id: string; name: string }[], []);

    expect(merged?.map((p) => p.id)).toEqual(['u-alice', 'guest']);
  });

  it('never mutates the participants it was given (they belong to the rendered state)', () => {
    // Frozen: an in-place rename throws in strict mode instead of silently
    // editing the state React is still rendering.
    const participants = deepFreeze([{ ...alice, id: 'old-id' }, bob]);

    const merged = mergeRosterIntoParticipants(participants, [
      { id: 'u-alice', name: 'Alice' },
      { id: 'u-dan', name: 'Dan' },
    ], []);

    expect(participants[0].id).toBe('old-id');
    expect(participants).toHaveLength(2);
    expect(merged).not.toBe(participants);
    expect(merged?.[1]).toBe(bob);
  });
});

/**
 * Review finding D on the incident ISS branch. Both screens handled
 * `member-joined` with a closure over the session they were mounted with, so
 * anyone who joined later looked missing on every reconnect and the whole
 * session was written again each time. The rule is now the roster's, for a
 * roster of one, and it answers `null` when there is nothing to write.
 */
describe('memberJoinedChange', () => {
  it('answers null for someone already listed and not marked as left', () => {
    const state = deepFreeze({ participants: [alice, bob], leftUsers: [] as string[] });

    expect(memberJoinedChange(state, { id: 'u-bob', name: 'Bob' }, [])).toBeNull();
  });

  it('answers null for a stale socket of a renamed person joining again', () => {
    const renamed: User = { ...alice, name: 'Alicia', nameAt: 1_700_000_000_000 };

    expect(memberJoinedChange({ participants: [renamed] }, { id: 'u-alice', name: 'Alice' }, [])).toBeNull();
  });

  it("gives the joiner's dated row the record's later rename", () => {
    const stale: User = { ...alice, name: 'Ally', nameAt: 1_000 };
    const recorded: User = { ...alice, name: 'Alicia', nameAt: 2_000 };

    expect(memberJoinedChange({ participants: [stale] }, { id: alice.id, name: 'Ally' }, [recorded]))
      .toEqual({ participants: [recorded] });
  });

  it('adds a newcomer by the roster rule', () => {
    const carol: User = { id: 'u-carol', name: 'Carol', color: 'bg-lime-500', role: 'participant' };

    const change = memberJoinedChange({ participants: [alice] }, { id: 'u-carol', name: 'Carol' }, [carol]);

    expect(change).toEqual({ participants: [alice, { id: 'u-carol', name: 'Carol', color: 'bg-lime-500', role: 'participant' }] });
  });

  it('clears the "has left" mark of someone who reconnects, and touches nothing else', () => {
    const state = deepFreeze({ participants: [alice, bob], leftUsers: ['u-bob', 'u-other'] });

    const change = memberJoinedChange(state, { id: 'u-bob', name: 'Bob' }, []);

    expect(change).toEqual({ leftUsers: ['u-other'] });
    expect(state.leftUsers).toEqual(['u-bob', 'u-other']);
  });

  it('does both in one change for a newcomer who was marked as left', () => {
    const change = memberJoinedChange({ participants: [alice], leftUsers: ['guest'] }, { id: 'guest', name: 'Guest' }, []);

    expect(change?.participants?.map((p) => p.id)).toEqual(['u-alice', 'guest']);
    expect(change?.leftUsers).toEqual([]);
  });

  it('treats a session that has not loaded yet as having nobody', () => {
    expect(memberJoinedChange(undefined, { id: 'u-alice', name: 'Alice' }, [alice])?.participants).toEqual([
      { id: 'u-alice', name: 'Alice', color: 'bg-rose-500', role: 'participant' },
    ]);
  });
});

// The list the session screens draw people from (their `getParticipants`),
// and where the board and the Discuss topic find a card's author
// (utils/cardHue.ts): one person per id and per name.
describe('sessionParticipants', () => {
  const claire: User = { id: 'u-claire', name: 'Claire', color: 'bg-indigo-500', role: 'participant' };

  it('lists the session’s participants in their order, and the viewer last when it does not list them yet', () => {
    expect(sessionParticipants([alice, bob], claire)).toEqual([alice, bob, claire]);
  });

  it('lists the viewer once, as the session holds them, when it does', () => {
    const listedClaire = { ...claire, color: 'bg-lime-500' };
    expect(sessionParticipants([listedClaire, alice], claire)).toEqual([listedClaire, alice]);
  });

  it('lists the viewer alone for a session with nobody yet', () => {
    expect(sessionParticipants(undefined, claire)).toEqual([claire]);
    expect(sessionParticipants([], claire)).toEqual([claire]);
  });

  // Every client writes the participant list, so what the session holds there
  // is data. The screens' own copies read a list that is not one (`{}`) as
  // nobody, and the shared function must not throw where they did not.
  it('lists the viewer alone when the session’s list is not a list', () => {
    expect(sessionParticipants({} as unknown as User[], claire)).toEqual([claire]);
    expect(sessionParticipants('Alice' as unknown as User[], claire)).toEqual([claire]);
  });

  // The same data, read by both screens on every render: an entry that is not
  // an object with a string id and name made both of them throw for everyone
  // in the room. It is skipped, and it neither stands for the viewer nor takes
  // the name of the person listed after it.
  it('skips an entry that is not a person, and lists everyone else', () => {
    const notPeople = [null, undefined, 'Alice', 42, { id: 'u-x' }, { name: 'Bob' }, { id: 7, name: 'Seven' }, { id: 'u-y', name: 7 }];
    const listed = deepFreeze([...notPeople, alice, bob] as unknown as User[]);

    expect(sessionParticipants(listed, claire)).toEqual([alice, bob, claire]);
  });

  it('lists the viewer when only an entry that is not a person carries their id', () => {
    expect(sessionParticipants([{ id: 'u-claire' }] as unknown as User[], claire)).toEqual([claire]);
  });

  it('lists a person whose name an entry that is not a person carries before them', () => {
    expect(sessionParticipants([{ id: 7, name: 'Alice' }, alice] as unknown as User[], bob)).toEqual([alice, bob]);
  });

  it('lists each id once, the first entry kept', () => {
    expect(sessionParticipants([alice, { ...alice, color: 'bg-lime-500' }, bob], bob)).toEqual([alice, bob]);
  });

  // The stated residual (AGENTS.md → *The presence panel merges participants
  // by name*): two people whose names differ only in case are listed once.
  it('lists each name once, matched trimmed and in any case, the first one listed kept', () => {
    const alexUpper: User = { id: 'u-alex-1', name: 'Alex', color: 'bg-rose-500', role: 'participant' };
    const alexLower: User = { id: 'u-alex-2', name: ' alex ', color: 'bg-cyan-500', role: 'participant' };
    expect(sessionParticipants([alexUpper, alexLower, bob], bob)).toEqual([alexUpper, bob]);
    // The viewer too, when someone listed before them has their name.
    expect(sessionParticipants([alexUpper], alexLower)).toEqual([alexUpper]);
  });

  it('never mutates the participants it was given (they belong to the rendered state)', () => {
    const participants = deepFreeze([alice, bob]);
    expect(() => sessionParticipants(participants, claire)).not.toThrow();
    expect(participants).toEqual([alice, bob]);
  });
});
