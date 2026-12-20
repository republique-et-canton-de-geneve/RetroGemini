import { describe, expect, it } from 'vitest';
import { buildHealthCheckSummary, buildRetroSummary } from '../utils/sessionSummary.js';
import { CSV_BOM, csvCell, csvDocument, summaryToCsv, teamActionsCsv } from '../utils/sessionSummaryCsv.js';
import { summaryTranslator } from '../utils/sessionSummaryLabels.js';

/**
 * A summary and a team's actions as CSV (docs/agents/export-share.md): RFC 4180
 * quoting, a UTF-8 byte order mark, and no cell a spreadsheet would run.
 */

const en = summaryTranslator('en');
const fr = summaryTranslator('fr');

/** The records of a CSV file, parsed by RFC 4180, to read a file back as a spreadsheet would. */
const parseCsv = (text: string): string[][] => {
  expect(text.startsWith(CSV_BOM)).toBe(true);
  const body = text.slice(1);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < body.length; index += 1) {
    const character = body[index];
    if (quoted) {
      if (character === '"' && body[index + 1] === '"') { cell += '"'; index += 1; }
      else if (character === '"') quoted = false;
      else cell += character;
    } else if (character === '"') quoted = true;
    else if (character === ',') { row.push(cell); cell = ''; }
    else if (character === '\r' && body[index + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; index += 1; }
    else cell += character;
  }
  return rows;
};

describe('one CSV field', () => {
  it('is quoted when it holds a quote, a comma or a line break, its quotes doubled', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a, b')).toBe('"a, b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell('cr\rhere')).toBe('"cr\rhere"');
    expect(csvCell(3)).toBe('3');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
  });

  it('never starts with what a spreadsheet runs as a formula', () => {
    expect(csvCell('=HYPERLINK("https://evil.example","x")')).toBe('"\'=HYPERLINK(""https://evil.example"",""x"")"');
    expect(csvCell('+1+2')).toBe("'+1+2");
    expect(csvCell('-2+3')).toBe("'-2+3");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    // A tab or a carriage return in front cannot hide one: the apostrophe goes
    // right before the formula character, and the field is quoted.
    expect(csvCell('\t=1')).toBe('"\t\'=1"');
    expect(csvCell('\r=1')).toBe('"\r\'=1"');
    // A control character cannot hide one: it is dropped first.
    expect(csvCell('\u0001=1')).toBe("'=1");
    expect(csvCell('a=1')).toBe('a=1');
  });

  it('is quoted when it holds a semicolon or a tab, where other readers cut', () => {
    expect(csvCell('a;b')).toBe('"a;b"');
    expect(csvCell('a\tb')).toBe('"a\tb"');
  });

  it('defuses a formula behind a semicolon, a tab or a line break, where a reader may start a cell', () => {
    // Excel set to a ";" list separator (French and Swiss settings) cuts at
    // every ";", its text import at tabs, and neither reads a quote that does
    // not open the record, so a line break inside a field ends the record.
    expect(csvCell("Tests ok;=cmd|' /C calc'!A0")).toBe("\"Tests ok;'=cmd|' /C calc'!A0\"");
    expect(csvCell('Plus;-2+3')).toBe("\"Plus;'-2+3\"");
    expect(csvCell('a\t@SUM(A1)')).toBe("\"a\t'@SUM(A1)\"");
    expect(csvCell('Line one\n+1')).toBe("\"Line one\n'+1\"");
    expect(csvCell('Old\r-1')).toBe("\"Old\r'-1\"");
    // Behind spaces or quotes, which a reader may trim or read as an empty
    // quoted value.
    expect(csvCell('Ok; =1')).toBe("\"Ok; '=1\"");
    expect(csvCell('Ok;"=1')).toBe("\"Ok;\"\"'=1\"");
    expect(csvCell(';;=1')).toBe("\";;'=1\"");
    // Anywhere else, a formula character is text.
    expect(csvCell('a-b;c=d, e+f')).toBe('"a-b;c=d, e+f"');
  });
});

