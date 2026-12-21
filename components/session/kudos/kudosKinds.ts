import type { MessageKey } from '../../../i18n/translate';
import type { KudosKind } from '../../../types';

/**
 * How each kind of kudos is drawn and named (docs/agents/session-tools.md):
 * an icon of the local icon set beside its word, never the icon alone.
 */
export const KUDOS_KIND_LOOK: Readonly<Record<KudosKind, { icon: string; label: MessageKey }>> = {
  thanks: { icon: 'favorite', label: 'kudos.kind.thanks' },
  greatJob: { icon: 'thumb_up', label: 'kudos.kind.greatJob' },
  proud: { icon: 'military_tech', label: 'kudos.kind.proud' },
  congrats: { icon: 'emoji_events', label: 'kudos.kind.congrats' },
  impressive: { icon: 'auto_awesome', label: 'kudos.kind.impressive' },
  happy: { icon: 'sentiment_very_satisfied', label: 'kudos.kind.happy' }
};
