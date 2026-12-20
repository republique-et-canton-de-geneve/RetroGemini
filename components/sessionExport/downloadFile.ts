/**
 * Saves a text the page built as a file (docs/agents/export-share.md): a
 * Blob, a temporary object URL, a link clicked and removed. Nothing goes to
 * the server and nothing is fetched, so it works offline and under the
 * production CSP, which `e2e-prod/export-download.spec.ts` proves.
 */

export const MARKDOWN_TYPE = 'text/markdown;charset=utf-8';
export const CSV_TYPE = 'text/csv;charset=utf-8';

// Long enough for any browser to have taken the file; the URL holds the text
// in memory until it is revoked.
const REVOKE_AFTER_MS = 10_000;

export const downloadTextFile = (fileName: string, content: string, mimeType: string): void => {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
};