describe('a CSV file', () => {
  it('opens with a byte order mark, ends each record with CR LF and pads them to one width', () => {
    expect(csvDocument([['a', 'b', 'c'], [], ['d']])).toBe(`${CSV_BOM}a,b,c\r\n,,\r\nd,,\r\n`);
    expect(csvDocument([])).toBe(`${CSV_BOM}\r\n`);
  });
});

const team = {
  name: 'Platform',
  members: [{ id: 'ada', name: 'Ada' }, { id: 'bob', name: 'Bob' }],
  archivedMembers: [{ id: 'old', name: 'Olga' }]
};

describe('a retrospective as CSV', () => {
  const session = {
    name: 'Sprint "42"',
    date: '20/12/2026',
    status: 'CLOSED',
    participants: [{ id: 'ada', name: 'Ada' }],
    columns: [{ id: 'c1', title: 'Went well' }],
    settings: { isAnonymous: false, revealRoti: true },
    tickets: [
      { id: 't1', colId: 'c1', text: '=1+1', groupId: 'g1', votes: [], originColId: 'c2' },
      { id: 't2', colId: 'c1', text: 'Pairing, often', groupId: null, votes: ['ada'] }
    ],
    groups: [{ id: 'g1', title: 'Tooling', colId: 'c1', votes: ['ada', 'bob'] }],
    actions: [{ id: 'a1', text: 'Upgrade', assigneeId: 'ada', done: false, type: 'new', linkedTicketId: 'g1', priority: 'medium', dueDate: '2027-01-15' }],
    roti: { ada: 4 },
    reviewSummary: 'Line one\nLine two'
  };

  it('gives its fields, its board, its topics, its actions and its summary, one section under the other', () => {
    expect(parseCsv(summaryToCsv(buildRetroSummary(session, team), en))).toEqual([
      ['Retrospective', 'Sprint "42"', '', '', '', ''],
      ['Team', 'Platform', '', '', '', ''],
      ['Date', '20/12/2026', '', '', '', ''],
      ['Participants', '1 (Ada)', '', '', '', ''],
      ['ROTI (return on time invested)', '4.0 / 5 (1 vote)', '', '', '', ''],
      ['', '', '', '', '', ''],
      ['Column', 'Group', 'Card', 'Votes', 'Original column', ''],
      ['Went well', 'Tooling', '', '2', '', ''],
      ['Went well', 'Tooling', "'=1+1", '0', '', ''],
      ['Went well', '', 'Pairing, often', '1', '', ''],
      ['', '', '', '', '', ''],
      ['Topic', 'Votes', '', '', '', ''],
      ['Tooling', '2', '', '', '', ''],
      ['Pairing, often', '1', '', '', '', ''],
      ['', '', '', '', '', ''],
      ['Action', 'Assignee', 'Status', 'Priority', 'Due date', 'Topic'],
      ['Upgrade', 'Ada', 'Open', 'Medium', '2027-01-15', 'Tooling'],
      ['', '', '', '', '', ''],
      ['Summary', '', '', '', '', ''],
      ['Line one\nLine two', '', '', '', '', '']
    ]);
  });

  it('writes its labels in the reader language', () => {
    const rows = parseCsv(summaryToCsv(buildRetroSummary(session, team), fr));
    expect(rows[0][0]).toBe('Rétrospective');
    expect(rows[1][0]).toBe('Équipe');
    expect(rows.some((row) => row[0] === 'Action' && row[1] === 'Responsable')).toBe(true);
    expect(rows.find((row) => row[0] === 'Upgrade')?.[3]).toBe('Moyenne');
  });
});

