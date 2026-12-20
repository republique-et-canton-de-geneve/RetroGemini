import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import type { HealthCheckSession, RetroSession, Team } from '../../types';
import { exportFileName } from '../../utils/exportFileName.js';
import { buildHealthCheckSummary, buildRetroSummary, type SessionSummary } from '../../utils/sessionSummary.js';
import { summaryToCsv } from '../../utils/sessionSummaryCsv.js';
import { summaryBlocks, summaryToMarkdown, type SummaryBlock } from '../../utils/sessionSummaryDocument.js';
import type { SummaryLabels } from '../../utils/sessionSummaryLabels.js';
import { CSV_TYPE, MARKDOWN_TYPE, downloadTextFile } from './downloadFile';

/** Which kind of session a summary is of. */
export type ExportKind = 'retrospective' | 'healthCheck';
export type ExportableSession = RetroSession | HealthCheckSession;

/** The summary of a session, built now, from what the screen holds. */
export const buildSessionSummary = (kind: ExportKind, session: ExportableSession, team: Team | null | undefined): SessionSummary =>
  kind === 'retrospective' ? buildRetroSummary(session, team) : buildHealthCheckSummary(session, team);

/** The document's words, through the app's own translator: the reader's language. */
export const useSummaryLabels = (): SummaryLabels => {
  const { t, tp, locale } = useTranslation();
  return useMemo(() => ({ t, tp, locale }) as SummaryLabels, [t, tp, locale]);
};

/**
 * What the export controls do with one session: download its summary as
 * Markdown or CSV, and print it (the print view's blocks, while it prints).
 * The summary is built when asked, so it says what the session says then.
 */
export const useSessionExport = (kind: ExportKind, session: ExportableSession, team: Team | null | undefined) => {
  const labels = useSummaryLabels();
  const [printing, setPrinting] = useState<SummaryBlock[] | null>(null);

  const fileName = useCallback(
    (summary: SessionSummary, extension: string) =>
      exportFileName({
        name: summary.name,
        date: summary.date,
        extension,
        fallback: labels.t(kind === 'retrospective' ? 'sessionExport.doc.kind.retrospective' : 'sessionExport.doc.kind.healthCheck')
      }),
    [kind, labels]
  );

  const downloadMarkdown = useCallback(() => {
    const summary = buildSessionSummary(kind, session, team);
    downloadTextFile(fileName(summary, 'md'), summaryToMarkdown(summary, labels), MARKDOWN_TYPE);
  }, [kind, session, team, labels, fileName]);

  const downloadCsv = useCallback(() => {
    const summary = buildSessionSummary(kind, session, team);
    downloadTextFile(fileName(summary, 'csv'), summaryToCsv(summary, labels), CSV_TYPE);
  }, [kind, session, team, labels, fileName]);

  const print = useCallback(() => {
    setPrinting(summaryBlocks(buildSessionSummary(kind, session, team), labels));
  }, [kind, session, team, labels]);

  const endPrint = useCallback(() => setPrinting(null), []);

  return { downloadMarkdown, downloadCsv, print, printing, endPrint };
};
