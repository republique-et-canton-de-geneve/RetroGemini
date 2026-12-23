import type { AgreementProposal, SessionAgreementFields, SessionKudos, SessionPoll, SessionToolFields, TeamAgreement } from '../../../types';
import { proposalDecision, readAgreementProposals, shownAgreements } from '../../../utils/agreements.js';
import { readKudos } from '../../../utils/kudos.js';
import { answerOf, readPolls } from '../../../utils/polls.js';

/**
 * What changed in a session's tools that the viewer has not seen
 * (docs/agents/session-tools.md, *News*): what the rail's badges, the header
 * button's badge and their rings count. Pure, so every rule is unit-tested
 * (`__tests__/sessionToolsNews.test.ts`).
 *
 * A tool lists its **items**, each counted once however much changed about
 * it, and the **marks** that say what changed: an item is news while one of
 * its marks is unseen, or while it waits for the viewer (an open poll they
 * have not answered, all the header's badge counted before the side panel's
 * rail). Looking at a tool sees every mark it holds. What the viewer wrote is
 * never news to them; what becomes of it is (the facilitator's decision on
 * their proposal, their poll's results and close).
 *
 * Seen is the viewer's own, never the session's: kept in this browser
 * (`localStorage`), per session and viewer, the most recent sessions only, a
 * tool's marks pruned to what it still holds. Every read and write is
 * guarded, and a storage that fails shows the news again rather than hiding
 * it: "at least once" is the promise, as for the one-time notes
 * (components/common/seenOnce.ts). The agreements settled before the viewer
 * first opened the session are the exception: they were there already, so
 * they are never news (`settledAgreementMarks`).
 */

export type ToolId = 'agreements' | 'polls' | 'kudos';

/** The tools in the order the rail and the dialog list them. */
export const TOOL_IDS: readonly ToolId[] = ['agreements', 'polls', 'kudos'];

export interface NewsItem {
  /** What is counted: one per proposal, agreement, poll or kudos. */
  key: string;
  /** What changed about it; the item is news while one of them is unseen. */
  marks: string[];
  /** News whatever was seen: an open poll the viewer has not answered. */
  pending?: boolean;
  /** The viewer's own poll: it waits for their answer, and rings for nobody as it is asked. */
  own?: boolean;
}

export type ToolItems = Record<ToolId, NewsItem[]>;
export type SeenMarks = Record<ToolId, ReadonlySet<string>> & {
  /** What the session's agreements held when the viewer first opened it is in the marks. */
  agreementsKnown: boolean;
};

export type NewsSession = SessionAgreementFields & SessionToolFields & { id?: string };

interface ItemsInput {
  session: NewsSession;
  /** The viewer's copy of the team's list, for a session that holds no copy of its own. */
  teamAgreements: TeamAgreement[] | undefined;
  viewerId: string;
  /** The facilitator decides on proposals: their own decisions are no news to them. */
  isFacilitator: boolean;
}

const sourceOf = (agreement: TeamAgreement) =>
  agreement.source && typeof agreement.source === 'object' ? agreement.source : undefined;

const agreementItems = ({ session, teamAgreements, viewerId, isFacilitator }: ItemsInput): NewsItem[] => {
  const agreements = shownAgreements(session, teamAgreements) as TeamAgreement[];
  const proposals = readAgreementProposals(session.agreementProposals) as AgreementProposal[];
  const proposalIds = new Set(proposals.map((proposal) => proposal.id));
  const items: NewsItem[] = [];
  for (const proposal of proposals) {
    const marks: string[] = [];
    if (proposal.authorId !== viewerId) marks.push(`p:${proposal.id}`);
    const state = proposalDecision(session, agreements, proposal.id);
    if (state !== 'open' && !isFacilitator) marks.push(`d:${proposal.id}:${state}`);
    if (marks.length > 0) items.push({ key: `p:${proposal.id}`, marks });
  }
  for (const agreement of agreements) {
    if (agreement.archivedAt) continue;
    const source = sourceOf(agreement);
    // Accepted from a proposal listed here: counted once, through its decision.
    if (source?.proposalId && proposalIds.has(source.proposalId)) continue;
    // Added in this session by the facilitator, who is the viewer: theirs.
    if (isFacilitator && source?.id !== undefined && source.id === session.id) continue;
    items.push({ key: `a:${agreement.id}`, marks: [`a:${agreement.id}`] });
  }
  return items;
};

/**
 * The agreements' marks that are no change to someone opening the session for
 * the first time in this browser: every agreement in force (the list is the
 * team's, the same in each of its sessions) and every proposal already
 * decided. A proposal still open is left out: it waits for votes. Read as a
 * participant, whose marks hold the facilitator's too.
 */
export const settledAgreementMarks = (input: Omit<ItemsInput, 'isFacilitator'>): string[] =>
  agreementItems({ ...input, isFacilitator: false })
    .filter((item) => item.key.startsWith('a:') || item.marks.some((mark) => mark.startsWith('d:')))
    .flatMap((item) => item.marks);

/** The mark of a poll's results shown. */
export const resultsMark = (pollId: string): string => `r:${pollId}`;

