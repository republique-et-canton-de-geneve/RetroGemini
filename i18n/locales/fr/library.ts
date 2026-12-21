import type en from '../en/library';

// French messages for the "library" namespace. The type makes a missing or extra
// key a compile error, and i18nDictionaries.test.ts checks the placeholders.
const library: Record<keyof typeof en, string> = {
  // Start New Retrospective: choosing a format
  'library.templates.legend': 'Format',
  'library.templates.searchLabel': 'Trouver un modèle',
  'library.templates.matches_one': '{count} modèle correspond.',
  'library.templates.matches_other': '{count} modèles correspondent.',
  'library.templates.noMatch': 'Aucun modèle ne correspond à «\u00a0{query}\u00a0». Essayez un autre mot, ou créez un modèle personnalisé ci-dessous.',
  'library.templates.group.quick': 'Formats rapides',
  'library.templates.group.metaphor': 'Métaphores',
  'library.templates.group.future': 'Se projeter',
  'library.templates.group.deeper': 'Analyse approfondie',
  'library.templates.group.saved': 'Modèles enregistrés',
  'library.templates.group.custom': 'Créer le vôtre',
  'library.templates.savedColumns': 'Colonnes\u00a0: {names}',
  'library.templates.custom.name': 'Modèle personnalisé',
  'library.templates.custom.description': 'Vos propres colonnes. Donnez un nom au modèle pour le réutiliser la prochaine fois.',
  'library.templates.chosenHidden': 'Le format que vous avez choisi, {name}, est masqué par cette recherche.',

  // New Health Check: the model list
  'library.models.group.en': 'Modèles intégrés en anglais',
  'library.models.group.fr': 'Modèles intégrés en français',
  'library.models.group.team': 'Modèles de votre équipe',
  'library.models.covers': 'Dimensions\u00a0: {names}',

  // Icebreaker: the category "Random" draws from
  'library.icebreaker.categoryLabel': 'Catégorie de questions',
  'library.icebreaker.category.all': 'Toutes les catégories',
  'library.icebreaker.category.get_to_know': 'Faire connaissance',
  'library.icebreaker.category.fun': 'Pour le plaisir',
  'library.icebreaker.category.team': 'Esprit d’équipe',
  'library.icebreaker.category.check_in': 'Météo rapide',
  'library.icebreaker.category.work': 'Autour du travail',
  'library.icebreaker.category.remote': 'Équipes à distance',
  'library.icebreaker.category.deeper': 'Questions de fond',

  // Icebreaker: drawing who answers next
  'library.draw.draw': 'Tirer un nom au sort',
  'library.draw.startOver': 'Recommencer',
  'library.draw.hint': 'Tire au sort une personne connectée qui n’a pas encore eu son tour.',
  'library.draw.current': 'À {name} de répondre.',
  'library.draw.you': 'À vous de répondre\u202f!',
  'library.draw.someone': 'Une personne a été tirée au sort\u00a0: son propre écran le lui indique.',
  'library.draw.left_one': 'Encore {count} personne à tirer au sort.',
  'library.draw.left_other': 'Encore {count} personnes à tirer au sort.',
  'library.draw.everyone': 'Tout le monde a eu son tour\u00a0: le prochain tirage commence un nouveau tour.',
};

export default library;
