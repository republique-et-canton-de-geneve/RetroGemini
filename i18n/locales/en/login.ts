// English messages for the "login" namespace. Every key starts with "login.".
// English is the source language: keep this text identical to what the
// component rendered before it was translated.
const login = {
  'login.brand.tagline': 'Collaborative retrospectives that help your team grow, improve, and celebrate together.',
  'login.genericError': 'An error occurred',
  // Why the login screen came up by itself: the team's password was changed
  // and every session opened before was signed out (decision D3b).
  'login.notice.sessionRevoked':
    'The team password was changed, so you were signed out. Log in with the new password, or ask the facilitator for a new invitation link.',
  // A participant joined (or came back to) a team where there is nothing to
  // join: no health check in progress and no retrospective at all.
  'login.notice.nothingToJoin':
    'There is nothing to join in {teamName} yet: no retrospective or health check is in progress. Open the invitation link again once the facilitator has started one.',
  'login.emailPlaceholder': 'your@email.com',

  // Team picker
  'login.list.title': 'Your Teams',
  'login.list.newTeam': '+ New Team',
  'login.list.loading': 'Loading teams...',
  'login.list.loadFailed': 'The team list could not be loaded.',
  'login.list.retry': 'Try again',
  'login.list.empty': 'No teams found. Create one to get started!',
  'login.list.searchPlaceholder': 'Search teams...',
  'login.list.clearSearch': 'Clear search',
  // A search that matches no team, in the status under the field.
  'login.list.noMatch': 'No team matches "{query}".',
  'login.list.favorites': 'Favorites',
  // The teams this browser opened last, listed under the favourites.
  'login.list.recent': 'Recently opened',
  'login.list.allTeams': 'All Teams',
  'login.list.addFavorite': 'Add {teamName} to favorites',
  'login.list.removeFavorite': 'Remove {teamName} from favorites',
  // A team of the list linked to the signed-in account (single sign-on): it
  // opens without its password, from the favourites as from every other list.
  'login.list.linked': 'Opens with your account',
  // English printed the plural even for 1 ("1 members", "1 weeks ago") until
  // these strings moved into the dictionary; the `_one` forms now read as
  // singular in both languages.
  'login.list.memberCount_one': '{count} member',
  'login.list.memberCount_other': '{count} members',
  'login.list.lastActive': 'Last active: {when}',
  'login.list.lastConnection.never': 'Never',
  'login.list.lastConnection.justNow': 'Just now',
  'login.list.lastConnection.today': 'Today',
  'login.list.lastConnection.yesterday': 'Yesterday',
  'login.list.lastConnection.daysAgo': '{count} days ago',
  'login.list.lastConnection.weeksAgo_one': '{count} week ago',
  'login.list.lastConnection.weeksAgo_other': '{count} weeks ago',
  'login.list.lastConnection.monthsAgo_one': '{count} month ago',
  'login.list.lastConnection.monthsAgo_other': '{count} months ago',
  'login.list.lastConnection.yearsAgo_one': '{count} year ago',
  'login.list.lastConnection.yearsAgo_other': '{count} years ago',

  // Super admin entry
  'login.superAdmin.access': 'Super Admin Access',
  'login.superAdmin.title': 'Super Admin Login',
  'login.superAdmin.subtitle': 'Enter the super admin password to manage all teams',
  'login.superAdmin.passwordLabel': 'Super Admin Password',
  'login.superAdmin.submit': 'Access Admin Panel',
  'login.superAdmin.envHint': 'Set SUPER_ADMIN_PASSWORD environment variable on the server to enable this feature',
  'login.superAdmin.notConfigured': 'Super admin not configured on this server',
  'login.superAdmin.tooManyAttemptsRetryIn': 'Too many attempts. Try again in {retryAfter}.',
  'login.superAdmin.tooManyAttemptsLater': 'Too many attempts. Try again later.',
  'login.superAdmin.invalidPassword': 'Invalid super admin password',
  'login.superAdmin.authFailed': 'Failed to authenticate',

  // Create team
  'login.create.title': 'Create New Team',
  'login.create.nameLabel': 'Team Name',
  'login.create.namePlaceholder': 'e.g. Design Team',
  'login.create.passwordLabel': 'Create Password',
  'login.create.emailLabel': 'Recovery Email',
  'login.create.emailHint': 'Required: the only way to reset your password if you forget it',
  'login.create.submit': 'Create & Join',

  // Team login
  'login.signIn.title': 'Login to {teamName}',
  'login.signIn.subtitle': 'Enter the team password to continue.',
  'login.signIn.passwordLabel': 'Password',
  'login.signIn.submit': 'Enter Workspace',
  'login.signIn.forgotPassword': 'Forgot password?',

  // Guest join (invite link)
  'login.join.title': 'Join {teamName}',
  // The invite import failed, and its "Try again" button (login.list.retry)
  // is running a new attempt.
  'login.join.retrying': 'Trying again...',
  'login.join.subtitleSelect': 'Select your name from the list or add a new one',
  'login.join.subtitleNew': 'Enter your name to join',
  'login.join.pickerLabelNoEmail': 'Select a member without an email',
  'login.join.pickerLabel': 'Select Your Name',
  'login.join.linkEmailHint': 'If you already joined without an email, select your name to link this address to your profile.',
  'login.join.role.participant': 'participant',
  'login.join.role.facilitator': 'facilitator',
  'login.join.noEmailOnFile': 'No email on file',
  'login.join.or': 'OR',
  'login.join.notInList': "+ I'm not in the list",
  'login.join.joiningAs': 'Joining as {email}',
  'login.join.continue': 'Continue',
  'login.join.backToList': 'Back to member list',
  'login.join.nameLabel': 'Your Name',
  'login.join.namePlaceholder': 'e.g. John Doe',
  'login.join.recognized': 'We recognized you from a previous session. Your name was kept for consistency.',
  'login.join.submit': 'Join Retrospective',
  'login.join.footer': 'You will join as a participant',
  'login.join.selectMemberRequired': 'Please select a member from the list or choose to enter a new name.',
  'login.join.nameRequired': 'Please enter your name',

  // Forgot password
  'login.forgot.title': 'Forgot Password',
  'login.forgot.subtitle': 'Enter the recovery email for team {teamName}',
  'login.forgot.emailLabel': 'Recovery Email',
  'login.forgot.submit': 'Send Reset Link',
  'login.forgot.footer': 'An email will be sent with a link to reset your password',

  // Reset password (link from the email)
  'login.reset.title': 'Reset Password',
  'login.reset.subtitle': 'Enter your new password',
  'login.reset.newPasswordLabel': 'New Password',
  'login.reset.submit': 'Reset Password',
  'login.reset.invalidLink': 'The reset link is invalid or has expired',
  'login.reset.verifyThrottled': 'Too many password reset attempts from this network. Please wait a few minutes, then open the link again.',
  'login.reset.missingToken': 'Invalid reset link',
  'login.reset.success': 'Password updated for {teamName}. You can now log in.',

  // Single sign-on (docs/agents/sso.md), shown only when the server has it on.
  // {provider} is the operator's OIDC_PROVIDER_NAME ("SSO" by default).
  'login.sso.section': 'Single sign-on',
  'login.sso.signIn': 'Sign in with {provider}',
  'login.sso.signInHint':
    'Sign in once with your organization account, then open your invitation link or enter your team’s password: the team is added to your account and opens without them next time.',
  'login.sso.signedInAs': 'Signed in as {name}',
  'login.sso.signOut': 'Sign out',
  // The home page leaving for the provider on its own (OIDC_AUTO_LOGIN).
  'login.sso.autoSigningIn': 'Signing you in with {provider}…',
  'login.sso.yourTeams': 'Teams linked to your account',
  'login.sso.linkedCount_one': '{count} team linked to your account',
  'login.sso.linkedCount_other': '{count} teams linked to your account',
  'login.sso.noTeams':
    'No team is linked to your account yet. Open your invitation link, or choose your team below and enter its password once: it will appear here.',
  'login.sso.status.revoked':
    'The team password has changed. Enter the new password, or open a new invitation link, to link it again.',
  'login.sso.status.memberRemoved': 'You are no longer on this team’s member list.',
  'login.sso.unlink': 'Remove {teamName} from your account',
  'login.sso.enterFailed': 'This team could not be opened. Please try again.',
  'login.sso.unlinkFailed': 'The team could not be removed from your account. Please try again.',
  'login.sso.signOutFailed': 'You could not be signed out. Please try again.',
  // Shown on the password, creation and join screens while someone is signed in.
  'login.sso.willLink': 'Signed in as {name}: this team will be linked to your account.',
  // The join screen of an invitation link, nobody signed in.
  'login.sso.joinSignIn': 'Sign in with {provider} to find this team again next time',
  // Why a sign-in came back without one (the `reason` of `?sso=error`).
  'login.sso.error.denied': 'The sign-in was cancelled.',
  'login.sso.error.expired': 'The sign-in took too long or was started in another window. Please sign in again.',
  'login.sso.error.unavailable':
    'The sign-in service cannot be reached right now. Please try again in a moment, or use your team’s password.',
  'login.sso.error.failed': 'The sign-in could not be completed. Please try again, or use your team’s password.',
  'login.sso.error.disabled': 'Single sign-on is not available on this server.',
};

export default login;
