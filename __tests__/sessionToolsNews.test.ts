import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  MAX_REMEMBERED_SESSIONS,
  SEEN_STORAGE_KEY,
  changeSeenMarks,
  emptySeen,
  marksOf,
  newsOf,
  readSeenMarks,
  rememberSeenMarks,
  settledAgreementMarks,
  takenBackMarks,
  toolItems,
  type NewsSession
} from '../components/session/tools/sessionToolsNews';
import type { AgreementProposal, SessionKudos, SessionPoll, TeamAgreement } from '../types';
import { breakStorage } from './helpers/brokenStorage';

/**
 * The news of a session's tools (docs/agents/session-tools.md, *News*): what
 * changed that the viewer has not seen, counted per item, and what this
 * browser remembers having seen, guarded so that a storage that fails shows
 * the news again rather than hiding it.
 */

const ME = 'me';
const OTHER = 'other';

const poll = (id: string, overrides: Partial<SessionPoll> = {}): SessionPoll => ({
  id,
  authorId: OTHER,
  question: `Question ${id}?`,
  preset: 'yesNo',
  options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }],
  createdAt: 1,
  ...overrides
});

const proposal = (id: string, authorId = OTHER): AgreementProposal => ({ id, text: `Proposal ${id}`, authorId, createdAt: 1 });
const agreement = (id: string, overrides: Partial<TeamAgreement> = {}): TeamAgreement => ({ id, text: `Agreement ${id}`, createdAt: 1, ...overrides });
const kudos = (id: string, fromId = OTHER, toId = ME): SessionKudos => ({ id, kind: 'thanks', fromId, toId, createdAt: 1 });

const items = (session: NewsSession, options: { isFacilitator?: boolean; teamAgreements?: TeamAgreement[] } = {}) =>
  toolItems({ session: { id: 's1', ...session }, teamAgreements: options.teamAgreements, viewerId: ME, isFacilitator: options.isFacilitator ?? false });

const count = (list: ReturnType<typeof items>['polls'], seen: ReadonlySet<string> = new Set()) => newsOf(list, seen).length;

