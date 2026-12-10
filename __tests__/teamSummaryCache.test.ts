import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createDataStore } from '../server/services/dataStore.js';

/**
 * `loadTeamSummaries` is what `/api/team/list` — the login screen — reads, and
 * the summary fields live inside each team's record beside its whole history.
 * Projecting them in SQL still had the database parse every record in full, on
 * PostgreSQL once per projected column: 1.7 s for 40 teams holding 25 MB of
 * retrospectives, and growing with every retro the teams ran.
 *
 * Each pod now keeps the projection of every team keyed by a fingerprint that
 * costs no parse (the row's byte length, plus `xmin` on PostgreSQL and, on
 * SQLite, `updated_at` once another connection has written), and projects only
 * the rows whose fingerprint moved. These tests pin the contract that makes
 * that safe: a write is visible on the next read whoever made it, even one that
 * keeps the record's length; a deletion disappears; and a warm read parses
 * nothing.
 *
 * SQLite always runs (the engine CI uses). The same suite runs against a real
 * PostgreSQL when `TEST_DATABASE_URL` is set, e.g.
 * `TEST_DATABASE_URL=postgres://user:pass@localhost/db npx vitest run __tests__/teamSummaryCache.test.ts`.
 */

const PG_ENV_KEYS = [
  'DATABASE_URL',
  'POSTGRES_HOST',
  'POSTGRESQL_SERVICE_HOST',
  'POSTGRES_USER',
  'POSTGRESQL_USER',
  'POSTGRES_PASSWORD',
  'POSTGRESQL_PASSWORD',
  'POSTGRES_DB',
  'POSTGRESQL_DATABASE',
  'DATA_STORE_PATH'
];

type Store = ReturnType<typeof createDataStore>;
type Json = Record<string, unknown>;

const heavyHistory = () =>
  Array.from({ length: 30 }, (_, i) => ({ id: `r${i}`, tickets: Array.from({ length: 20 }, (_, k) => ({ id: `k${k}`, text: 'x'.repeat(40) })) }));

const team = (id: string, name: string, extra: Json = {}) => ({
  id,
  name,
  facilitatorEmail: `${id}@example.org`,
  lastConnectionDate: '2026-10-01T00:00:00.000Z',
  members: [{ id: `${id}-m1`, name: 'Ann', color: 'bg-indigo-500', role: 'facilitator' }],
  archivedMembers: [{ id: `${id}-old`, name: 'Old', color: 'bg-slate-500', role: 'participant' }],
  mergedFrom: [],
  retrospectives: heavyHistory(),
  ...extra
});

const byId = (summaries: Json[]) => Object.fromEntries(summaries.map((s) => [s.id as string, s]));

const engines: { name: string; enabled: boolean; setup: () => string }[] = [
  {
    name: 'SQLite',
    enabled: true,
    setup: () => {
      const dir = mkdtempSync(join(tmpdir(), 'retro-summary-'));
      process.env.DATA_STORE_PATH = join(dir, 'data.sqlite');
      return dir;
    }
  },
  {
    name: 'PostgreSQL',
    enabled: !!process.env.TEST_DATABASE_URL,
    setup: () => {
      process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
      return mkdtempSync(join(tmpdir(), 'retro-summary-pg-'));
    }
  }
];

