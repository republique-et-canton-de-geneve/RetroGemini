import type { User } from '../../types';
import { isValidRaterId } from '../../utils/memberId.js';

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
 * team's members who have not joined it yet, each id once and each name once
 * (the session's entry first). The team's facilitator is never a row — that
 * seat is the dialog's first choice, "nobody named" — nor is anyone marked as
 * having left, except the member the session names, so the choice in force is
 * always one of the options.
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
  const ids = new Set<string>();
  const names = new Set<string>();
  const choices: FacilitatorChoice[] = [];
  for (const entry of [...(participants ?? []), ...(roster ?? [])]) {
    if (!isPerson(entry) || entry.role === 'facilitator') continue;
    const key = nameKey(entry.name);
    if (ids.has(entry.id) || names.has(key)) continue;
    ids.add(entry.id);
    names.add(key);
    if (left.has(entry.id) && entry.id !== facilitatorId) continue;
    choices.push({ id: entry.id, name: entry.name, isViewer: entry.id === viewerId });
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
