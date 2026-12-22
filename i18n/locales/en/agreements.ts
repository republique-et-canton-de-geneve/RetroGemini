// English messages for team agreements (docs/agents/agreements.md). Every key
// starts with "agreements.".
const agreements = {
  // The Dashboard's tab and its screen.
  'agreements.tab': 'Agreements',
  'agreements.title': 'Team agreements',
  'agreements.explain':
    'Team agreements are the working norms your team commits to: how you meet, decide and help each other. Add them here, or during a retrospective or a health check, where anyone can propose one.',
  'agreements.empty': 'No team agreements yet.',
  'agreements.inForce': 'In force',
  // An agreement's number, read instead of its bare digit, on every screen.
  'agreements.number': 'Agreement {number}',
  'agreements.archived': 'Archived',
  'agreements.archivedNone': 'No archived agreements.',
  'agreements.add.label': 'New agreement',
  'agreements.add.placeholder': 'e.g. We start every meeting on time',
  'agreements.add.submit': 'Add',
  'agreements.editField': 'Agreement text',
  'agreements.save': 'Save',
  'agreements.cancel': 'Cancel',
  'agreements.editNamed': 'Edit the agreement “{text}”',
  'agreements.archiveNamed': 'Archive the agreement “{text}”',
  'agreements.restoreNamed': 'Restore the agreement “{text}”',
  'agreements.deleteNamed': 'Delete the agreement “{text}”',
  'agreements.fromRetrospective': 'From the retrospective {name}',
  'agreements.fromHealthCheck': 'From the health check {name}',
  'agreements.addedOn': 'Added on {date}',
  'agreements.archivedOn': 'Archived on {date}',
  'agreements.delete.title': 'Delete this agreement?',
  'agreements.delete.body': '“{text}” will be removed for good. Archive it instead to keep it in your team’s history.',
  'agreements.delete.confirm': 'Delete',
  'agreements.error.save': 'The agreement could not be saved. Please try again.',
  'agreements.error.limit': 'Your team has reached the maximum number of agreements. Archive or delete one first.',
  'agreements.error.forbidden': 'Only the facilitator can change the team’s agreements.',
  'agreements.error.empty': 'Write the agreement first.',

  // In a session: the tab of the session tools dialog, one word so that its
  // three tabs fit a 320px phone (e2e/i18n.spec.ts), and the dialog.
  'agreements.tools.tab': 'Agreements',
  // The dialog's title once it holds several tools, each a tab.
  'agreements.tools.title': 'Session tools',
  // The session tools button's name: what it opens (docs/agents/session-tools.md).
  'agreements.tools.button': 'Session tools: team agreements, polls and kudos',
  // What changed that the viewer has not seen, said after a tool's name or
  // the button's: the badge's number in words (docs/agents/session-tools.md, *News*).
  'agreements.tools.news_one': '{count} new',
  'agreements.tools.news_other': '{count} new',
  // The side panel's rail: its four buttons, as a group.
  'agreements.tools.rail': 'Side panel',
  // The tools of one card, or of a Discuss topic: its button and the dialog it opens.
  'agreements.tools.card': 'Card tools',
  // The card's button says what it offers there (its title).
  'agreements.tools.cardHint': 'Poll the room or propose an agreement',
  'agreements.tools.cardHintKudos': 'Poll the room, send kudos or propose an agreement',
  'agreements.tools.cardHintFacilitator': 'Poll the room or add an agreement',
  'agreements.tools.cardHintKudosFacilitator': 'Poll the room, send kudos or add an agreement',
  // The card dialog's tab: one word, so its three tabs fit a 320px phone.
  'agreements.tools.cardTab': 'Agreement',
  'agreements.session.close': 'Close',
  'agreements.session.intro':
    'The working norms your team has agreed on. Anyone can propose a new one: everyone gives a straw vote, and the facilitator decides.',
  'agreements.session.none': 'Your team has no agreements yet.',
  'agreements.session.addLabel': 'Add an agreement',
  'agreements.session.proposeLabel': 'Propose an agreement',
  'agreements.session.propose': 'Propose',
  'agreements.session.proposals': 'Proposals',
  'agreements.session.proposedBy': 'Proposed by {name}',
  // A proposal whose author is no longer listed in the session.
  'agreements.session.someone': 'a former participant',
  'agreements.session.accepted': 'Accepted',
  'agreements.session.rejected': 'Rejected',
  'agreements.session.awaiting': 'Waiting for the facilitator',
  'agreements.session.accept': 'Accept',
  'agreements.session.reject': 'Reject',
  'agreements.session.reconsider': 'Reconsider',
  'agreements.session.acceptNamed': 'Accept the proposal “{text}”',
  'agreements.session.rejectNamed': 'Reject the proposal “{text}”',
  'agreements.session.reconsiderNamed': 'Reconsider the proposal “{text}”',
  'agreements.session.voteGroup': 'Straw vote on “{text}”',
  'agreements.session.offline': 'Proposals and votes are paused while the session is not live.',
  // Said in the session's polite live region when someone else proposes one.
  'agreements.session.announce': '{name} proposed an agreement: {text}',
  'agreements.session.announceAnonymous': 'New agreement proposal: {text}',

  // Where a session reminds the team of its agreements.
  'agreements.reminder.title': 'Team agreements',
  'agreements.reminder.hint': 'Take a moment to read them again together.',
  'agreements.acceptedHere.title': 'Agreements accepted in this session',

  // The console's deletion dialog, naming what changed in a merged team's source.
  'agreements.mergeChange': 'the team agreements'
};

export default agreements;
