/**
 * The words of a session summary document (docs/agents/export-share.md), in
 * both languages, for the code that renders one without React: the server's
 * summary e-mail, and the tests.
 *
 * They are the `sessionExport.doc.*` entries of
 * `i18n/locales/{en,fr}/sessionExport.ts`, and the opening questions' names
 * (`mood.question.*.name` of `i18n/locales/{en,fr}/mood.ts`), which label a
 * retrospective's opening check, re-declared here because those files are
 * TypeScript, as `utils/jiraIssueContent.js` does for its words;
 * `__tests__/sessionSummaryLabels.test.ts` fails if the two drift. The screens
 * render a summary with the app's own translator (`t`, `tp`) and the server
 * with `summaryTranslator`, so the same document reads the same either way.
 *
 * The words of the kudos and polls sections come from
 * `sessionToolsSummaryLabels.js`, which has its own drift test.
 *
 * French follows the dictionaries' typography: U+00A0 before a colon,
 * U+202F before ? ! ;.
 */

import { SESSION_TOOLS_SUMMARY_LABELS } from './sessionToolsSummaryLabels.js';

/** @typedef {'en' | 'fr'} SummaryLanguage */

/**
 * What every renderer of a summary is given: a translator for one key, a
 * plural translator for a `_one` / `_other` pair named without its suffix,
 * and the locale whose decimal mark the scores are written with.
 *
 * @typedef {Object} SummaryLabels
 * @property {(key: string, params?: Record<string, string | number>) => string} t
 * @property {(key: string, count: number, params?: Record<string, string | number>) => string} tp
 * @property {string} locale
 */

const en = {
  'sessionExport.doc.kind.retrospective': 'Retrospective',
  'sessionExport.doc.kind.healthCheck': 'Health check',
  'sessionExport.doc.field': '{label}: {value}',
  'sessionExport.doc.type': 'Type',
  'sessionExport.doc.team': 'Team',
  'sessionExport.doc.date': 'Date',
  'sessionExport.doc.template': 'Template',
  'sessionExport.doc.participants': 'Participants',
  'sessionExport.doc.anonymous': 'anonymous session',
  'sessionExport.doc.roti': 'ROTI (return on time invested)',
  'sessionExport.doc.score': '{score} / 5',
  'sessionExport.doc.votes_one': '{count} vote',
  'sessionExport.doc.votes_other': '{count} votes',
  'sessionExport.doc.ratings_one': '{count} rating',
  'sessionExport.doc.ratings_other': '{count} ratings',
  'sessionExport.doc.board': 'Board',
  'sessionExport.doc.noCards': 'No cards.',
  'sessionExport.doc.fromColumn': 'from {column}',
  'sessionExport.doc.topics': 'Topics by votes',
  'sessionExport.doc.noTopics': 'No topic received a vote.',
  'sessionExport.doc.actions': 'Actions',
  'sessionExport.doc.noActions': 'No actions.',
  'sessionExport.doc.action': 'Action',
  'sessionExport.doc.assignee': 'Assignee',
  'sessionExport.doc.unassigned': 'Unassigned',
  'sessionExport.doc.formerMember': 'Former member',
  'sessionExport.doc.status': 'Status',
  'sessionExport.doc.statusOpen': 'Open',
  'sessionExport.doc.statusDone': 'Done',
  'sessionExport.doc.topic': 'Topic',
  'sessionExport.doc.rotiFollowUp': 'ROTI follow-up',
  'sessionExport.doc.reviewSummary': 'Summary',
  'sessionExport.doc.dimensions': 'Dimensions',
  'sessionExport.doc.dimension': 'Dimension',
  'sessionExport.doc.average': 'Average',
  'sessionExport.doc.noRatings': 'No ratings.',
  'sessionExport.doc.distribution': 'Ratings by score',
  'sessionExport.doc.ratingCount': '{rating}: {count}',
  'sessionExport.doc.comments': 'Comments',
  'sessionExport.doc.comment': 'Comment',
  'sessionExport.doc.column': 'Column',
  'sessionExport.doc.group': 'Group',
  'sessionExport.doc.card': 'Card',
  'sessionExport.doc.originColumn': 'Original column',
  'sessionExport.doc.votesHeader': 'Votes',
  'sessionExport.doc.ratingsHeader': 'Ratings',
  'sessionExport.doc.created': 'Created',
  'sessionExport.doc.closed': 'Closed',
  'sessionExport.doc.origin': 'Origin',
  'sessionExport.doc.backlog': 'Global backlog',
  'sessionExport.doc.jira': 'Jira issue',
  'mood.question.sprint.name': 'Happiness check',
  'mood.question.energy.name': 'Energy level',
  'mood.question.safety.name': 'Psychological safety',
  'mood.question.collaboration.name': 'Team collaboration',
  'mood.question.workload.name': 'Workload',
  'mood.question.confidence.name': 'Confidence',
  ...SESSION_TOOLS_SUMMARY_LABELS.en
};

