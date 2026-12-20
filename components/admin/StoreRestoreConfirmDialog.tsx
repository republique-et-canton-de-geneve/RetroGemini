import React, { useId } from 'react';
import ModalDialog from '../common/ModalDialog';
import { useTranslation } from '../../i18n/I18nContext';
import { DANGER_BUTTON, DIALOG_OVERLAY, DIALOG_PANEL, DIALOG_TITLE, SECONDARY_BUTTON } from '../dashboard/dashboardLook';

interface Props {
  /** The name of the file chosen, said in the dialog so the right one is confirmed. */
  fileName: string;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * The confirmation of the whole-store restore from an uploaded file: every
 * team and every session in progress is replaced, so the console asks first,
 * as it does before a restore from the Backups tab. Cancel is the first
 * control and takes the keyboard (ModalDialog focuses the first one); Escape
 * and the backdrop cancel too.
 */
const StoreRestoreConfirmDialog: React.FC<Props> = ({ fileName, onCancel, onConfirm }) => {
  const { t, tRich } = useTranslation();
  const titleId = `${useId().replace(/:/g, '')}-store-restore-title`;

  return (
    <ModalDialog
      labelledBy={titleId}
      onClose={onCancel}
      overlayClassName={DIALOG_OVERLAY}
      panelClassName={`${DIALOG_PANEL} p-6 max-w-md max-h-[90vh] overflow-y-auto`}
    >
      <div className="text-center mb-4">
        <div className="w-14 h-14 rounded-full bg-rose-100 text-rose-700 flex items-center justify-center mx-auto mb-3">
          <span className="material-symbols-outlined text-3xl" aria-hidden="true">warning</span>
        </div>
        <h2 id={titleId} className={`${DIALOG_TITLE} mb-2`}>{t('admin.data.confirmTitle')}</h2>
        <p className="text-sm text-slate-600 wrap-anywhere">
          {tRich('admin.data.confirmBody', { file: <strong className="text-slate-900">{fileName}</strong> })}
        </p>
        <p className="text-sm text-slate-600 mt-2">{t('admin.data.confirmSnapshot')}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onCancel} className={`${SECONDARY_BUTTON} flex-1 py-2`}>
          {t('common.cancel')}
        </button>
        <button type="button" onClick={onConfirm} className={`${DANGER_BUTTON} flex-1 py-2`}>
          {t('admin.data.confirm')}
        </button>
      </div>
    </ModalDialog>
  );
};

export default StoreRestoreConfirmDialog;
