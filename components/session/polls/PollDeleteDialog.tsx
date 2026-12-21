import React, { useId } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from '../../../i18n/I18nContext';
import ModalDialog from '../../common/ModalDialog';
import { DANGER_BUTTON, DIALOG_OVERLAY, DIALOG_PANEL, DIALOG_TITLE, SECONDARY_BUTTON } from '../../dashboard/dashboardLook';

/**
 * Asks before a poll is deleted for everyone (docs/agents/session-tools.md).
 * The frame is the agreements' delete confirmation's. Portalled to the body
 * and drawn over the session tools dialog it is asked from.
 */

interface Props {
  question: string;
  onCancel: () => void;
  onConfirm: () => void;
}

const PollDeleteDialog: React.FC<Props> = ({ question, onCancel, onConfirm }) => {
  const { t } = useTranslation();
  const titleId = `${useId().replace(/:/g, '')}-title`;
  return createPortal(
    <ModalDialog labelledBy={titleId} onClose={onCancel} overlayClassName={DIALOG_OVERLAY} panelClassName={`${DIALOG_PANEL} p-6 sm:p-8 max-w-md`}>
      <div className="text-center mb-6">
        <div className="w-14 h-14 rounded-2xl bg-rose-50 text-rose-700 flex items-center justify-center mx-auto mb-4">
          <span className="material-symbols-outlined text-3xl!" aria-hidden="true">delete</span>
        </div>
        <h2 id={titleId} className={`${DIALOG_TITLE} mb-2`}>{t('polls.deleteTitle')}</h2>
        <p className="text-slate-600 text-sm wrap-break-word">{t('polls.deleteBody', { question })}</p>
      </div>
      <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
        <button type="button" className={`${SECONDARY_BUTTON} px-4 py-2`} onClick={onCancel}>{t('polls.cancel')}</button>
        <button type="button" className={`${DANGER_BUTTON} px-4 py-2`} onClick={onConfirm}>{t('polls.deleteConfirm')}</button>
      </div>
    </ModalDialog>,
    document.body
  );
};

export default PollDeleteDialog;
