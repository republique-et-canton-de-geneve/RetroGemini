// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  KEPT_FROM_CURRENT,
  TeamRestoreError,
  listRestorableTeams,
  planTeamRestore,
  restoredSessionEntry,
  sessionIdsOf
} from '../server/services/teamRestore.js';

/**
 * The record a single-team restore writes (`server/services/teamRestore.js`).
 * Each test names the rule it guards and the way it would break.
 */

type Json = Record<string, any>;

const archivedTeam = (): Json => ({
  id: 'team-a',
  name: 'Alpha',
  passwordHash: 'scrypt$archived',
  inviteEpoch: 1,
  facilitatorEmail: 'old@example.com',
  lastConnectionDate: '2026-01-01T00:00:00.000Z',
  members: [{ id: 'm1', name: 'Facilitator', role: 'facilitator' }, { id: 'm2', name: 'Jean', role: 'participant' }],
  archivedMembers: [],
  customTemplates: [{ name: 'Mine', cols: [{ id: 'c1', title: 'Good' }] }],
  retrospectives: [
    { id: 'r1', teamId: 'team-a', name: 'Sprint 1', tickets: [{ id: 't1', text: 'lost card' }], _rev: 4 },
    { id: 'r2', teamId: 'team-a', name: 'Sprint 2', tickets: [], _rev: 2 }
  ],
  healthChecks: [{ id: 'h1', teamId: 'team-a', name: 'Q1', ratings: {}, _rev: 3 }],
  globalActions: [{ id: 'a1', text: 'Pair more', done: false }],
  teamFeedbacks: [{ id: 'f-archived', teamId: 'team-a', title: 'From the archive', comments: [] }],
  _rev: 40,
  _updatedAt: '2026-01-01T00:00:00.000Z'
});

const currentTeam = (): Json => ({
  id: 'team-a',
  name: 'Alpha (renamed)',
  passwordHash: 'scrypt$current',
  inviteEpoch: 5,
  facilitatorEmail: 'now@example.com',
  lastConnectionDate: '2026-10-18T00:00:00.000Z',
  mergedFrom: [{ teamId: 'x' }],
  members: [{ id: 'm1', name: 'Facilitator', role: 'facilitator' }],
  retrospectives: [{ id: 'r1', teamId: 'team-a', name: 'Sprint 1', tickets: [], _rev: 9 }],
  healthChecks: [],
  globalActions: [],
  teamFeedbacks: [{ id: 'f-now', teamId: 'team-a', title: 'Posted since', comments: [{ id: 'c1' }] }]
});

const plan = (overrides: Partial<Parameters<typeof planTeamRestore>[0]> = {}) =>
  planTeamRestore({
    archived: archivedTeam(),
    current: currentTeam(),
    orphanedFeedbacks: [],
    sessionRevs: new Map(),
    ...overrides
  } as Parameters<typeof planTeamRestore>[0]);

