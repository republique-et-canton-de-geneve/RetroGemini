import React, { useContext, useEffect, useId, useRef, useState } from 'react';
import type { MessageKey } from '../../i18n/translate';
import { useTranslation } from '../../i18n/I18nContext';
import type { ActionCheckVerdict, ActionItem } from '../../types';
import { currentActionCheck } from '../../utils/actionCheck.js';
import { appFetch } from '../../services/publicPath';
import { dataService } from '../../services/dataService';
import { noteRevokedResponse } from '../../services/sessionRevocation';
import { nextFocusAfterDismiss } from '../common/seenOnce';
import { ActionCheckContext } from './actionCheckContext';
import { mayRewordAction } from './actionRewording';

/**
 * The AI check of one action, as every row of both session types draws it
 * (49.0; the check itself is the server's: server/services/proposalReviews.js):
 *
 *  - the verdict in words, as an AI analysis ("AI: not an action"), its icon
 *    and colour only repeating it; its reason behind it, in a toggletip (a
 *    click, Enter or Space opens it, Escape or a press elsewhere closes it,
 *    and the reason is said in a status as it opens);
 *  - "AI analysis in progress…" in words while the server runs it, and
 *    nothing for a failure (tried again later) or a check of another text;
 *  - "Suggest a rewording", for the facilitator and the action's author: two
 *    or three texts that would replace the action's, shown to the asker only;
 *    the one chosen replaces the text, the first text kept;
 *  - the original wording, for everyone, and the way back to it for the
 *    facilitator and the author.
 *
 * The indicator shows only while AI is on and the facilitator's switch is;
 * the rewording is a gesture, offered whatever the switch says.
 */

type Surface = 'light' | 'dark';

const VERDICT_LOOK: Record<ActionCheckVerdict, { label: MessageKey; icon: string; light: string; dark: string }> = {
  concrete: {
    label: 'phases.actionCheck.verdict.concrete',
    icon: 'task_alt',
    light: 'bg-emerald-50 text-emerald-800 border-emerald-300',
    dark: 'bg-emerald-900/40 text-emerald-300 border-emerald-600/60'
  },
  vague: {
    label: 'phases.actionCheck.verdict.vague',
    icon: 'edit_note',
    light: 'bg-amber-50 text-amber-800 border-amber-300',
    dark: 'bg-amber-900/40 text-amber-300 border-amber-500/60'
  },
  not_an_action: {
    label: 'phases.actionCheck.verdict.not_an_action',
    icon: 'block',
    light: 'bg-rose-50 text-rose-800 border-rose-200',
    dark: 'bg-rose-900/40 text-rose-300 border-rose-500/60'
  }
};

const PENDING_LOOK = {
  light: 'bg-slate-100 text-slate-700 border-slate-200',
  dark: 'bg-slate-900 text-slate-200 border-slate-700'
};

const CHIP = 'inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full border';
const ICON = 'material-symbols-outlined text-sm';

const LOOK = {
  light: {
    bubble: 'rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 shadow-xs wrap-break-word',
    reword: 'bg-violet-50 text-violet-700 border-violet-200 hover:bg-violet-100',
    panel: 'rounded-lg border border-violet-200 bg-white px-3 py-2',
    heading: 'text-violet-800',
    close: 'text-slate-600 hover:text-slate-900 hover:bg-slate-100',
    choice: 'bg-slate-50',
    choiceText: 'text-slate-800',
    use: 'border border-slate-200 bg-white text-indigo-700 hover:border-slate-300 hover:bg-slate-50',
    failed: 'text-amber-800',
    original: 'text-slate-600',
    restore: 'text-indigo-700 hover:text-indigo-900'
  },
  dark: {
    bubble: 'rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-sm text-slate-100 wrap-break-word',
    reword: 'bg-slate-700 text-slate-100 border-slate-600 hover:bg-slate-600',
    panel: 'rounded-lg border border-slate-600 bg-slate-900 px-3 py-2',
    heading: 'text-slate-200',
    close: 'text-slate-300 hover:text-white hover:bg-slate-800',
    choice: 'bg-slate-800',
    choiceText: 'text-slate-100',
    use: 'border border-transparent bg-indigo-600 text-white hover:bg-indigo-700',
    failed: 'text-amber-300',
    original: 'text-slate-300',
    restore: 'text-indigo-300 hover:text-indigo-200'
  }
} as const;

