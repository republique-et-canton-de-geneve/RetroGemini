import React from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import type { KudosKind, SessionKudos, SessionToolFields } from '../../../types';
import { kudosDisabled, kudosRefusal, kudosSentCount, readKudos } from '../../../utils/kudos.js';
import { randomId } from '../../../utils/randomId';
import type { Prepared, Refusal } from '../tools/cardExtras';
import type { SessionTool } from '../tools/SessionToolsDialog';
import KudosPanel, { type KudosSendResult } from './KudosPanel';
import type { KudosRecipientGroup } from './kudosRecipients';

/**
 * The kudos tool of a session (docs/agents/session-tools.md): its writes, and
 * the panel the side panel's drawer and the dialog show (in card mode, the
 * card's author already chosen). Anyone adds their own kudos to the
 * session's `kudos` list; the own-change ledger keeps it through a healed
 * snapshot (tools/sessionToolsLedger.ts). A kudos written with a card
 * (CardComposer) is made by the same `prepare`, for the write that adds the
 * card to add it too. The facilitator's switch is `settings.kudosDisabled`,
 * which the server keeps facilitator-only.
 */

export type KudosSession = SessionToolFields & {
  settings?: { readonly isAnonymous?: boolean; kudosDisabled?: boolean } | null;
};

interface Options<S extends KudosSession> {
  session: S;
  /**
   * The kudos the viewer reads: the session's, but those of a card hidden
   * from them (cardExtras.ts, `withoutHiddenCards`). The limits count them all.
   */
  listed: unknown;
  currentUserId: string;
  /** Whom the viewer may thank, in the groups the list draws (kudosRecipients.ts). */
  recipients: KudosRecipientGroup[];
  nameOf: (userId: string) => string;
  anonymous: boolean;
  isFacilitator: boolean;
  isLive: boolean;
  updateSession: (updater: (draft: S) => void) => unknown;
}

export interface KudosTool {
  /** The Kudos section of the side panel's drawer and of the dialogs. */
  tool: SessionTool;
  /** What to say of why the viewer may not thank this person now; null when they may. */
  refusalOf: (toId: string) => Refusal | null;
  /** A kudos given with a card (cardExtras.ts), for the write that adds the card. */
  prepare: (kind: KudosKind, toId: string, message: string, ticketId: string) => Prepared<KudosSession>;
}

export function useKudosTool<S extends KudosSession>({
  session,
  listed,
  currentUserId,
  recipients,
  nameOf,
  anonymous,
  isFacilitator,
  isLive,
  updateSession
}: Options<S>): KudosTool {
  const { t } = useTranslation();
  const kudos = readKudos(session.kudos) as SessionKudos[];
  const newestFirst = (readKudos(listed) as SessionKudos[]).sort((a, b) => b.createdAt - a.createdAt);
  const off = kudosDisabled(session);

  // `message` is already cleaned (cleanKudosMessage). Answers whether it was
  // added: checked again on the latest state, so a second click, or a kudos
  // that arrived meanwhile, never takes the count past the limit.
  const adder = (kind: KudosKind, toId: string, message: string, ticketId?: string) => {
    const entry: SessionKudos = {
      id: `kudos_${randomId(12)}`,
      kind,
      fromId: currentUserId,
      toId,
      ...(message ? { message } : {}),
      createdAt: Date.now(),
      ...(ticketId === undefined ? {} : { ticketId })
    };
    return (draft: KudosSession): boolean => {
      if (kudosDisabled(draft) || kudosRefusal(draft.kudos, currentUserId, toId)) return false;
      // The stored entries are kept as they are, those this release cannot
      // read included: a newer client's kind survives an older client's write.
      draft.kudos = [...(Array.isArray(draft.kudos) ? draft.kudos : []), entry];
      return true;
    };
  };

  const send = (kind: KudosKind, toId: string, message: string): KudosSendResult => {
    const refusal = kudosRefusal(kudos, currentUserId, toId);
    if (refusal) return refusal;
    const add = adder(kind, toId, message);
    updateSession((draft) => { add(draft); });
    return 'sent';
  };

  const refusalOf: KudosTool['refusalOf'] = (toId) => {
    if (off) return { key: 'kudos.off' };
    const reason = kudosRefusal(kudos, currentUserId, toId);
    if (reason === 'limit') return { key: 'kudos.limit', params: { name: nameOf(toId) } };
    // Oneself is never offered: left to the write, which refuses it.
    return reason === 'full' ? { key: 'kudos.full' } : null;
  };

  const toggle = (disabled: boolean) => {
    updateSession((draft) => {
      if (draft.settings) draft.settings.kudosDisabled = disabled;
    });
  };

  return {
    tool: {
      id: 'kudos',
      label: t('kudos.tab'),
      icon: 'celebration',
      render: (draft) => (
        <KudosPanel
          kudos={newestFirst}
          recipients={recipients}
          nameOf={nameOf}
          showSenders={!anonymous}
          currentUserId={currentUserId}
          sentTo={(userId) => kudosSentCount(kudos, currentUserId, userId)}
          isFacilitator={isFacilitator}
          isLive={isLive}
          disabled={off}
          onSend={send}
          onToggle={toggle}
          initialRecipientId={draft?.recipientId}
          onDraftUsed={draft?.onUsed}
        />
      )
    },
    refusalOf,
    prepare: (kind, toId, message, ticketId) => {
      const refusal = refusalOf(toId);
      return refusal ? { refusal } : { add: adder(kind, toId, message, ticketId) };
    }
  };
}
