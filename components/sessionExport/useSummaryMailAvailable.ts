import { useEffect, useState } from 'react';
import { summaryMailAvailable } from '../../services/sessionSummaryMail';

// The server's answer, per team, for the page's lifetime: SMTP is configured
// when the server starts and does not change while it runs. Only an answer is
// kept; a request that failed is made again next time.
const known = new Map<string, boolean>();
const pending = new Map<string, Promise<boolean>>();

const ask = (teamId: string): Promise<boolean> => {
  let request = pending.get(teamId);
  if (!request) {
    request = summaryMailAvailable(teamId).then((available) => {
      // `summaryMailAvailable` answers false for a failure too; only a yes is
      // certain enough to keep, a no is asked again on the next screen.
      if (available) known.set(teamId, true);
      pending.delete(teamId);
      return available;
    });
    pending.set(teamId, request);
  }
  return request;
};

/** For the tests: forget what the server said. */
export const forgetSummaryMailAvailability = (): void => {
  known.clear();
  pending.clear();
};

/**
 * Whether the summary e-mail is offered: asked of the server only when
 * `wanted` (the viewer facilitates), and false until it answers yes.
 */
export const useSummaryMailAvailable = (teamId: string | undefined, wanted: boolean): boolean => {
  const [available, setAvailable] = useState(() => (teamId ? known.get(teamId) === true : false));
  useEffect(() => {
    if (!wanted || !teamId) return;
    if (known.get(teamId)) {
      setAvailable(true);
      return;
    }
    let current = true;
    void ask(teamId).then((answer) => {
      if (current) setAvailable(answer);
    });
    return () => {
      current = false;
    };
  }, [teamId, wanted]);
  return wanted && available;
};