describe('what is news in each tool', () => {
  it('counts the kudos others sent, to anyone, never the viewer’s own', () => {
    const tools = items({ kudos: [kudos('k1'), kudos('k2', OTHER, 'third'), kudos('k3', ME, OTHER)] });
    expect(tools.kudos.map((item) => item.key)).toEqual(['k1', 'k2']);
    expect(count(tools.kudos)).toBe(2);
    expect(count(tools.kudos, new Set(marksOf(tools.kudos)))).toBe(0);
  });

  it('counts a poll others asked, one whose results were shown and one closed, once per poll', () => {
    const tools = items({
      polls: [
        poll('mine', { authorId: ME, answers: { [ME]: 'yes' } }),
        poll('new', { answers: { [ME]: 'yes' } }),
        poll('everything', { revealed: true, closed: true })
      ]
    });
    expect(count(tools.polls)).toBe(2);
    // Each change of a poll seen is a mark of its own: showing its results later is news again.
    const seenFirst = new Set(marksOf(tools.polls));
    expect(count(tools.polls, seenFirst)).toBe(0);
    const revealed = items({ polls: [poll('mine', { authorId: ME, answers: { [ME]: 'yes' }, revealed: true })] });
    expect(count(revealed.polls, seenFirst)).toBe(1);
  });

  // Hidden again, the results are no longer seen: showing them is news. A poll
  // that is gone takes nothing back: the next broadcast may bring it back.
  it('takes back the results of the polls that hide them, and nothing else', () => {
    expect([...takenBackMarks({
      polls: [
        poll('hidden', { revealed: false }),
        poll('asked-before', { closed: true }),
        poll('shown', { revealed: true })
      ],
      kudos: [kudos('k1')]
    })]).toEqual(['r:hidden', 'r:asked-before']);
    expect(takenBackMarks({}).size).toBe(0);
  });

  it('keeps an open poll the viewer has not answered as news, seen or not, as the badge did', () => {
    const tools = items({ polls: [poll('waiting'), poll('own', { authorId: ME })] });
    const seen = new Set(marksOf(tools.polls));
    // Both wait for the viewer's answer, their own poll too.
    expect(count(tools.polls, seen)).toBe(2);
    const answered = items({ polls: [poll('waiting', { answers: { [ME]: 'no' } }), poll('own', { authorId: ME, answers: { [ME]: 'yes' } })] });
    expect(count(answered.polls, seen)).toBe(0);
    // A closed poll waits for nobody.
    expect(count(items({ polls: [poll('closed', { closed: true, authorId: ME })] }).polls, new Set(['c:closed']))).toBe(0);
  });

  it('counts the proposals others made, and a decision on any proposal, once per proposal', () => {
    const tools = items({
      agreementProposals: [proposal('p1'), proposal('p2', ME)],
      agreementDecisions: { p2: { status: 'rejected' } }
    });
    expect(tools.agreements.map((item) => item.key)).toEqual(['p:p1', 'p:p2']);
    expect(count(tools.agreements)).toBe(2);
    const seen = new Set(marksOf(tools.agreements));
    // Reconsidered, then accepted: a decision not seen yet.
    const accepted = items({
      agreementProposals: [proposal('p1'), proposal('p2', ME)],
      agreementDecisions: { p2: { status: 'accepted', agreementId: 'a1' } },
      teamAgreements: [agreement('a1', { source: { kind: 'retrospective', id: 's1', name: 'Retro', proposalId: 'p2' } })]
    });
    // The agreement accepted from p2 is counted through p2's decision, not twice.
    expect(newsOf(accepted.agreements, seen).map((item) => item.key)).toEqual(['p:p2']);
  });

  it('counts the agreements of the shown list, archived ones aside', () => {
    const tools = items({}, { teamAgreements: [agreement('a1'), agreement('a2', { archivedAt: 5 })] });
    expect(tools.agreements.map((item) => item.key)).toEqual(['a:a1']);
    // The session's own copy wins over the viewer's copy of the team.
    const own = items({ teamAgreements: [agreement('a3')] }, { teamAgreements: [agreement('a1')] });
    expect(own.agreements.map((item) => item.key)).toEqual(['a:a3']);
  });

  it('leaves the facilitator their own decisions and the agreements they added in this session', () => {
    const tools = items({
      agreementProposals: [proposal('p1')],
      agreementDecisions: { p1: { status: 'rejected' } },
      teamAgreements: [
        agreement('here', { source: { kind: 'retrospective', id: 's1', name: 'Retro' } }),
        agreement('before', { source: { kind: 'retrospective', id: 'older', name: 'Older' } })
      ]
    }, { isFacilitator: true });
    expect(tools.agreements).toEqual([
      { key: 'p:p1', marks: ['p:p1'] },
      { key: 'a:before', marks: ['a:before'] }
    ]);
  });

  it('reads nothing it cannot read', () => {
    const tools = items({ polls: [{ id: 'bad' } as unknown as SessionPoll], kudos: ['x' as unknown as SessionKudos] });
    expect(tools.polls).toEqual([]);
    expect(tools.kudos).toEqual([]);
  });
});

describe('what was settled before the viewer came', () => {
  it('is the agreements in force and the proposals decided, never one still open', () => {
    const session = {
      id: 's1',
      agreementProposals: [proposal('open'), proposal('no'), proposal('yes', ME)],
      agreementDecisions: { no: { status: 'rejected' as const } }
    };
    const teamAgreements = [
      agreement('a1'),
      agreement('gone', { archivedAt: 5 }),
      agreement('a2', { source: { kind: 'retrospective', id: 's1', name: 'Retro', proposalId: 'yes' } })
    ];
    expect(settledAgreementMarks({ session, teamAgreements, viewerId: ME })).toEqual(['p:no', 'd:no:rejected', 'd:yes:accepted', 'a:a1']);
  });

  it('is remembered once written, even when there was nothing', () => {
    window.localStorage.clear();
    rememberSeenMarks('s1', ME, 'polls', ['p:x']);
    expect(readSeenMarks('s1', ME).agreementsKnown).toBe(false);
    rememberSeenMarks('s1', ME, 'agreements', []);
    expect(readSeenMarks('s1', ME).agreementsKnown).toBe(true);
    window.localStorage.clear();
  });
});

