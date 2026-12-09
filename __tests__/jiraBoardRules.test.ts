import { describe, expect, it } from 'vitest';
import {
  INVALID_JIRA_LABELS_ERROR,
  INVALID_JIRA_TARGET_ERROR,
  JIRA_BOARD_COLUMN_MAX_STATUSES,
  isJiraLogin,
  isJiraNumericId,
  jiraUserEntries,
  jiraUserLinkOf,
  jiraUserOf,
  normalizeJiraBoard,
  validateJiraTarget
} from '../utils/jira.js';

/**
 * The shared rules of the team's board and of its members' Jira users
 * (`utils/jira.js`): what a target may say about where an issue goes once
 * created, and what a stored Jira user is.
 *
 * Both live on the team record, which any team credential can write through
 * the routes, and the board's ids become part of a REST path: so every value
 * is rebuilt from what passes, never stored as sent.
 */

const TARGET = { mode: 'project', projectKey: 'PROJ', issueTypeId: '10001', labels: ['retrospective'] };
const SCRUM = { id: '7', type: 'scrum', name: 'PROJ Scrum board' };
const KANBAN = { id: '8', type: 'kanban', name: 'OPS Kanban board', column: { name: 'Selected for Development', statusIds: ['10001'] } };

describe('isJiraNumericId', () => {
  it('takes the numeric ids Jira gives a board, a sprint, a status or a transition', () => {
    for (const id of ['1', '7', '10001', '123456789012345678']) expect(isJiraNumericId(id)).toBe(true);
  });

  it('refuses a name, a number, a path and anything longer than eighteen digits', () => {
    for (const id of ['', 'Board', '7/../issue', '7?x=1', ' 7', '-7', '1234567890123456789', 7, null, undefined]) {
      expect(isJiraNumericId(id)).toBe(false);
    }
  });
});

describe('normalizeJiraBoard', () => {
  it('keeps a Scrum board’s id, type and name, and drops a column it has no use for', () => {
    expect(normalizeJiraBoard(SCRUM)).toEqual(SCRUM);
    expect(normalizeJiraBoard({ ...SCRUM, column: KANBAN.column, extra: 'x' })).toEqual(SCRUM);
    expect(normalizeJiraBoard({ id: '7', type: 'scrum' })).toEqual({ id: '7', type: 'scrum' });
  });

  it('keeps a Kanban board’s column, its statuses copied', () => {
    const board = { ...KANBAN, column: { ...KANBAN.column, statusIds: ['10001', '3'], extra: true } };
    const normalized = normalizeJiraBoard(board);
    expect(normalized).toEqual({ ...KANBAN, column: { name: 'Selected for Development', statusIds: ['10001', '3'] } });
    expect(normalized?.column?.statusIds).not.toBe(board.column.statusIds);
  });

  it('refuses a Kanban board without a column, or with a column no status maps to', () => {
    expect(normalizeJiraBoard({ id: '8', type: 'kanban' })).toBeNull();
    expect(normalizeJiraBoard({ ...KANBAN, column: { name: 'Unmapped', statusIds: [] } })).toBeNull();
    expect(normalizeJiraBoard({ ...KANBAN, column: { name: 'Done', statusIds: '10002' } })).toBeNull();
  });

  it('refuses statuses that are not ids, repeated, or more than a column can hold', () => {
    const column = (statusIds: unknown[]) => ({ ...KANBAN, column: { name: 'Done', statusIds } });
    expect(normalizeJiraBoard(column(['Done']))).toBeNull();
    expect(normalizeJiraBoard(column(['10002', '10002']))).toBeNull();
    const many = Array.from({ length: JIRA_BOARD_COLUMN_MAX_STATUSES + 1 }, (_, index) => String(index + 1));
    expect(normalizeJiraBoard(column(many))).toBeNull();
    expect(normalizeJiraBoard(column(many.slice(0, JIRA_BOARD_COLUMN_MAX_STATUSES)))).not.toBeNull();
  });

  it('refuses a board kind Jira places issues on otherwise, and an id that is not one', () => {
    expect(normalizeJiraBoard({ id: '9', type: 'simple' })).toBeNull();
    expect(normalizeJiraBoard({ id: '7/sprint', type: 'scrum' })).toBeNull();
    expect(normalizeJiraBoard({ id: 7, type: 'scrum' })).toBeNull();
    for (const value of [null, undefined, 'board', ['7'], 7]) expect(normalizeJiraBoard(value)).toBeNull();
  });

  it('refuses a name or a column name that is blank, too long or holds a control character', () => {
    for (const name of ['', '   ', 'x'.repeat(256), 'Board\nname', 42]) {
      expect(normalizeJiraBoard({ ...SCRUM, name })).toBeNull();
      expect(normalizeJiraBoard({ ...KANBAN, column: { ...KANBAN.column, name } })).toBeNull();
    }
    expect(normalizeJiraBoard({ ...SCRUM, name: 'x'.repeat(255) })).not.toBeNull();
    // No name at all is fine: the screen shows the id.
    expect(normalizeJiraBoard({ ...SCRUM, name: null })).toEqual({ id: '7', type: 'scrum' });
  });
});

