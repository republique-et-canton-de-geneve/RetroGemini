// English messages for kudos (docs/agents/session-tools.md). Every key
// starts with "kudos.".
const kudos = {
  // The tab of the session tools dialog.
  'kudos.tab': 'Kudos',
  'kudos.intro': 'Thank a teammate for what they did. Everyone in the session reads the kudos.',
  'kudos.introAnonymous': 'Thank a teammate for what they did. This session is anonymous: nobody reads who sent a kudos.',
  // The six kinds, on screen and in the meeting export.
  'kudos.kindLegend': 'Kind of kudos',
  'kudos.kind.thanks': 'Thank you',
  'kudos.kind.greatJob': 'Great job',
  'kudos.kind.proud': 'Proud of you',
  'kudos.kind.congrats': 'Congratulations',
  'kudos.kind.impressive': 'Impressive',
  'kudos.kind.happy': 'Very happy',
  // The form.
  'kudos.recipient': 'Recipient',
  'kudos.recipientPlaceholder': 'Choose a person',
  // The recipient list's two groups, in a named session where some members
  // of the team are not in it.
  'kudos.recipientGroup.inSession': 'In this session',
  'kudos.recipientGroup.otherMembers': 'Other team members',
  'kudos.message': 'Message (optional)',
  'kudos.messagePlaceholder': 'What would you like to say?',
  'kudos.send': 'Send kudos',
  'kudos.sent': 'Kudos sent to {name}.',
  'kudos.limit': 'You have given {name} three kudos in this session: the most one person can give another.',
  'kudos.full': 'This session holds as many kudos as it can.',
  'kudos.noRecipient': 'Nobody else is in the session yet.',
  'kudos.offline': 'Kudos can be sent again once the session is back online.',
  // The facilitator's switch, and what everyone reads once it is off.
  'kudos.switch': 'Kudos in this session',
  'kudos.switchHint': 'Turned off, nobody can send kudos; the kudos already given stay readable.',
  'kudos.off': 'The facilitator turned kudos off for this session. The kudos already given stay here.',
  // The list.
  'kudos.list': 'Kudos given',
  'kudos.none': 'No kudos yet.',
  'kudos.entry': '{kind} for {recipient}',
  'kudos.you': 'you',
  'kudos.from': 'From {name}',
  'kudos.fromYou': 'From you',
  'kudos.someone': 'Someone',
  // The first line of a card written to give kudos: content, written in the
  // session's language (components/session/kudos/kudosCard.ts reads it back by
  // what stands before and after the name).
  'kudos.card.words': 'To {recipient}: {kind}',
  // The same card on the board, and the field that writes one in a column.
  'kudos.card.to': 'To {recipient}',
  'kudos.card.toWhom': 'To',
  'kudos.card.search': 'Find a teammate…',
  'kudos.card.found_one': '{count} person',
  'kudos.card.found_other': '{count} people',
  'kudos.card.nobody': 'Nobody by that name.',
  'kudos.card.messagePlaceholder': 'Optional message…',
  'kudos.card.add': 'Add the kudos',
  'kudos.card.discard': 'Remove the kudos',
  // Said in a polite live region when the viewer receives one.
  'kudos.received': '{name} sent you kudos: {kind}',
  'kudos.receivedAnonymous': 'You received kudos: {kind}',
  // The Dashboard's Members tab.
  'kudos.memberCount_one': '{count} kudos received',
  'kudos.memberCount_other': '{count} kudos received',
  // The meeting export (utils/sessionToolsSummaryLabels.js re-declares these).
  'kudos.doc.title': 'Kudos',
  'kudos.doc.entry': '{kind} for {recipient}',
  'kudos.doc.from': 'from {name}',
  'kudos.doc.someone': 'Someone',
  'kudos.doc.kindHeader': 'Kudos',
  'kudos.doc.recipient': 'Recipient',
  'kudos.doc.sender': 'Sent by',
  'kudos.doc.message': 'Message'
};

export default kudos;
