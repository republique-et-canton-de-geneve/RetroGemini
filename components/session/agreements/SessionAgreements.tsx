import React, { useState } from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import { dataService } from '../../../services/dataService';
import type { AgreementWriteResult } from '../../../services/agreementsApi';
import type { AgreementProposal, AgreementVote, SessionAgreementFields, TeamAgreement } from '../../../types';
import {
  AGREEMENT_PROPOSALS_MAX,
  cleanAgreementText,
  proposalDecision,
  readAgreementProposals,
  sessionAgreementMirror,
  shownAgreements
} from '../../../utils/agreements.js';
import { randomId } from '../../../utils/randomId';
import AgreementsPanel from './AgreementsPanel';
import SessionToolsDialog from './SessionToolsDialog';
import { useSyncHealth } from '../useSyncHealth';
import { isAnonymousSession } from '../sessionAvatars';

/**
 * Team agreements in a retrospective and in a health check, written once
 * (docs/agents/session-shared.md, docs/agents/agreements.md): the header
 * button and the dialog it opens.
 *
 * Who writes what. The facilitator adds and accepts through the agreement
 * routes — the team record is the truth — then puts the answered list into
 * the session (`teamAgreements`) and, for an acceptance, the decision
 * (`agreementDecisions`), so the next write carries them; the server has
 * already told the session, this only keeps the facilitator's own copy from
 * sending an older one. Everyone proposes and votes through the session
 * itself (`agreementProposals`); the own-change ledger keeps those writes
 * through a healed snapshot. Rejecting is the facilitator's session write.
 */

// Both stored session types keep the anonymity flag under `settings`.
type AgreementSession = SessionAgreementFields & { id: string; name: string; settings?: { readonly isAnonymous?: boolean } | null };

interface Props<S extends AgreementSession> {
  session: S;
  sessionKind: 'retrospective' | 'healthcheck';
  /** The viewer's copy of the team's list, for a session that holds no copy of its own. */
  teamAgreements: TeamAgreement[] | undefined;
  currentUserId: string;
  people: { id: string; name: string }[];
  isFacilitator: boolean;
  /** Connected and admitted (no join refusal): nothing is written otherwise. */
  isLive: boolean;
  updateSession: (updater: (draft: S) => void) => unknown;
  /**
   * Where the button is drawn. In the header (the default) at every width,
   * except from lg while the participants panel is expanded, where the
   * panel's footer draws it instead (`panel`): the phase bar needs the
   * header's width there (e2e/i18n.spec.ts).
   */
  placement?: 'header' | 'panel';
  /** Whether the participants panel is collapsed, for the header's button. */
  panelCollapsed?: boolean;
}

// The panel's footer buttons' look (the "Choose the facilitator" one).
const PANEL_BUTTON = 'w-full flex items-center justify-center gap-1.5 bg-white text-slate-700 border border-slate-300 py-2 rounded-lg font-semibold text-sm hover:bg-slate-50 hover:border-slate-400 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600';
const BUTTON = 'items-center justify-center gap-1 shrink-0 h-8 sm:h-9 min-w-8 sm:min-w-9 px-1.5 sm:px-2 rounded-lg text-slate-600 transition hover:bg-slate-100 hover:text-indigo-700';

