// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { kudosRecipientGroups } from '../components/session/kudos/kudosRecipients';

/**
 * Whom a kudos goes to (docs/agents/session-tools.md, *Whom a kudos goes to*):
 * in a named session, every member of the team, in the session or not, and
 * everyone still in it, a guest included, the viewer aside, each person once;
 * the people still in the session first and, when some members are not in it,
 * in two groups. In an anonymous session, the team's members only, in one
 * plain list: a group of those in the session, or a name joining the list as
 * someone comes online, would say who is behind a "Participant n".
 */

const members = [
  { id: 'fac', name: 'Fatima' },
  { id: 'ana', name: 'Ana' },
  { id: 'ben', name: 'Ben' },
  { id: 'zoe', name: 'Zoé' },
  { id: 'eli', name: 'Élise' }
];
// In the session: the viewer (Ana), Fatima, Ben, a guest who is not a member
// (Gus) and a guest who left (Gaston).
const people = [
  { id: 'fac', name: 'Fatima' },
  { id: 'ana', name: 'Ana' },
  { id: 'ben', name: 'Ben' },
  { id: 'gus', name: 'Gus' },
  { id: 'gone', name: 'Gaston' }
];
const rule = { anonymous: false, members, people, leftIds: new Set(['gone']), viewerId: 'ana', locale: 'fr' };
const named = (groups: ReturnType<typeof kudosRecipientGroups>) =>
  groups.map((group) => ({ kind: group.kind, names: group.people.map((person) => person.name) }));

describe('kudosRecipientGroups', () => {
  it('offers, in a named session, everyone still in it, then the team’s other members', () => {
    expect(named(kudosRecipientGroups(rule))).toEqual([
      { kind: 'inSession', names: ['Ben', 'Fatima', 'Gus'] },
      // Sorted the reader’s way: Élise before Zoé.
      { kind: 'otherMembers', names: ['Élise', 'Zoé'] }
    ]);
  });

  it('offers a member who left the session among the other members, and never a guest who left', () => {
    const groups = kudosRecipientGroups({ ...rule, leftIds: new Set(['gone', 'ben']) });
    expect(named(groups)).toEqual([
      { kind: 'inSession', names: ['Fatima', 'Gus'] },
      { kind: 'otherMembers', names: ['Ben', 'Élise', 'Zoé'] }
    ]);
  });

  it('draws one plain list when every member is in the session', () => {
    const here = members.filter((member) => !['zoe', 'eli'].includes(member.id));
    expect(named(kudosRecipientGroups({ ...rule, members: here }))).toEqual([{ kind: 'all', names: ['Ben', 'Fatima', 'Gus'] }]);
    expect(named(kudosRecipientGroups({ ...rule, members: undefined }))).toEqual([{ kind: 'all', names: ['Ben', 'Fatima', 'Gus'] }]);
  });

  it('draws the other members alone when nobody else is in the session, and nothing when there is nobody to thank', () => {
    expect(named(kudosRecipientGroups({ ...rule, people: [{ id: 'ana', name: 'Ana' }] }))).toEqual([
      { kind: 'otherMembers', names: ['Ben', 'Élise', 'Fatima', 'Zoé'] }
    ]);
    expect(kudosRecipientGroups({ ...rule, people: [{ id: 'ana', name: 'Ana' }], members: [{ id: 'ana', name: 'Ana' }] })).toEqual([]);
  });

  it('lists each person once, by id, under the name the session gives them', () => {
    const renamed = [{ id: 'ben', name: 'Benjamin' }, ...people, { id: 'gus', name: 'Gus' }];
    const groups = kudosRecipientGroups({ ...rule, people: renamed, members: [...members, { id: 'zoe', name: 'Zoé' }] });
    expect(named(groups)).toEqual([
      { kind: 'inSession', names: ['Benjamin', 'Fatima', 'Gus'] },
      { kind: 'otherMembers', names: ['Élise', 'Zoé'] }
    ]);
  });

  it('offers, in an anonymous session, the team’s members only, in one plain list, never the live roster', () => {
    expect(named(kudosRecipientGroups({ ...rule, anonymous: true }))).toEqual([
      { kind: 'all', names: ['Ben', 'Élise', 'Fatima', 'Zoé'] }
    ]);
    expect(kudosRecipientGroups({ ...rule, anonymous: true, members: [] })).toEqual([]);
  });

  it('skips an entry that is not a person', () => {
    const broken = [...members, null, { id: 7, name: 'Seven' }, { id: 'x' }] as unknown as typeof members;
    expect(named(kudosRecipientGroups({ ...rule, members: broken })).at(-1)).toEqual({ kind: 'otherMembers', names: ['Élise', 'Zoé'] });
  });
});