describe('planTeamRestore — a team that still exists', () => {
  it('brings the work back as the backup holds it', () => {
    // Guards: restoring only part of the record (a lost retro stays lost).
    const { team } = plan();
    expect(team.retrospectives.map((r: Json) => r.id)).toEqual(['r1', 'r2']);
    expect(team.retrospectives[0].tickets).toEqual([{ id: 't1', text: 'lost card' }]);
    expect(team.healthChecks.map((h: Json) => h.id)).toEqual(['h1']);
    expect(team.globalActions).toEqual([{ id: 'a1', text: 'Pair more', done: false }]);
    expect(team.members.map((m: Json) => m.id)).toEqual(['m1', 'm2']);
    expect(team.customTemplates).toHaveLength(1);
  });

  it('keeps how people get in, the name, the feedbacks and the merge provenance as they are now', () => {
    // Guards: a restore that rolls the password back locks out everyone who
    // knows the current one; one that rolls the invite epoch back revives
    // revoked invite links.
    const { team } = plan();
    expect(team.name).toBe('Alpha (renamed)');
    expect(team.passwordHash).toBe('scrypt$current');
    expect(team.inviteEpoch).toBe(5);
    expect(team.facilitatorEmail).toBe('now@example.com');
    expect(team.lastConnectionDate).toBe('2026-10-18T00:00:00.000Z');
    expect(team.mergedFrom).toEqual([{ teamId: 'x' }]);
    expect(team.teamFeedbacks.map((f: Json) => f.id)).toEqual(['f-now']);
    expect(KEPT_FROM_CURRENT).toEqual(expect.arrayContaining(['passwordHash', 'inviteEpoch', 'facilitatorEmail', 'teamFeedbacks']));
  });

  it('drops a kept field the current record does not have, rather than reviving the archived one', () => {
    const current = currentTeam();
    delete current.facilitatorEmail;
    delete current.mergedFrom;
    const { team } = plan({ current });
    expect('facilitatorEmail' in team).toBe(false);
    expect('mergedFrom' in team).toBe(false);
  });

  it('lifts every restored session above the stored entry and the live row', () => {
    // Guards: a full-blob persist is dropped only when strictly older, so a
    // restored entry at its archived revision (4) would be overwritten by the
    // next persist of the live copy (9) — the restore would undo itself.
    const { team, targets } = plan({ sessionRevs: new Map([['r1', 12], ['h1', 1]]) });
    expect(team.retrospectives[0]._rev).toBe(13); // live row 12 is the highest
    expect(team.retrospectives[1]._rev).toBe(3); // archived 2, nothing newer
    expect(team.healthChecks[0]._rev).toBe(4); // archived 3 beats the row at 1
    expect([...targets.entries()]).toEqual([['r1', 13], ['r2', 3], ['h1', 4]]);
  });

  it('never carries the archive record revision into the team record', () => {
    const { team } = plan();
    expect('_rev' in team).toBe(false);
    expect('_updatedAt' in team).toBe(false);
  });

  it('does not alias the inputs', () => {
    const archived = archivedTeam();
    const { team } = plan({ archived });
    team.retrospectives[0].tickets.push({ id: 'x' });
    expect(archived.retrospectives[0].tickets).toHaveLength(1);
    expect(archived.retrospectives[0]._rev).toBe(4);
  });

  // Guards: a backup taken before the issues were created. The team's token
  // is not rolled back (it is not on the record), so actions restored without
  // their links would be created in Jira a second time on the next click.
  it('keeps the Jira links created since the backup on the restored actions, and never overwrites an archived one', () => {
    const link = { key: 'RETRO-4', createdAt: '2026-10-19T00:00:00.000Z' };
    const archivedLink = { key: 'RETRO-1', createdAt: '2026-01-01T00:00:00.000Z' };
    const archived = archivedTeam();
    archived.globalActions = [{ id: 'a1', text: 'Pair more', done: false }, { id: 'a0', text: 'Old', jira: archivedLink }];
    archived.retrospectives[0].actions = [{ id: 'a1', text: 'Pair more', done: false }];
    const current = currentTeam();
    current.globalActions = [
      { id: 'a1', text: 'Pair more', done: false, jira: link },
      { id: 'a0', text: 'Old', jira: { key: 'RETRO-77', createdAt: '2026-10-19T00:00:00.000Z' } }
    ];

    const { team } = plan({ archived, current });

    expect(team.globalActions[0].jira).toEqual(link);
    expect(team.retrospectives[0].actions[0].jira).toEqual(link);
    expect(team.globalActions[1].jira).toEqual(archivedLink);
    expect(current.globalActions[0].jira).not.toBe(team.globalActions[0].jira);
  });

  // Guards: the backup was taken while the action was in doubt, and the
  // facilitator has created it since ("Create anyway"). The archived marker
  // would offer "Create anyway" again, and a second issue with it.
  it('replaces an archived uncertain marker with the key the team holds now', () => {
    const link = { key: 'RETRO-5', createdAt: '2026-10-19T00:00:00.000Z' };
    const marker = { uncertainSince: '2026-10-18T00:00:00.000Z' };
    const archived = archivedTeam();
    archived.globalActions = [{ id: 'a1', text: 'Pair more', done: false, jira: marker }];
    archived.retrospectives[0].actions = [{ id: 'a1', text: 'Pair more', done: false, jira: marker }];
    const current = currentTeam();
    current.globalActions = [{ id: 'a1', text: 'Pair more', done: false, jira: link }];

    const { team } = plan({ archived, current });

    expect(team.globalActions[0].jira).toEqual(link);
    expect(team.retrospectives[0].actions[0].jira).toEqual(link);
  });

  // Guards: the target goes with the token (a restored target could name a
  // project the current token cannot reach), and rolled-back claims would let
  // an issue being created right now be created again.
  it('keeps the Jira target and claims as they are now, or drops them when the team has none now', () => {
    const archived = { ...archivedTeam(), jiraTarget: { mode: 'project', projectKey: 'OLD', issueTypeId: '1', labels: [] }, jiraClaims: { a1: { at: 'then' } } };
    const current = { ...currentTeam(), jiraTarget: { mode: 'parent', parentKey: 'NOW-1', issueTypeId: '5', labels: ['retro'] }, jiraClaims: { a9: { at: 'now' } } };

    const kept = plan({ archived, current }).team;
    expect(kept.jiraTarget).toEqual(current.jiraTarget);
    expect(kept.jiraClaims).toEqual(current.jiraClaims);

    const dropped = plan({ archived, current: currentTeam() }).team;
    expect('jiraTarget' in dropped).toBe(false);
    expect('jiraClaims' in dropped).toBe(false);
    expect(KEPT_FROM_CURRENT).toEqual(expect.arrayContaining(['jiraTarget', 'jiraClaims']));
  });
});

