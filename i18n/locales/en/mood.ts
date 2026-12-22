// English messages for the Welcome step's opening question (docs/agents/mood.md).
// Every key starts with "mood.". The sprint question keeps its title and its
// question in `phases.welcome.*`, where they have always been.
const mood = {
  // Choosing the question: the Welcome step's dialog, and the New Retrospective dialog.
  'mood.picker.label': 'Opening question',
  'mood.picker.hint': 'Asked at the Welcome step, where you can change it until the results are revealed.',
  'mood.change.open': 'Change question',
  'mood.change.title': 'Choose the opening question',
  'mood.change.answered_one': '{count} person has already answered. Their answer stays with this question, and everyone answers the new one.',
  'mood.change.answered_other': '{count} people have already answered. Their answers stay with this question, and everyone answers the new one.',
  'mood.change.confirm': 'Ask this question',
  'mood.change.cancel': 'Cancel',

  // A choice's accessible name: its words first, then its place on the scale.
  'mood.choice.name': '{label}, {position} of 5',

  // The results once revealed: what a screen reader hears for each column.
  'mood.results.label': 'Answers by choice',
  'mood.results.column_one': '{label}: {count} answer',
  'mood.results.column_other': '{label}: {count} answers',

  // The participants panel's line under the list, for a question other than the sprint one.
  'mood.participants.footer': '{done} / {total} answered',

  // The Insights tab's chart of a question other than the sprint one.
  'mood.insights.title': '{name} per retrospective',
  'mood.insights.scale': 'Average answer at the start, out of 5, where the retrospective revealed it or is finished',
  'mood.insights.empty': 'No retrospective of this period asked this question yet.',
  'mood.insights.value': 'Answer (out of 5)',

  // The questions. `name` is what the pickers, the Insights tab and the meeting
  // export call one; `title` heads the Welcome step; five choices, worst to best.
  'mood.question.sprint.name': 'Happiness check',
  'mood.question.sprint.choice1': 'Stormy',
  'mood.question.sprint.choice2': 'Rainy',
  'mood.question.sprint.choice3': 'Cloudy',
  'mood.question.sprint.choice4': 'Sunny spells',
  'mood.question.sprint.choice5': 'Sunny',

  'mood.question.energy.name': 'Energy level',
  'mood.question.energy.title': 'Energy Level',
  'mood.question.energy.text': 'How is your energy level today?',
  'mood.question.energy.choice1': 'Exhausted',
  'mood.question.energy.choice2': 'Low energy',
  'mood.question.energy.choice3': 'Okay',
  'mood.question.energy.choice4': 'Good energy',
  'mood.question.energy.choice5': 'Full of energy',

  'mood.question.safety.name': 'Psychological safety',
  'mood.question.safety.title': 'Psychological Safety',
  'mood.question.safety.text': 'How safe does it feel to speak up in this team?',
  'mood.question.safety.choice1': 'Not safe at all',
  'mood.question.safety.choice2': 'Hardly safe',
  'mood.question.safety.choice3': 'Somewhat safe',
  'mood.question.safety.choice4': 'Safe',
  'mood.question.safety.choice5': 'Completely safe',

  'mood.question.collaboration.name': 'Team collaboration',
  'mood.question.collaboration.title': 'Team Collaboration',
  'mood.question.collaboration.text': 'How well did we work together this sprint?',
  'mood.question.collaboration.choice1': 'Very poorly',
  'mood.question.collaboration.choice2': 'Poorly',
  'mood.question.collaboration.choice3': 'Fairly well',
  'mood.question.collaboration.choice4': 'Well',
  'mood.question.collaboration.choice5': 'Very well',

  'mood.question.workload.name': 'Workload',
  'mood.question.workload.title': 'Workload',
  'mood.question.workload.text': 'How sustainable was your workload this sprint?',
  'mood.question.workload.choice1': 'Overwhelming',
  'mood.question.workload.choice2': 'Too heavy',
  'mood.question.workload.choice3': 'Tight but manageable',
  'mood.question.workload.choice4': 'Comfortable',
  'mood.question.workload.choice5': 'Fully sustainable',

  'mood.question.confidence.name': 'Confidence',
  'mood.question.confidence.title': 'Confidence',
  'mood.question.confidence.text': 'How confident do you feel about the next sprint?',
  'mood.question.confidence.choice1': 'Not confident at all',
  'mood.question.confidence.choice2': 'Not very confident',
  'mood.question.confidence.choice3': 'Somewhat confident',
  'mood.question.confidence.choice4': 'Confident',
  'mood.question.confidence.choice5': 'Very confident'
};

export default mood;
