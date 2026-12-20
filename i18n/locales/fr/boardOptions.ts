// French messages for the vote options and the search of a retrospective's
// board (docs/agents/session-shared.md). Every key starts with "boardOptions.".
import type en from '../en/boardOptions';

const boardOptions: Record<keyof typeof en, string> = {
  // "Must cast all votes", in the Vote bar's settings, and why "I'm Finished"
  // waits.
  'boardOptions.mustCastAll.label': 'Tous les votes obligatoires',
  'boardOptions.mustCastAll.hint_one': 'Placez votre dernier vote pour terminer',
  'boardOptions.mustCastAll.hint_other': 'Placez vos {count} votes restants pour terminer',

  // Reset everyone's votes: the facilitator's command and its confirmation.
  'boardOptions.reset.button': 'Réinitialiser les votes',
  'boardOptions.reset.title': 'Réinitialiser les votes de tout le monde\u202f?',
  'boardOptions.reset.body': 'Tous les votes sur les cartes et les groupes sont retirés, pour tout le monde, et chacun peut voter à nouveau depuis le début.',
  'boardOptions.reset.bodyFinished': 'Plus personne n’est marqué comme ayant terminé.',
  'boardOptions.reset.count_one': 'Cela retire {count} vote.',
  'boardOptions.reset.count_other': 'Cela retire {count} votes.',
  'boardOptions.reset.keep': 'Garder les votes',
  'boardOptions.reset.confirm': 'Tout réinitialiser',

  // What gets discussed, in the Discuss bar.
  'boardOptions.discuss.label': 'Sujets à discuter',
  'boardOptions.discuss.all': 'Tous',
  'boardOptions.discuss.voted': 'Avec des votes',
  'boardOptions.discuss.top_one': 'Le plus voté',
  'boardOptions.discuss.top_other': 'Les {count} plus votés',
  'boardOptions.discuss.setAsideHeading_one': '{count} sujet mis de côté',
  'boardOptions.discuss.setAsideHeading_other': '{count} sujets mis de côté',
  'boardOptions.discuss.setAside': 'Mis de côté',
  'boardOptions.discuss.noneVoted': 'Aucun sujet n’a encore de vote\u00a0: tous les sujets sont mis de côté.',

  // The search of the Discuss topics (the cards' search is the open board's).
  'boardOptions.search.topics': 'Rechercher dans les sujets',
};

export default boardOptions;
