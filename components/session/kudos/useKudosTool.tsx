import React from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import type { KudosKind, SessionKudos, SessionToolFields } from '../../../types';
import { kudosDisabled, kudosRefusal, kudosSentCount, readKudos } from '../../../utils/kudos.js';
import { randomId } from '../../../utils/randomId';
import type { SessionTool } from '../tools/SessionToolsDialog';
import KudosPanel, { type KudosSendResult } from './KudosPanel';
import type { KudosRecipientGroup } from './kudosRecipients';

/**
 * The kudos tool of a session (docs/agents/session-tools.md): its writes, and
 * the panel the side panel's drawer and the dialog show (in card mode, the
 * card's author already chosen). Anyone adds their own kudos to the
 * session's `kudos` list; the own-change ledger keeps it through a healed
 * snapshot (tools/sessionToolsLedger.ts). The facilitator's switch is
 * `settings.kudosDisabled`, which the server keeps facilitator-only.
 */

export type KudosSession = SessionToolFields & {
  settings?: { readonly isAnonymous?: boolean; kudosDisabled?: boolean } | null;
};

interface Options<S extends KudosSession> {
  session: S;
  currentUserId: string;
  /** Whom the viewer may thank, in the groups the list draws (kudosRecipients.ts). */
  recipients: KudosRecipientGroup[];
  nameOf: (userId: string) => string;
  anonymous: boolean;
  isFacilitator: boolean;
  isLive: boolean;
  updateSession: (updater: (draft: S) => void) => unknown;
}

export function useKudosTool<S extends KudosSession>({
  session,
  currentUserId,
  recipients,
  nameOf,
  anonymous,
  isFacilitator,
  isLive,
  updateSession
}: Options<S>): SessionTool {
  const { t } = useTranslation();
  const kudos = readKudos(session.kudos) as SessionKudos[];
  const newestFirst = kudos.slice().sort((a, b) => b.createdAt - a.createdAt);
  const off = kudosDisabled(session);

  const send = (kind: KudosKind, toId: string, message: string): KudosSendResult => {
    const refusal = kudosRefusal(kudos, currentUserId, toId);
    if (refusal) return refusal;
    const entry: SessionKudos = {
      id: `kudos_${randomId(12)}`,
      kind,
      fromId: currentUserId,
      toId,
      ...(message ? { message } : {}),
      createdAt: Date.now()
    };
    updateSession((draft) => {
      // Checked again on the latest state: a second click, or a kudos that
      // arrived meanwhile, never takes the count past the limit.
      if (kudosDisabled(draft) || kudosRefusal(draft.kudos, currentUserId, toId)) return;
      // The stored entries are kept as they are, those this release cannot
      // read included: a newer client's kind survives an older client's write.
      draft.kudos = [...(Array.isArray(draft.kudos) ? draft.kudos : []), entry];
    });
    return 'sent';
  };

  const toggle = (disabled: boolean) => {
    updateSession((draft) => {
      if (draft.settings) draft.settings.kudosDisabled = disabled;
    });
  };

  return {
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
  };
}