for (const engine of engines) {
  describe.skipIf(!engine.enabled)(`team summary cache (${engine.name})`, () => {
    let store: Store;
    let other: Store;
    let dir: string;
    const savedEnv: Record<string, string | undefined> = {};
    const prefix = `sc${Date.now().toString(36)}`;
    // Every id a test creates, so the cleanup cannot fall out of step with the
    // tests (the PostgreSQL run writes into a shared database).
    const created = new Set<string>();
    const tid = (n: string) => {
      const id = `${prefix}-${n}`;
      created.add(id);
      return id;
    };
    const isPg = engine.name === 'PostgreSQL';

    // The stored `updated_at`, read and written back through THIS store's own
    // connection: on SQLite that never moves `data_version`, so the timestamp
    // is pinned and only the store forgetting its own write can make a
    // same-length change visible.
    const readStamp = async (teamId: string): Promise<string> => {
      const key = `team:${teamId}`;
      if (isPg) return (await store.getPgPool().query('SELECT updated_at::text AS s FROM kv_store WHERE key = $1', [key])).rows[0].s;
      return store.getSqliteDb().prepare('SELECT updated_at AS s FROM kv_store WHERE key = ?').get(key).s;
    };
    const pinStamp = async (teamId: string, stamp: string) => {
      const key = `team:${teamId}`;
      if (isPg) await store.getPgPool().query('UPDATE kv_store SET updated_at = $2::timestamptz WHERE key = $1', [key, stamp]);
      else store.getSqliteDb().prepare('UPDATE kv_store SET updated_at = ? WHERE key = ?').run(stamp, key);
    };
    // A raw rewrite on ANOTHER connection, the way a pod from an older release
    // writes the shared store mid-rollout: it sets `updated_at` and nothing in
    // this store hears about it. The new text must keep the byte length, so
    // only the row's version (xmin, or updated_at on SQLite) can reveal it.
    const foreignRewrite = async (teamId: string, edit: (stored: string) => string) => {
      const key = `team:${teamId}`;
      const stored: string = isPg
        ? (await other.getPgPool().query('SELECT value FROM kv_store WHERE key = $1', [key])).rows[0].value
        : other.getSqliteDb().prepare('SELECT value FROM kv_store WHERE key = ?').get(key).value;
      const next = edit(stored);
      expect(next).not.toBe(stored);
      expect(Buffer.byteLength(next)).toBe(Buffer.byteLength(stored));
      if (isPg) await other.getPgPool().query('UPDATE kv_store SET value = $2, updated_at = NOW() WHERE key = $1', [key, next]);
      else other.getSqliteDb().prepare("UPDATE kv_store SET value = ?, updated_at = '2099-01-01 00:00:00' WHERE key = ?").run(next, key);
    };
    // Every SQL text this store sends while `run` executes (a spy calls
    // through to the real method).
    const sqlDuring = async (run: () => Promise<unknown>): Promise<string[]> => {
      const spy = isPg ? vi.spyOn(store.getPgPool(), 'query') : vi.spyOn(store.getSqliteDb(), 'prepare');
      try {
        await run();
        return spy.mock.calls.map((call: unknown[]) => String(call[0]));
      } finally {
        spy.mockRestore();
      }
    };
    const ours = async (s: Store = store, options?: Json) =>
      byId((await s.loadTeamSummaries(options)).filter((t: Json) => String(t.id).startsWith(prefix)));

    beforeAll(async () => {
      for (const key of PG_ENV_KEYS) {
        savedEnv[key] = process.env[key];
        delete process.env[key];
      }
      dir = engine.setup();
      store = createDataStore({ rootDir: dir });
      await store.initDatabase();
      // A second store on the same database stands in for a second pod.
      other = createDataStore({ rootDir: dir });
      await other.initDatabase();
    });

    afterAll(async () => {
      for (const id of created) {
        await store.deleteTeamRecord(id).catch(() => {});
      }
      await other.closeDatabase();
      await store.closeDatabase();
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        /* ignore cleanup errors */
      }
      for (const [key, value] of Object.entries(savedEnv)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    });

    it('sees its own rename on the very next read, even at the same length and the same timestamp', async () => {
      const id = tid('a');
      await store.saveTeam(id, team(id, 'Alpha'));
      expect((await ours())[id].name).toBe('Alpha');
      const stamp = await readStamp(id);

      // Same byte length, and the timestamp put back: only the store
      // forgetting its own write can make this visible.
      await store.saveTeam(id, team(id, 'Omega'));
      await pinStamp(id, stamp);
      expect((await ours())[id].name).toBe('Omega');
    });

    it('sees a same-length change made through atomicTeamUpdate', async () => {
      const id = tid('b');
      await store.saveTeam(id, team(id, 'Theta'));
      expect((await ours())[id].name).toBe('Theta');
      const stamp = await readStamp(id);

      await store.atomicTeamUpdate(id, (current: Json) => ({ ...current, name: 'Thota' }));
      await pinStamp(id, stamp);
      expect((await ours())[id].name).toBe('Thota');
    });

    it('sees a write made by another pod through the store', async () => {
      const id = tid('c');
      await store.saveTeam(id, team(id, 'Gamma'));
      expect((await ours())[id].name).toBe('Gamma');

      await other.saveTeam(id, team(id, 'Gamma renamed', { lastConnectionDate: '2026-10-19T08:00:00.000Z' }));
      const seen = (await ours())[id];
      expect(seen.name).toBe('Gamma renamed');
      expect(seen.lastConnectionDate).toBe('2026-10-19T08:00:00.000Z');
    });

    it('sees a same-length write another process made behind its back', async () => {
      const id = tid('d');
      await store.saveTeam(id, team(id, 'Delta'));
      expect((await ours())[id].name).toBe('Delta');

      await foreignRewrite(id, (stored) => stored.replace('"name":"Delta"', '"name":"Dolta"'));
      expect((await ours())[id].name).toBe('Dolta');
    });

    it('drops a team another pod deleted', async () => {
      const id = tid('e');
      await store.saveTeam(id, team(id, 'Epsilon'));
      expect((await ours())[id]).toBeDefined();
      await other.deleteTeamRecord(id);
      expect((await ours())[id]).toBeUndefined();
    });

    // The point of the cache: a read with nothing new parses no team record.
    it('parses nothing on a warm read', async () => {
      const id = tid('f');
      await store.saveTeam(id, team(id, 'Zeta'));
      await ours();

      const sql = await sqlDuring(() => ours());
      expect(sql.length).toBeGreaterThan(0);
      expect(sql.filter((text) => /json_extract|::jsonb/.test(text))).toEqual([]);
      // SQLite reads `updated_at` only once another connection has written:
      // the column sits after the record, and reaching it walks every page.
      if (!isPg) expect(sql.filter((text) => /updated_at AS stamp/.test(text))).toEqual([]);
    });

    it('hands out copies, so a caller editing a summary cannot change the next one', async () => {
      const id = tid('g');
      await store.saveTeam(id, team(id, 'Eta'));
      const first = (await ours(store, { withArchivedMembers: true, withMergeProvenance: true }))[id];
      (first.members as Json[]).push({ id: 'intruder' });
      (first.members as Json[])[0].name = 'Renamed in place';
      (first.archivedMembers as Json[]).length = 0;
      (first.mergedFrom as Json[]).push({ teamId: 'x' });
      first.name = 'Mutated';

      const second = (await ours(store, { withArchivedMembers: true, withMergeProvenance: true }))[id];
      expect(second.name).toBe('Eta');
      expect(second.members).toHaveLength(1);
      expect((second.members as Json[])[0].name).toBe('Ann');
      expect(second.archivedMembers).toHaveLength(1);
      expect(second.mergedFrom).toEqual([]);
    });

    it('adds the optional fields only when they are asked for', async () => {
      const id = tid('h');
      await store.saveTeam(id, team(id, 'Iota'));
      const plain = (await ours())[id];
      expect(plain).not.toHaveProperty('archivedMembers');
      expect(plain).not.toHaveProperty('mergedFrom');
      expect(plain).not.toHaveProperty('retrospectives');
      expect(plain.facilitatorEmail).toBe(`${id}@example.org`);

      const full = (await ours(store, { withArchivedMembers: true, withMergeProvenance: true }))[id];
      expect(full.archivedMembers).toHaveLength(1);
      expect(full.mergedFrom).toEqual([]);
      expect(plain).not.toHaveProperty('jiraTarget');
      expect(full).not.toHaveProperty('jiraTarget');
      // The console's count: the anonymous login picker reads these
      // summaries too, and never asks for it.
      expect(plain).not.toHaveProperty('retrospectiveCount');
      expect(full).not.toHaveProperty('retrospectiveCount');

      const counted = (await ours(store, { withRetrospectiveCount: true }))[id];
      expect(counted.retrospectiveCount).toBe(30);
      expect(counted).not.toHaveProperty('archivedMembers');
      expect(counted).not.toHaveProperty('mergedFrom');
      expect(counted).not.toHaveProperty('retrospectives');
    });

    // The console's Teams tab shows how many retrospectives each team holds:
    // a count beside the history, read in the same projection, never the
    // history itself.
    describe('the retrospective count', () => {
      const counted = async (s: Store = store) => ours(s, { withRetrospectiveCount: true });
      const countOf = async (teamId: string) =>
        (await store.loadTeamSummary(teamId, { withRetrospectiveCount: true }) as Json).retrospectiveCount;

      it('counts every retrospective of a team, on the list and the single-team read alike', async () => {
        const id = tid('t');
        const empty = tid('t2');
        await store.saveTeam(id, team(id, 'Chi'));
        // A team as /api/team/create stores it.
        await store.saveTeam(empty, team(empty, 'Chi empty', { retrospectives: [] }));

        const listed = await counted();
        expect(listed[id].retrospectiveCount).toBe(30);
        expect(listed[empty].retrospectiveCount).toBe(0);
        expect(listed[id]).not.toHaveProperty('retrospectives');

        expect(await store.loadTeamSummary(id)).not.toHaveProperty('retrospectiveCount');
        expect(await countOf(id)).toBe(30);
        expect(await countOf(empty)).toBe(0);
      });

      // `jsonb_array_length` raises on a scalar, an object or a JSON null
      // (22023, which no fallback reads one row at a time), and the list read is
      // one statement for every team: one such record would fail the login
      // picker, renames, merges, restores and the console for every team.
      it('reads 0 for a list that is absent or is not a list, and every list read still answers', async () => {
        const odd: [string, unknown][] = [['null', null], ['object', {}], ['text', 'x'], ['number', 3]];
        const ids = odd.map(([label, value]) => {
          const id = tid(`odd-${label}`);
          return { id, record: team(id, `Odd ${label}`, { retrospectives: value }) };
        });
        const absent = tid('odd-absent');
        const { retrospectives: _history, ...withoutList } = team(absent, 'Odd absent');
        ids.push({ id: absent, record: withoutList as ReturnType<typeof team> });
        for (const { id, record } of ids) await store.saveTeam(id, record);

        const listed = await counted();
        for (const { id } of ids) expect(listed[id].retrospectiveCount, id).toBe(0);
        // The login picker's read, and the console's merge-provenance read.
        expect(Object.keys(await ours())).toEqual(expect.arrayContaining(ids.map(({ id }) => id)));
        expect(Object.keys(await ours(store, { withMergeProvenance: true }))).toEqual(expect.arrayContaining(ids.map(({ id }) => id)));
        for (const { id } of ids) expect(await countOf(id), id).toBe(0);

        // The list projection reads the guard on every stale row: leave none
        // behind for the other suites sharing the database.
        for (const { id } of ids) await store.deleteTeamRecord(id);
      });

      it('sees a retrospective this pod adds, and one another pod adds, on both reads', async () => {
        const id = tid('u');
        await store.saveTeam(id, team(id, 'Psi'));
        expect((await counted())[id].retrospectiveCount).toBe(30);

        const addRetro = (retroId: string) => (current: Json) => ({
          ...current,
          retrospectives: [{ id: retroId, tickets: [] }, ...(current.retrospectives as Json[])]
        });
        await store.atomicTeamUpdate(id, addRetro('own'));
        expect((await counted())[id].retrospectiveCount).toBe(31);

        await other.atomicTeamUpdate(id, addRetro('foreign'));
        expect((await counted())[id].retrospectiveCount).toBe(32);

        // Straight to the single-team read, with no list read in between.
        await other.atomicTeamUpdate(id, addRetro('foreign-2'));
        expect(await countOf(id)).toBe(33);
      });

      // The 38.0 rule: every column comes from the one cast per row.
      // `(value::jsonb)->'retrospectives'` in the outer select would be a
      // second parse of the whole record, on every cold read.
      it.skipIf(!isPg)('is read from the one cast per row, on the list and the single-team read', async () => {
        const id = tid('v');
        await store.saveTeam(id, team(id, 'Omega count'));
        const casts = (sql: string[]) => sql.filter((text) => text.includes('::jsonb'));

        const list = casts(await sqlDuring(() => counted()));
        expect(list).toHaveLength(1);
        expect(list[0]).toContain('retrospective_count');
        expect(list[0].match(/::jsonb/g)).toHaveLength(1);

        await other.atomicTeamUpdate(id, (current: Json) => ({ ...current, name: 'Omega counted' }));
        const single = casts(await sqlDuring(() => store.loadTeamSummary(id, { withRetrospectiveCount: true })));
        expect(single).toHaveLength(1);
        expect(single[0]).toContain('retrospective_count');
        expect(single[0].match(/::jsonb/g)).toHaveLength(1);
      });
    });

    // `/jira/status` is read by every participant's screen on Review entry and
    // on every reconnect; loading the record for one small field would parse
    // the team's whole history each time. It reads one summary instead.
    const TARGET = { mode: 'project', projectKey: 'PROJ', issueTypeId: '10001', labels: ['retrospective'] };

    it('carries the Jira target, as an object on both engines, only when asked', async () => {
      const id = tid('j');
      await store.saveTeam(id, team(id, 'Kappa', { jiraTarget: TARGET }));
      expect((await ours())[id]).not.toHaveProperty('jiraTarget');
      expect((await ours(store, { withJiraTarget: true }))[id].jiraTarget).toEqual(TARGET);

      const without = tid('k');
      await store.saveTeam(without, team(without, 'Lambda'));
      expect((await ours(store, { withJiraTarget: true }))[without].jiraTarget).toBeNull();
    });

    // `/jira/assignees` runs before every one-click creation, and reads only
    // the roster and the Jira users stored for its members (51.0).
    it('carries the members’ Jira users only when asked, as copies the cache keeps apart', async () => {
      const id = tid('ju');
      const jiraUsers = { m1: { accountId: '5b10a2844c20165700ede21g', displayName: 'Alice Martin' } };
      await store.saveTeam(id, team(id, 'Xi', { jiraUsers }));
      expect((await ours())[id]).not.toHaveProperty('jiraUsers');
      expect(await store.loadTeamSummary(id)).not.toHaveProperty('jiraUsers');

      const asked = await store.loadTeamSummary(id, { withJiraUsers: true, withArchivedMembers: true }) as Json;
      expect(asked.jiraUsers).toEqual(jiraUsers);
      expect(asked.archivedMembers).toHaveLength(1);
      (asked.jiraUsers as Record<string, Json>).m1.displayName = 'Edited by a caller';
      expect((await store.loadTeamSummary(id, { withJiraUsers: true }) as Json).jiraUsers).toEqual(jiraUsers);
      expect((await ours(store, { withJiraUsers: true }))[id].jiraUsers).toEqual(jiraUsers);

      const without = tid('jv');
      await store.saveTeam(without, team(without, 'Omicron'));
      expect((await store.loadTeamSummary(without, { withJiraUsers: true }) as Json).jiraUsers).toEqual({});
    });

    it('reads one team summary through the same cache, a write by another pod included', async () => {
      const id = tid('l');
      await store.saveTeam(id, team(id, 'Mu', { jiraTarget: TARGET }));
      expect(await store.loadTeamSummary(id, { withJiraTarget: true })).toMatchObject({ id, name: 'Mu', jiraTarget: TARGET });

      await other.atomicTeamUpdate(id, (current: Json) => ({ ...current, jiraTarget: { ...TARGET, projectKey: 'OPS' } }));
      expect((await store.loadTeamSummary(id, { withJiraTarget: true }) as Json).jiraTarget).toMatchObject({ projectKey: 'OPS' });

      // A warm read parses nothing, as for the whole list.
      const sql = await sqlDuring(() => store.loadTeamSummary(id, { withJiraTarget: true }));
      expect(sql.filter((text) => /json_extract|::jsonb/.test(text))).toEqual([]);

      expect(await store.loadTeamSummary(`${prefix}-missing`)).toBeNull();
    });

    // A socket join reads one team's roster from this, on every reconnect.
    // Reading every team's fingerprint there re-projected every team written
    // since the previous read — during a live retrospective, the active teams'
    // records change several times a second.
    it('reads one team summary from that team\'s row alone', async () => {
      const id = tid('n');
      const neighbour = tid('n2');
      await store.saveTeam(id, team(id, 'Xi'));
      await store.saveTeam(neighbour, team(neighbour, 'Omicron'));

      const cold = await sqlDuring(() => store.loadTeamSummary(id));
      expect(cold.length).toBeGreaterThan(0);
      expect(cold.filter((text) => /\bLIKE\b/i.test(text))).toEqual([]);

      await store.loadTeamSummary(id);
      const warm = await sqlDuring(() => store.loadTeamSummary(id));
      expect(warm.filter((text) => /\bLIKE\b|json_extract|::jsonb/i.test(text))).toEqual([]);
    });

    it('sees a same-length rewrite another process made, through the single-team read', async () => {
      const id = tid('o');
      await store.saveTeam(id, team(id, 'Pi'));
      expect((await store.loadTeamSummary(id) as Json).name).toBe('Pi');

      await foreignRewrite(id, (stored) => stored.replace('"name":"Pi"', '"name":"Po"'));
      expect((await store.loadTeamSummary(id) as Json).name).toBe('Po');
    });

    // The single-team read must not mark the whole list as re-stamped: the
    // next list read would then judge a team another process rewrote at the
    // same length by its length alone, and keep serving the old summary.
    it('leaves the whole list able to see a foreign rewrite after reading another team', async () => {
      const a = tid('p');
      const b = tid('p2');
      await store.saveTeam(a, team(a, 'Rho'));
      await store.saveTeam(b, team(b, 'Sigma'));
      expect((await ours())[a].name).toBe('Rho');

      await foreignRewrite(a, (stored) => stored.replace('"name":"Rho"', '"name":"Rha"'));
      expect((await store.loadTeamSummary(b) as Json).name).toBe('Sigma');
      expect((await ours())[a].name).toBe('Rha');
    });

    it('answers null for a team deleted since it was cached, and the list forgets it', async () => {
      const id = tid('q');
      await store.saveTeam(id, team(id, 'Tau'));
      expect(await store.loadTeamSummary(id)).not.toBeNull();
      await other.deleteTeamRecord(id);
      expect(await store.loadTeamSummary(id)).toBeNull();
      expect((await ours())[id]).toBeUndefined();
    });

    // An empty value is "no team" for kvGet and teamExists; projecting it
    // throws, and a join would then read the role as unknown.
    it('answers null, as loadTeam does, for a row whose value is empty', async () => {
      const id = tid('r');
      await store.saveTeam(id, team(id, 'Upsilon'));
      expect(await store.loadTeamSummary(id)).not.toBeNull();
      if (isPg) await store.getPgPool().query("UPDATE kv_store SET value = '' WHERE key = $1", [`team:${id}`]);
      else store.getSqliteDb().prepare("UPDATE kv_store SET value = '' WHERE key = ?").run(`team:${id}`);
      expect(await store.loadTeam(id)).toBeNull();
      expect(await store.loadTeamSummary(id)).toBeNull();
      // The list projection cannot read such a row: leave none behind.
      await store.deleteTeamRecord(id);
    });

    // A reconnect wave is one join per participant: readers of one stale team
    // share one projection instead of casting the record once each.
    it.skipIf(!isPg)('shares one projection between concurrent reads of one stale team', async () => {
      const id = tid('s');
      await store.saveTeam(id, team(id, 'Phi'));
      await store.loadTeamSummary(id);
      await foreignRewrite(id, (stored) => stored.replace('"name":"Phi"', '"name":"Pho"'));
      // Eight live connections, so the eight fingerprint reads really overlap:
      // with a cold pool they wait for connections one by one, and the first
      // projection lands before the others look — sharing or not.
      await Promise.all(Array.from({ length: 8 }, () => store.getPgPool().query('SELECT pg_sleep(0.05)')));

      let answers: unknown[] = [];
      const sql = await sqlDuring(async () => {
        answers = await Promise.all(Array.from({ length: 8 }, () => store.loadTeamSummary(id)));
      });
      expect(sql.filter((text) => text.includes('::jsonb'))).toHaveLength(1);
      expect(answers.map((answer) => (answer as Json).name)).toEqual(Array(8).fill('Pho'));
      expect(new Set(answers).size).toBe(8);
    });

    it('hands out a copy of the Jira target', async () => {
      const id = tid('m');
      await store.saveTeam(id, team(id, 'Nu', { jiraTarget: TARGET }));
      const first = await store.loadTeamSummary(id, { withJiraTarget: true }) as Json;
      ((first.jiraTarget as Json).labels as string[]).push('mutated');
      expect((await store.loadTeamSummary(id, { withJiraTarget: true }) as Json).jiraTarget).toEqual(TARGET);
    });
  });
}

