import type { RetroSettings } from '../types';

/**
 * What the retrospective's Discuss step takes up: every topic, the topics
 * with votes, or the N most voted (docs/agents/session-shared.md → *What gets
 * discussed*). The facilitator chooses it in the Discuss bar; it is stored in
 * the settings (`discussScope`, `discussTopCount`, facilitator-only in
 * sessionGuard.js), so every screen reads the same choice and it survives a
 * reconnection and a pod restart. The topics it leaves out stay listed, after
 * the others, said to be set aside: nothing is hidden or faded.
 */

/** The numbers "the N most voted topics" offers. */
export const DISCUSS_TOP_COUNTS = [1, 2, 3, 4, 5, 10, 15, 20] as const;

export type DiscussScope =
  | { kind: 'all' }
  | { kind: 'voted' }
  | { kind: 'top'; count: number };

const EVERY_TOPIC: DiscussScope = { kind: 'all' };

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1;

/**
 * The facilitator's choice as the settings hold it. Absent is every topic,
 * the Discuss step as it always was. Written by any client, it is data: any
 * other value reads as every topic, which hides nothing. A count the list
 * does not offer (a later release's) is honoured as it is.
 */
export const readDiscussScope = (settings: Pick<RetroSettings, 'discussScope' | 'discussTopCount'>): DiscussScope => {
  if (settings.discussScope === 'voted') return { kind: 'voted' };
  if (settings.discussScope === 'top' && isCount(settings.discussTopCount)) return { kind: 'top', count: settings.discussTopCount };
  return EVERY_TOPIC;
};

/** The settings that store a choice. The count goes with "the most voted" alone. */
export const discussScopeSettings = (scope: DiscussScope): Pick<RetroSettings, 'discussScope' | 'discussTopCount'> => ({
  discussScope: scope.kind,
  discussTopCount: scope.kind === 'top' ? scope.count : undefined,
});

/**
 * Stores a choice in the settings, as the facilitator's write does: the count
 * is removed with any other choice, never left behind. Mutates the settings,
 * like the other session helpers.
 */
export const writeDiscussScope = (settings: RetroSettings, scope: DiscussScope): void => {
  const { discussScope, discussTopCount } = discussScopeSettings(scope);
  settings.discussScope = discussScope;
  if (discussTopCount === undefined) delete settings.discussTopCount;
  else settings.discussTopCount = discussTopCount;
};

/** The choice as one value of the bar's select. */
export const discussScopeValue = (scope: DiscussScope): string => (scope.kind === 'top' ? `top-${scope.count}` : scope.kind);

/** A value read back from the select; one it does not know is every topic. */
export const discussScopeFromValue = (value: string): DiscussScope => {
  if (value === 'voted') return { kind: 'voted' };
  const top = /^top-(\d+)$/.exec(value);
  if (top && isCount(Number(top[1]))) return { kind: 'top', count: Number(top[1]) };
  return EVERY_TOPIC;
};

/**
 * The numbers the select offers: the list, and a stored number it does not
 * hold (written by a later release) in its place, so that the select can say
 * what is chosen.
 */
export const discussTopCountChoices = (scope: DiscussScope): number[] => {
  const counts: number[] = [...DISCUSS_TOP_COUNTS];
  if (scope.kind === 'top' && !counts.includes(scope.count)) counts.push(scope.count);
  return counts.sort((a, b) => a - b);
};

/**
 * Splits the topics into the ones the Discuss step takes up and the ones the
 * choice sets aside, each list in the order it was given. "The N most voted"
 * takes exactly N, among the topics with at least one vote; between equal
 * votes, the order given decides — the Discuss order, the same on every
 * screen. A tied topic is taken up by a wider choice, never by a count that
 * changes with the votes.
 *
 * Given in the Discuss order (most votes first), the topics taken up are the
 * first of it, so they keep the first numbers and no topic is renumbered.
 */
export const selectDiscussedTopics = <T extends { votes: number }>(
  topics: readonly T[],
  scope: DiscussScope,
): { discussed: T[]; setAside: T[] } => {
  if (scope.kind === 'all') return { discussed: [...topics], setAside: [] };
  const voted = topics.filter((item) => item.votes > 0);
  // A stable sort: between equal votes, the order given.
  const taken = new Set(scope.kind === 'voted' ? voted : [...voted].sort((a, b) => b.votes - a.votes).slice(0, scope.count));
  return {
    discussed: topics.filter((item) => taken.has(item)),
    setAside: topics.filter((item) => !taken.has(item)),
  };
};