type Rewording =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'choices'; rewordings: string[] }
  | { status: 'error' };

/** The rewordings of an answer, without anything the panel could not draw. */
const readRewordings = (data: unknown): string[] => {
  const rewordings = (data as { rewordings?: unknown } | null)?.rewordings;
  if (!Array.isArray(rewordings)) return [];
  return rewordings.filter((text): text is string => typeof text === 'string' && text.trim() !== '').slice(0, 3);
};

const hasOriginal = (action: ActionItem): action is ActionItem & { originalText: string } =>
  typeof action.originalText === 'string' && action.originalText.trim() !== '';

interface Props {
  action: ActionItem;
  surface?: Surface;
  /** Its spacing in the row: above the votes of a proposal, under the text of an accepted action. */
  spacing?: 'above' | 'below';
}

const SPACING = { above: 'mb-2', below: 'mt-2' } as const;

const ProposalCheck: React.FC<Props> = ({ action, surface = 'light', spacing = 'above' }) => {
  const env = useContext(ActionCheckContext);
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [rewording, setRewording] = useState<Rewording>({ status: 'idle' });
  // A second request replaces the first: the slower answer never overwrites
  // the newer one, and choices closed while they are written stay closed.
  const latestRequest = useRef(0);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const rewordRef = useRef<HTMLButtonElement | null>(null);
  const tipId = useId();
  const look = LOOK[surface];

  // The toggletip closes on Escape and on a press anywhere else. Escape gives
  // the focus back to its trigger only from inside it: from a dialog over the
  // page, it closes the reason and leaves the focus where the dialog puts it.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const inside = !!wrapperRef.current?.contains(document.activeElement);
      setOpen(false);
      if (inside) triggerRef.current?.focus();
    };
    const onPress = (event: Event) => {
      if (event.target instanceof Node && wrapperRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPress);
    document.addEventListener('touchstart', onPress, { passive: true });
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPress);
      document.removeEventListener('touchstart', onPress);
    };
  }, [open]);

  if (!env || action.rejected) return null;

  const check = env.aiEnabled && env.autoCheck ? currentActionCheck(action) : null;
  const mayReword = mayRewordAction(action, env.currentUserId, env.isFacilitator);
  const offersRewording = env.aiEnabled && mayReword;
  const original = hasOriginal(action) ? action.originalText : null;

  const ask = async () => {
    const request = latestRequest.current + 1;
    latestRequest.current = request;
    setRewording({ status: 'loading' });
    let next: Rewording = { status: 'error' };
    try {
      const sentToken = dataService.getSessionToken();
      const response = await appFetch('/api/ai/reword-action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionToken: sentToken, sessionId: env.sessionId, actionId: action.id })
      });
      if (response.ok) {
        const rewordings = readRewordings(await response.json());
        if (rewordings.length > 0) next = { status: 'choices', rewordings };
      } else {
        // Decision D3b: a password change signs the session out, which the
        // session screen then says.
        void noteRevokedResponse(response, sentToken);
      }
    } catch {
      // Said as a failure in the panel.
    }
    if (latestRequest.current !== request) return;
    setRewording(next);
  };

  const closeChoices = () => {
    latestRequest.current += 1;
    setRewording({ status: 'idle' });
    rewordRef.current?.focus();
  };

  const choose = (text: string) => {
    env.onApplyRewording(action.id, text);
    closeChoices();
  };

  // "Back to the original" goes with the line that offers it: the focus moves
  // to the rewording button, which stays, or (AI switched off since) to the
  // next control when the keyboard pressed it (seenOnce.ts), never to the page
  // (WCAG 2.4.3).
  const restoreOriginal = (event: React.MouseEvent<HTMLButtonElement>) => {
    const next = rewordRef.current ?? nextFocusAfterDismiss(wrapperRef.current, event);
    env.onRestoreOriginal(action.id);
    next?.focus();
  };

  let chip: React.ReactNode = null;
  if (check?.state === 'pending') {
    chip = (
      <span className={`${CHIP} ${PENDING_LOOK[surface]}`}>
        <span className={ICON} aria-hidden="true">hourglass_top</span>
        {t('phases.actionCheck.pending')}
      </span>
    );
  } else if (check?.state === 'done') {
    const verdictLook = VERDICT_LOOK[check.verdict];
    const label = t(verdictLook.label);
    chip = check.reason ? (
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={tipId}
        aria-label={t('phases.actionCheck.showWhy', { verdict: label })}
        onClick={() => setOpen((shown) => !shown)}
        className={`${CHIP} ${verdictLook[surface]} transition`}
      >
        <span className={ICON} aria-hidden="true">{verdictLook.icon}</span>
        <span>{label}</span>
        <span className={ICON} aria-hidden="true">{open ? 'expand_less' : 'expand_more'}</span>
      </button>
    ) : (
      <span className={`${CHIP} ${verdictLook[surface]}`}>
        <span className={ICON} aria-hidden="true">{verdictLook.icon}</span>
        {label}
      </span>
    );
  }

  const loading = rewording.status === 'loading';
  const rewordButton = offersRewording ? (
    // Stays focusable while it runs (`aria-disabled`, never `disabled`): a
    // disabled button drops the focus to the page (WCAG 2.4.3).
    <button
      ref={rewordRef}
      type="button"
      onClick={() => { if (!loading) void ask(); }}
      aria-disabled={loading}
      aria-busy={loading}
      className={`${CHIP} ${look.reword} transition aria-disabled:cursor-wait`}
    >
      <span className={ICON} aria-hidden="true">{loading ? 'hourglass_top' : 'auto_awesome'}</span>
      <span>{loading ? t('phases.actionCheck.rewording') : t('phases.actionCheck.reword')}</span>
    </button>
  ) : null;

  const reason = check?.state === 'done' && check.reason ? check.reason : null;
  const panelOpen = offersRewording && rewording.status !== 'idle';

  if (!chip && !rewordButton && !original && !panelOpen) return null;

  return (
    <div ref={wrapperRef} className={`${SPACING[spacing]} space-y-1.5`} data-action-check={action.id}>
      {(chip || rewordButton) && (
        <div className="flex flex-wrap items-center gap-2">
          {chip}
          {rewordButton}
        </div>
      )}
      {reason && (
        // Always drawn, so that the reason it receives is said as it opens.
        <div id={tipId} role="status">
          {open && <p className={look.bubble}>{reason}</p>}
        </div>
      )}
      {original && (
        <p className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-xs ${look.original}`}>
          <span className="wrap-break-word">{t('phases.actionCheck.original', { text: original })}</span>
          {mayReword && (
            <button
              type="button"
              onClick={restoreOriginal}
              className={`font-semibold underline underline-offset-2 rounded-sm transition ${look.restore}`}
            >
              {t('phases.actionCheck.restore')}
            </button>
          )}
        </p>
      )}
      {panelOpen && (
        <section aria-label={t('phases.actionCheck.choicesLabel', { text: action.text })} className={look.panel}>
          <div className="flex items-center justify-between gap-2">
            <p className={`flex items-center gap-1 text-xs font-semibold ${look.heading}`}>
              <span className={ICON} aria-hidden="true">auto_awesome</span>
              {t('phases.actionCheck.choicesHeading')}
            </p>
            <button
              type="button"
              onClick={closeChoices}
              className={`shrink-0 flex items-center p-1 -m-1 rounded-md transition ${look.close}`}
              aria-label={t('phases.actionCheck.closeChoices')}
            >
              <span className="material-symbols-outlined text-base" aria-hidden="true">close</span>
            </button>
          </div>
          {/* The choices are said as they arrive (WCAG 4.1.3), a failure at once. */}
          <div aria-live="polite">
            {rewording.status === 'choices' && (
              <ul className="mt-1.5 space-y-1">
                {rewording.rewordings.map((text) => (
                  <li key={text} className={`flex items-start justify-between gap-2 rounded-md px-2 py-1.5 ${look.choice}`}>
                    <span className={`text-sm wrap-break-word ${look.choiceText}`}>{text}</span>
                    <button
                      type="button"
                      onClick={() => choose(text)}
                      aria-label={t('phases.actionCheck.useAria', { text })}
                      className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${look.use}`}
                    >
                      {t('phases.actionCheck.use')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {rewording.status === 'error' && (
            <p role="alert" className={`mt-1 text-sm ${look.failed}`}>{t('phases.actionCheck.failed')}</p>
          )}
        </section>
      )}
    </div>
  );
};

export default ProposalCheck;
