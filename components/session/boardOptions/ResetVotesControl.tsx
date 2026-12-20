import React, { useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from '../../../i18n/I18nContext';
import ModalDialog from '../../common/ModalDialog';
import { DANGER_BUTTON, DIALOG_OVERLAY, DIALOG_PANEL, DIALOG_TITLE, GHOST_BUTTON, SECONDARY_BUTTON } from '../../dashboard/dashboardLook';

/**
 * The facilitator's "Reset votes" (utils/voteOptions.ts → resetAllVotes): in
 * the guided Vote bar and in the open board's settings. It asks first, since
 * it takes back every vote of every person at once, and nothing brings them
 * back. The confirmation is portalled to the body: the Vote bar is a stacking
 * context of its own (sticky, z-30), which would hold the veil under the
 * header.
 */

interface Props {
  /** Every vote a reset takes back (`countAllVotes`), said in the confirmation. */
  votes: number;
  /** The Vote phase, where the reset clears the finished marks too, and says so. */
  clearsFinished: boolean;
  /**
   * Reconnecting: the write would be dropped, and a confirmation that closes
   * as if done would say the votes are gone when they are not.
   */
  disabled: boolean;
  onReset: () => void;
}

const ResetVotesControl: React.FC<Props> = ({ votes, clearsFinished, disabled, onReset }) => {
  const { t, tp } = useTranslation();
  const [confirming, setConfirming] = useState(false);
  const titleId = useId();
  const body = clearsFinished
    ? `${t('boardOptions.reset.body')} ${t('boardOptions.reset.bodyFinished')}`
    : t('boardOptions.reset.body');

  return (
    <>
      <button
        type="button"
        onClick={() => setConfirming(true)}
        aria-haspopup="dialog"
        className={`${GHOST_BUTTON} px-3 py-1.5 text-sm whitespace-nowrap`}
      >
        <span className="material-symbols-outlined text-base! leading-none" aria-hidden="true">refresh</span>
        <span>{t('boardOptions.reset.button')}</span>
      </button>
      {confirming && createPortal(
        <ModalDialog
          labelledBy={titleId}
          onClose={() => setConfirming(false)}
          overlayClassName={DIALOG_OVERLAY}
          panelClassName={`${DIALOG_PANEL} p-6 max-w-md`}
        >
          <h2 id={titleId} className={`${DIALOG_TITLE} mb-2`}>{t('boardOptions.reset.title')}</h2>
          <p className="text-sm leading-relaxed text-slate-600">{body}</p>
          <p className="mt-2 mb-6 text-sm font-semibold text-slate-800">{tp('boardOptions.reset.count', votes)}</p>
          <div className="flex gap-3">
            {/* First, so it takes the focus the dialog moves in: the safe choice. */}
            <button type="button" onClick={() => setConfirming(false)} className={`${SECONDARY_BUTTON} flex-1 py-2.5`}>
              {t('boardOptions.reset.keep')}
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setConfirming(false);
                onReset();
              }}
              className={`${DANGER_BUTTON} flex-1 py-2.5`}
            >
              {t('boardOptions.reset.confirm')}
            </button>
          </div>
        </ModalDialog>,
        document.body
      )}
    </>
  );
};

export default ResetVotesControl;
