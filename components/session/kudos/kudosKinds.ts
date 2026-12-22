import type { MessageKey } from '../../../i18n/translate';
import type { KudosKind } from '../../../types';

/**
 * How each kind of kudos is drawn and named (docs/agents/session-tools.md):
 * an icon of the local icon set beside its word, never the icon alone. On a
 * card that gives one, and where it is chosen to write such a card, the kind
 * has a colour too, so a board of kudos reads at a glance: `badge`, the disc
 * its icon sits in, and `ink`, its word on white, a 100 tint and the 800 of
 * one hue (dashboardLook.ts, the chips).
 */
export const KUDOS_KIND_LOOK: Readonly<Record<KudosKind, { icon: string; label: MessageKey; badge: string; ink: string }>> = {
  thanks: { icon: 'favorite', label: 'kudos.kind.thanks', badge: 'bg-rose-100 text-rose-800', ink: 'text-rose-800' },
  greatJob: { icon: 'thumb_up', label: 'kudos.kind.greatJob', badge: 'bg-sky-100 text-sky-800', ink: 'text-sky-800' },
  proud: { icon: 'military_tech', label: 'kudos.kind.proud', badge: 'bg-indigo-100 text-indigo-800', ink: 'text-indigo-800' },
  congrats: { icon: 'emoji_events', label: 'kudos.kind.congrats', badge: 'bg-amber-100 text-amber-800', ink: 'text-amber-800' },
  impressive: { icon: 'auto_awesome', label: 'kudos.kind.impressive', badge: 'bg-violet-100 text-violet-800', ink: 'text-violet-800' },
  happy: { icon: 'sentiment_very_satisfied', label: 'kudos.kind.happy', badge: 'bg-emerald-100 text-emerald-800', ink: 'text-emerald-800' }
};