/** @type {Record<keyof typeof en, string>} */
const fr = {
  'sessionExport.doc.kind.retrospective': 'Rétrospective',
  'sessionExport.doc.kind.healthCheck': 'Bilan de santé',
  'sessionExport.doc.field': '{label}\u00a0: {value}',
  'sessionExport.doc.type': 'Type',
  'sessionExport.doc.team': 'Équipe',
  'sessionExport.doc.date': 'Date',
  'sessionExport.doc.template': 'Modèle',
  'sessionExport.doc.participants': 'Participants',
  'sessionExport.doc.anonymous': 'session anonyme',
  'sessionExport.doc.roti': 'ROTI (retour sur le temps investi)',
  'sessionExport.doc.score': '{score} / 5',
  'sessionExport.doc.votes_one': '{count} vote',
  'sessionExport.doc.votes_other': '{count} votes',
  'sessionExport.doc.ratings_one': '{count} note',
  'sessionExport.doc.ratings_other': '{count} notes',
  'sessionExport.doc.board': 'Tableau',
  'sessionExport.doc.noCards': 'Aucune carte.',
  'sessionExport.doc.fromColumn': 'de la colonne {column}',
  'sessionExport.doc.topics': 'Sujets par votes',
  'sessionExport.doc.noTopics': "Aucun sujet n'a reçu de vote.",
  'sessionExport.doc.actions': 'Actions',
  'sessionExport.doc.noActions': 'Aucune action.',
  'sessionExport.doc.action': 'Action',
  'sessionExport.doc.assignee': 'Responsable',
  'sessionExport.doc.unassigned': 'Non assignée',
  'sessionExport.doc.formerMember': 'Ancien membre',
  'sessionExport.doc.status': 'Statut',
  'sessionExport.doc.statusOpen': 'Ouverte',
  'sessionExport.doc.statusDone': 'Terminée',
  'sessionExport.doc.topic': 'Sujet',
  'sessionExport.doc.rotiFollowUp': 'Suivi du ROTI',
  'sessionExport.doc.reviewSummary': 'Synthèse',
  'sessionExport.doc.dimensions': 'Dimensions',
  'sessionExport.doc.dimension': 'Dimension',
  'sessionExport.doc.average': 'Moyenne',
  'sessionExport.doc.noRatings': 'Aucune note.',
  'sessionExport.doc.distribution': 'Notes par score',
  'sessionExport.doc.ratingCount': '{rating}\u00a0: {count}',
  'sessionExport.doc.comments': 'Commentaires',
  'sessionExport.doc.comment': 'Commentaire',
  'sessionExport.doc.column': 'Colonne',
  'sessionExport.doc.group': 'Groupe',
  'sessionExport.doc.card': 'Carte',
  'sessionExport.doc.originColumn': "Colonne d'origine",
  'sessionExport.doc.votesHeader': 'Votes',
  'sessionExport.doc.ratingsHeader': 'Notes',
  'sessionExport.doc.created': 'Création',
  'sessionExport.doc.closed': 'Clôture',
  'sessionExport.doc.origin': 'Origine',
  'sessionExport.doc.backlog': 'Liste globale des actions',
  'sessionExport.doc.jira': 'Ticket Jira',
  'mood.question.sprint.name': "Météo de l'humeur",
  'mood.question.energy.name': "Niveau d'énergie",
  'mood.question.safety.name': 'Sécurité psychologique',
  'mood.question.collaboration.name': "Collaboration d'équipe",
  'mood.question.workload.name': 'Charge de travail',
  'mood.question.confidence.name': 'Confiance',
  ...SESSION_TOOLS_SUMMARY_LABELS.fr
};

/** Both languages' document words, keyed as the TypeScript dictionaries key them. */
export const SUMMARY_LABELS = Object.freeze({ en: Object.freeze(en), fr: Object.freeze(fr) });

/**
 * A supported language, or English: what a stored or requested language
 * reads as when it is anything else.
 *
 * @param {unknown} value
 * @returns {SummaryLanguage}
 */
export const summaryLanguage = (value) => (value === 'fr' ? 'fr' : 'en');

const PLACEHOLDER = /\{(\w+)\}/g;

/**
 * `{name}` placeholders replaced, as the app's `interpolate` does: an unknown
 * placeholder stays visible.
 *
 * @param {string} template
 * @param {Record<string, string | number>} [params]
 */
const interpolate = (template, params) => {
  if (!params) return template;
  return template.replace(PLACEHOLDER, (whole, name) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : whole
  );
};

/**
 * The translator the server renders a summary with, in `language`: the same
 * words, plural rule and placeholders as the app's `createTranslator` and
 * `createPluralTranslator`. `locale` decides the decimal mark of the scores,
 * and defaults to the language itself.
 *
 * @param {unknown} language
 * @param {string} [locale]
 * @returns {SummaryLabels}
 */
export const summaryTranslator = (language, locale) => {
  const resolved = summaryLanguage(language);
  const words = SUMMARY_LABELS[resolved];
  const lookup = (key) => words[key] ?? SUMMARY_LABELS.en[key] ?? key;
  const rules = new Intl.PluralRules(resolved);
  return {
    t: (key, params) => interpolate(lookup(key), params),
    tp: (key, count, params) => {
      const form = rules.select(count) === 'one' ? 'one' : 'other';
      return interpolate(lookup(`${key}_${form}`), { ...params, count });
    },
    locale: typeof locale === 'string' && locale ? locale : resolved
  };
};
