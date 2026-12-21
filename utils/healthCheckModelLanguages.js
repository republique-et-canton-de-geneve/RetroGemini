/**
 * The language of every built-in health check template, by template id.
 *
 * A built-in model is content written in one language: `team_health_en` and
 * `team_health_fr` from the start, and one template per language for each
 * model of the content library (`i18n/content/healthCheckModels.ts`,
 * docs/agents/content-library.md). What is written from such a health check
 * follows its language: a Jira issue (`utils/jiraIssueContent.js`) and the AI
 * review of an action (`server/services/proposalReviews.js`). A team's own
 * template is in no known language, and reads as `null`.
 *
 * Import-free, like the other rules the server and the screens share: the
 * Express routes load it as it is, and the server image holds no `i18n/`.
 * `__tests__/healthCheckModels.test.ts` checks that it lists exactly the
 * built-in templates the dashboard offers.
 */
export const BUILT_IN_HEALTH_CHECK_MODEL_LANGUAGES = Object.freeze({
  team_health_en: 'en',
  team_health_fr: 'fr',
  team_pulse_en: 'en',
  team_pulse_fr: 'fr',
  scrum_values_en: 'en',
  scrum_values_fr: 'fr',
  psych_safety_en: 'en',
  psych_safety_fr: 'fr',
  team_effectiveness_en: 'en',
  team_effectiveness_fr: 'fr',
  devops_en: 'en',
  devops_fr: 'fr',
  remote_hybrid_en: 'en',
  remote_hybrid_fr: 'fr',
  wellbeing_en: 'en',
  wellbeing_fr: 'fr',
  agile_principles_en: 'en',
  agile_principles_fr: 'fr'
});

/**
 * The language of a built-in template, or `null` for anything else: a team's
 * own template, a missing id, or a value that is not a template id at all
 * (an inherited property name such as `toString` included).
 *
 * @param {unknown} templateId
 * @returns {'en' | 'fr' | null}
 */
export const builtInHealthCheckModelLanguage = (templateId) =>
  typeof templateId === 'string' && Object.prototype.hasOwnProperty.call(BUILT_IN_HEALTH_CHECK_MODEL_LANGUAGES, templateId)
    ? BUILT_IN_HEALTH_CHECK_MODEL_LANGUAGES[templateId]
    : null;

/**
 * The built-in model the Start Health Check dialog offers a team that has run
 * none yet, by the language of the screen: the default model, `team_health`.
 * A team that ran one continues with the template it used last
 * (`Dashboard.tsx`). Named here rather than built from the language, so a
 * renamed template fails `__tests__/healthCheckModels.test.ts` instead of
 * quietly offering the list's first.
 */
const DEFAULT_HEALTH_CHECK_MODEL_IDS = Object.freeze({
  en: 'team_health_en',
  fr: 'team_health_fr'
});

/**
 * The default model's template id in a language, or `null` for a value that
 * is not a language of the screens.
 *
 * @param {unknown} language
 * @returns {string | null}
 */
export const defaultHealthCheckModelId = (language) =>
  typeof language === 'string' && Object.prototype.hasOwnProperty.call(DEFAULT_HEALTH_CHECK_MODEL_IDS, language)
    ? DEFAULT_HEALTH_CHECK_MODEL_IDS[language]
    : null;
