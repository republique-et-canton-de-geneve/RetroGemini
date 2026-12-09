// English messages for the "jira" namespace: every Jira control a team sees —
// the Review step's discovery note and reason line, the create buttons and
// their states, the batch dialog, and the Jira card of the Dashboard
// settings. Every key starts with "jira.". The super-admin console's Jira card
// is in the "admin" namespace (`admin.jira.*`), and the codes the Jira routes
// answer with are in "errors" (see i18n/errorMessages.ts).
//
// "Settings → Jira" names the Dashboard's Settings tab and the Jira card in it:
// keep it in step with `dashboard.tabs.SETTINGS` and `jira.settings.title`.
const jira = {
  // The create buttons
  'jira.create': 'Create in Jira',
  'jira.createCount_one': 'Create in Jira ({count})',
  'jira.createCount_other': 'Create in Jira ({count})',
  'jira.creating': 'Creating…',
  // In the sub-task modes one action's control opens the dialog, so the parent
  // issue can be named and the one created or reused is shown first.
  'jira.createWithDialog': 'Create in Jira…',

  // The discovery note, shown once to everyone on a deployment with Jira. Its
  // last sentence follows who reads it and whether the team has a token.
  'jira.note.title': 'New: create your actions in Jira',
  'jira.note.body':
    'The actions of a retrospective or a health check can now be created in Jira in one click, each one linked to its issue.',
  'jira.note.facilitatorNoToken': 'To use it, add the team’s Jira access token in Settings → Jira on the team dashboard.',
  'jira.note.facilitatorSetUp': 'To use it, finish setting up Jira in Settings → Jira on the team dashboard.',
  'jira.note.facilitatorReady': 'The “Create in Jira” buttons are just below.',
  'jira.note.participant': 'Your facilitator can send the actions to Jira.',
  'jira.note.dismiss': 'Got it',

  // Why a facilitator cannot create, shown beside the unavailable control.
  'jira.reason.noToken': 'Jira is not connected for this team: add an access token in Settings → Jira.',
  'jira.reason.addressChanged':
    'The Jira address changed after the team’s token was saved: enter the token again in Settings → Jira.',
  'jira.reason.unreadable':
    'The team’s Jira token can no longer be read on this server: enter it again in Settings → Jira.',
  'jira.reason.refused': 'Jira refused the team’s token on {date}: replace it in Settings → Jira.',
  'jira.reason.noTarget': 'Choose where the issues are created in Settings → Jira.',

  // One action's control. Each accessible name starts with the visible text
  // (WCAG 2.5.3) and ends with the action, so a list of them stays apart.
  'jira.action.createLabel': 'Create in Jira, {text}',
  'jira.action.creatingLabel': 'Creating…, {text}',
  'jira.action.created': '{key} created',
  'jira.action.openLabel': '{key}, open in Jira (new tab)',
  'jira.action.plainKey': 'Jira: {key}',
  'jira.action.alreadyLinked': 'Already in Jira as {key}',
  'jira.action.notSaved': '{key} was created in Jira, but its link could not be saved here.',
  'jira.action.refused': 'Jira refused this issue:',
  'jira.action.refusedNoMessage': 'Jira refused this issue.',
  'jira.action.labelsRefused': 'Jira does not accept labels for this project: remove them in Settings → Jira, then try again.',
  'jira.action.noText': 'This action has no text, so it cannot be created in Jira.',
  'jira.action.inProgress': 'This issue is being created from another window right now.',
  'jira.action.closed': 'This action is closed: it is not sent to Jira.',
  'jira.action.notFound': 'This action is not saved for the team yet. Try again in a moment.',
  'jira.action.uncertain': 'May already be in Jira: check it, then create anyway',
  'jira.action.uncertainBadge': 'May already be in Jira',
  'jira.action.check': 'Check in Jira',
  'jira.action.checkLabel': 'Check in Jira, {text} (new tab)',
  'jira.action.createAnyway': 'Create anyway',
  'jira.action.createAnywayLabel': 'Create anyway, {text}',
  // The confirmation "Create anyway" asks for before sending `force`.
  'jira.action.confirmForce': 'Create another issue for this action? Do it only if Jira has none for it.',
  'jira.action.confirmForceYes': 'Yes, create it',
  'jira.action.confirmForceYesLabel': 'Yes, create it, {text}',
  'jira.action.cancel': 'Cancel',
  'jira.action.createDialogLabel': 'Create in Jira…, {text}',
  // Nothing was sent for the action: its parent issue held it back.
  'jira.action.parentUncertain':
    'Not sent: its parent issue may already be in Jira. Check it, then send again naming it as the parent, or create a new parent anyway.',
  'jira.action.parentInProgress': 'Not sent: its parent issue is being created from another window. Try again in a moment.',
  'jira.action.parentRefused': 'Not sent: Jira refused its parent issue:',
  'jira.action.parentRefusedNoMessage': 'Not sent: Jira refused its parent issue.',

  // The parent issue of a retrospective or health check, in its Review step.
  'jira.parent.line': 'Parent issue in Jira:',
  'jira.parent.checkLabel': 'Check in Jira, parent issue (new tab)',

  // The batch dialog
  'jira.batch.title': 'Create the actions in Jira',
  'jira.batch.target.project': 'In the project {project}',
  'jira.batch.target.parent': 'As sub-tasks of {parent}',
  'jira.batch.target.issueType': 'Issue type: {type}',
  'jira.batch.target.labels': 'Labels: {labels}',
  'jira.batch.target.noLabels': 'No labels',
  'jira.batch.target.sessionParent': 'As sub-tasks of one issue per retrospective or health check, in the project {project}',
  'jira.batch.target.parentIssueType': 'Parent issue type: {type}',
  'jira.batch.target.subtaskType': 'Sub-task type: {type}',
  // The team's board, under the target: where each issue goes once created.
  'jira.batch.target.boardScrum': 'Board {board}: each issue goes into the active sprint, else the next one',
  'jira.batch.target.boardScrumSessionParent':
    'Board {board}: each parent issue created goes into the active sprint, else the next one, its sub-tasks with it',
  'jira.batch.target.boardScrumParent': 'Board {board}: the sub-tasks go wherever their parent issue is',
  'jira.batch.target.boardKanban': 'Board {board}: each action’s issue goes to the column {column}',
  // "Create anyway" on one action that may already be in Jira.
  'jira.batch.forceWarning': 'This action may already be in Jira. Create another issue only if Jira has none for it.',
  // The parent issue named for this send, in both sub-task modes.
  'jira.batch.parent.label': 'Parent issue (optional)',
  'jira.batch.parent.hintParentMode': 'Leave empty to use {parent}. An issue entered here is used for this creation only.',
  'jira.batch.parent.hintSessionParent':
    'Leave empty to use each retrospective’s or health check’s own parent issue, created the first time. An issue entered here receives these actions, and becomes the parent issue of those that have none yet.',
  'jira.batch.parent.checking': 'Checking {key} in Jira…',
  'jira.batch.parent.checked': '{key} is in the project {project}.',
  'jira.batch.parent.notChecked': 'Check the parent issue first: leave the field or press Enter.',
  'jira.batch.parent.subtaskType': 'Sub-task type in {project}',
  'jira.batch.parent.subtaskTypeMissing': 'Choose the sub-task type in {project} first.',
  'jira.batch.parent.replace': 'Also use {key} for their later actions, instead of their current parent issue',
  // One row per retrospective, health check or the team dashboard whose
  // actions are sent. The name is data the facilitator typed.
  'jira.batch.parents.heading': 'Parent issues',
  'jira.batch.parents.retro': 'Retrospective {name}',
  'jira.batch.parents.retroUnnamed': 'Retrospective',
  'jira.batch.parents.healthcheck': 'Health check {name}',
  'jira.batch.parents.healthcheckUnnamed': 'Health check',
  'jira.batch.parents.backlog': 'Team dashboard',
  'jira.batch.parents.existing': 'Existing parent issue',
  'jira.batch.parents.new': 'New parent issue: {summary}',
  'jira.batch.parents.uncertain': 'A parent issue may already be in Jira: check it, then create a new one anyway',
  'jira.batch.parents.checkLabel': 'Check in Jira, parent issue: {session} (new tab)',
  'jira.batch.parents.notSentUncertain': 'Its actions are not sent until then: enter the parent issue above, or create a new one.',
  'jira.batch.parents.forceNew': 'Create a new parent issue anyway',
  'jira.batch.parents.lasting': 'A parent issue created here stays the parent issue of its retrospective or health check for its later actions.',
  // With a parent issue named for this send.
  'jira.batch.parents.adopts': 'Goes under {key}, which becomes its parent issue',
  'jira.batch.parents.keeps': 'Goes under {key}; keeps {current} for its other actions',
  'jira.batch.parents.replaces': 'Goes under {key}, which replaces {current}',
  'jira.batch.changeTarget': 'Change the target for this creation only',
  'jira.batch.previewHeading': 'What will be sent to Jira',
  'jira.batch.previewSummary': 'Summary',
  'jira.batch.previewDescription': 'Description',
  // Whom the issue is assigned to in Jira: the action's assignee's Jira user.
  'jira.batch.previewAssignee': 'Assignee in Jira',
  'jira.batch.previewAssigneeNone': 'Nobody: {name} has no Jira user in Settings → Jira, and no email address to find one',
  // Checked in Jira before anything is created (51.0): the assignee's Jira
  // user stored in Settings → Jira, else the account with their address.
  'jira.batch.assignee.checking': 'Checking in Jira…',
  'jira.batch.assignee.byAddress': '{user}, found in Jira by the address {email}',
  'jira.batch.assignee.notAssignable': 'Nobody: Jira does not let {user} be assigned issues in {project}',
  'jira.batch.assignee.notFound': 'Nobody: no Jira account has the address of {name} ({email})',
  'jira.batch.assignee.ambiguous': 'Nobody: several Jira accounts have the address of {name} ({email})',
  'jira.batch.assignee.unchecked': '{name}: not checked, Jira did not answer. The issue is assigned once created if Jira accepts it.',
  'jira.batch.assignee.waitingTarget': '{name}: checked in Jira once the target is complete',
  'jira.batch.assignee.problems_one': '{count} issue will be created without an assignee in Jira: its line “Assignee in Jira” says why.',
  'jira.batch.assignee.problems_other': '{count} issues will be created without an assignee in Jira: their line “Assignee in Jira” says why.',
  'jira.batch.assignee.fix': 'To assign them, choose each member’s Jira user in Settings → Jira, or assign the issues in Jira once created.',
  'jira.batch.assignee.checkingAll': 'Checking the assignees in Jira…',
  'jira.batch.confirm_one': 'Create {count} issue',
  'jira.batch.confirm_other': 'Create {count} issues',
  'jira.batch.progress': 'Creating: {done} of {total} sent…',
  'jira.batch.result.created_one': '{count} issue created',
  'jira.batch.result.created_other': '{count} issues created',
  'jira.batch.result.alreadyLinked_one': '{count} action was already in Jira',
  'jira.batch.result.alreadyLinked_other': '{count} actions were already in Jira',
  'jira.batch.result.notSaved_one': '{count} issue created, but its link could not be saved',
  'jira.batch.result.notSaved_other': '{count} issues created, but their links could not be saved',
  'jira.batch.result.refused_one': '{count} refused by Jira',
  'jira.batch.result.refused_other': '{count} refused by Jira',
  'jira.batch.result.noText_one': '{count} action has no text, so it cannot be created in Jira',
  'jira.batch.result.noText_other': '{count} actions have no text, so they cannot be created in Jira',
  'jira.batch.result.skipped_one': '{count} skipped: closed, not saved yet or being created elsewhere',
  'jira.batch.result.skipped_other': '{count} skipped: closed, not saved yet or being created elsewhere',
  'jira.batch.result.uncertain_one': '{count} may already be in Jira: check it before creating it again',
  'jira.batch.result.uncertain_other': '{count} may already be in Jira: check them before creating them again',
  'jira.batch.result.notSent_one': '{count} not sent',
  'jira.batch.result.notSent_other': '{count} not sent',
  'jira.batch.result.unknown_one': '{count} outcome unknown: check Jira before retrying',
  'jira.batch.result.unknown_other': '{count} outcomes unknown: check Jira before retrying',
  'jira.batch.result.notAssigned_one': '{count} issue not assigned in Jira',
  'jira.batch.result.notAssigned_other': '{count} issues not assigned in Jira',
  'jira.batch.result.notPlaced_one': '{count} issue not placed on the board',
  'jira.batch.result.notPlaced_other': '{count} issues not placed on the board',
  'jira.batch.result.parentUncertain_one': '{count} not sent: its parent issue may already be in Jira',
  'jira.batch.result.parentUncertain_other': '{count} not sent: their parent issue may already be in Jira',
  'jira.batch.result.parentRefused_one': '{count} not sent: Jira refused its parent issue',
  'jira.batch.result.parentRefused_other': '{count} not sent: Jira refused their parent issue',
  'jira.batch.result.parentsCreated_one': '{count} parent issue created',
  'jira.batch.result.parentsCreated_other': '{count} parent issues created',
  'jira.batch.result.parentsNotSaved_one': '{count} parent issue created, but not saved here',
  'jira.batch.result.parentsNotSaved_other': '{count} parent issues created, but not saved here',
  // What became of each parent issue, beside its retrospective, health check
  // or the team dashboard.
  'jira.batch.parentResult.created': 'Parent issue created:',
  'jira.batch.parentResult.adopted': '{key} is now its parent issue.',
  'jira.batch.parentResult.uncertain': 'Its parent issue may already be in Jira: check it before sending its actions again.',
  'jira.batch.parentResult.inProgress': 'Its parent issue is being created from another window: send its actions again in a moment.',
  'jira.batch.parentResult.refused': 'Jira refused its parent issue:',
  'jira.batch.parentResult.refusedNoMessage': 'Jira refused its parent issue.',
  'jira.batch.parentResult.notSaved':
    '{key} was created as its parent issue, but could not be saved here: enter it as the parent issue next time.',
  'jira.batch.resultsHeading': 'Result',
  'jira.batch.outcomeUnknown':
    'The answer from the server was lost, so some actions may have been created in Jira. Check Jira before creating them again.',
  'jira.batch.rateLimited_one': 'Jira asks to wait {count} second before creating more issues.',
  'jira.batch.rateLimited_other': 'Jira asks to wait {count} seconds before creating more issues.',
  'jira.batch.rateLimitedNoDelay': 'Jira asks to wait before creating more issues.',
  'jira.batch.close': 'Close',

  // What followed a creation: its assignee and its place on the team's board.
  // Said beside the issue's key, in the dialog and by one action's control.
  'jira.followUp.assigned': 'Assigned to {name}',
  'jira.followUp.notAssignedRefused': 'Not assigned: Jira refused it:',
  'jira.followUp.notAssignedRefusedNoMessage': 'Not assigned: Jira refused it.',
  'jira.followUp.notAssignedFailed': 'Not assigned: Jira did not answer. Check the issue in Jira.',
  'jira.followUp.notAssignedNotAttempted': 'Not assigned: there was no time left. Assign it in Jira.',
  'jira.followUp.notAssignedNoUser': 'Not assigned: no Jira account has its assignee’s email address.',
  'jira.followUp.notAssignedAmbiguous': 'Not assigned: several Jira accounts have its assignee’s email address. Choose their Jira user in Settings → Jira.',
  'jira.followUp.placedSprint': 'In the sprint {sprint}',
  'jira.followUp.placedColumn': 'In the column {column}',
  'jira.followUp.noSprint': 'In the backlog: the board has no active or planned sprint.',
  'jira.followUp.noTransition': 'Not moved to the column: its workflow does not lead there.',
  'jira.followUp.notPlacedRefused': 'Not placed on the board: Jira refused it:',
  'jira.followUp.notPlacedRefusedNoMessage': 'Not placed on the board: Jira refused it.',
  'jira.followUp.notPlacedFailed': 'Not placed on the board: Jira did not answer. Check the issue in Jira.',
  'jira.followUp.notPlacedNotAttempted': 'Not placed on the board: there was no time left. Place it in Jira.',
  'jira.batch.cancel': 'Cancel',

  // The Jira card of the Dashboard settings
  'jira.settings.title': 'Jira',
  'jira.settings.description':
    'Create this team’s actions in Jira. The token belongs to the team: anyone signed in to the team can create issues with it through RetroGemini, so a technical account is best.',
  'jira.settings.disabled':
    'Jira is not turned on for this server. Your administrator can turn it on in the administration console.',
  'jira.settings.disabledTokenStored': 'A Jira token is still stored for this team.',
  // The token check got a 404 from Jira's serverInfo or myself: the server's
  // configured address does not reach the REST API (a missing context path).
  'jira.settings.notFound':
    'Jira did not answer at the address this server is configured with. Ask your administrator to check the Jira base URL.',
  'jira.settings.tokenLabel': 'Jira access token',
  'jira.settings.emailLabel': 'Email (Jira Cloud only)',
  'jira.settings.tokenHelp':
    'On Jira Data Center or Server, create a personal access token in your Jira profile and leave the email empty. On Jira Cloud, enter the account’s email and a classic API token, not one “with scopes”; Cloud API tokens expire within a year.',
  'jira.settings.writeOnly': 'Once saved, the token is never shown again, not even in part.',
  'jira.settings.tokenRequired': 'Enter the token first.',
  // The status could not be read (an expired session, the network): never
  // "Jira is off", which would send the facilitator to the administrator.
  'jira.settings.loadFailed': 'The team’s Jira settings could not be read. Try again in a moment.',
  'jira.settings.retry': 'Try again',
  'jira.settings.connected': 'Connected to Jira as {name}, set on {date}',
  'jira.settings.connectedNoName': 'Connected to Jira, set on {date}',
  'jira.settings.deployment.Cloud': 'Jira Cloud',
  'jira.settings.deployment.Server': 'Jira Data Center or Server',
  'jira.settings.noToken': 'No token saved yet.',
  'jira.settings.addressChanged': 'The Jira address changed after this token was saved. Enter the token again.',
  'jira.settings.unreadable': 'This server can no longer read the saved token. Enter it again.',
  'jira.settings.refused': 'Jira refused this token on {date}. Replace it.',
  'jira.settings.save': 'Save the token',
  'jira.settings.saving': 'Checking with Jira…',
  'jira.settings.saved': 'Token saved',
  'jira.settings.replace': 'Replace the token',
  'jira.settings.remove': 'Remove the token',
  'jira.settings.removeConfirm':
    'Remove the team’s Jira token? Nobody in the team can create issues until a new one is saved.',
  'jira.settings.removed': 'Token removed',
  'jira.settings.cancel': 'Cancel',

  // Where issues are created: shared by the settings card and the batch dialog.
  'jira.target.title': 'Where issues are created',
  'jira.target.mode': 'Create as',
  'jira.target.modeProject': 'Project',
  'jira.target.modeParent': 'Sub-tasks of an issue',
  'jira.target.modeSessionParent': 'Sub-tasks of a new issue per retrospective or health check',
  'jira.target.modeSessionParentHint':
    'RetroGemini creates one issue in this project for each retrospective or health check, the first time one of its actions is sent, and creates its actions as sub-tasks of it. Actions added on the team dashboard go under one issue for the whole team.',
  'jira.target.projectKey': 'Project key',
  'jira.target.projectKeyPlaceholder': 'TEAM',
  'jira.target.projectKeyInvalid': 'Enter a project key in capital letters, such as TEAM.',
  'jira.target.parentKey': 'Parent issue key',
  'jira.target.parentKeyPlaceholder': 'TEAM-123',
  'jira.target.parentKeyInvalid': 'Enter an issue key such as TEAM-123.',
  'jira.target.issueType': 'Issue type',
  'jira.target.issueTypeHint': 'The list comes from Jira, read with the team’s token.',
  'jira.target.subtaskTypeHint': 'Sub-task types of the parent issue’s project, read from Jira with the team’s token.',
  'jira.target.parentIssueType': 'Type of the parent issue',
  'jira.target.parentIssueTypeHint':
    'Created once per retrospective or health check. Jira refuses a type that cannot hold sub-tasks or that requires other fields.',
  'jira.target.subtaskType': 'Sub-task type',
  'jira.target.subtaskTypeHintProject': 'One sub-task per action. The list comes from Jira, read with the team’s token.',
  'jira.target.noSubtaskTypes': 'This project offers no sub-task type.',
  'jira.target.subtaskTypesUnavailable':
    'The sub-task types could not be read yet: the server is being updated. Try again in a moment.',
  'jira.target.chooseType': 'Choose an issue type',
  'jira.target.loadTypes': 'Load the issue types',
  'jira.target.loadingTypes': 'Loading the issue types…',
  'jira.target.noTypes': 'Jira offers no issue type here.',
  'jira.target.labels': 'Labels',
  'jira.target.labelsHint': 'Separated by spaces or commas, at most 10. Leave empty for none.',
  'jira.target.labelsInvalid': 'Labels cannot be longer than 255 characters, and at most 10 are allowed.',
  'jira.target.save': 'Save the target',
  'jira.target.saved': 'Target saved',
  'jira.target.clear': 'Clear the target',
  'jira.target.cleared': 'Target cleared',
  'jira.target.none': 'No target chosen yet.',

  // The team's board, in the target form: where each issue goes once created.
  'jira.target.board.label': 'Board (optional)',
  'jira.target.board.placeholder': '42',
  'jira.target.board.hint':
    'The number at the end of the board’s address in Jira (rapidView=42, or /boards/42). Each issue created is placed on it: in the current sprint of a Scrum board, in the column you choose on a Kanban board. Leave empty to leave the issues where Jira puts them.',
  'jira.target.board.invalid': 'Enter the board’s number, such as 42.',
  'jira.target.board.reading': 'Reading the board…',
  'jira.target.board.read': 'Read the board',
  'jira.target.board.scrumActive': 'Scrum board {name}: each issue goes into the active sprint, {sprint}.',
  'jira.target.board.scrumFuture': 'Scrum board {name}: no sprint is active, so each issue goes into the next one, {sprint}.',
  'jira.target.board.scrumNone':
    'Scrum board {name}: it has no active or planned sprint, so the issues stay in the backlog until one is planned.',
  'jira.target.board.scrumStored': 'Scrum board {name}: each issue goes into the active sprint, else the next one.',
  'jira.target.board.kanban': 'Kanban board {name}: each issue goes to the column chosen below.',
  'jira.target.board.subtasksScrum':
    'A sub-task goes wherever its parent issue is: the issue created for each retrospective or health check goes into the sprint, its sub-tasks with it.',
  'jira.target.board.subtasksScrumParent':
    'A sub-task goes wherever its parent issue is: on a Scrum board, RetroGemini moves nothing in this mode.',
  'jira.target.board.column': 'Column',
  'jira.target.board.chooseColumn': 'Choose a column',
  'jira.target.board.columnHint': 'RetroGemini moves each issue there through its workflow, right after creating it.',
  'jira.target.board.columnGone': 'Kanban board {name}: the column {column} is no longer on it. Choose the column each issue goes to.',
  'jira.target.board.noColumns': 'No column of this board has a status, so no issue can be moved there.',

  // Whom each member's issues are assigned to, in the settings card. Each
  // button's accessible name starts with its visible text and names the member.
  'jira.users.title': 'Assignees in Jira',
  'jira.users.description':
    'An action’s issue is assigned in Jira to its assignee: to the Jira user entered here for that member, or else to the Jira account with the member’s email address. Jira finds the user with the team’s token, from a login, an email or a name.',
  'jira.users.none': 'No Jira user',
  'jira.users.linkedLogin': '{user} ({login})',
  'jira.users.inputLabel': 'Jira user of {name}',
  'jira.users.placeholder': 'Login or email',
  'jira.users.save': 'Save',
  'jira.users.saveLabel': 'Save, Jira user of {name}',
  'jira.users.change': 'Change',
  'jira.users.changeLabel': 'Change, Jira user of {name}',
  'jira.users.remove': 'Remove',
  'jira.users.removeLabel': 'Remove, Jira user of {name}',
  'jira.users.cancel': 'Cancel',
  'jira.users.cancelLabel': 'Cancel, Jira user of {name}',
  'jira.users.finding': 'Looking for the user in Jira…',
  'jira.users.loginRequired': 'Enter a login, an email or a name first.',
  'jira.users.saved': 'The issues of {member} are now assigned to {user} in Jira.',
  // 51.0: an issue still goes to the account with the member's address.
  'jira.users.removed': '{member} has no Jira user anymore: their issues go to the Jira account with their email address, if there is one.',
};

export default jira;
