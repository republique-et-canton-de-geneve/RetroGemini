import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { JiraAssignment, JiraPlacement } from '../types';
import { assignmentLine, followUpLines, followUpProblems, placementLine } from '../components/jira/jiraFollowUps';
import { groupJiraResults } from '../components/jira/jiraBatchResults';
import JiraFollowUpNotes from '../components/jira/JiraFollowUpNotes';
import LanguageProvider from '../i18n/LanguageProvider';
import { effectivePair } from './helpers/tailwindTheme';

/**
 * What followed a creation, said beside its key: the issue's assignee in
 * Jira and its place on the team's board, or what was not done and what to
 * do. Never a refusal: the issue exists whatever these say.
 */

describe('the line of an assignment', () => {
  it.each([
    [{ status: 'assigned', displayName: 'Alice Martin' }, 'jira.followUp.assigned', false],
    [{ status: 'not_assigned', reason: 'refused', jiraMessages: ['No.'] }, 'jira.followUp.notAssignedRefused', true],
    [{ status: 'not_assigned', reason: 'refused', jiraMessages: [' '] }, 'jira.followUp.notAssignedRefusedNoMessage', true],
    [{ status: 'not_assigned', reason: 'failed' }, 'jira.followUp.notAssignedFailed', true],
    [{ status: 'not_assigned', reason: 'not_attempted' }, 'jira.followUp.notAssignedNotAttempted', true],
    // An assignee looked for by their address (51.0).
    [{ status: 'not_assigned', reason: 'no_jira_user' }, 'jira.followUp.notAssignedNoUser', true],
    [{ status: 'not_assigned', reason: 'ambiguous_jira_user' }, 'jira.followUp.notAssignedAmbiguous', true]
  ] as [JiraAssignment, string, boolean][])('%j says %s', (assignment, key, problem) => {
    const line = assignmentLine(assignment);
    expect(line?.notice).toMatchObject({ key });
    expect(line?.problem).toBe(problem);
  });

  it('keeps Jira\'s own words after a refusal, the blank ones dropped', () => {
    expect(assignmentLine({ status: 'not_assigned', reason: 'refused', jiraMessages: ['Cannot assign.', '', '  '] })?.messages)
      .toEqual(['Cannot assign.']);
  });

  it('says nothing when the server said nothing', () => {
    expect(assignmentLine(undefined)).toBeNull();
  });
});

describe('the line of a placement', () => {
  it.each([
    [{ status: 'placed', sprint: { name: 'Sprint 12', state: 'active' } }, 'jira.followUp.placedSprint', false],
    [{ status: 'placed', column: 'Selected for Development' }, 'jira.followUp.placedColumn', false],
    [{ status: 'not_placed', reason: 'no_sprint' }, 'jira.followUp.noSprint', true],
    [{ status: 'not_placed', reason: 'no_transition' }, 'jira.followUp.noTransition', true],
    [{ status: 'not_placed', reason: 'refused', jiraMessages: ['Sprint closed.'] }, 'jira.followUp.notPlacedRefused', true],
    [{ status: 'not_placed', reason: 'refused' }, 'jira.followUp.notPlacedRefusedNoMessage', true],
    [{ status: 'not_placed', reason: 'failed' }, 'jira.followUp.notPlacedFailed', true],
    [{ status: 'not_placed', reason: 'not_attempted' }, 'jira.followUp.notPlacedNotAttempted', true]
  ] as [JiraPlacement, string, boolean][])('%j says %s', (placement, key, problem) => {
    const line = placementLine(placement);
    expect(line?.notice).toMatchObject({ key });
    expect(line?.problem).toBe(problem);
  });

  it('says nothing of a placement that names neither a sprint nor a column', () => {
    expect(placementLine({ status: 'placed' })).toBeNull();
  });

  it('puts the assignee first', () => {
    const lines = followUpLines({
      assignment: { status: 'assigned', displayName: 'Alice Martin' },
      placement: { status: 'placed', column: 'Doing' }
    });
    expect(lines.map(line => 'key' in line.notice && line.notice.key)).toEqual(['jira.followUp.assigned', 'jira.followUp.placedColumn']);
  });
});