// Each member's avatar (AGENTS.md, *Avatars*): a choice is the person's, made
// since the backup or not, and rolling it back would put an older avatar on
// everyone's screen with a date that loses to nothing. A team deleted since
// the backup has no current map and comes back with the archive's.
describe('planTeamRestore — each member\'s avatar', () => {
  const archivedMap = { u1: { id: 'fox', at: 10 } };
  const currentMap = { u1: { id: 'owl', at: 90 }, u2: { id: null, at: 80 } };

  it('keeps the current map on a team that still exists, and shares nothing with it', () => {
    const current = { ...currentTeam(), memberAvatars: currentMap };
    const { team } = plan({ archived: { ...archivedTeam(), memberAvatars: archivedMap }, current });
    expect(team.memberAvatars).toEqual(currentMap);
    expect(team.memberAvatars).not.toBe(current.memberAvatars);
    expect(KEPT_FROM_CURRENT).toContain('memberAvatars');
  });

  it('drops the archived map when the team that exists has none now', () => {
    const { team } = plan({ archived: { ...archivedTeam(), memberAvatars: archivedMap }, current: currentTeam() });
    expect('memberAvatars' in team).toBe(false);
  });

  it('brings a deleted team\'s choices back as the archive holds them', () => {
    const { team } = plan({ archived: { ...archivedTeam(), memberAvatars: archivedMap }, current: null });
    expect(team.memberAvatars).toEqual(archivedMap);
  });
});

// Each member's Jira user goes with the team's Jira token and target, which a
// restore never touches: rolled back, issues would go to someone the team
// has since unlinked.
describe('planTeamRestore — each member\'s Jira user', () => {
  const archivedMap = { u1: { name: 'old-login', displayName: 'Old' } };
  const currentMap = { u1: { name: 'alice', displayName: 'Alice Martin' } };

  it('keeps the current map on a team that still exists, and drops the archived one when it has none now', () => {
    const current = { ...currentTeam(), jiraUsers: currentMap };
    const kept = plan({ archived: { ...archivedTeam(), jiraUsers: archivedMap }, current }).team;
    expect(kept.jiraUsers).toEqual(currentMap);
    expect(kept.jiraUsers).not.toBe(current.jiraUsers);
    expect(KEPT_FROM_CURRENT).toContain('jiraUsers');

    const dropped = plan({ archived: { ...archivedTeam(), jiraUsers: archivedMap }, current: currentTeam() }).team;
    expect('jiraUsers' in dropped).toBe(false);
  });

  it('brings a deleted team\'s users back as the archive holds them', () => {
    expect(plan({ archived: { ...archivedTeam(), jiraUsers: archivedMap }, current: null }).team.jiraUsers).toEqual(archivedMap);
  });
});