describe('validateJiraTarget with a board', () => {
  it('keeps the board of any mode, normalized', () => {
    expect(validateJiraTarget({ ...TARGET, board: { ...SCRUM, extra: 1 } })).toEqual({ ok: true, target: { ...TARGET, board: SCRUM } });
    const sessionParent = { mode: 'sessionParent', projectKey: 'PROJ', parentIssueTypeId: '10001', issueTypeId: '10005', labels: [] };
    expect(validateJiraTarget({ ...sessionParent, board: KANBAN })).toEqual({ ok: true, target: { ...sessionParent, board: KANBAN } });
  });

  it('reads no board, or a null one, as none', () => {
    expect(validateJiraTarget(TARGET)).toEqual({ ok: true, target: TARGET });
    expect(validateJiraTarget({ ...TARGET, board: null })).toEqual({ ok: true, target: TARGET });
  });

  it('refuses the whole target for a board it cannot store, before its labels', () => {
    expect(validateJiraTarget({ ...TARGET, board: { id: '8', type: 'kanban' } })).toEqual({ ok: false, error: INVALID_JIRA_TARGET_ERROR });
    expect(validateJiraTarget({ ...TARGET, board: { id: '8', type: 'kanban' }, labels: ['two words'] }))
      .toEqual({ ok: false, error: INVALID_JIRA_TARGET_ERROR });
    expect(validateJiraTarget({ ...TARGET, labels: ['two words'] })).toEqual({ ok: false, error: INVALID_JIRA_LABELS_ERROR });
  });
});

describe('isJiraLogin', () => {
  it('takes a login, an email or a name as typed', () => {
    for (const login of ['alice', 'alice@example.org', 'Alice Martin', 'j.dupont-2']) expect(isJiraLogin(login)).toBe(true);
  });

  it('refuses a blank value, a control character and anything past 255 characters', () => {
    for (const login of ['', '  ', 'alice\u0000', 'alice\r\nX-Header: 1', 'a'.repeat(256), 42, null]) {
      expect(isJiraLogin(login)).toBe(false);
    }
  });
});

describe('jiraUserLinkOf', () => {
  it('keeps a Data Center login or a Cloud account id, with the display name, and nothing else', () => {
    expect(jiraUserLinkOf({ name: 'alice', displayName: 'Alice Martin', emailAddress: 'alice@example.org' }))
      .toEqual({ name: 'alice', displayName: 'Alice Martin' });
    expect(jiraUserLinkOf({ accountId: '557058:f58131cb-b67d-43c7-b30d-6b58d40bd077', displayName: 'Alice Martin', name: 'alice' }))
      .toEqual({ accountId: '557058:f58131cb-b67d-43c7-b30d-6b58d40bd077', displayName: 'Alice Martin' });
  });

  it('refuses an entry without a display name, or naming nobody', () => {
    expect(jiraUserLinkOf({ name: 'alice' })).toBeNull();
    expect(jiraUserLinkOf({ displayName: 'Alice Martin' })).toBeNull();
    expect(jiraUserLinkOf({ accountId: 'not an id', displayName: 'Alice Martin' })).toBeNull();
    expect(jiraUserLinkOf({ name: 'alice\n', displayName: 'Alice Martin' })).toBeNull();
    for (const value of [null, 'alice', ['alice'], 42]) expect(jiraUserLinkOf(value)).toBeNull();
  });
});

describe('jiraUserEntries and jiraUserOf', () => {
  const team = {
    jiraUsers: {
      m1: { name: 'alice', displayName: 'Alice Martin' },
      m2: { accountId: '5b10ac8d82e05b22cc7d0b0b', displayName: 'Bob Brown' },
      m3: { displayName: 'Nobody' },
      'not an id!': { name: 'eve', displayName: 'Eve' }
    }
  };

  it('lists the valid entries in their order, dropping junk and keys that are not member ids', () => {
    expect(jiraUserEntries(team)).toEqual([
      ['m1', { name: 'alice', displayName: 'Alice Martin' }],
      ['m2', { accountId: '5b10ac8d82e05b22cc7d0b0b', displayName: 'Bob Brown' }]
    ]);
    for (const value of [null, {}, { jiraUsers: null }, { jiraUsers: [] }, { jiraUsers: 'x' }]) expect(jiraUserEntries(value)).toEqual([]);
  });

  it('answers a member’s Jira user, or null', () => {
    expect(jiraUserOf(team, 'm1')).toEqual({ name: 'alice', displayName: 'Alice Martin' });
    expect(jiraUserOf(team, 'm3')).toBeNull();
    expect(jiraUserOf(team, 'm9')).toBeNull();
    expect(jiraUserOf(team, undefined)).toBeNull();
    expect(jiraUserOf({}, 'm1')).toBeNull();
  });

  it('never answers the map’s prototype for a hostile member id', () => {
    const withProto = JSON.parse('{"jiraUsers":{"__proto__":{"name":"eve","displayName":"Eve"}}}');
    expect(jiraUserOf(withProto, '__proto__')).toBeNull();
    expect(jiraUserOf(team, 'toString')).toBeNull();
    expect(jiraUserOf(team, 'constructor')).toBeNull();
    expect(jiraUserEntries(withProto)).toEqual([]);
  });
});
