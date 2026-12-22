// French messages for team agreements (docs/agents/agreements.md). Every key
// starts with "agreements.".
import type en from '../en/agreements';

const agreements: Record<keyof typeof en, string> = {
  // The Dashboard's tab and its screen.
  'agreements.tab': 'Accords d’équipe',
  'agreements.title': 'Accords d’équipe',
  'agreements.explain':
    'Les accords d’équipe sont les règles de fonctionnement que votre équipe s’engage à suivre\u00a0: comment vous vous réunissez, décidez et vous entraidez. Ajoutez-les ici, ou pendant une rétrospective ou un bilan de santé, où chacun peut en proposer.',
  'agreements.empty': 'Aucun accord d’équipe pour l’instant.',
  'agreements.inForce': 'En vigueur',
  'agreements.number': 'Accord {number}',
  'agreements.archived': 'Archivés',
  'agreements.archivedNone': 'Aucun accord archivé.',
  'agreements.add.label': 'Nouvel accord',
  'agreements.add.placeholder': 'p.\u00a0ex. Nous commençons chaque réunion à l’heure',
  'agreements.add.submit': 'Ajouter',
  'agreements.editField': 'Texte de l’accord',
  'agreements.save': 'Enregistrer',
  'agreements.cancel': 'Annuler',
  'agreements.editNamed': 'Modifier l’accord «\u00a0{text}\u00a0»',
  'agreements.archiveNamed': 'Archiver l’accord «\u00a0{text}\u00a0»',
  'agreements.restoreNamed': 'Rétablir l’accord «\u00a0{text}\u00a0»',
  'agreements.deleteNamed': 'Supprimer l’accord «\u00a0{text}\u00a0»',
  'agreements.fromRetrospective': 'Issu de la rétrospective {name}',
  'agreements.fromHealthCheck': 'Issu du bilan de santé {name}',
  'agreements.addedOn': 'Ajouté le {date}',
  'agreements.archivedOn': 'Archivé le {date}',
  'agreements.delete.title': 'Supprimer cet accord\u202f?',
  'agreements.delete.body': '«\u00a0{text}\u00a0» sera supprimé définitivement. Archivez-le plutôt pour le garder dans l’historique de votre équipe.',
  'agreements.delete.confirm': 'Supprimer',
  'agreements.error.save': 'L’accord n’a pas pu être enregistré. Veuillez réessayer.',
  'agreements.error.limit': 'Votre équipe a atteint le nombre maximal d’accords. Archivez-en ou supprimez-en un d’abord.',
  'agreements.error.forbidden': 'Seul le facilitateur peut modifier les accords de l’équipe.',
  'agreements.error.empty': 'Rédigez d’abord l’accord.',

  // In a session: the tab of the session tools dialog, one word so that its
  // three tabs fit a 320px phone (e2e/i18n.spec.ts), and the dialog.
  'agreements.tools.tab': 'Accords',
  // The dialog's title once it holds several tools, each a tab.
  'agreements.tools.title': 'Outils de la session',
  // The session tools button's name: what it opens (docs/agents/session-tools.md).
  'agreements.tools.button': 'Outils de la session\u00a0: accords d’équipe, sondages et kudos',
  'agreements.tools.news_one': '{count} nouveauté',
  'agreements.tools.news_other': '{count} nouveautés',
  'agreements.tools.rail': 'Panneau latéral',
  'agreements.tools.card': 'Outils de la carte',
  // "Sonder la salle" said "poll the room" word for word.
  'agreements.tools.cardHint': 'Lancer un sondage ou proposer un accord',
  'agreements.tools.cardHintKudos': 'Lancer un sondage, envoyer des kudos ou proposer un accord',
  'agreements.tools.cardHintFacilitator': 'Lancer un sondage ou ajouter un accord',
  'agreements.tools.cardHintKudosFacilitator': 'Lancer un sondage, envoyer des kudos ou ajouter un accord',
  'agreements.tools.cardTab': 'Accord',
  'agreements.session.close': 'Fermer',
  'agreements.session.intro':
    'Les règles de fonctionnement sur lesquelles votre équipe s’est accordée. Chacun peut en proposer une nouvelle\u00a0: tout le monde donne son avis, et le facilitateur tranche.',
  'agreements.session.none': 'Votre équipe n’a pas encore d’accord.',
  'agreements.session.addLabel': 'Ajouter un accord',
  'agreements.session.proposeLabel': 'Proposer un accord',
  'agreements.session.propose': 'Proposer',
  'agreements.session.proposals': 'Propositions',
  'agreements.session.proposedBy': 'Proposé par {name}',
  // A proposal whose author is no longer listed in the session.
  'agreements.session.someone': 'un ancien participant',
  'agreements.session.accepted': 'Accepté',
  'agreements.session.rejected': 'Rejeté',
  'agreements.session.awaiting': 'En attente du facilitateur',
  'agreements.session.accept': 'Accepter',
  'agreements.session.reject': 'Rejeter',
  'agreements.session.reconsider': 'Reconsidérer',
  'agreements.session.acceptNamed': 'Accepter la proposition «\u00a0{text}\u00a0»',
  'agreements.session.rejectNamed': 'Rejeter la proposition «\u00a0{text}\u00a0»',
  'agreements.session.reconsiderNamed': 'Reconsidérer la proposition «\u00a0{text}\u00a0»',
  'agreements.session.voteGroup': 'Avis sur «\u00a0{text}\u00a0»',
  'agreements.session.offline': 'Les propositions et les avis sont suspendus tant que la session n’est pas en direct.',
  'agreements.session.announce': '{name} a proposé un accord\u00a0: {text}',
  'agreements.session.announceAnonymous': 'Nouvelle proposition d’accord\u00a0: {text}',

  // Where a session reminds the team of its agreements.
  'agreements.reminder.title': 'Accords d’équipe',
  'agreements.reminder.hint': 'Prenez un moment pour les relire ensemble.',
  'agreements.acceptedHere.title': 'Accords adoptés pendant cette session',

  // The console's deletion dialog, naming what changed in a merged team's source.
  'agreements.mergeChange': 'les accords d’équipe'
};

export default agreements;
