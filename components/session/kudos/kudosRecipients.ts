/**
 * Whom a kudos goes to (docs/agents/session-tools.md, *Whom a kudos goes to*).
 * Pure: the session tools work it out once per render (useSessionTools), the
 * kudos form draws it (KudosPanel), and a card offers kudos to its author only
 * when the list holds them (cardTools.ts).
 *
 * - **A named session**: every member of the team, in the session or not, and
 *   everyone still in it, a guest who is not a member included; the viewer
 *   aside, each person once (by id), named as the session names them. A guest
 *   who left is not offered; a former member never is (the screens pass
 *   `team.members`, never `archivedMembers`). The people still in the session
 *   come first and, when some members are not in it, the list draws two
 *   labelled groups, so the viewer reads who is here and who is not.
 * - **An anonymous session**: the team's members only, the viewer aside, in
 *   one plain list, never the live roster: a name joining the list as
 *   "Participant 5" comes online would say who Participant 5 is (the invitees
 *   rule of docs/agents/session-shared.md), and so would a group of the people
 *   in the session.
 *
 * Each group is sorted by name, the reader's way.
 */

export interface KudosPerson {
  id: string;
  name: string;
}

/**
 * One group of the recipient list, never empty: `all` is drawn as a plain
 * list; `inSession` (the people still in the session) and `otherMembers` (the
 * team's members who are not) under their label.
 */
export interface KudosRecipientGroup {
  kind: 'all' | 'inSession' | 'otherMembers';
  people: KudosPerson[];
}

interface RecipientsRule {
  anonymous: boolean;
  /** The team's members. */
  members: readonly KudosPerson[] | undefined;
  /** The session's participants, those who left included. */
  people: readonly KudosPerson[];
  /** Who the facilitator marked as having left. */
  leftIds: ReadonlySet<string>;
  viewerId: string;
  locale: string;
}

// The team record and the session are data every client writes: an entry
// that is not a person names nobody.
const isPerson = (entry: unknown): entry is KudosPerson =>
  typeof entry === 'object' && entry !== null
  && typeof (entry as { id?: unknown }).id === 'string'
  && typeof (entry as { name?: unknown }).name === 'string';

/** The people of a list but the viewer, each id once (the first one listed wins). */
const othersOnce = (list: readonly unknown[], viewerId: string): KudosPerson[] => {
  const seen = new Set<string>([viewerId]);
  const people: KudosPerson[] = [];
  for (const entry of list) {
    if (!isPerson(entry) || seen.has(entry.id)) continue;
    seen.add(entry.id);
    people.push({ id: entry.id, name: entry.name });
  }
  return people;
};

/** The groups of the recipient list, in the order it draws them; none for nobody to thank. */
export const kudosRecipientGroups = ({ anonymous, members, people, leftIds, viewerId, locale }: RecipientsRule): KudosRecipientGroup[] => {
  const byName = (a: KudosPerson, b: KudosPerson) => a.name.localeCompare(b.name, locale);
  const team = othersOnce(Array.isArray(members) ? members : [], viewerId);
  if (anonymous) return team.length > 0 ? [{ kind: 'all', people: team.sort(byName) }] : [];

  const listed = othersOnce(people, viewerId);
  const here = listed.filter((person) => !leftIds.has(person.id));
  const hereIds = new Set(here.map((person) => person.id));
  // A member the session lists (one who left) keeps the session's name for them.
  const sessionName = new Map(listed.map((person) => [person.id, person.name]));
  const others = team
    .filter((member) => !hereIds.has(member.id))
    .map((member) => ({ id: member.id, name: sessionName.get(member.id) ?? member.name }));

  if (others.length === 0) return here.length > 0 ? [{ kind: 'all', people: here.sort(byName) }] : [];
  return [
    ...(here.length > 0 ? [{ kind: 'inSession' as const, people: here.sort(byName) }] : []),
    { kind: 'otherMembers', people: others.sort(byName) }
  ];
};
