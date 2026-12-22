import React, { useId } from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import ModalDialog from '../../common/ModalDialog';
import { DANGER_BUTTON, DIALOG_OVERLAY, DIALOG_PANEL, DIALOG_TITLE, SECONDARY_BUTTON } from '../dashboardLook';

/**
 * Asks before an agreement is deleted for good, and offers archiving as the
 * way to keep it (docs/agents/agreements.md). The frame is the Dashboard's
 * other confirmations'.
 */

interface Props {
  text: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

const AgreementDeleteDialog: React.FC<Props> = ({ text, busy, onCancel, onConfirm }) => {
  const { t } = useTranslation();
  const titleId = `${useId().replace(/:/g, '')}-title`;
  return (
    <ModalDialog labelledBy={titleId} onClose={onCancel} overlayClassName={DIALOG_OVERLAY} panelClassName={`${DIALOG_PANEL} p-6 sm:p-8 max-w-md`}>
      <div className="text-center mb-6">
        <div className="w-14 h-14 rounded-2xl bg-rose-50 text-rose-700 flex items-center justify-center mx-auto mb-4">
          <span className="material-symbols-outlined text-3xl!" aria-hidden="true">delete</span>
        </div>
        <h2 id={titleId} className={`${DIALOG_TITLE} mb-2`}>{t('agreements.delete.title')}</h2>
        <p className="text-slate-600 text-sm wrap-break-word">{t('agreements.delete.body', { text })}</p>
      </div>
      <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
        <button type="button" className={`${SECONDARY_BUTTON} px-4 py-2`} onClick={onCancel}>{t('agreements.cancel')}</button>
        <button type="button" className={`${DANGER_BUTTON} px-4 py-2`} disabled={busy} onClick={onConfirm}>{t('agreements.delete.confirm')}</button>
      </div>
    </ModalDialog>
  );
};

export default AgreementDeleteDialog;