function SessionAgreements<S extends AgreementSession>({
  session,
  sessionKind,
  teamAgreements,
  currentUserId,
  people,
  isFacilitator,
  isLive,
  updateSession,
  placement = 'header',
  panelCollapsed = true
}: Props<S>) {
  const { t } = useTranslation();
  // The header's sync chip says something other than "Live" (offline, signed
  // out, not saving): it reads the same signals (SessionConnectionStatus.tsx).
  const health = useSyncHealth();
  const chipNews = !isLive || health === 'stalled';
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const agreements = shownAgreements(session, teamAgreements) as TeamAgreement[];
  const proposals = readAgreementProposals(session.agreementProposals) as AgreementProposal[];
  // An anonymous session stays anonymous on screen, as its cards do: nobody,
  // the facilitator included, reads who proposed an agreement there.
  const nameOf = isAnonymousSession(session)
    ? undefined
    : (userId: string) => people.find((person) => person.id === userId)?.name ?? t('agreements.session.someone');

  const sayFailure = (result: AgreementWriteResult) => {
    const reason = 'error' in result ? result.error : 'failed';
    setError(t(reason === 'limit' ? 'agreements.error.limit' : reason === 'forbidden' ? 'agreements.error.forbidden' : 'agreements.error.save'));
  };

  // The facilitator's write through a route, then the answered list into the session.
  const writeThroughRoute = async (text: string, proposal?: AgreementProposal): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const result = await dataService.writeAgreements('add', {
      text,
      actorId: currentUserId,
      sessionId: session.id,
      sessionKind,
      sessionName: session.name,
      ...(proposal ? { proposalId: proposal.id } : {})
    });
    setBusy(false);
    if (result.ok === false) {
      sayFailure(result);
      return false;
    }
    updateSession((draft) => {
      draft.teamAgreements = sessionAgreementMirror(result.agreements, draft.id) as TeamAgreement[];
      if (proposal && result.agreement) {
        draft.agreementDecisions = { ...(draft.agreementDecisions ?? {}), [proposal.id]: { status: 'accepted', agreementId: result.agreement.id } };
      }
    });
    return true;
  };

  const submit = async (raw: string): Promise<boolean> => {
    const cleaned = cleanAgreementText(raw);
    if (!cleaned.ok) {
      setError(t('agreements.error.empty'));
      return false;
    }
    if (isFacilitator) return writeThroughRoute(cleaned.text);
    if (proposals.length >= AGREEMENT_PROPOSALS_MAX) {
      setError(t('agreements.error.limit'));
      return false;
    }
    setError(null);
    const proposal: AgreementProposal = { id: `prop_${randomId(12)}`, text: cleaned.text, authorId: currentUserId, createdAt: Date.now() };
    updateSession((draft) => {
      draft.agreementProposals = [...readAgreementProposals(draft.agreementProposals) as AgreementProposal[], proposal];
    });
    return true;
  };

  const vote = (proposalId: string, choice: AgreementVote) => {
    updateSession((draft) => {
      draft.agreementProposals = (readAgreementProposals(draft.agreementProposals) as AgreementProposal[]).map((entry) => {
        if (entry.id !== proposalId) return entry;
        const votes = { ...(entry.votes ?? {}) };
        // The same choice again takes the vote back, as on an action proposal.
        if (votes[currentUserId] === choice) delete votes[currentUserId];
        else votes[currentUserId] = choice;
        return { ...entry, votes };
      });
    });
  };

  const reject = (proposal: AgreementProposal, rejected: boolean) => {
    updateSession((draft) => {
      const decisions = { ...(draft.agreementDecisions ?? {}) };
      if (rejected) decisions[proposal.id] = { status: 'rejected' };
      else delete decisions[proposal.id];
      draft.agreementDecisions = decisions;
    });
  };

  return (
    <>
      {placement === 'panel' ? (
        <button type="button" onClick={() => setOpen(true)} className={PANEL_BUTTON} aria-haspopup="dialog" data-testid="session-agreements-panel-button">
          <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">handshake</span>
          {t('agreements.session.button')}
        </button>
      ) : (
      <button
        type="button"
        onClick={() => setOpen(true)}
        // At every width, for everyone: the facilitator accepts, rejects and
        // adds from the dialog, and below lg nothing else opens it. In a
        // facilitator's header, which also carries invite and the timer's
        // play, their count gives way below 360px and their avatar below 440px
        // instead (SessionHeader; e2e/i18n.spec.ts opens it at 320px).
        // From lg, while the participants panel is expanded, the panel draws it.
        // From md to lg the chip's label, when it says something other than
        // "Live", takes the room this button has: the button steps aside until
        // the chip is back to "Live", as the phase bar gives way from lg, and
        // nothing can be written meanwhile anyway.
        className={`${BUTTON} flex ${chipNews ? 'md:max-lg:hidden' : ''} ${panelCollapsed ? '' : 'lg:hidden'}`}
        aria-label={t('agreements.session.button')}
        title={t('agreements.session.button')}
        aria-haspopup="dialog"
        data-testid="session-agreements-button"
      >
        <span className="material-symbols-outlined text-xl! leading-none" aria-hidden="true">handshake</span>
        {/* The label joins the icon where the header has room, as the tips button's does. */}
        <span className="hidden text-xs font-semibold 2xl:inline">{t('agreements.session.button')}</span>
      </button>
      )}
      {open && (
        <SessionToolsDialog
          onClose={() => {
            setOpen(false);
            setError(null);
          }}
          tools={[{
            id: 'agreements',
            label: t('agreements.session.button'),
            icon: 'handshake',
            render: () => (
              <AgreementsPanel
                agreements={agreements}
                proposals={proposals}
                stateOf={(proposalId) => proposalDecision(session, agreements, proposalId)}
                currentUserId={currentUserId}
                nameOf={nameOf}
                isFacilitator={isFacilitator}
                isLive={isLive}
                busy={busy}
                error={error}
                onSubmit={submit}
                onVote={vote}
                onAccept={(proposal) => { void writeThroughRoute(proposal.text, proposal); }}
                onReject={reject}
              />
            )
          }]}
        />
      )}
    </>
  );
}

export default SessionAgreements;
