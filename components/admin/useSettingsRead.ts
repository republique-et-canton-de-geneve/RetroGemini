import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { Notice } from '../../i18n/notice';

/** Whether a card's stored values are in. Until they are, its form holds defaults. */
export type LoadState = 'loading' | 'loaded' | 'failed';

/** Why a read failed, said in the card; `null` once its values are applied. */
export type ReadOutcome = Exclude<Notice, null> | null;

export interface SettingsRead {
  state: LoadState;
  /** Why the last read failed, while it is the last word. */
  error: Notice;
  /** Bumped by "Try again": the button stays while a new read runs, so the keyboard stays on it. */
  attempt: number;
  retry: () => void;
}

/**
 * The read of a settings card's stored values, as the Jira and AI cards read
 * theirs: `read` asks the server, applies what it answered and says why it
 * could not (a notice), or `null`. A read that throws says `fallback`. Until a
 * read succeeds the card's form holds its defaults, which saving would write
 * over the stored values, so the card keeps what saves unavailable meanwhile
 * and says a failure, with "Try again" (retry). After a retry that succeeds,
 * the keyboard goes to `focusAfterRetry`, the button it was on having gone,
 * unless it has moved on meanwhile.
 *
 * `read` is given whether its answer is still wanted (`live()`): a card that
 * unmounted, or a newer read, makes it drop what it got.
 */
export const useSettingsRead = (
  read: (live: () => boolean) => Promise<ReadOutcome>,
  fallback: Exclude<Notice, null>,
  focusAfterRetry: RefObject<HTMLElement | null>
): SettingsRead => {
  const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState<Notice>(null);
  const [attempt, setAttempt] = useState(0);
  const focusPending = useRef(false);
  // The latest `read`, so a new render's closure is the one a retry runs.
  const readRef = useRef(read);
  readRef.current = read;
  const fallbackRef = useRef(fallback);
  fallbackRef.current = fallback;

  useEffect(() => {
    let live = true;
    const isLive = () => live;
    void (async () => {
      let outcome: ReadOutcome;
      try {
        outcome = await readRef.current(isLive);
      } catch (err) {
        console.error('Failed to read the stored settings', err);
        outcome = fallbackRef.current;
      }
      if (!live) return;
      setError(outcome);
      setState(outcome ? 'failed' : 'loaded');
    })();
    return () => { live = false; };
  }, [attempt]);

  useLayoutEffect(() => {
    if (state === 'loading' || !focusPending.current) return;
    focusPending.current = false;
    if (state !== 'loaded') return;
    const active = document.activeElement;
    if (!active || active === document.body) focusAfterRetry.current?.focus();
  }, [state, focusAfterRetry]);

  const retry = () => {
    if (state === 'loading') return;
    focusPending.current = true;
    setState('loading');
    setAttempt((n) => n + 1);
  };

  return { state, error: state === 'failed' ? error : null, attempt, retry };
};
