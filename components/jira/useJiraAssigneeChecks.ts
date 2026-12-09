import { useCallback, useEffect, useRef, useState } from 'react';
import type { JiraAssigneeCheck } from '../../types';
import { jiraService, JiraServiceError, type JiraAssigneeScope } from '../../services/jiraService';
import { assigneeCheckKey } from './jiraAssignees';

/** One answer of the check: the checks, or the code it failed with. */
export interface JiraAssigneeAnswer {
  checks: Record<string, JiraAssigneeCheck> | null;
  error: string | null;
}

/** A check already answered, handed to a dialog so it does not ask again. */
export interface JiraAssigneeSeed {
  key: string;
  answer: JiraAssigneeAnswer;
}

// A change of where the issues go (a parent key being typed) is asked about
// once the typing pauses; the dialog's first check is asked at once.
const RECHECK_DELAY_MS = 400;

/**
 * The assignee check of a dialog (*Assignees*): asked when it opens, and again
 * when where the issues go changes, each answer kept with what it was asked
 * for, so a late answer never stands for another target.
 *
 * `settle()` resolves with the answer for what the dialog shows now, asking at
 * once when the pause before asking has not run out: the dialog's Create
 * waits for it, so nothing is sent before what it says was on screen. It
 * resolves with `null` when there is nothing to check, or when what the
 * dialog shows changes before the answer comes (a parent key typed
 * meanwhile): that answer no longer stands for what would be sent.
 */
export const useJiraAssigneeChecks = ({
  teamId,
  memberIds,
  scope,
  seed = null
}: {
  teamId: string;
  memberIds: string[];
  scope: JiraAssigneeScope | null;
  seed?: JiraAssigneeSeed | null;
}) => {
  const key = memberIds.length > 0 && scope ? assigneeCheckKey(teamId, memberIds, scope) : null;
  const [answers, setAnswers] = useState<ReadonlyMap<string, JiraAssigneeAnswer>>(
    () => new Map(seed ? [[seed.key, seed.answer]] : [])
  );
  const pending = useRef(new Map<string, Promise<JiraAssigneeAnswer>>());
  const askedOnce = useRef(answers.size > 0);
  // What the dialog shows, read when an answer `settle()` waits for comes.
  const shownKey = useRef(key);
  useEffect(() => { shownKey.current = key; }, [key]);

  const ask = useCallback((forKey: string): Promise<JiraAssigneeAnswer> => {
    const asked = pending.current.get(forKey);
    if (asked) return asked;
    const [, ids, where] = JSON.parse(forKey) as [string, string[], JiraAssigneeScope];
    askedOnce.current = true;
    const promise = jiraService.checkAssignees(teamId, ids, where).then(
      (checks): JiraAssigneeAnswer => ({ checks, error: null }),
      (err: unknown): JiraAssigneeAnswer => ({ checks: null, error: err instanceof JiraServiceError ? err.code : 'unknown_error' })
    );
    pending.current.set(forKey, promise);
    void promise.then((answer) => {
      setAnswers(previous => new Map(previous).set(forKey, answer));
    });
    return promise;
  }, [teamId]);

  useEffect(() => {
    if (!key || answers.has(key) || pending.current.has(key)) return undefined;
    const timer = setTimeout(() => { void ask(key); }, askedOnce.current ? RECHECK_DELAY_MS : 0);
    return () => clearTimeout(timer);
  }, [key, answers, ask]);

  const current = key ? answers.get(key) ?? null : null;
  const settle = useCallback(async (): Promise<JiraAssigneeAnswer | null> => {
    if (!key) return null;
    const answer = answers.get(key) ?? await ask(key);
    return shownKey.current === key ? answer : null;
  }, [key, answers, ask]);

  return {
    /** Asked and not answered yet, for what the dialog shows now. */
    checking: key !== null && current === null,
    checks: current?.checks ?? null,
    /** The code the check failed with: every assignee is then unchecked. */
    error: current?.error ?? null,
    settle
  };
};