// Read in the source, so it runs whatever engine the run has. CI has SQLite
// only, where an unguarded `json_array_length` answers 0 or NULL for a value
// that is not a list: deleting the PostgreSQL guard left every CI run green
// (review of 43.0), while on PostgreSQL `jsonb_array_length` raises 22023 on
// such a value and fails every list read, for every team.
describe('the type guard on every array length in dataStore.js', () => {
  const source = readFileSync(join(__dirname, '..', 'server', 'services', 'dataStore.js'), 'utf8').replace(/\s+/g, ' ');

  // Every call, its argument read up to the parenthesis that closes it (nested
  // parentheses and quoted strings included): an argument such as
  // `(value::jsonb)->'x'` is checked like any other, never skipped.
  const unguardedIn = (text: string, lengthFn: string, typeFn: string) => {
    const found: string[] = [];
    for (const call of text.matchAll(new RegExp(`\\b${lengthFn}\\(`, 'g'))) {
      const at = call.index ?? 0;
      const open = at + call[0].length;
      let depth = 1;
      let quoted = false;
      let end = open;
      for (; end < text.length && depth > 0; end += 1) {
        const char = text[end];
        if (char === "'") quoted = !quoted;
        else if (!quoted && char === '(') depth += 1;
        else if (!quoted && char === ')') depth -= 1;
      }
      if (depth !== 0) {
        found.push(text.slice(at));
        continue;
      }
      const argument = text.slice(open, end - 1);
      const guard = `CASE WHEN ${typeFn}(${argument}) = 'array' THEN `;
      if (text.slice(Math.max(0, at - guard.length), at) !== guard) found.push(text.slice(at, end));
    }
    return found;
  };
  const unguarded = (lengthFn: string, typeFn: string) => unguardedIn(source, lengthFn, typeFn);

  it('finds the calls it checks', () => {
    expect(source.match(/\bjsonb_array_length\(/g)?.length ?? 0).toBeGreaterThan(0);
    expect(source.match(/\bjson_array_length\(/g)?.length ?? 0).toBeGreaterThan(0);
  });

  it('reads an argument that holds parentheses, and reports it unguarded', () => {
    expect(unguardedIn("SELECT jsonb_array_length((value::jsonb)->'healthChecks') AS n", 'jsonb_array_length', 'jsonb_typeof'))
      .toEqual(["jsonb_array_length((value::jsonb)->'healthChecks')"]);
    expect(unguardedIn("CASE WHEN jsonb_typeof((value::jsonb)->'x') = 'array' THEN jsonb_array_length((value::jsonb)->'x') END", 'jsonb_array_length', 'jsonb_typeof'))
      .toEqual([]);
    expect(unguardedIn("json_array_length(json_extract(value, '$.x'))", 'json_array_length', 'json_type'))
      .toEqual(["json_array_length(json_extract(value, '$.x'))"]);
  });

  it('guards every jsonb_array_length by jsonb_typeof (PostgreSQL)', () => {
    expect(unguarded('jsonb_array_length', 'jsonb_typeof')).toEqual([]);
  });

  it('guards every json_array_length by json_type (SQLite)', () => {
    expect(unguarded('json_array_length', 'json_type')).toEqual([]);
  });
});