describe('what a batch left undone', () => {
  it('counts the created issues left unassigned or off the board, and the parent issues left out of the sprint', () => {
    const notAssigned: JiraAssignment = { status: 'not_assigned', reason: 'failed' };
    const notPlaced: JiraPlacement = { status: 'not_placed', reason: 'no_transition' };
    expect(followUpProblems(
      [
        { status: 'created', assignment: notAssigned, placement: notPlaced },
        { status: 'created', assignment: { status: 'assigned', displayName: 'A' }, placement: notPlaced },
        // Not created by this request: nothing followed it.
        { status: 'already_linked', assignment: notAssigned, placement: notPlaced }
      ],
      [
        { status: 'created', placement: notPlaced },
        { status: 'adopted', placement: notPlaced }
      ]
    )).toEqual({ notAssigned: 1, notPlaced: 3 });
  });

  it('keeps each creation\'s follow-ups with it in the dialog\'s groups', () => {
    const assignment: JiraAssignment = { status: 'assigned', displayName: 'Alice Martin' };
    const placement: JiraPlacement = { status: 'placed', sprint: { name: 'Sprint 12', state: 'future' } };
    const groups = groupJiraResults({
      results: [
        { actionId: 'a1', status: 'created', key: 'TEAM-1', assignment, placement },
        { actionId: 'a2', status: 'created', key: 'TEAM-2' }
      ],
      notSent: [],
      unknown: [],
      parents: []
    });
    expect(groups.created).toEqual([
      { actionId: 'a1', key: 'TEAM-1', assignment, placement },
      { actionId: 'a2', key: 'TEAM-2' }
    ]);
  });
});

describe('JiraFollowUpNotes', () => {
  it('renders nothing when nothing followed', () => {
    const { container } = render(<JiraFollowUpNotes />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says each line in words, with Jira\'s words after a refusal', () => {
    render(
      <JiraFollowUpNotes
        assignment={{ status: 'not_assigned', reason: 'refused', jiraMessages: ['User cannot be assigned issues.'] }}
        placement={{ status: 'placed', sprint: { name: 'Sprint 13', state: 'future' } }}
      />
    );
    expect(screen.getByText('Not assigned: Jira refused it:')).toBeInTheDocument();
    expect(screen.getByText('User cannot be assigned issues.')).toBeInTheDocument();
    expect(screen.getByText('In the sprint Sprint 13')).toBeInTheDocument();
  });

  it('speaks French, with its typography', () => {
    const { container } = render(
      <LanguageProvider initialLanguage="fr">
        <JiraFollowUpNotes
          assignment={{ status: 'assigned', displayName: 'Alice Martin' }}
          placement={{ status: 'not_placed', reason: 'no_sprint' }}
        />
      </LanguageProvider>
    );
    expect(screen.getByText('Attribué à Alice Martin')).toBeInTheDocument();
    // Read raw: the queries fold a no-break space into a space.
    expect(container.textContent).toContain('Dans le backlog\u00a0: le tableau n’a aucun sprint actif ni prévu.');
  });

  // The results list sits on the dialog's white; the control's region on a
  // white card or the slate-50 of a Review row.
  it.each(['bg-white', 'bg-slate-50'])('reads on %s, a problem in amber as plainly as a success', (surface) => {
    const { container } = render(
      <div className={surface}>
        <JiraFollowUpNotes
          assignment={{ status: 'not_assigned', reason: 'refused', jiraMessages: ['No.'] }}
          placement={{ status: 'placed', column: 'Doing' }}
        />
      </div>
    );
    const words = [...container.querySelectorAll<HTMLElement>('li, span')]
      .filter(element => [...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== ''));
    expect(words.length).toBeGreaterThanOrEqual(3);
    for (const element of words) {
      const { fg, bg, ratio } = effectivePair(element);
      expect(ratio, `"${element.textContent}" in ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
