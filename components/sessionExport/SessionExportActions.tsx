import React, { forwardRef } from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import { EXPORT_BUTTON, type ExportTone } from './exportLook';

/**
 * The export controls of one session: download its summary as Markdown or
 * CSV, print it (or save it as a PDF from the print dialog), and, when this
 * server can mail and the viewer facilitates, send it by e-mail. Each says
 * what it does in words; its icon is decoration.
 */

interface Props {
  tone: ExportTone;
  onDownloadMarkdown: () => void;
  onDownloadCsv: () => void;
  onPrint: () => void;
  /** Offered only when given: the server can mail and the viewer facilitates. */
  onEmail?: () => void;
}

const SessionExportActions = forwardRef<HTMLButtonElement, Props>(({ tone, onDownloadMarkdown, onDownloadCsv, onPrint, onEmail }, emailRef) => {
  const { t } = useTranslation();
  const button = EXPORT_BUTTON[tone];
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" onClick={onDownloadMarkdown} className={button}>
        <span className="material-symbols-outlined text-lg" aria-hidden="true">description</span>
        {t('sessionExport.downloadMarkdown')}
      </button>
      <button type="button" onClick={onDownloadCsv} className={button}>
        <span className="material-symbols-outlined text-lg" aria-hidden="true">table_view</span>
        {t('sessionExport.downloadCsv')}
      </button>
      <button type="button" onClick={onPrint} className={button}>
        <span className="material-symbols-outlined text-lg" aria-hidden="true">print</span>
        {t('sessionExport.print')}
      </button>
      {onEmail && (
        <button type="button" ref={emailRef} onClick={onEmail} className={button}>
          <span className="material-symbols-outlined text-lg" aria-hidden="true">mail</span>
          {t('sessionExport.email')}
        </button>
      )}
    </div>
  );
});

SessionExportActions.displayName = 'SessionExportActions';

export default SessionExportActions;
