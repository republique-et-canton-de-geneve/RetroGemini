import React from 'react';
import type { BackupEntry, TeamFeedback } from '../../types';
import { useTranslation } from '../../i18n/I18nContext';
import ConsoleConfirmDialog from './ConsoleConfirmDialog';

/**
 * The confirmations the console's tabs ask for, one at a time, as data: the
 * page holds which one is open and renders it here, so each dialog's words
 * are read at render time and follow the language switcher.
 */
export type ConsoleConfirmationRequest =
  | { kind: 'clearLogs' }
  | { kind: 'restoreBackup'; backup: BackupEntry }
  | { kind: 'deleteBackup'; backup: BackupEntry }
  | { kind: 'deleteFeedback'; feedback: TeamFeedback };

interface Props {
  request: ConsoleConfirmationRequest;
  /** A backup's label as its row shows it (a label the server wrote, translated), or none. */
  backupLabel: (backup: BackupEntry) => string | undefined;
  onCancel: () => void;
  onConfirm: (request: ConsoleConfirmationRequest) => void;
}

/** Each confirmation names what it acts on: the backup, the feedback's team and title. */
const ConsoleConfirmation: React.FC<Props> = ({ request, backupLabel, onCancel, onConfirm }) => {
  const { t, locale } = useTranslation();
  const confirm = () => onConfirm(request);

  switch (request.kind) {
    case 'clearLogs':
      return (
        <ConsoleConfirmDialog
          title={t('adminLogs.clearDialog.title')}
          confirmLabel={t('adminLogs.clearDialog.confirm')}
          onCancel={onCancel}
          onConfirm={confirm}
        >
          <p>{t('adminLogs.clearDialog.body')}</p>
        </ConsoleConfirmDialog>
      );
    case 'restoreBackup': {
      const { backup } = request;
      const name = backupLabel(backup) || new Date(backup.createdAt).toLocaleString(locale);
      return (
        <ConsoleConfirmDialog
          title={t('adminBackups.restoreDialog.title', { name })}
          confirmLabel={t('adminBackups.restoreDialog.confirm')}
          onCancel={onCancel}
          onConfirm={confirm}
        >
          <p>{t('adminBackups.restoreDialog.body')}</p>
          <p>{t('adminBackups.restoreDialog.snapshot')}</p>
        </ConsoleConfirmDialog>
      );
    }
    case 'deleteBackup': {
      const { backup } = request;
      const name = backupLabel(backup) || backup.filename;
      return (
        <ConsoleConfirmDialog
          title={t('adminBackups.deleteDialog.title', { name })}
          confirmLabel={t('adminBackups.deleteDialog.confirm')}
          onCancel={onCancel}
          onConfirm={confirm}
        >
          <p>{t('adminBackups.deleteDialog.body')}</p>
        </ConsoleConfirmDialog>
      );
    }
    case 'deleteFeedback': {
      const { feedback } = request;
      return (
        <ConsoleConfirmDialog
          title={t('adminFeedbacks.deleteDialog.title', { team: feedback.teamName })}
          confirmLabel={t('adminFeedbacks.deleteDialog.confirm')}
          onCancel={onCancel}
          onConfirm={confirm}
        >
          <p>{t('adminFeedbacks.deleteDialog.body', { title: feedback.title })}</p>
        </ConsoleConfirmDialog>
      );
    }
  }
};

export default ConsoleConfirmation;