// sessionParent mode (F2): each session's parent issue is a routing decision
// the team keeps making, and the claims on parents being created are live
// bookkeeping. Rolled back, the first would send a session's next actions
// under a parent it was moved away from (or create a second one), the second
// could create a parent twice.
describe('planTeamRestore — the parents of sessionParent mode', () => {
  const parentKey = (key: string) => ({ key, createdAt: '2026-10-19T00:00:00.000Z', subtaskTypeId: '10005' });

  it('carries the current parents onto the archive, and keeps the current claims', () => {
    const archived = {
      ...archivedTeam(),
      jiraParents: { 'retro:r1': parentKey('OLD-1'), 'retro:r2': parentKey('OLD-2'), backlog: { uncertainSince: '2026-01-01T00:00:00.000Z' } },
      jiraParentClaims: { 'retro:r2': { at: 'then', requestId: 'old' } }
    };
    const current = {
      ...currentTeam(),
      jiraParents: { 'retro:r1': parentKey('NOW-1'), backlog: parentKey('NOW-9'), 'healthcheck:h1': { uncertainSince: '2026-10-18T00:00:00.000Z' } },
      jiraParentClaims: { 'retro:r9': { at: 'now', requestId: 'live' } }
    };

    const { team } = plan({ archived, current });
    // The current key over the archived one, an archived key where the team
    // has none now, a key over a mark, a current mark where the archive has none.
    expect(team.jiraParents).toEqual({
      'retro:r1': parentKey('NOW-1'),
      'retro:r2': parentKey('OLD-2'),
      backlog: parentKey('NOW-9'),
      'healthcheck:h1': { uncertainSince: '2026-10-18T00:00:00.000Z' }
    });
    expect(team.jiraParentClaims).toEqual(current.jiraParentClaims);
    expect(KEPT_FROM_CURRENT).toContain('jiraParentClaims');

    // The claims are dropped when the team has none now.
    const noClaims = plan({ archived, current: { ...current, jiraParentClaims: undefined } }).team;
    expect('jiraParentClaims' in noClaims).toBe(false);
  });

  it('shares nothing with the current record', () => {
    const current = { ...currentTeam(), jiraParents: { backlog: parentKey('NOW-9') } };
    const { team } = plan({ current });
    team.jiraParents.backlog.key = 'CHANGED-1';
    expect(current.jiraParents.backlog.key).toBe('NOW-9');
  });

  it('brings a deleted team’s parents and claims back as the archive holds them', () => {
    // Its claims expire into uncertain parents: the safe way to be wrong.
    const archived = {
      ...archivedTeam(),
      jiraParents: { 'retro:r1': parentKey('OLD-1') },
      jiraParentClaims: { 'retro:r2': { at: 'then', requestId: 'old' } }
    };
    const { team } = plan({ archived, current: null });
    expect(team.jiraParents).toEqual(archived.jiraParents);
    expect(team.jiraParentClaims).toEqual(archived.jiraParentClaims);
  });
});

describe('planTeamRestore — a team deleted since the backup', () => {
  it('comes back with the archived credentials, under its old name or the one given', () => {
    // Guards: a recreated team nobody can open.
    const kept = plan({ current: null });
    expect(kept.team.name).toBe('Alpha');
    expect(kept.team.passwordHash).toBe('scrypt$archived');
    expect(kept.team.facilitatorEmail).toBe('old@example.com');
    expect(plan({ current: null, name: '  Alpha restored ' }).team.name).toBe('Alpha restored');
  });

  it('takes its feedbacks back from orphanedFeedbacks, never from the archive', () => {
    // Guards: the archive's copy predates every reply since, and may since have
    // moved into a merged team — restoring it would show it twice.
    const orphan = { id: 'f-archived', teamId: 'team-a', title: 'From the archive', comments: [{ id: 'reply-after-deletion' }] };
    const otherTeams = { id: 'f-other', teamId: 'team-b', title: 'Not ours' };
    const { team, unorphanedFeedbacks, counts } = plan({ current: null, orphanedFeedbacks: [orphan, otherTeams] });
    expect(team.teamFeedbacks).toEqual([{ ...orphan, teamName: 'Alpha' }]);
    expect(unorphanedFeedbacks).toEqual([orphan]);
    expect(counts.feedbacksRecovered).toBe(1);

    const none = plan({ current: null, orphanedFeedbacks: [otherTeams] });
    expect(none.team.teamFeedbacks).toEqual([]);
  });

  it('shows its recovered feedbacks under the name it comes back with', () => {
    // Guards: the board prefers a feedback's own `teamName`, and the old name
    // may now be another team's.
    const orphan = { id: 'f1', teamId: 'team-a', teamName: 'Alpha', title: 'Bug' };
    const { team } = plan({ current: null, orphanedFeedbacks: [orphan], name: 'Alpha (restored)' });
    expect(team.teamFeedbacks[0].teamName).toBe('Alpha (restored)');
    expect(orphan.teamName).toBe('Alpha');
  });
});

describe('planTeamRestore — feedbacks of a team that exists', () => {
  it('adds an orphan of the team it does not hold, and takes every one of its orphans off the shared list', () => {
    const orphans = [
      { id: 'f-now', teamId: 'team-a', title: 'Duplicate of the live one' },
      { id: 'f-lost', teamId: 'team-a', title: 'Left over from a failed restore' }
    ];
    const { team, unorphanedFeedbacks } = plan({ orphanedFeedbacks: orphans });
    expect(team.teamFeedbacks.map((f: Json) => f.id)).toEqual(['f-now', 'f-lost']);
    expect(team.teamFeedbacks[0].title).toBe('Posted since'); // the live copy wins
    expect(unorphanedFeedbacks.map((f: Json) => f.id)).toEqual(['f-now', 'f-lost']);
  });
});