describe('a health check as CSV', () => {
  it('gives each dimension its average and score counts, the comments and the actions', () => {
    const rows = parseCsv(summaryToCsv(buildHealthCheckSummary({
      name: 'Q4',
      templateName: 'Team health',
      settings: { isAnonymous: true },
      participants: [{ id: 'ada', name: 'Ada' }],
      dimensions: [{ id: 'd1', name: 'Ownership' }, { id: 'd2', name: 'Speed' }],
      ratings: { ada: { d1: { rating: 3, comment: '@me' } }, bob: { d1: { rating: 4 } } },
      actions: [{ id: 'a', text: 'Own it', assigneeId: 'gone', done: true, type: 'new', linkedTicketId: 'd1' }]
    }, team), fr));
    expect(rows).toEqual([
      ['Bilan de santé', 'Q4', '', '', '', '', '', ''],
      ['Équipe', 'Platform', '', '', '', '', '', ''],
      ['Modèle', 'Team health', '', '', '', '', '', ''],
      ['Participants', '1 (session anonyme)', '', '', '', '', '', ''],
      ['', '', '', '', '', '', '', ''],
      ['Dimension', 'Moyenne', 'Notes', '1', '2', '3', '4', '5'],
      ['Ownership', '3,5', '2', '0', '0', '1', '1', '0'],
      ['Speed', '', '0', '0', '0', '0', '0', '0'],
      ['', '', '', '', '', '', '', ''],
      ['Dimension', 'Commentaire', '', '', '', '', '', ''],
      ['Ownership', "'@me", '', '', '', '', '', ''],
      ['', '', '', '', '', '', '', ''],
      ['Action', 'Responsable', 'Statut', 'Priorité', 'Échéance', 'Dimension', '', ''],
      ['Own it', 'Ancien membre', 'Terminée', '', '', 'Ownership', '', '']
    ]);
  });
});

describe("the team's actions as CSV", () => {
  it('lists every action the Actions tab lists, open and closed, with its origin and dates', () => {
    const local = (iso: string) => {
      const date = new Date(iso);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    };
    const rows = parseCsv(teamActionsCsv({
      ...team,
      globalActions: [
        { id: 'g', text: 'Backlog item', assigneeId: null, done: false, type: 'new', createdAt: '2026-11-02T10:00:00.000Z', jira: { key: 'OPS-12', createdAt: 'x' } },
        { id: 'empty', text: ' ', assigneeId: null, done: false, type: 'new' }
      ],
      retrospectives: [{
        name: 'Sprint 41',
        participants: [{ id: 'guest', name: 'Gina' }],
        actions: [
          { id: 'r1', text: 'Done thing', assigneeId: 'old', done: true, type: 'new', createdAt: '2026-10-01T09:00:00.000Z', closedAt: '2026-10-20T09:00:00.000Z', priority: 'high', dueDate: '2026-10-31' },
          { id: 'r2', text: 'Guest thing', assigneeId: 'guest', done: false, type: 'new', closedAt: '2026-10-20T09:00:00.000Z', jira: { uncertainSince: 'x' } },
          { id: 'r3', text: 'Proposal', assigneeId: null, done: false, type: 'proposal' }
        ]
      }, 'junk'],
      healthChecks: [{ name: 'Q3', actions: [{ id: 'h1', text: 'HC thing', assigneeId: 'nobody', done: false, type: 'new', jira: { key: 'not a key' } }] }]
    }, en));
    expect(rows).toEqual([
      ['Action', 'Status', 'Assignee', 'Created', 'Closed', 'Origin', 'Priority', 'Due date', 'Jira issue'],
      ['Backlog item', 'Open', 'Unassigned', local('2026-11-02T10:00:00.000Z'), '', 'Global backlog', '', '', 'OPS-12'],
      ['Done thing', 'Done', 'Olga', local('2026-10-01T09:00:00.000Z'), local('2026-10-20T09:00:00.000Z'), 'Sprint 41', 'High', '2026-10-31', ''],
      ['Guest thing', 'Open', 'Gina', '', '', 'Sprint 41', '', '', ''],
      ['HC thing', 'Open', 'Former member', '', '', 'Q3', '', '', '']
    ]);
  });

  it('is a header alone for a team with no action, or no team', () => {
    expect(parseCsv(teamActionsCsv(null, fr))).toEqual([
      ['Action', 'Statut', 'Responsable', 'Création', 'Clôture', 'Origine', 'Priorité', 'Échéance', 'Ticket Jira']
    ]);
  });

  it('reads an unreadable creation date as none', () => {
    const rows = parseCsv(teamActionsCsv({ globalActions: [{ id: 'g', text: 'x', createdAt: 'yesterday', done: false }] }, en));
    expect(rows[1][3]).toBe('');
  });
});

