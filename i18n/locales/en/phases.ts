// English messages for the "phases" namespace. Every key starts with "phases.".
// English is the source language: keep this text identical to what the
// component rendered before it was translated.
//
// Scope: the retrospective session chrome (header, timer, connection status,
// tips, participants panel) and the phase screens other than
// Brainstorm/Group/Vote (icebreaker, welcome, open actions, discuss, review,
// close), plus the timer, the sync status, the participants panel and the
// comment block the health check reuses.
const phases = {
  // Shared by several phase screens.
  'phases.shared.nextPhase': 'Next Phase',
  'phases.shared.revealResults': 'Reveal Results',
  'phases.shared.propose': 'Propose',
  'phases.shared.directAccept': 'Directly Accept Action',
  'phases.shared.unassigned': 'Unassigned',

  // Session header.
  'phases.header.leave': 'Leave the retrospective',
  'phases.header.showTips': 'Show retro tips',
  'phases.header.hideTips': 'Hide retro tips',
  'phases.header.tips': 'Tips',
  'phases.header.progressFinished': 'finished',
  'phases.header.progressVoted': 'voted',
  'phases.header.progressConnected': 'connected',
  'phases.header.user': 'User',
  'phases.header.invite': 'Invite / Join',

  // Session timer (shared with the health check session).
  'phases.timer.start': 'Start timer',
  'phases.timer.pause': 'Pause timer',
  'phases.timer.set': '{time}, set the timer',
  'phases.timer.acknowledge': '{time}, time is up: stop the alarm',
  'phases.timer.add30Title': 'Add 30 seconds',
  'phases.timer.add30': '+30s',
  'phases.timer.add60Title': 'Add 1 minute',
  'phases.timer.add60': '+1m',
  'phases.timer.minutesPlaceholder': 'MM',
  'phases.timer.secondsPlaceholder': 'SS',
  'phases.timer.minutes': 'Minutes',
  'phases.timer.seconds': 'Seconds',

  // Live-sync chip and banner (shared with the health check session).
  'phases.sync.deniedForbidden':
    'This session belongs to another team. Nothing you do here is being saved — log in with that team to join it.',
  'phases.sync.deniedExpired':
    'Your session has expired, so nothing you do here is being saved. Log in again to rejoin the session.',
  // Decision D3b: the team's password was changed (useSessionRevoked).
  'phases.sync.deniedRevoked':
    'The team password was changed, so nothing you do here is being saved any more. Log in again with the new password or a new invitation link to rejoin the session.',
  'phases.sync.signedOutTitle': 'Session expired — log in again to rejoin',
  'phases.sync.signedOutRevokedTitle': 'Password changed — log in again to rejoin',
  'phases.sync.signedOut': 'Signed out',
  'phases.sync.reconnectingTitle': 'Disconnected — reconnecting',
  'phases.sync.reconnecting': 'Reconnecting…',
  'phases.sync.liveTitle': 'Real-time sync active',
  'phases.sync.live': 'Live',
  'phases.sync.logInAgain': 'Log in again',
  'phases.sync.reconnectingBanner':
    "Reconnecting… editing is paused until you're back online. Nothing you already submitted is lost.",
  // The not-saved banner (SyncStalledBanner): the server keeps refusing this
  // client's writes, and a reload is the way out. `notSaved` is also the
  // header chip's title in that state.
  'phases.sync.notSaved': 'Your changes are not being saved.',
  'phases.sync.reloadPage': 'Reload the page',
  // The header chip's label while sync is stalled. Keep it short: no wider
  // than the chip's widest existing label (EN "Reconnecting…", FR "Session
  // expirée") — the header-fit e2e measures the headers in the live state only.
  'phases.sync.notSaving': 'Not saving',

  // Retro tips panel, and the per-phase tips (components/session/retroTips.ts
  // keeps the timer defaults next to the minutes these timeboxes print).
  'phases.tips.title': 'Retro tips',
  'phases.tips.closePanel': 'Hide retro tips',
  'phases.tips.hide': 'Hide',
  'phases.tips.purpose': 'Purpose',
  'phases.tips.suggestedTimebox': 'Suggested timebox',
  'phases.tips.fallbackPurpose':
    'Use the current stage to keep the conversation focused and move the retrospective forward.',
  'phases.tips.fallbackTimebox': 'Adjust to team size',
  'phases.tips.timeboxMinutes': '{minutes} min',
  'phases.tips.timeboxMinutesPerTopic': '{minutes} min per topic',
  'phases.tips.icebreaker.label': 'Icebreaker',
  'phases.tips.icebreaker.purpose':
    'Help everyone speak early and lower the barrier to participation. Keep it light: one quick answer per person is enough.',
  'phases.tips.welcome.label': 'Welcome',
  'phases.tips.welcome.purpose':
    "Check the room before starting the retrospective. This step helps the facilitator understand the team's energy and gives everyone a quick way to signal how they arrive today.",
  'phases.tips.openActions.label': 'Open actions',
  'phases.tips.openActions.purpose':
    'Review actions from previous retrospectives and decide which ones are still worth pursuing. Some unfinished actions should continue, while others may be outdated and can be closed without carrying them forward.',
  'phases.tips.brainstorm.label': 'Brainstorm',
  'phases.tips.brainstorm.purpose':
    'Give everyone time to think and write silently on their own before any group discussion starts. The goal is to collect as many observations, frustrations, wins, and ideas as possible without influence from others.',
  'phases.tips.group.label': 'Group',
  'phases.tips.group.purpose':
    'Go through the topics raised by the whole group, clarify what each ticket means, and cluster similar tickets together. Avoid debating solutions at this stage, but clarification questions are welcome.',
  'phases.tips.vote.label': 'Vote',
  'phases.tips.vote.purpose':
    'Prioritize which topics deserve discussion in this session. Voting helps the team focus its time on the themes that feel most important right now.',
  'phases.tips.discuss.label': 'Discuss',
  'phases.tips.discuss.purpose':
    'Go through the topics starting with the ones that received the most votes. For each topic, aim to agree on one or more concrete actions that the team validates to improve the situation.',
  'phases.tips.review.label': 'Review',
  'phases.tips.review.purpose':
    'Review the actions selected during discussion, make sure each one is clear, and assign every action to an owner.',
  'phases.tips.close.label': 'Close',
  'phases.tips.close.purpose':
    'Wrap up the retrospective with a quick ROTI vote and close the session cleanly. If the feedback shows the retro did not feel like a good use of time, use this step to capture actions that will improve future retrospectives.',
  'phases.tips.openBoard.label': 'Open board',
  'phases.tips.openBoard.purpose':
    'Everyone adds topics, groups the ones that are alike and votes, all on one screen. For a Lean Coffee, move the most voted topic to the discussion column, timebox it, and move it on once the group has said enough.',

  // Icebreaker phase.
  'phases.icebreaker.title': 'Icebreaker',
  'phases.icebreaker.placeholder': 'Type or generate a question...',
  'phases.icebreaker.random': 'Random',
  'phases.icebreaker.start': 'Start Session',
  'phases.icebreaker.waiting': 'Waiting for facilitator to start...',

  // Welcome (happiness check) phase.
  'phases.welcome.title': 'Happiness Check',
  'phases.welcome.question': 'How are you feeling about the last sprint?',
  'phases.welcome.votedCount': '{voted} / {total} voted',
  'phases.welcome.participantsVoted': '{voted} / {total} participants voted',

  // Open actions phase.
  'phases.openActions.title': 'Review Open Actions',
  'phases.openActions.listTitle': 'Open actions',
  'phases.openActions.empty': 'No open actions from previous sprints.',
  'phases.openActions.rateNowTitle':
    'Ask the team to rate this action now instead of at the next retrospective',
  'phases.openActions.rateNow': 'Rate now',

  // Action rows shared by the open actions and review phases.
  'phases.actions.contextTicket': 'Re: "{text}"',
  'phases.actions.contextGroup': 'Re: Group "{title}"',
  'phases.actions.markDone': 'Mark action as done',
  'phases.actions.markNotDone': 'Mark action as not done',
  'phases.actions.assignee': 'Assignee for the action: {text}',

  // Discuss phase.
  'phases.discuss.title': 'Discuss & Propose Actions',
  'phases.discuss.showVotes': 'Show votes',
  'phases.discuss.myVotesTitle': 'You put {count} of your votes on this topic',
  'phases.discuss.myVotes_one': 'Your {count} vote',
  'phases.discuss.myVotes_other': 'Your {count} votes',
  // English has always printed "votes" here, even for one: the `_one` form
  // keeps that output while letting French agree with the number.
  'phases.discuss.totalVotes_one': '{count} vote',
  'phases.discuss.totalVotes_other': '{count} votes',
  'phases.discuss.uniqueVotersTitle_one': '{count} distinct participant voted on this topic',
  'phases.discuss.uniqueVotersTitle_other': '{count} distinct participants voted on this topic',
  'phases.discuss.uniqueVoters_one': '{count} voter',
  'phases.discuss.uniqueVoters_other': '{count} voters',
  'phases.discuss.group': 'Group',
  'phases.discuss.topicNumber': 'Topic {number}',
  'phases.discuss.groupCards': 'Cards in this group',
  'phases.discuss.moveOnTitle': '{voted}/{total} voted to move on — vote to skip this discussion',
  'phases.discuss.moveOn': 'Move On',
  'phases.discuss.clickToDiscuss': 'Click to discuss',
  'phases.discuss.proposals': 'Proposals',
  'phases.discuss.accepted': 'Accepted: {text}',
  'phases.discuss.undoAcceptTitle': 'Undo accept (back to proposals)',
  'phases.discuss.undoAccept': 'Undo accept',
  'phases.discuss.rejected': 'Rejected: {text}',
  'phases.discuss.undoRejectTitle': 'Undo reject (back to proposals)',
  'phases.discuss.undoReject': 'Undo reject',
  'phases.discuss.proposePlaceholder': 'Propose an action...',

  // A proposal row and its vote-status tooltip (discuss and close phases).
  'phases.proposal.votedRatio': '{voted}/{total} voted',
  // The English verb does not change with the number; the French one does.
  'phases.proposal.votedCount_one': '{count} voted',
  'phases.proposal.votedCount_other': '{count} voted',
  'phases.proposal.notVoted': 'Not voted ({count})',
  'phases.proposal.everyoneVoted': 'Everyone voted',
  'phases.proposal.voted': 'Voted ({count})',
  'phases.proposal.facilitatorTag': '(facilitator)',
  'phases.proposal.leftTag': '(left)',
  'phases.proposal.noOneYet': 'No one yet',
  'phases.proposal.facilitatorNotCounted': 'Facilitator is not counted in the vote total.',
  'phases.proposal.save': 'Save the action',
  'phases.proposal.cancelEdit': 'Cancel the edit',
  'phases.proposal.clickToEdit': 'Click to edit',
  'phases.proposal.showVoters': '{progress}, show who voted',
  'phases.proposal.votersLabel': 'Who voted',
  'phases.proposal.voterFor': 'for',
  'phases.proposal.voterAgainst': 'against',
  'phases.proposal.voterNeutral': 'neutral',
  'phases.proposal.editAria': '{text}, edit the proposal',
  'phases.proposal.number': 'Proposal {number}',
  'phases.proposal.delete': 'Delete proposal',
  'phases.proposal.votedBadge': 'Voted',
  'phases.proposal.voteNeeded': 'Vote needed',
  // A vote button's accessible name: what it does, or the count it shows and
  // what those votes are (the visible number is part of the name, WCAG 2.5.3).
  'phases.proposal.voteFor': 'Vote for',
  'phases.proposal.voteNeutral': 'Vote neutral',
  'phases.proposal.voteAgainst': 'Vote against',
  'phases.proposal.votesFor_one': '{count} vote for',
  'phases.proposal.votesFor_other': '{count} votes for',
  'phases.proposal.votesNeutral_one': '{count} neutral vote',
  'phases.proposal.votesNeutral_other': '{count} neutral votes',
  'phases.proposal.votesAgainst_one': '{count} vote against',
  'phases.proposal.votesAgainst_other': '{count} votes against',
  'phases.proposal.rejectTitle': 'Reject proposal (can be undone)',
  'phases.proposal.reject': 'Reject',
  'phases.proposal.accept': 'Accept',

  // The automatic AI check of each action (49.0), shared by both session types
  // (components/session/ActionCheckSwitch.tsx, ProposalCheck.tsx).
  'phases.actionCheck.switch': 'AI analysis of actions',
  'phases.actionCheck.verdict.concrete': 'AI: concrete action',
  'phases.actionCheck.verdict.vague': 'AI: needs more detail',
  'phases.actionCheck.verdict.not_an_action': 'AI: not an action',
  'phases.actionCheck.showWhy': '{verdict}, show why',
  'phases.actionCheck.pending': 'AI analysis in progress…',
  'phases.actionCheck.reword': 'Suggest a rewording',
  'phases.actionCheck.rewording': 'Rewording…',
  'phases.actionCheck.choicesLabel': 'AI rewordings of “{text}”',
  'phases.actionCheck.choicesHeading': 'AI rewordings, visible only to you',
  'phases.actionCheck.use': 'Use',
  'phases.actionCheck.useAria': 'Use “{text}”',
  'phases.actionCheck.closeChoices': 'Close the rewordings',
  'phases.actionCheck.failed': 'The rewording could not be done. Try again in a moment.',
  'phases.actionCheck.original': 'Original wording: “{text}”',
  'phases.actionCheck.restore': 'Back to the original',

  // Review phase.
  'phases.review.actionText': 'Action text',
  'phases.review.deleteAction': 'Delete action',
  'phases.review.confirmDelete': 'Confirm?',
  'phases.review.rotiFollowUp': 'ROTI Follow-up',
  'phases.review.untitled': 'Untitled',
  'phases.review.title': 'Review Actions',
  'phases.review.next': 'Next: Close Retro',
  'phases.review.summaryTitle': 'Retro Report Summary',
  'phases.review.generating': 'Generating...',
  'phases.review.generate': 'Generate with AI',
  'phases.review.summaryPlaceholder': 'Write the retrospective report summary here...',
  'phases.review.noSummary': 'No retrospective summary yet.',
  'phases.review.newActions': 'New Actions from this Session',
  'phases.review.noNewActions': 'No new actions created.',
  'phases.review.previousActions': 'All Previous Actions (Unfinished)',
  'phases.review.noHistory': 'No history found.',

  // Close phase.
  'phases.close.title': 'Session Closed',
  'phases.close.thanks': 'Thank you for your contribution!',
  'phases.close.rotiTitle': 'ROTI (Return on Time Invested)',
  'phases.close.membersVoted': '{voted} / {total} members have voted',
  'phases.close.returnToDashboard': 'Return to Dashboard',
  'phases.close.leave': 'Leave Retrospective',

  // ROTI follow-up actions (close phase).
  'phases.rotiFollowUp.title': 'ROTI Follow-up Actions',
  'phases.rotiFollowUp.assignee': 'Assignee for the follow-up action: {text}',
  'phases.rotiFollowUp.owner': 'Owner: {name}',
  'phases.rotiFollowUp.unknownOwner': 'Unknown',
  'phases.rotiFollowUp.placeholder': 'Propose a follow-up action from ROTI feedback...',

  // Impact rating of recently closed actions (open actions phase).
  'phases.rating.score1': 'No real impact',
  'phases.rating.score2': 'Some impact',
  'phases.rating.score3': 'Clear impact',
  'phases.rating.scaleHint': '1 = no real impact · 3 = clear impact',
  'phases.rating.noRatingYet': 'No rating yet',
  'phases.rating.averageSentence': 'Average impact {score} out of 3.',
  'phases.rating.spreadScore1': '{count} no real impact',
  'phases.rating.spreadScore2': '{count} some impact',
  'phases.rating.spreadScore3': '{count} clear impact',
  'phases.rating.spreadAbstained': '{count} not concerned',
  'phases.rating.reinstateTitle': 'Put this action back into this round',
  'phases.rating.deferTitle': 'Ask the team again at the next retrospective',
  'phases.rating.rateLater': 'Rate later',
  'phases.rating.postponed': 'Postponed to the next retrospective',
  'phases.rating.groupLabel': 'Impact of the action: {text}',
  'phases.rating.starLabel': '{value} of 3 — {label}',
  'phases.rating.notConcerned': 'Not concerned',
  'phases.rating.castCount': '{cast} of {total} rated',
  'phases.rating.title': 'Recently closed — rate the impact',
  'phases.rating.question': 'Did this change anything for the team?',
  'phases.rating.hideResults': 'Hide results',
  'phases.rating.revealResults': 'Reveal results',
  'phases.rating.notice':
    'Your team can now rate the impact of closed actions. You can turn this off any time in Team Settings.',
  'phases.rating.dismissNotice': 'Dismiss the impact rating notice',

  // Participants panel (shared with the health check session).
  'phases.participants.activityBrainstorm': 'writing a ticket',
  'phases.participants.activityProposal': 'proposing action',
  // Above the list where people type: who is writing (Brainstorm, an open
  // board) or proposing an action (Discuss). Kept, saying nobody is, when nobody
  // is; counted, never named, in an anonymous session; the count in
  // parentheses, as in the title.
  'phases.participants.typingNamedBrainstorm': 'Writing now ({count}): {names}',
  'phases.participants.typingNamedProposal': 'Proposing an action ({count}): {names}',
  'phases.participants.typingCountBrainstorm': 'Writing now ({count})',
  'phases.participants.typingCountProposal': 'Proposing an action ({count})',
  'phases.participants.typingNobodyBrainstorm': 'Nobody is writing',
  'phases.participants.typingNobodyProposal': 'Nobody is proposing an action',
  // The last item of the names list, past three people.
  'phases.participants.typingOthers_one': '{count} other',
  'phases.participants.typingOthers_other': '{count} others',
  'phases.participants.noTicketsTitle': 'No tickets added yet',
  'phases.participants.noTickets': 'no tickets',
  'phases.participants.ticketsAdded_one': '{count} ticket added',
  'phases.participants.ticketsAdded_other': '{count} tickets added',
  'phases.participants.title': 'Participants ({count})',
  // Open board: the panel lists the people connected right now, and only them.
  'phases.participants.connectedTitle': 'Connected now ({count})',
  'phases.participants.footerConnected': 'Only the people connected right now are listed.',
  'phases.participants.expand': 'Expand panel',
  // The side panel rail's button that shows the participants (one word: the rail is narrow).
  'phases.participants.rail': 'Participants',
  'phases.participants.collapse': 'Collapse panel',
  'phases.participants.online': 'Online',
  'phases.participants.you': '(you)',
  'phases.participants.leftTitle':
    'Marked by the facilitator as having left the session — not counted in vote totals',
  'phases.participants.left': 'Left the session',
  // Lower-case on purpose: the panel capitalises the role's first letter with CSS.
  'phases.participants.roleFacilitator': 'facilitator',
  'phases.participants.roleParticipant': 'participant',
  // The team's facilitator while the session names another member (51.0).
  'phases.participants.roleTeamFacilitator': 'team facilitator',
  'phases.participants.markReturned': 'Mark {name} as returned',
  'phases.participants.markLeft': 'Mark {name} as having left the session',
  'phases.participants.ratedAll': 'Rated every action',
  'phases.participants.ratedSome': 'Rated {rated} of {total} actions',
  'phases.participants.voteRecorded': 'Vote recorded',
  'phases.participants.finished': 'Finished',
  // The Vote phase, in place of a person's role: the votes they can still place
  // (utils/voteBudget.ts → votesLeftToPlace), the number their own bar shows.
  // Never 'votes remaining', the bar's own words.
  'phases.participants.votesLeft_one': '{count} vote left',
  'phases.participants.votesLeft_other': '{count} votes left',
  // Discuss, in place of a person's role: they pressed the topic in focus's
  // "Move On" (phases.discuss.moveOn), and the footer counts them.
  'phases.participants.movingOn': 'Wants to move on',
  'phases.participants.invitedHeading': 'Invited · waiting to join ({count})',
  'phases.participants.invitationSentTo': 'Invitation sent to {email}',
  'phases.participants.invitationSent': 'Invitation sent',
  'phases.participants.invited': 'Invited',
  'phases.participants.footerRated': '{done} / {total} rated all actions',
  'phases.participants.footerHappiness': '{done} / {total} submitted happiness',
  'phases.participants.footerRoti': '{done} / {total} voted in close-out',
  'phases.participants.footerTickets_one': '{count} ticket added so far',
  'phases.participants.footerTickets_other': '{count} tickets added so far',
  'phases.participants.footerFinished': '{done} / {total} finished',
  'phases.participants.footerMovingOn_one': '{count} / {total} wants to move on to the next topic',
  'phases.participants.footerMovingOn_other': '{count} / {total} want to move on to the next topic',
  'phases.participants.footerNoTopic': 'No topic open',
  'phases.participants.invite': 'Invite Team',

  // Who facilitates one session (51.0, components/session/SessionFacilitator*.tsx).
  'phases.facilitator.choose': 'Choose the facilitator…',
  'phases.facilitator.dialogTitle': 'Who facilitates this session?',
  'phases.facilitator.dialogBody':
    'The facilitator runs this session, and this session only: its phases, its timer and its settings. The change applies at once, for everyone in it, and nobody needs the team password.',
  'phases.facilitator.teamFacilitator': 'The team’s facilitator',
  'phases.facilitator.nameWithAddress': '{name} ({address})',
  'phases.facilitator.noneYet': 'Nobody else can facilitate this session yet: invite people to it first.',
  'phases.facilitator.takeBackHint': 'You can take it back at any time.',
  'phases.facilitator.handOverHint':
    'You will no longer facilitate this session: only the new facilitator or the team’s facilitator can give the role back to you.',
  'phases.facilitator.bandYou': 'You facilitate this session.',
  'phases.facilitator.bandOther': '{name} facilitates this session.',
  'phases.facilitator.bandOtherUnknown': 'Another member facilitates this session.',
  'phases.facilitator.handOver': 'Hand over…',
  'phases.facilitator.takeBack': 'Take back facilitation',

  // Comment block of a health check dimension (discuss phase).
  'phases.comments.title': 'Comments',
  'phases.comments.empty': 'No comments yet.',
  'phases.comments.placeholder': 'Add a comment...',
  'phases.comments.submit': 'Comment',
  'phases.comments.editTitle': 'Edit your comment',
  'phases.comments.edit': 'Edit comment',
  'phases.comments.deleteTitle': 'Delete your comment',
  'phases.comments.delete': 'Delete comment',
  'phases.comments.confirmDelete': 'Delete?',
  'phases.comments.authorLabel': '{name}:',
};

export default phases;
