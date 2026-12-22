import { CARD, SECONDARY_BUTTON } from '../dashboard/dashboardLook';

/**
 * The look of the export controls (*The look*, docs/agents/look.md): the
 * dashboard's recipes on the light screens, and their twin on the Close
 * step's dark screen, where a white button would outshine its exit. White on
 * slate-800 and slate-200 on slate-800 are the dark screens' measured pairs
 * (__tests__/sessionExportLook.test.tsx).
 */

export type ExportTone = 'light' | 'dark';

export const EXPORT_BUTTON: Record<ExportTone, string> = {
  light: `${SECONDARY_BUTTON} px-3 py-2 text-sm`,
  dark: 'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-500 bg-slate-800 text-white font-semibold px-3 py-2 text-sm hover:bg-slate-700 transition'
};

export const EXPORT_PANEL: Record<ExportTone, string> = {
  light: `${CARD} p-5`,
  dark: 'bg-slate-800 rounded-2xl border border-slate-700 p-6 max-w-5xl w-full mx-auto mt-8'
};

export const EXPORT_PANEL_TITLE: Record<ExportTone, string> = {
  light: 'text-sm font-semibold tracking-wide text-slate-600 uppercase',
  dark: 'text-xl font-semibold text-white'
};

export const EXPORT_PANEL_HINT: Record<ExportTone, string> = {
  light: 'mt-1 text-sm text-slate-600',
  dark: 'mt-1 text-sm text-slate-200'
};
