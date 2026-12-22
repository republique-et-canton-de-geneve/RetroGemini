import React from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import type { KudosKind } from '../../../types';
import type { CardKudosView } from '../tools/sessionToolsContext';
import { KUDOS_KIND_LOOK } from './kudosKinds';

/**
 * The kudos a card gives (docs/agents/session-tools.md, *Written with the
 * card*): a white bubble holding the kind's badge and word, the message, and
 * to whom. One drawing for the card on the board and for the column's field
 * that writes it (CardComposer), so what is written looks like what is added.
 */

/** A kind's icon in a disc of its colour. Decoration: the kind's word is always written beside it. */
export const KudosBadge: React.FC<{ kind: KudosKind; small?: boolean }> = ({ kind, small = false }) => (
  <span
    className={`shrink-0 rounded-full flex items-center justify-center ${small ? 'w-7 h-7' : 'w-9 h-9'} ${KUDOS_KIND_LOOK[kind].badge}`}
    aria-hidden="true"
    data-kudos-badge=""
  >
    <span className={`material-symbols-outlined leading-none ${small ? 'text-lg!' : 'text-xl!'}`}>{KUDOS_KIND_LOOK[kind].icon}</span>
  </span>
);

interface Props {
  /** Null draws the message alone, no bubble around it: the field that writes it stays the same element. */
  kudos: CardKudosView | null;
  /** In the bubble's top corner: the card's edit button. */
  corner?: React.ReactNode;
  /** The message: its words, or the field it is typed in. */
  children?: React.ReactNode;
}

const KudosBubble: React.FC<Props> = ({ kudos, corner, children }) => {
  const { t } = useTranslation();
  return (
    <div
      className={kudos ? 'relative flex items-start gap-2 rounded-2xl border border-slate-200 bg-white p-2.5 text-slate-900' : undefined}
      data-kudos-bubble={kudos ? kudos.kind : undefined}
    >
      {kudos && <KudosBadge kind={kudos.kind} />}
      <div className={kudos ? 'min-w-0 flex-1' : undefined}>
        {kudos && (
          // Its corner is kept for the edit button, there or not: the word
          // stands in the same place for everyone.
          <p className={`pr-6 text-sm font-bold wrap-break-word ${KUDOS_KIND_LOOK[kudos.kind].ink}`}>{t(KUDOS_KIND_LOOK[kudos.kind].label)}</p>
        )}
        {children}
        {kudos && <p className="text-sm font-semibold wrap-break-word">{t('kudos.card.to', { recipient: kudos.recipient })}</p>}
      </div>
      {corner && <div className="absolute top-2 right-2">{corner}</div>}
    </div>
  );
};

export default KudosBubble;
