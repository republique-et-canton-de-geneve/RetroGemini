import type { User } from '../../types';
import { isValidRaterId } from '../../utils/memberId.js';
import { parseEmailInput } from '../../utils/emailAddress.js';

/**
 * Who one session can be handed to (51.0, *Session-shared*,
 * docs/agents/session-shared.md), one rule for the retrospective and the
 * health check. The rules of who may hand it, and to whom it goes, are
 * `utils/sessionFacilitator.js`, which the server enforces.
 */

export interface FacilitatorChoice {
  id: string;
  name: string;
  /** The person looking at the dialog: said in words beside the name. */
  isViewer: boolean;
  /**
   * The member's address, given only when another choice bears the same name:
   * an invitation never checks that a name is free, and the address is what
   * tells two namesakes apart. Read from the team's own row of the member
   * (`roster`), and only when it is one valid address (utils/emailAddress.js).
   */
  address?: string;
}

// Names are matched trimmed and case-insensitively, as the screens' own
// participant list matches them (sessionRoster.ts).
const nameKey = (name: string) => name.trim().toLowerCase();

// Every client writes the participant list, so its entries are read as data.
const isPerson = (entry: unknown): entry is User =>
  typeof entry === 'object' &&
  entry !== null &&
  isValidRaterId((entry as { id?: unknown }).id) &&
  typeof (entry as { name?: unknown }).name === 'string';

/**
 * The people the dialog lists, by name: the session's people, then the
 * team's members who have not joined it yet, each id once. One name is one
 * person back under another id (another device, a fresh link, a member removed
 * and invited again): the team's member who bears it, whose id the
 * participant list gives that person's row once they join (sessionRoster.ts),
 * else the first one listed. Where the name cannot say who is who, it hides
 * nobody: two members of the team are never one person (every member can be
 * named, each told apart by their address), and someone who is not a member
 * stays beside the members whose name two of them bear. The team's
 * facilitator is never a row — that seat is the dialog's first choice,
 * "nobody named" — nor is anyone marked as having left, and only a row
 * claims a name: a member marked as having left hides nobody. The one the
 * session names is always a row, so the choice in force is always one of
 * the options.
 */
export const facilitatorChoices = ({
  participants,
  roster,
  leftUserIds,
  facilitatorId,
  viewerId,
  locale
}: {
  participants: readonly User[] | undefined;
  roster: readonly User[] | undefined;
  leftUserIds: readonly string[] | undefined;
  facilitatorId: string | null;
  viewerId: string;
  locale: string;
}): FacilitatorChoice[] => {
  const left = new Set(leftUserIds ?? []);
  // The team's own row of each member, how many members who can be named
  // (the seat cannot) bear each name, and the names of those who are a row.
  const members = new Map<string, User>();
  const membersNamed = new Map<string, number>();
  const membersOffered = new Set<string>();
  for (const entry of roster ?? []) {
    if (!isPerson(entry) || members.has(entry.id)) continue;
    members.set(entry.id, entry);
    if (entry.role === 'facilitator') continue;
    const key = nameKey(entry.name);
    membersNamed.set(key, (membersNamed.get(key) ?? 0) + 1);
    if (!left.has(entry.id) || entry.id === facilitatorId) membersOffered.add(key);
  }
  const ids = new Set<string>();
  // The names someone who is not a member already stands for.
  const othersNamed = new Set<string>();
  const choices: FacilitatorChoice[] = [];
  for (const entry of [...(participants ?? []), ...(roster ?? [])]) {
    if (!isPerson(entry) || entry.role === 'facilitator' || ids.has(entry.id)) continue;
    ids.add(entry.id);
    const inForce = entry.id === facilitatorId;
    if (left.has(entry.id) && !inForce) continue;
    if (!members.has(entry.id)) {
      // Not a member: the one member who bears the name is that person, when
      // they are a row, and the first one listed under a name stands for the
      // others.
      const key = nameKey(entry.name);
      const taken = (membersNamed.get(key) === 1 && membersOffered.has(key)) || othersNamed.has(key);
      othersNamed.add(key);
      if (taken && !inForce) continue;
    }
    choices.push({ id: entry.id, name: entry.name, isViewer: entry.id === viewerId });
  }
  const offered = new Map<string, number>();
  for (const choice of choices) offered.set(nameKey(choice.name), (offered.get(nameKey(choice.name)) ?? 0) + 1);
  for (const choice of choices) {
    if ((offered.get(nameKey(choice.name)) ?? 0) < 2) continue;
    const address = parseEmailInput(members.get(choice.id)?.email);
    if (address.ok && address.email) choice.address = address.email;
  }
  return choices.sort((a, b) => a.name.localeCompare(b.name, locale, { sensitivity: 'base' }));
};

/**
 * The name of the member a session names, from its people first, then from
 * the team's members; `null` when it names nobody, or someone neither lists
 * (a member removed from the team since).
 */
export const facilitatorNameOf = (
  facilitatorId: string | null,
  participants: readonly User[] | undefined,
  roster: readonly User[] | undefined
): string | null => {
  if (!facilitatorId) return null;
  const found = [...(participants ?? []), ...(roster ?? [])].find((entry) => isPerson(entry) && entry.id === facilitatorId);
  return found ? found.name : null;
};
