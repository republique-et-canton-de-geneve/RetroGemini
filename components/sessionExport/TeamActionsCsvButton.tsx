import React from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import type { Team } from '../../types';
import { exportFileName } from '../../utils/exportFileName.js';
import { teamActionsCsv } from '../../utils/sessionSummaryCsv.js';
import { SECONDARY_BUTTON } from '../dashboard/dashboardLook';
import { CSV_TYPE, downloadTextFile } from './downloadFile';
import { useSummaryLabels } from './useSessionExport';

/** Today as `YYYY-MM-DD` in the reader's calendar: the date of the export. */
const today = () => {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

/**
 * The Actions tab's CSV download (docs/agents/export-share.md): every action
 * of the team, open and closed, whichever filter the tab shows.
 */
const TeamActionsCsvButton: React.FC<{ team: Team }> = ({ team }) => {
  const { t } = useTranslation();
  const labels = useSummaryLabels();
  const download = () => {
    const name = `${team.name} ${t('sessionExport.doc.actions')}`;
    downloadTextFile(exportFileName({ name, date: today(), extension: 'csv', fallback: 'actions' }), teamActionsCsv(team, labels), CSV_TYPE);
  };
  return (
    <button type="button" onClick={download} className={`${SECONDARY_BUTTON} px-3 py-1.5 text-sm`}>
      <span className="material-symbols-outlined text-lg" aria-hidden="true">download</span>
      {t('sessionExport.actionsCsv')}
    </button>
  );
};

export default TeamActionsCsvButton;