const pollItems = ({ session, viewerId }: ItemsInput): NewsItem[] => {
  const items: NewsItem[] = [];
  for (const poll of readPolls(session.polls) as SessionPoll[]) {
    const marks: string[] = [];
    const own = poll.authorId === viewerId;
    if (!own) marks.push(`p:${poll.id}`);
    if (poll.revealed === true) marks.push(resultsMark(poll.id));
    if (poll.closed === true) marks.push(`c:${poll.id}`);
    // The rule of `pollsAwaiting` (utils/polls.js): open, and unanswered by the viewer.
    const pending = poll.closed !== true && answerOf(poll, viewerId) === undefined;
    if (marks.length > 0 || pending) items.push({ key: poll.id, marks, ...(pending ? { pending } : {}), ...(own ? { own } : {}) });
  }
  return items;
};

const kudosItems = ({ session, viewerId }: ItemsInput): NewsItem[] =>
  (readKudos(session.kudos) as SessionKudos[])
    .filter((entry) => entry.fromId !== viewerId)
    .map((entry) => ({ key: entry.id, marks: [`k:${entry.id}`] }));

/** Every item each tool holds that can be news to the viewer. */
export const toolItems = (input: ItemsInput): ToolItems => ({
  agreements: agreementItems(input),
  polls: pollItems(input),
  kudos: kudosItems(input)
});

/** The items that are news: waiting for the viewer, or with a mark not seen. */
export const newsOf = (items: readonly NewsItem[], seen: ReadonlySet<string>): NewsItem[] =>
  items.filter((item) => item.pending === true || item.marks.some((mark) => !seen.has(mark)));

/** Every mark a tool holds: what looking at it sees. */
export const marksOf = (items: readonly NewsItem[]): string[] => items.flatMap((item) => item.marks);

/**
 * The marks a session takes back, seen or not: a poll's results hidden again.
 * Shown once more, they are news once more: a room that votes blind hides them
 * first, and showing them ends the vote. The marks of an entry that is gone
 * are not taken back: with several pods, a broadcast older than the screen's
 * state lacks what the next one brings back, and that was seen.
 */
export const takenBackMarks = (session: NewsSession): ReadonlySet<string> =>
  new Set((readPolls(session.polls) as SessionPoll[]).filter((poll) => poll.revealed !== true).map((poll) => resultsMark(poll.id)));

// ---- Seen, in this browser ----

export const SEEN_STORAGE_KEY = 'retro-session-tools-seen';

/** The sessions whose seen marks a browser keeps, the most recently written: every session opened writes some. */
export const MAX_REMEMBERED_SESSIONS = 60;

interface StoredEntry {
  /** The session's id. */
  s: string;
  /** The viewer's id. */
  u: string;
  /** When it was last written: the oldest entries go first. */
  t: number;
  agreements?: string[];
  polls?: string[];
  kudos?: string[];
}

export const emptySeen = (): SeenMarks => ({ agreements: new Set(), polls: new Set(), kudos: new Set(), agreementsKnown: false });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const strings = (value: unknown): string[] =>
  (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []);

const isEntry = (value: unknown): value is StoredEntry =>
  isRecord(value) && typeof value.s === 'string' && typeof value.u === 'string' && typeof value.t === 'number';

// Every entry that reads, the others dropped: another tab, an older or newer
// release, or a hand may have left anything under the key.
const readEntries = (): StoredEntry[] => {
  const raw = window.localStorage.getItem(SEEN_STORAGE_KEY);
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed.filter(isEntry) : [];
};

/** What the viewer has seen of a session's tools in this browser: nothing when storage fails. */
export const readSeenMarks = (sessionId: string, viewerId: string): SeenMarks => {
  try {
    const entry = readEntries().find((candidate) => candidate.s === sessionId && candidate.u === viewerId);
    if (!entry) return emptySeen();
    return {
      agreements: new Set(strings(entry.agreements)),
      polls: new Set(strings(entry.polls)),
      kudos: new Set(strings(entry.kudos)),
      agreementsKnown: Array.isArray(entry.agreements)
    };
  } catch {
    return emptySeen();
  }
};

/**
 * Remembers what the viewer has seen of one tool: exactly `marks`, the marks
 * it holds now, so a mark of something deleted since goes with it. The
 * session moves to the front of the list, cut to `MAX_REMEMBERED_SESSIONS`.
 */
export const rememberSeenMarks = (
  sessionId: string,
  viewerId: string,
  tool: ToolId,
  marks: Iterable<string>,
  now: number = Date.now()
): void => {
  try {
    let entries: StoredEntry[];
    try {
      entries = readEntries();
    } catch {
      entries = [];
    }
    const previous = entries.find((entry) => entry.s === sessionId && entry.u === viewerId);
    const entry: StoredEntry = { ...(previous ?? { s: sessionId, u: viewerId }), t: now, [tool]: [...new Set(marks)] } as StoredEntry;
    const kept = [entry, ...entries.filter((candidate) => candidate !== previous)]
      .sort((a, b) => b.t - a.t)
      .slice(0, MAX_REMEMBERED_SESSIONS);
    window.localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(kept));
  } catch {
    // Seen for this page only: the next visit shows the news again.
  }
};

/** What a tool's seen marks become, from those held. */
export type SeenChange = (marks: string[]) => string[];

/**
 * Changes what this browser remembers of one tool, from what it holds by
 * then: another tab on the same session may have seen more since this one
 * read it.
 */
export const changeSeenMarks = (sessionId: string, viewerId: string, tool: ToolId, change: SeenChange): void =>
  rememberSeenMarks(sessionId, viewerId, tool, change([...readSeenMarks(sessionId, viewerId)[tool]]));
