import React, { useId } from 'react';
import ModalDialog from '../common/ModalDialog';
import { useTranslation } from '../../i18n/I18nContext';
import type { Team, User } from '../../types';
import { DIALOG_OVERLAY, DIALOG_PANEL, DIALOG_TITLE } from '../dashboard/dashboardLook';
import SummaryEmailForm from './SummaryEmailForm';
import type { ExportKind, ExportableSession } from './useSessionExport';

/** "Send the summary by e-mail", opened from the Review and Close steps. */
const SummaryEmailDialog: React.FC<{
  kind: ExportKind;
  session: ExportableSession;
  team: Team | null | undefined;
  currentUser: User;
  onClose: () => void;
}> = ({ onClose, ...form }) => {
  const { t } = useTranslation();
  const titleId = useId();
  return (
    <ModalDialog
      labelledBy={titleId}
      onClose={onClose}
      overlayClassName={DIALOG_OVERLAY}
      panelClassName={`${DIALOG_PANEL} max-w-md p-6 flex flex-col max-h-[90vh] text-slate-900`}
    >
      <h2 id={titleId} className={`${DIALOG_TITLE} mb-2`}>{t('sessionExport.mail.title')}</h2>
      <SummaryEmailForm {...form} onDone={onClose} />
    </ModalDialog>
  );
};

export default SummaryEmailDialog;
