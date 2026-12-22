import { useMemo } from 'react';
import { kudosReceivedCounts } from '../../utils/kudos.js';
import type { Team } from '../../types';

/**
 * How many kudos each member received across the team's sessions,
 * retrospectives and health checks alike (docs/agents/session-tools.md):
 * worked out once per team record, for the Dashboard's Members tab.
 */
export const useKudosReceived = (team: Team): Map<string, number> =>
  useMemo(() => kudosReceivedCounts(team), [team]);
