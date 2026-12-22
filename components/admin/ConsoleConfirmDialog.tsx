import React, { useId } from 'react';
import ModalDialog from '../common/ModalDialog';
import { useTranslation } from '../../i18n/I18nContext';
import { DANGER_BUTTON, DIALOG_OVERLAY, DIALOG_PANEL, DIALOG_TITLE, SECONDARY_BUTTON } from '../dashboard/dashboardLook';

interface Props {
  /** The question, which names the dialog. */
  title: string;
  /** The button that acts, named by what it does. */
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
  /** What the action does and what it cannot undo, said before the buttons. */
  children: React.ReactNode;
}

/**
 * The console's confirmation of an action it cannot undo: restoring or
 * deleting a stored backup, clearing the server logs, deleting a team's
 * feedback, and saving a Jira address that makes every team enter its token
 * again. The console asked with the browser's `confirm()`, a prompt drawn
 * outside the page: in the browser's language rather than the interface's,
 * with buttons named "OK" and "Cancel" whatever they did, out of reach of the
 * axe audit, and silenced for the rest of the visit once its "prevent this page
 * from creating additional dialogs" box is ticked, every later confirmation
 * then answering "no" without being shown. It is a ModalDialog now, laid out
 * as the whole-store restore's (StoreRestoreConfirmDialog): Cancel is the
 * first control and takes the keyboard, Escape and the backdrop cancel, and
 * only the confirm button acts.
 *
 * The confirm button ignores a click the browser counts as the next of a
 * double click (`detail > 1`). The browser's prompt took no click from the
 * page; this dialog opens under the pointer, and on a phone its confirm button
 * can sit where the row's Delete was: the second click of a double click on
 * Delete would delete without being asked. The button did not exist when that
 * gesture began, so such a click never meant it: the rule of the session
 * screens' double-gesture guard (accessibility.md), for the one button that
 * cannot be undone. The keyboard's click (detail 0) and a single click act.
 */
const ConsoleConfirmDialog: React.FC<Props> = ({ title, confirmLabel, onCancel, onConfirm, children }) => {
  const { t } = useTranslation();
  const titleId = `${useId().replace(/:/g, '')}-console-confirm-title`;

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
        <h2 id={titleId} className={`${DIALOG_TITLE} mb-2 wrap-anywhere`}>{title}</h2>
        <div className="text-sm text-slate-600 space-y-2 wrap-anywhere">{children}</div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onCancel} className={`${SECONDARY_BUTTON} flex-1 py-2`}>
          {t('common.cancel')}
        </button>
        <button
          type="button"
          onClick={(e) => { if (e.detail <= 1) onConfirm(); }}
          className={`${DANGER_BUTTON} flex-1 py-2`}
        >
          {confirmLabel}
        </button>
      </div>
    </ModalDialog>
  );
};

export default ConsoleConfirmDialog;
