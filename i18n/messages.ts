/**
 * The two dictionaries, assembled from one file per namespace.
 *
 * English is the source: its keys define `MessageKey`, and every French
 * namespace is typed `Record<keyof typeof en, string>`, so a key missing from
 * (or added only to) the French side fails `npm run type-check`.
 * `__tests__/i18nDictionaries.test.ts` adds what the type system cannot see:
 * every key carries its namespace prefix (two namespaces cannot silently
 * overwrite each other in the spread below) and both languages use the same
 * `{placeholders}`.
 */
import adminEn from './locales/en/admin';
import adminTeamsEn from './locales/en/adminTeams';
import adminFeedbacksEn from './locales/en/adminFeedbacks';
import adminLiveEn from './locales/en/adminLive';
import adminLogsEn from './locales/en/adminLogs';
import adminBackupsEn from './locales/en/adminBackups';
import adminTeamMergeEn from './locales/en/adminTeamMerge';
import appEn from './locales/en/app';
import agreementsEn from './locales/en/agreements';
import avatarsEn from './locales/en/avatars';
import commonEn from './locales/en/common';
import dashboardEn from './locales/en/dashboard';
import errorsEn from './locales/en/errors';
import sessionExportEn from './locales/en/sessionExport';
import feedbackEn from './locales/en/feedback';
import healthCheckEn from './locales/en/healthCheck';
import insightsEn from './locales/en/insights';
import inviteEn from './locales/en/invite';
import jiraEn from './locales/en/jira';
import loginEn from './locales/en/login';
import kudosEn from './locales/en/kudos';
import phasesEn from './locales/en/phases';
import pollsEn from './locales/en/polls';
import sessionEn from './locales/en/session';
import moodEn from './locales/en/mood';
import sharedEn from './locales/en/shared';
import libraryEn from './locales/en/library';
import templatesEn from './locales/en/templates';
import boardOptionsEn from './locales/en/boardOptions';
import adminFr from './locales/fr/admin';
import adminTeamsFr from './locales/fr/adminTeams';
import adminFeedbacksFr from './locales/fr/adminFeedbacks';
import adminLiveFr from './locales/fr/adminLive';
import adminLogsFr from './locales/fr/adminLogs';
import adminBackupsFr from './locales/fr/adminBackups';
import adminTeamMergeFr from './locales/fr/adminTeamMerge';
import appFr from './locales/fr/app';
import agreementsFr from './locales/fr/agreements';
import avatarsFr from './locales/fr/avatars';
import commonFr from './locales/fr/common';
import dashboardFr from './locales/fr/dashboard';
import errorsFr from './locales/fr/errors';
import sessionExportFr from './locales/fr/sessionExport';
import feedbackFr from './locales/fr/feedback';
import healthCheckFr from './locales/fr/healthCheck';
import insightsFr from './locales/fr/insights';
import inviteFr from './locales/fr/invite';
import jiraFr from './locales/fr/jira';
import loginFr from './locales/fr/login';
import kudosFr from './locales/fr/kudos';
import phasesFr from './locales/fr/phases';
import pollsFr from './locales/fr/polls';
import sessionFr from './locales/fr/session';
import moodFr from './locales/fr/mood';
import sharedFr from './locales/fr/shared';
import libraryFr from './locales/fr/library';
import templatesFr from './locales/fr/templates';
import boardOptionsFr from './locales/fr/boardOptions';

/** Namespace name -> [English, French]. The name is also every key's prefix. */
export const NAMESPACES = {
  admin: [adminEn, adminFr],
  adminTeams: [adminTeamsEn, adminTeamsFr],
  adminFeedbacks: [adminFeedbacksEn, adminFeedbacksFr],
  adminLive: [adminLiveEn, adminLiveFr],
  adminLogs: [adminLogsEn, adminLogsFr],
  adminBackups: [adminBackupsEn, adminBackupsFr],
  adminTeamMerge: [adminTeamMergeEn, adminTeamMergeFr],
  app: [appEn, appFr],
  agreements: [agreementsEn, agreementsFr],
  avatars: [avatarsEn, avatarsFr],
  common: [commonEn, commonFr],
  dashboard: [dashboardEn, dashboardFr],
  errors: [errorsEn, errorsFr],
  sessionExport: [sessionExportEn, sessionExportFr],
  feedback: [feedbackEn, feedbackFr],
  healthCheck: [healthCheckEn, healthCheckFr],
  insights: [insightsEn, insightsFr],
  invite: [inviteEn, inviteFr],
  jira: [jiraEn, jiraFr],
  login: [loginEn, loginFr],
  kudos: [kudosEn, kudosFr],
  phases: [phasesEn, phasesFr],
  polls: [pollsEn, pollsFr],
  session: [sessionEn, sessionFr],
  mood: [moodEn, moodFr],
  shared: [sharedEn, sharedFr],
  library: [libraryEn, libraryFr],
  templates: [templatesEn, templatesFr],
  boardOptions: [boardOptionsEn, boardOptionsFr],
} as const;

export const en = {
  ...adminEn,
  ...adminTeamsEn,
  ...adminFeedbacksEn,
  ...adminLiveEn,
  ...adminLogsEn,
  ...adminBackupsEn,
  ...adminTeamMergeEn,
  ...appEn,
  ...agreementsEn,
  ...avatarsEn,
  ...commonEn,
  ...dashboardEn,
  ...errorsEn,
  ...sessionExportEn,
  ...feedbackEn,
  ...healthCheckEn,
  ...insightsEn,
  ...inviteEn,
  ...jiraEn,
  ...loginEn,
  ...kudosEn,
  ...phasesEn,
  ...pollsEn,
  ...sessionEn,
  ...moodEn,
  ...sharedEn,
  ...libraryEn,
  ...templatesEn,
  ...boardOptionsEn,
};

export type MessageKey = keyof typeof en;
export type Messages = Record<MessageKey, string>;

export const fr: Messages = {
  ...adminFr,
  ...adminTeamsFr,
  ...adminFeedbacksFr,
  ...adminLiveFr,
  ...adminLogsFr,
  ...adminBackupsFr,
  ...adminTeamMergeFr,
  ...appFr,
  ...agreementsFr,
  ...avatarsFr,
  ...commonFr,
  ...dashboardFr,
  ...errorsFr,
  ...sessionExportFr,
  ...feedbackFr,
  ...healthCheckFr,
  ...insightsFr,
  ...inviteFr,
  ...jiraFr,
  ...loginFr,
  ...kudosFr,
  ...phasesFr,
  ...pollsFr,
  ...sessionFr,
  ...moodFr,
  ...sharedFr,
  ...libraryFr,
  ...templatesFr,
  ...boardOptionsFr,
};