describe('what this browser remembers having seen', () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => window.localStorage.clear());

  it('keeps each tool’s marks per session and per viewer', () => {
    rememberSeenMarks('s1', ME, 'kudos', ['k:k1', 'k:k2']);
    rememberSeenMarks('s1', ME, 'polls', ['p:x']);
    rememberSeenMarks('s1', OTHER, 'kudos', ['k:k9']);
    const seen = readSeenMarks('s1', ME);
    expect([...seen.kudos]).toEqual(['k:k1', 'k:k2']);
    expect([...seen.polls]).toEqual(['p:x']);
    expect([...seen.agreements]).toEqual([]);
    expect([...readSeenMarks('s1', OTHER).kudos]).toEqual(['k:k9']);
    expect([...readSeenMarks('s2', ME).kudos]).toEqual([]);
  });

  it('keeps only the marks a tool holds now: a deleted item’s mark goes', () => {
    rememberSeenMarks('s1', ME, 'polls', ['p:a', 'p:b']);
    rememberSeenMarks('s1', ME, 'polls', ['p:b', 'p:c']);
    expect([...readSeenMarks('s1', ME).polls]).toEqual(['p:b', 'p:c']);
  });

  it('changes a tool’s marks from those the browser holds by then, the other tools’ kept', () => {
    rememberSeenMarks('s1', ME, 'kudos', ['k:1']);
    rememberSeenMarks('s1', ME, 'polls', ['p:a', 'r:a']);
    changeSeenMarks('s1', ME, 'polls', (marks) => marks.filter((mark) => mark !== 'r:a'));
    changeSeenMarks('s1', ME, 'polls', (marks) => [...marks, 'r:b']);
    const seen = readSeenMarks('s1', ME);
    expect([...seen.polls]).toEqual(['p:a', 'r:b']);
    expect([...seen.kudos]).toEqual(['k:1']);
  });

  it(`keeps the ${MAX_REMEMBERED_SESSIONS} sessions written most recently`, () => {
    for (let index = 0; index < MAX_REMEMBERED_SESSIONS + 5; index += 1) {
      rememberSeenMarks(`s${index}`, ME, 'kudos', [`k:${index}`], 1_000 + index);
    }
    const stored = JSON.parse(window.localStorage.getItem(SEEN_STORAGE_KEY)!) as { s: string }[];
    expect(stored).toHaveLength(MAX_REMEMBERED_SESSIONS);
    expect([...readSeenMarks('s0', ME).kudos]).toEqual([]);
    expect([...readSeenMarks(`s${MAX_REMEMBERED_SESSIONS + 4}`, ME).kudos]).toEqual([`k:${MAX_REMEMBERED_SESSIONS + 4}`]);
    // Written again, an old session comes back to the front.
    rememberSeenMarks('s5', ME, 'polls', ['p:x'], 5_000);
    expect(JSON.parse(window.localStorage.getItem(SEEN_STORAGE_KEY)!)[0].s).toBe('s5');
    expect([...readSeenMarks('s5', ME).kudos]).toEqual(['k:5']);
  });

  it('reads anything else under its key as nothing seen, and writes over it', () => {
    for (const raw of ['not json', '{"s":1}', '[1, "x", {"s":"s1"}]', 'null']) {
      window.localStorage.setItem(SEEN_STORAGE_KEY, raw);
      expect(readSeenMarks('s1', ME)).toEqual(emptySeen());
      rememberSeenMarks('s1', ME, 'kudos', ['k:1']);
      expect([...readSeenMarks('s1', ME).kudos]).toEqual(['k:1']);
    }
    // Marks that are not text are dropped.
    window.localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify([{ s: 's1', u: ME, t: 1, kudos: ['k:1', 2, null] }]));
    expect([...readSeenMarks('s1', ME).kudos]).toEqual(['k:1']);
  });

  it('fails toward showing the news when storage throws, and never throws itself', () => {
    rememberSeenMarks('s1', ME, 'kudos', ['k:1']);
    const restore = breakStorage();
    try {
      expect(readSeenMarks('s1', ME)).toEqual(emptySeen());
      expect(() => rememberSeenMarks('s1', ME, 'kudos', ['k:2'])).not.toThrow();
    } finally {
      restore();
    }
    // What was stored before is still there.
    expect([...readSeenMarks('s1', ME).kudos]).toEqual(['k:1']);
  });
});
