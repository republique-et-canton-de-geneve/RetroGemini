// English messages for the vote options and the search of a retrospective's
// board (docs/agents/session-shared.md → *Vote options*, *What gets
// discussed*, *Searching a board*). Every key starts with "boardOptions.".
const boardOptions = {
  // "Must cast all votes", in the Vote bar's settings, and why "I'm Finished"
  // waits.
  'boardOptions.mustCastAll.label': 'Must cast all votes',
  'boardOptions.mustCastAll.hint_one': 'Place your last vote to finish',
  'boardOptions.mustCastAll.hint_other': 'Place your {count} remaining votes to finish',

  // Reset everyone's votes: the facilitator's command and its confirmation.
  'boardOptions.reset.button': 'Reset votes',
  'boardOptions.reset.title': 'Reset everyone’s votes?',
  'boardOptions.reset.body': 'Every vote on the cards and groups is taken back, for everyone, and everyone can vote again from the start.',
  'boardOptions.reset.bodyFinished': 'Nobody is marked finished any more.',
  'boardOptions.reset.count_one': 'This takes back {count} vote.',
  'boardOptions.reset.count_other': 'This takes back {count} votes.',
  'boardOptions.reset.keep': 'Keep the votes',
  'boardOptions.reset.confirm': 'Reset the votes',

  // What gets discussed, in the Discuss bar.
  'boardOptions.discuss.label': 'Topics to discuss',
  'boardOptions.discuss.all': 'All',
  'boardOptions.discuss.voted': 'With votes',
  'boardOptions.discuss.top_one': 'The most voted',
  'boardOptions.discuss.top_other': 'The {count} most voted',
  'boardOptions.discuss.setAsideHeading_one': '{count} topic set aside',
  'boardOptions.discuss.setAsideHeading_other': '{count} topics set aside',
  'boardOptions.discuss.setAside': 'Set aside',
  'boardOptions.discuss.noneVoted': 'No topic has a vote yet, so every topic is set aside.',

  // The search of the Discuss topics (the cards' search is the open board's).
  'boardOptions.search.topics': 'Search the topics',
};

export default boardOptions;
