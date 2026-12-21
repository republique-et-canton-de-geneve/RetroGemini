import React, { useContext } from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import type { CardContext } from './cardTools';
import { SessionToolsContext } from './sessionToolsContext';

/**
 * A card's tools button (docs/agents/session-tools.md, *Tools from a card*):
 * in a readable card's foot row, after Comments, and on each Discuss topic.
 * It opens the tools dialog in card mode: the card's words quoted and
 * prefilled into a new poll and an agreement, and its author chosen for
 * kudos where they may receive one. Its title says what it offers there.
 *
 * Shown as the card's first-comment control is: on hover and on focus where
 * something hovers, always where nothing does (a phone). Painted in the
 * card's hue ink on a tinted card, as the card's other controls
 * (docs/agents/accessibility.md, *Measure a card's control on a coloured card*).
 * Without the session tools (a board drawn alone) it draws nothing.
 */

interface Props {
  card: CardContext;
  /** The hue's ink of a tinted card (`cardTones(hue).ink`); absent on the white card. */
  ink?: string;
  /** The group whose hover reveals it: the board's card, or a Discuss topic. */
  reveal?: 'card' | 'topic';
  /** Classes of the wrapper, where it sits (a Discuss topic lifts it above its stretched focus button). */
  className?: string;
}

// Written out whole, one per group, so Tailwind finds both.
const REVEAL: Record<NonNullable<Props['reveal']>, string> = {
  card: '[@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus-within:opacity-100',
  topic: '[@media(hover:hover)]:opacity-0 group-hover/topic:opacity-100 focus-within:opacity-100'
};

const CardToolsButton: React.FC<Props> = ({ card, ink, reveal = 'card', className = '' }) => {
  const { t } = useTranslation();
  const tools = useContext(SessionToolsContext);
  if (!tools) return null;
  const kudos = tools.cardOffersKudos(card.authorId);
  const hint = kudos
    ? t(tools.isFacilitator ? 'agreements.tools.cardHintKudosFacilitator' : 'agreements.tools.cardHintKudos')
    : t(tools.isFacilitator ? 'agreements.tools.cardHintFacilitator' : 'agreements.tools.cardHint');
  return (
    <div className={`flex items-center transition-opacity ${REVEAL[reveal]} ${className}`}>
      <button
        type="button"
        onClick={(event) => {
          // The card around it takes clicks of its own (a tap that groups).
          event.stopPropagation();
          tools.openTool(undefined, card);
        }}
        className={`rounded-lg w-7 h-7 flex items-center justify-center transition-colors ${ink ? 'hover:bg-white' : 'text-slate-500 hover:text-slate-700 hover:bg-slate-100'}`}
        style={ink ? { color: ink } : undefined}
        aria-label={t('agreements.tools.card')}
        title={hint}
        aria-haspopup="dialog"
        data-testid="card-tools-btn"
      >
        <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">construction</span>
      </button>
    </div>
  );
};

export default CardToolsButton;