describe('no reader gets a formula, wherever it cuts the file', () => {
  // A formula character after a semicolon, a tab, a line break, spaces or a
  // quote: what a participant could hide in any text a file carries.
  const PAYLOADS = [
    "Tests ok;=cmd|' /C calc'!A0",
    'Plus;-2+3',
    'Tab\t@SUM(A1)',
    'Line one\n=HYPERLINK("https://evil.example","x")',
    'Old Mac\r+1+2',
    'Spaced;  -1',
    'Quoted;"=1+1'
  ];
  const FORMULA = /^[\s"]*[=+\-@]/;

  // Every text of each file holds the payload: names, titles, cards, groups,
  // topics, actions, assignees, comments, the Review summary, the origins.
  const files = (payload: string) => {
    const people = { name: payload, members: [{ id: 'ada', name: payload }] };
    const retroFile = summaryToCsv(buildRetroSummary({
      name: payload,
      date: payload,
      participants: [{ id: 'ada', name: payload }],
      columns: [{ id: 'c1', title: payload }, { id: 'c2', title: payload }],
      settings: { isAnonymous: false, revealRoti: true, revealHappiness: true },
      tickets: [
        { id: 't1', colId: 'c1', text: payload, groupId: 'g1', votes: ['ada'], originColId: 'c2' },
        { id: 't2', colId: 'c1', text: payload, groupId: null, votes: ['ada'] }
      ],
      groups: [{ id: 'g1', title: payload, colId: 'c1', votes: ['ada'] }],
      actions: [
        { id: 'a1', text: payload, assigneeId: 'ada', done: false, type: 'new', linkedTicketId: 't2' },
        { id: 'a2', text: payload, assigneeId: null, done: true, type: 'new', linkedTicketId: 'g1' }
      ],
      roti: { ada: 4 },
      happiness: { ada: 3 },
      reviewSummary: `${payload}\n${payload}`
    }, people), fr);
    const healthCheckFile = summaryToCsv(buildHealthCheckSummary({
      name: payload,
      date: payload,
      templateName: payload,
      settings: { isAnonymous: false, revealRoti: true },
      participants: [{ id: 'ada', name: payload }],
      dimensions: [{ id: 'd1', name: payload }],
      ratings: { ada: { d1: { rating: 3, comment: payload } } },
      roti: { ada: 4 },
      actions: [{ id: 'a', text: payload, assigneeId: 'ada', done: false, type: 'new', linkedTicketId: 'd1' }]
    }, people), en);
    const actionsFile = teamActionsCsv({
      ...people,
      globalActions: [{ id: 'g', text: payload, assigneeId: 'ada', done: false, type: 'new' }],
      retrospectives: [{ name: payload, actions: [{ id: 'r', text: payload, assigneeId: 'ada', done: true, type: 'new' }] }],
      healthChecks: [{ name: payload, actions: [{ id: 'h', text: payload, assigneeId: null, done: false, type: 'new' }] }]
    }, fr);
    return [retroFile, healthCheckFile, actionsFile];
  };

  it('starts no field with one, read as RFC 4180, and keeps every record as wide', () => {
    for (const payload of PAYLOADS) {
      for (const file of files(payload)) {
        const rows = parseCsv(file);
        expect(new Set(rows.map((row) => row.length)).size).toBe(1);
        expect(rows.flat().filter((cell) => FORMULA.test(cell))).toEqual([]);
      }
    }
  });

  it('starts no piece with one, cut at every semicolon, tab and line break with the quotes unread', () => {
    for (const payload of PAYLOADS) {
      for (const file of files(payload)) {
        const pieces = file.slice(CSV_BOM.length).split(/[;\t\r\n]/);
        expect(pieces.filter((piece) => FORMULA.test(piece))).toEqual([]);
      }
    }
  });
});
