// English messages for the "admin" namespace (the super-admin console shell: header, info message, settings, tab bar, shared notices). Every key starts
// with "admin.". English is the source language: keep this text identical to
// what the console rendered before it was translated.
//
// The console's rate-limit notice reuses `login.superAdmin.tooManyAttempts*`:
// it is the same sentence for the same limiter family, and a second copy could
// only drift.
const admin = {
  // Header
  'admin.header.title': 'Super Admin Dashboard',
  'admin.header.subtitle': 'Manage all teams and recovery emails',
  'admin.header.exit': 'Exit Admin Mode',

  // Shared by several blocks and tabs
  'admin.saving': 'Saving...',
  'admin.refresh': 'Refresh',
  'admin.actions': 'Actions',
  'admin.notice.sessionExpired': 'Super admin session expired. Please log in again.',
  'admin.notice.downloadBackupFailed': 'Failed to download backup',

  // Info message
  'admin.info.title': 'Info Message',
  'admin.info.description':
    'Display an important announcement visible on the team selection page and team dashboards. Leave empty to hide the message.',
  'admin.info.placeholder': 'e.g., Scheduled maintenance on Sunday from 2-4 AM...',
  'admin.info.preview': 'Preview:',
  'admin.info.save': 'Save Message',
  'admin.info.saveFailed': 'Failed to save info message',
  'admin.info.saved': 'Info message updated successfully',
  // The stored banner could not be read: Save waits for it (InfoMessageCard).
  'admin.info.loadFailed': 'The info message could not be read. Nothing was changed; try again.',
  'admin.info.retry': 'Try again',

  // Feedback notifications
  'admin.notifications.title': 'Feedback Notifications',
  'admin.notifications.description':
    'Configure email notifications when users submit feedback (bug reports or feature requests). Requires SMTP to be configured on the server.',
  'admin.notifications.emailLabel': 'Admin Email Address',
  'admin.notifications.emailPlaceholder': 'admin@example.com',
  'admin.notifications.emailHint': 'Leave empty to disable email notifications for new feedback.',
  'admin.notifications.saveEmail': 'Save Email',
  'admin.notifications.saveEmailFailed': 'Failed to save admin email',
  'admin.notifications.emailSaved': 'Admin email updated successfully',
  'admin.notifications.emailInvalid': 'Enter one valid email address, or leave the field empty to turn notifications off',
  'admin.notifications.newTeamTitle': 'New Team Notification',
  'admin.notifications.newTeamDescription':
    'Receive an email when a new team is created. Requires an admin email and SMTP to be configured.',
  'admin.notifications.newTeamNeedsEmail': 'Set an admin email first',
  'admin.notifications.newTeamEnabled': 'New team notifications enabled',
  'admin.notifications.newTeamDisabled': 'New team notifications disabled',
  'admin.notifications.newTeamFailed': 'Failed to update notification setting',
  // The stored settings could not be read: the card waits for them (AdminNotificationsCard).
  'admin.notifications.loadFailed': 'The notification settings could not be read. Nothing was changed; try again.',
  'admin.notifications.retry': 'Try again',

  // AI assistant
  'admin.ai.title': 'AI Assistant',
  'admin.ai.description':
    'Connect an OpenAI-compatible LLM to enable automatic group title suggestions, retrospective summary generation and the AI analysis of actions: each action added to a retrospective or health check is sent to the LLM with its topic as soon as it is added, unless the facilitator turns the analysis off for the session, and its author or the facilitator can ask for a rewording.',
  'admin.ai.apiUrlLabel': 'API URL',
  'admin.ai.apiUrlPlaceholder': 'https://api.openai.com/v1',
  'admin.ai.apiUrlHint': 'Base URL of the OpenAI-compatible API (e.g. https://api.openai.com/v1)',
  'admin.ai.apiKeyLabel': 'API Key',
  'admin.ai.apiKeyPlaceholder': 'sk-... (leave empty if not required)',
  'admin.ai.apiKeyHint':
    'Optional. Required for services like OpenAI. Leave empty if your LLM does not require authentication.',
  'admin.ai.modelLabel': 'Model',
  'admin.ai.modelPlaceholder': 'e.g. gpt-4o-mini (optional)',
  'admin.ai.modelHint': 'Optional model name. Some endpoints require it, others auto-select.',
  'admin.ai.selfSignedTitle': 'Allow Self-Signed Certificates',
  'admin.ai.selfSignedDescription':
    'Enable this for internal servers with self-signed or corporate TLS certificates.',
  'admin.ai.testing': 'Testing...',
  'admin.ai.test': 'Test Connection',
  'admin.ai.save': 'Save Settings',
  'admin.ai.saveFailed': 'Failed to save AI settings',
  'admin.ai.saved': 'AI settings updated successfully',
  'admin.ai.testSucceeded': 'Connection successful. Response: "{response}"',
  // The stored settings could not be read: Save and Test stay unavailable, as
  // on the Jira card.
  'admin.ai.loadFailed': 'The AI settings could not be read. Nothing was changed; try again.',
  'admin.ai.retry': 'Try again',
  // The key is write-only: a saved key is said in words, never shown.
  'admin.ai.keySaved': 'A key is saved. It is never shown again.',
  'admin.ai.replaceKey': 'Replace the key',
  'admin.ai.removeKey': 'Remove the key',
  'admin.ai.keepKey': 'Keep the saved key',
  'admin.ai.keyReplaceHint': 'The new key replaces the saved one when you save the settings.',
  'admin.ai.keyRemoveHint': 'The saved key is removed when you save the settings.',
  'admin.ai.keyMovedWarning':
    'The address now points to another server, and the saved key is never sent to another server: enter that server’s key, or remove the saved one.',
  'admin.ai.urlInvalid':
    'Enter the base URL of the API, starting with http:// or https://, with no spaces, no user name or password, and no query string or fragment.',
  'admin.ai.keyInvalid': 'A key holds visible characters only, with no spaces.',
  'admin.ai.keyEmpty': 'Enter the new key, or keep the saved one.',
  'admin.ai.keyRequired': 'The saved key belongs to another server. Enter the key for this address, or remove the saved key.',
  // A pod of the previous release answered during a rolling update.
  'admin.ai.serverUpdating':
    'The server is being updated and cannot save the AI settings yet. Nothing was changed; try again in a moment.',

  // Jira: the deployment's one Jira. Teams enter their own token in their
  // settings (`jira.settings.*`). The address is "Jira base URL", never
  // "API URL": it is the address people open Jira at, and the REST paths are
  // added by the server.
  'admin.jira.title': 'Jira',
  'admin.jira.description':
    'Connect this server to one Jira (Data Center, Server or Cloud) so that teams can create their actions as Jira issues. Each team then saves its own access token in its settings.',
  'admin.jira.enable': 'Enable Jira',
  'admin.jira.baseUrlLabel': 'Jira base URL',
  'admin.jira.baseUrlPlaceholder': 'https://jira.example.org',
  'admin.jira.baseUrlHint':
    'The address people open Jira at, with its context path if it has one (https://example.org/jira). It must start with https://, except on localhost.',
  'admin.jira.selfSignedTitle': 'Allow self-signed certificates',
  'admin.jira.selfSignedDescription':
    'Turns off the certificate check on every call to Jira, and every team’s token travels on those calls. Prefer giving the server your internal certificate authority with NODE_EXTRA_CA_CERTS.',
  'admin.jira.testHint': 'The test calls Jira without any token and saves nothing.',
  'admin.jira.testing': 'Testing…',
  'admin.jira.test': 'Test',
  'admin.jira.save': 'Save the Jira settings',
  'admin.jira.saved': 'Jira settings saved',
  'admin.jira.saveFailed': 'Failed to save the Jira settings',
  // The stored settings could not be read: Save stays unavailable, since it
  // would write the form's defaults over settings nobody saw.
  'admin.jira.loadFailed': 'The Jira settings could not be read. Nothing was changed; try again.',
  'admin.jira.retry': 'Try again',
  'admin.jira.addressChangeWarning':
    'Changing the address makes every team enter its Jira token again: a token is only ever sent to the address it was checked against.',
  // The confirmation Save asks for when the address changes (JiraSettingsCard).
  'admin.jira.addressDialog.title': 'Change the Jira address?',
  'admin.jira.addressDialog.body': 'Every team will have to enter its Jira token again.',
  'admin.jira.addressDialog.confirm': 'Change the address',
  'admin.jira.testSucceeded': 'Jira answered: version {version}, {deployment}.',
  'admin.jira.deployment.Cloud': 'Jira Cloud',
  'admin.jira.deployment.Server': 'Jira Data Center or Server',
  'admin.jira.testFailed': 'The test failed: {error}',
  'admin.jira.testStatus': 'Jira answered with HTTP status {status}.',
  // What the anonymous test's own failures say about the address tested.
  'admin.jira.testNotFound': 'No Jira REST API answers at this address. Check its context path (for example /jira).',
  'admin.jira.testAuthRequired':
    'This address asks for a sign-in before it answers, so the test, which sends no token, cannot tell whether Jira is there. Each team’s token is checked when it is saved.',
  'admin.jira.testForbidden':
    'This address refuses requests that carry no sign-in, so the test, which sends no token, cannot tell whether Jira is there. Each team’s token is checked when it is saved.',
  // The test route itself failed (an older pod during a rollout, a gateway):
  // Jira may not have been called, so nothing here names it.
  'admin.jira.testUnavailable': 'The server could not run the test. Try again in a moment.',
  'admin.jira.testTls':
    'This server does not trust Jira’s certificate. Give it your internal certificate authority with NODE_EXTRA_CA_CERTS; allowing self-signed certificates is the last resort.',
  'admin.jira.testNetwork':
    'This server could not connect to the address. Check the host name, and the server’s outbound access: its proxy (NODE_USE_ENV_PROXY, HTTPS_PROXY) and, for a Jira inside the network, NO_PROXY.',
  'admin.jira.testTimeout': 'Jira did not answer in time. Check the address, and that Jira is running.',
  'admin.jira.testCode': 'Code: {code}',
  'admin.jira.testRedirect': 'Jira redirects to {location}: enter that address instead.',
  'admin.jira.testMessages': 'Jira’s message: {messages}',

  // Full data archive (download and upload)
  'admin.data.title': 'Backup Data',
  'admin.data.description': 'Download a full archive of every team and its data, for local recovery or migration.',
  'admin.data.preparing': 'Preparing Backup...',
  'admin.data.download': 'Download Backup',
  'admin.data.downloadUnavailable': 'This server cannot produce the backup download.',
  'admin.data.generateFailed': 'Failed to generate backup.',
  'admin.data.downloaded': 'Backup downloaded successfully',
  'admin.data.restoreTitle': 'Restore Data',
  'admin.data.restoreDescription':
    'Upload a previously downloaded {extension} backup archive to restore all data. To restore only some teams, import the file in the Backups tab instead.',
  'admin.data.fileLabel': 'Backup file to restore',
  'admin.data.restoreWarningLabel': 'Warning:',
  'admin.data.restoreWarning':
    '{warning} Restoring a backup will overwrite the current data. Download a backup first if you might need to roll back.',
  'admin.data.restoring': 'Restoring...',
  'admin.data.upload': 'Upload & Restore',
  'admin.data.selectArchive': 'Please select a backup archive to upload.',
  'admin.data.restoreFailed': 'Failed to restore backup.',
  'admin.data.restored': 'Backup restored successfully. Refresh the page to load updated data.',
  // The confirmation the whole-store restore asks for before it uploads.
  'admin.data.confirmTitle': 'Replace all data with this file?',
  'admin.data.confirmBody':
    'Every team, its sessions and its settings, and every session in progress, are replaced by the content of {file}.',
  'admin.data.confirmSnapshot':
    'A protected snapshot of the current data is taken first: it stays in the Backups tab until you delete it.',
  'admin.data.confirm': 'Replace all data',

  // Tab bar
  'admin.tabs.teams': 'Teams ({count})',
  'admin.tabs.feedbacks': 'Feedback ({count})',
  'admin.tabs.live': 'Live Sessions',
  'admin.tabs.logs': 'Server Logs',
  'admin.tabs.backups': 'Backups',
};

export default admin;