describe('planTeamRestore — refusals', () => {
  it('refuses a list that is not a list, naming it', () => {
    const archived = archivedTeam();
    archived.retrospectives = { broken: true };
    expect(() => plan({ archived })).toThrow(TeamRestoreError);
    try {
      plan({ archived });
    } catch (err) {
      expect((err as TeamRestoreError).code).toBe('archived_team_malformed');
      expect((err as TeamRestoreError).status).toBe(422);
      expect((err as TeamRestoreError).details).toEqual({ fields: ['retrospectives'] });
    }
  });
});

describe('listRestorableTeams', () => {
  const archive = {
    teams: [
      { id: 't-gone', name: 'Zulu', retrospectives: [{ id: 'r' }], members: [] },
      { id: 't-here', name: 'Bravo', retrospectives: [], healthChecks: [{ id: 'h' }], globalActions: [{}, {}], members: [{}] },
      { id: 't-renamed', name: 'Charlie' },
      { id: 't-taken', name: 'Delta' },
      { id: 42, name: 'not a team' },
      null
    ]
  };
  const summaries = [
    { id: 't-here', name: 'Bravo' },
    { id: 't-renamed', name: 'Charlie 2' },
    { id: 't-new', name: 'delta ' }
  ];

  it('says what became of each team since the backup, sorted by name', () => {
    const teams = listRestorableTeams(archive, summaries);
    expect(teams.map((team) => [team.id, team.status, team.currentName, team.nameTaken])).toEqual([
      ['t-here', 'present', 'Bravo', false],
      ['t-renamed', 'renamed', 'Charlie 2', false],
      ['t-taken', 'deleted', null, true],
      ['t-gone', 'deleted', null, false]
    ]);
    expect(teams[0].counts).toEqual({ retrospectives: 0, healthChecks: 1, globalActions: 2, members: 1 });
  });

  it('reads an archive with no teams as an empty list', () => {
    expect(listRestorableTeams({}, summaries)).toEqual([]);
    expect(listRestorableTeams(null, [])).toEqual([]);
  });
});

describe('helpers', () => {
  it('lists the session ids of a team and finds a restored entry by id', () => {
    const { team } = plan();
    expect(sessionIdsOf(archivedTeam())).toEqual(['r1', 'r2', 'h1']);
    expect(restoredSessionEntry(team, 'h1')?.name).toBe('Q1');
    expect(restoredSessionEntry(team, 'nope')).toBeNull();
  });
});

// Team agreements (docs/agents/agreements.md) are the team's work: they come
// back with the backup, like its templates, and a list that is not one is
// refused rather than dropped.
describe('planTeamRestore — team agreements', () => {
  const kept = [{ id: 'agr_1', text: 'Start on time', createdAt: 1 }];

  it('brings the backup\'s agreements back, over the current ones', () => {
    const { team } = plan({
      archived: { ...archivedTeam(), agreements: kept },
      current: { ...currentTeam(), agreements: [{ id: 'agr_2', text: 'Added later', createdAt: 2 }] }
    });
    expect(team.agreements).toEqual(kept);
  });

  it('refuses an agreements value that is not a list, naming it', () => {
    try {
      plan({ archived: { ...archivedTeam(), agreements: { broken: true } } });
      expect.unreachable();
    } catch (err) {
      expect((err as TeamRestoreError).details).toEqual({ fields: ['agreements'] });
    }
  });
});

// Kudos and quick polls (docs/agents/session-tools.md) live inside their
// session, so a restore brings them back with it, as the backup holds them,
// with the facilitator's switch that turned kudos off.
describe('planTeamRestore — kudos and polls', () => {
  it('brings a session\'s kudos, polls and kudos switch back as the backup holds them', () => {
    const archived = archivedTeam();
    const kudos = [{ id: 'k1', kind: 'thanks', fromId: 'm1', toId: 'm2', message: 'For the demo', createdAt: 1 }];
    const polls = [{
      id: 'p1', authorId: 'm2', question: 'Ship?', preset: 'yesNo', createdAt: 2, revealed: true, closed: true,
      options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }], answers: { m1: 'yes', m2: 'no' }
    }];
    archived.retrospectives[0] = { ...archived.retrospectives[0], kudos, polls, settings: { kudosDisabled: true } };
    archived.healthChecks[0] = { ...archived.healthChecks[0], kudos, polls };
    const { team } = plan({ archived });
    expect(team.retrospectives[0]).toMatchObject({ kudos, polls, settings: { kudosDisabled: true } });
    expect(team.healthChecks[0]).toMatchObject({ kudos, polls });
  });
});
