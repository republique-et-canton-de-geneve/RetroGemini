// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { findProtectedFieldViolations, restoreProtectedFields } from '../server/services/sessionGuard.js';

/**
 * A session's copy of the team's agreements (`teamAgreements`) and the
 * facilitator's decisions on its proposals (`agreementDecisions`) are written
 * by the server and the facilitator only (docs/agents/agreements.md). A
 * participant's write keeps its own proposals and votes, and gets both fields
 * back as stored.
 */

const stored = () => ({
  id: 's1',
  teamId: 't1',
  name: 'Retro',
  teamAgreements: [{ id: 'agr_1', text: 'Start on time', createdAt: 1 }],
  agreementDecisions: { p1: { status: 'rejected' } },
  agreementProposals: [{ id: 'p1', text: 'Cameras on', authorId: 'u1', createdAt: 2 }]
});

describe('the agreement fields of a session', () => {
  it('are facilitator-only: a participant cannot plant an agreement or a decision', () => {
    const forged = {
      ...stored(),
      teamAgreements: [{ id: 'agr_x', text: 'Planted', createdAt: 3 }],
      agreementDecisions: { p1: { status: 'accepted', agreementId: 'agr_x' } }
    };
    expect(findProtectedFieldViolations(forged, stored()).sort()).toEqual(['agreementDecisions', 'teamAgreements']);
    const { blob, reject } = restoreProtectedFields(forged, stored());
    expect(reject).toBeFalsy();
    expect(blob.teamAgreements).toEqual(stored().teamAgreements);
    expect(blob.agreementDecisions).toEqual(stored().agreementDecisions);
  });

  it('leave the proposals and their votes to everyone', () => {
    const voted = {
      ...stored(),
      agreementProposals: [{ id: 'p1', text: 'Cameras on', authorId: 'u1', createdAt: 2, votes: { u2: 'up' } }]
    };
    expect(findProtectedFieldViolations(voted, stored())).toEqual([]);
  });
});
