// French messages for the Welcome step's opening question (docs/agents/mood.md).
// Every key starts with "mood.".
import type en from '../en/mood';

const mood: Record<keyof typeof en, string> = {
  // Choosing the question: the Welcome step's dialog, and the New Retrospective dialog.
  'mood.picker.label': "Question d'ouverture",
  'mood.picker.hint': "Posée à l'étape d'accueil, où vous pouvez la changer tant que les résultats ne sont pas révélés.",
  'mood.change.open': 'Changer de question',
  'mood.change.title': "Choisir la question d'ouverture",
  'mood.change.answered_one': '{count} personne a déjà répondu. Sa réponse reste liée à cette question, et chacun répond à la nouvelle.',
  'mood.change.answered_other': '{count} personnes ont déjà répondu. Leurs réponses restent liées à cette question, et chacun répond à la nouvelle.',
  'mood.change.confirm': 'Poser cette question',
  'mood.change.cancel': 'Annuler',

  // A choice's accessible name: its words first, then its place on the scale.
  'mood.choice.name': '{label}, {position} sur 5',

  // The results once revealed: what a screen reader hears for each column.
  'mood.results.label': 'Réponses par choix',
  'mood.results.column_one': '{label}\u00a0: {count} réponse',
  'mood.results.column_other': '{label}\u00a0: {count} réponses',

  // The participants panel's line under the list, for a question other than the sprint one.
  'mood.participants.footer': '{done} / {total} ont répondu',

  // The Insights tab's chart of a question other than the sprint one.
  'mood.insights.title': '{name} par rétrospective',
  'mood.insights.scale': "Réponse moyenne au début, sur 5, là où la rétrospective l'a dévoilée ou est terminée",
  'mood.insights.empty': "Aucune rétrospective de cette période n'a encore posé cette question.",
  'mood.insights.value': 'Réponse (sur 5)',

  // The questions. `name` is what the pickers, the Insights tab and the meeting
  // export call one; `title` heads the Welcome step; five choices, worst to best.
  'mood.question.sprint.name': "Météo de l'humeur",
  'mood.question.sprint.choice1': 'Orageux',
  'mood.question.sprint.choice2': 'Pluvieux',
  'mood.question.sprint.choice3': 'Nuageux',
  'mood.question.sprint.choice4': 'Éclaircies',
  'mood.question.sprint.choice5': 'Ensoleillé',

  'mood.question.energy.name': "Niveau d'énergie",
  'mood.question.energy.title': "Niveau d'énergie",
  'mood.question.energy.text': "Comment est votre niveau d'énergie aujourd'hui\u202f?",
  'mood.question.energy.choice1': 'À plat',
  'mood.question.energy.choice2': "Peu d'énergie",
  'mood.question.energy.choice3': 'Ça va',
  'mood.question.energy.choice4': 'En forme',
  'mood.question.energy.choice5': 'En pleine forme',

  'mood.question.safety.name': 'Sécurité psychologique',
  'mood.question.safety.title': 'Sécurité psychologique',
  'mood.question.safety.text': 'À quel point vous sentez-vous en sécurité pour vous exprimer dans cette équipe\u202f?',
  'mood.question.safety.choice1': 'Pas du tout en sécurité',
  'mood.question.safety.choice2': 'Peu en sécurité',
  'mood.question.safety.choice3': 'Plutôt en sécurité',
  'mood.question.safety.choice4': 'En sécurité',
  'mood.question.safety.choice5': 'Tout à fait en sécurité',

  'mood.question.collaboration.name': "Collaboration d'équipe",
  'mood.question.collaboration.title': "Collaboration d'équipe",
  'mood.question.collaboration.text': 'Comment avons-nous collaboré pendant ce sprint\u202f?',
  'mood.question.collaboration.choice1': 'Très mal',
  'mood.question.collaboration.choice2': 'Mal',
  'mood.question.collaboration.choice3': 'Plutôt bien',
  'mood.question.collaboration.choice4': 'Bien',
  'mood.question.collaboration.choice5': 'Très bien',

  'mood.question.workload.name': 'Charge de travail',
  'mood.question.workload.title': 'Charge de travail',
  'mood.question.workload.text': 'Votre charge de travail pendant ce sprint était-elle soutenable\u202f?',
  'mood.question.workload.choice1': 'Ingérable',
  'mood.question.workload.choice2': 'Trop lourde',
  'mood.question.workload.choice3': 'Tendue mais gérable',
  'mood.question.workload.choice4': 'Confortable',
  'mood.question.workload.choice5': 'Tout à fait soutenable',

  'mood.question.confidence.name': 'Confiance',
  'mood.question.confidence.title': 'Confiance',
  'mood.question.confidence.text': 'Quelle confiance avez-vous dans le prochain sprint\u202f?',
  'mood.question.confidence.choice1': 'Aucune confiance',
  'mood.question.confidence.choice2': 'Peu de confiance',
  'mood.question.confidence.choice3': 'Confiance moyenne',
  'mood.question.confidence.choice4': 'Bonne confiance',
  'mood.question.confidence.choice5': 'Pleine confiance'
};

export default mood;
