import React from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import { BANNER_CLASS, BANNER_ICON_CLASS } from './SessionConnectionStatus';

/**
 * Who facilitates this session, under the header, at every width (51.0,
 * *Session-shared*), while the session names a member in place of the team's
 * facilitator. Shared by the retrospective and the health check.
 *
 * - The member named reads "You facilitate this session" and may hand it
 *   over (the dialog).
 * - The team's facilitator reads who facilitates and may take it back, at
 *   once: the one thing they may still change in that session.
 * - Everyone else reads who facilitates.
 *
 * Its status region stays mounted while nobody is named, empty and of no
 * height, so the sentence is announced when the role changes hands: a region
 * that arrives with its words is not read by every screen reader.
 */

export type FacilitatorBandViewer = 'named' | 'team-facilitator' | 'participant';

interface Props {
  /** The session names a member in place of the team's facilitator. */
  named: boolean;
  viewer: FacilitatorBandViewer;
  /** The member's name, or null when neither the session nor the team lists them any more. */
  facilitatorName: string | null;
  /** Reconnecting: a write would be dropped. */
  disabled?: boolean;
  onHandOver: () => void;
  onTakeBack: () => void;
}

// The band's tint is the brand's: news, not a fault. Its button the white one
// of every band, in the brand's ink.
const BAND_TINT = 'bg-indigo-50 border-indigo-200 text-indigo-900';
const BAND_ACTION_CLASS =
  'rounded-lg border border-indigo-300 bg-white px-2.5 py-1 text-xs font-semibold text-indigo-800 transition enabled:hover:bg-indigo-100 disabled:border-slate-300 disabled:text-slate-600 disabled:cursor-not-allowed';

const SessionFacilitatorBand: React.FC<Props> = ({ named, viewer, facilitatorName, disabled = false, onHandOver, onTakeBack }) => {
  const { t } = useTranslation();

  const sentence = !named
    ? ''
    : viewer === 'named'
    ? t('phases.facilitator.bandYou')
    : facilitatorName
    ? t('phases.facilitator.bandOther', { name: facilitatorName })
    : t('phases.facilitator.bandOtherUnknown');

  return (
    <div data-testid="facilitator-band" className={named ? `${BANNER_CLASS} ${BAND_TINT}` : undefined}>
      {named && <span className={BANNER_ICON_CLASS} aria-hidden="true">record_voice_over</span>}
      <span role="status">{sentence}</span>
      {named && viewer === 'named' && (
        <button type="button" onClick={onHandOver} disabled={disabled} className={BAND_ACTION_CLASS}>
          {t('phases.facilitator.handOver')}
        </button>
      )}
      {named && viewer === 'team-facilitator' && (
        <button type="button" onClick={onTakeBack} disabled={disabled} className={BAND_ACTION_CLASS}>
          {t('phases.facilitator.takeBack')}
        </button>
      )}
    </div>
  );
};

export default SessionFacilitatorBand;
