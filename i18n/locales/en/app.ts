// English messages for the application shell (App.tsx). Every key starts with "app.".
const app = {
  'app.loadingWorkspace': 'Loading workspace…',
  'app.whatsNew': "What's New",
  'app.user': 'User',
  'app.logoutTeam': 'Logout Team',
  // Shown beside it while someone is signed in with single sign-on: leaving
  // the team keeps that sign-in, this ends it.
  'app.signOutAccount': 'Sign out of your account',
  // Decision D3b: the team's password was changed elsewhere, above the
  // Dashboard (DashboardRevokedBanner).
  'app.sessionRevoked.banner':
    'The team password was changed, so nothing you do here is being saved any more. Copy anything you have not sent yet, then log in again with the new password.',
  'app.sessionRevoked.logInAgain': 'Log in again',
};

export default app;
