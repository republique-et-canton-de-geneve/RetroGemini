// English messages for the "library" namespace. Every key starts with "library.".
// The content library (docs/agents/content-library.md): the chrome around the
// built-in templates, health check models and icebreaker questions. The
// templates, models and questions themselves are content, in i18n/content/,
// and never go through these dictionaries.
const library = {
  // Start New Retrospective: choosing a format (components/library/RetroTemplatePicker.tsx)
  'library.templates.legend': 'Format',
  'library.templates.searchLabel': 'Find a template',
  'library.templates.matches_one': '{count} template matches.',
  'library.templates.matches_other': '{count} templates match.',
  'library.templates.noMatch': 'No template matches “{query}”. Try another word, or create a custom template below.',
  'library.templates.group.quick': 'Quick formats',
  'library.templates.group.metaphor': 'Metaphors',
  'library.templates.group.future': 'Looking ahead',
  'library.templates.group.deeper': 'Digging deeper',
  'library.templates.group.saved': 'Saved templates',
  'library.templates.group.custom': 'Build your own',
  'library.templates.savedColumns': 'Columns: {names}',
  'library.templates.custom.name': 'Custom template',
  'library.templates.custom.description': 'Your own columns. Give the template a name to save it for next time.',
  // Said in the search's status line when the search hides the chosen format.
  'library.templates.chosenHidden': 'The format you chose, {name}, is hidden by this search.',

  // New Health Check: the model list (components/library/HealthCheckModelSelect.tsx)
  'library.models.group.en': 'Built-in models in English',
  'library.models.group.fr': 'Built-in models in French',
  'library.models.group.team': 'Your team’s models',
  'library.models.covers': 'Dimensions: {names}',

  // Icebreaker: the category "Random" draws from (components/library/IcebreakerCategorySelect.tsx)
  'library.icebreaker.categoryLabel': 'Question category',
  'library.icebreaker.category.all': 'All categories',
  'library.icebreaker.category.get_to_know': 'Getting to know each other',
  'library.icebreaker.category.fun': 'Just for fun',
  'library.icebreaker.category.team': 'Team building',
  'library.icebreaker.category.check_in': 'Quick check-in',
  'library.icebreaker.category.work': 'About work',
  'library.icebreaker.category.remote': 'Remote teams',
  'library.icebreaker.category.deeper': 'Deeper questions',

  // Icebreaker: drawing who answers next (components/library/SpeakerDrawPanel.tsx)
  'library.draw.draw': 'Draw a name',
  'library.draw.startOver': 'Start over',
  'library.draw.hint': 'Draws someone connected who has not had a turn yet.',
  'library.draw.current': 'Next to answer: {name}.',
  'library.draw.you': 'Your turn to answer!',
  'library.draw.someone': 'Someone has been drawn: their own screen tells them.',
  'library.draw.left_one': '{count} person left to draw.',
  'library.draw.left_other': '{count} people left to draw.',
  'library.draw.everyone': 'Everyone has had a turn: the next draw starts a new round.',
};

export default library;
