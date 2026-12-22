/**
 * The words kudos and quick polls add to a session summary document
 * (docs/agents/export-share.md, docs/agents/session-tools.md), in both
 * languages, for the code that renders one without React: the server's
 * summary e-mail, and the tests.
 *
 * They are the `kudos.kind.*`, `kudos.doc.*` and `polls.doc.*` entries of
 * `i18n/locales/{en,fr}/kudos.ts` and `polls.ts`, re-declared here because
 * those files are TypeScript; `utils/sessionSummaryLabels.js` adds them to the
 * summary's words, and `__tests__/sessionToolsSummary.test.ts` fails if the two
 * drift.
 *
 * French follows the dictionaries' typography: U+00A0 before a colon,
 * U+202F before ? ! ;.
 */

const en = {
  'kudos.kind.thanks': 'Thank you',
  'kudos.kind.greatJob': 'Great job',
  'kudos.kind.proud': 'Proud of you',
  'kudos.kind.congrats': 'Congratulations',
  'kudos.kind.impressive': 'Impressive',
  'kudos.kind.happy': 'Very happy',
  'kudos.doc.title': 'Kudos',
  'kudos.doc.entry': '{kind} for {recipient}',
  'kudos.doc.from': 'from {name}',
  'kudos.doc.someone': 'Someone',
  'kudos.doc.kindHeader': 'Kudos',
  'kudos.doc.recipient': 'Recipient',
  'kudos.doc.sender': 'Sent by',
  'kudos.doc.message': 'Message',
  'polls.doc.title': 'Polls',
  'polls.doc.answered_one': 'Answered by {count} participant',
  'polls.doc.answered_other': 'Answered by {count} participants',
  'polls.doc.closed': 'Closed',
  'polls.doc.open': 'Open',
  'polls.doc.notRevealed': 'Results not revealed.',
  'polls.doc.result_one': '{count} answer · {share}',
  'polls.doc.result_other': '{count} answers · {share}',
  'polls.doc.pollHeader': 'Poll',
  'polls.doc.optionHeader': 'Option',
  'polls.doc.answersHeader': 'Answers',
  'polls.doc.shareHeader': 'Share'
};

/** @type {Record<keyof typeof en, string>} */
const fr = {
  'kudos.kind.thanks': 'Merci',
  'kudos.kind.greatJob': 'Bravo',
  'kudos.kind.proud': 'Chapeau',
  'kudos.kind.congrats': 'Félicitations',
  'kudos.kind.impressive': 'Impressionnant',
  'kudos.kind.happy': 'Un vrai plaisir',
  'kudos.doc.title': 'Kudos',
  'kudos.doc.entry': 'Pour {recipient}\u00a0: {kind}',
  'kudos.doc.from': 'envoyé par {name}',
  'kudos.doc.someone': 'Quelqu’un',
  'kudos.doc.kindHeader': 'Kudos',
  'kudos.doc.recipient': 'Destinataire',
  'kudos.doc.sender': 'Envoyé par',
  'kudos.doc.message': 'Message',
  'polls.doc.title': 'Sondages',
  'polls.doc.answered_one': 'Répondu par {count} participant',
  'polls.doc.answered_other': 'Répondu par {count} participants',
  'polls.doc.closed': 'Clos',
  'polls.doc.open': 'Ouvert',
  'polls.doc.notRevealed': 'Résultats non révélés.',
  'polls.doc.result_one': '{count} réponse · {share}',
  'polls.doc.result_other': '{count} réponses · {share}',
  'polls.doc.pollHeader': 'Sondage',
  'polls.doc.optionHeader': 'Option',
  'polls.doc.answersHeader': 'Réponses',
  'polls.doc.shareHeader': 'Part'
};

export const SESSION_TOOLS_SUMMARY_LABELS = Object.freeze({ en: Object.freeze(en), fr: Object.freeze(fr) });
