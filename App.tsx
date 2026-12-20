import { appFetch, appPath, localPath } from './services/publicPath';
import React, { useState, useEffect, useMemo, useCallback, useRef, useSyncExternalStore } from 'react';
import { Team, User, AppVersion, VersionAnnouncement, MemberAvatarChoice } from './types';
import { dataService, OPEN_SESSION_STORAGE_KEY } from './services/dataService';
import TeamLogin, { InviteData } from './components/TeamLogin';
import { forgetRecentTeams, rememberRecentTeam } from './components/login/recentTeams';
import Dashboard from './components/Dashboard';
import Session from './components/Session';
import HealthCheckSession from './components/HealthCheckSession';
import ErrorBoundary from './components/common/ErrorBoundary';
import SuperAdmin from './components/SuperAdmin';
import AnnouncementModal from './components/AnnouncementModal';
import AppHeader from './components/AppHeader';
import DashboardRevokedBanner from './components/dashboard/DashboardRevokedBanner';
import { useTranslation } from './i18n/I18nContext';
import { isSessionInProgress } from './utils/sessionStatus';
import { memberAvatar, memberAvatarId, mergeMemberAvatars } from './utils/avatars.js';
import { isSessionRevoked, newerToken, onSessionRevokedChange, onSessionTokenChanged } from './services/sessionRevocation';
import {
  leaveForEndSession,
  linkSsoTeam,
  refreshSso,
  sessionTokenVia,
  signOutSso,
  ssoLanding,
  SsoRequestError,
  useSso,
  type SsoEntry,
  type SsoErrorReason
} from './services/ssoService';
import type { Notice } from './i18n/notice';

const LAST_SEEN_VERSION_KEY = 'retro-last-seen-version';
// The waits before a single sign-on link that failed is asked again (see the
// link effect below): a pod restarts in seconds, a rolling update in minutes.
const SSO_LINK_RETRY_MS = [5_000, 30_000, 120_000];
// Shared with dataService, which patches the blob's teamPassword in place
// when the team password is rotated.
const STORAGE_KEY = OPEN_SESSION_STORAGE_KEY;
// A Dashboard entry within this long of a login, a creation, a restore or an
// invite join is served from the team that load just downloaded, once
// (`dataService.refreshFromServer`). Kept here rather than exported from
// dataService: App suites mock that module with a factory, and vitest throws
// on an export the factory does not define.
const DASHBOARD_REFRESH_MAX_AGE_MS = 5000;

// Module-level so useSyncExternalStore keeps one subscription for the life of
// the app (the same shape as useSessionRevoked).
const subscribeToRevocation = (onChange: () => void) => onSessionRevokedChange(() => onChange());

// The session token stored for `teamId` by any tab of this browser, or null.
const readStoredToken = (teamId: string | null | undefined): string | null => {
  if (!teamId) return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as { teamId?: unknown; sessionToken?: unknown } | null;
    return saved?.teamId === teamId && typeof saved.sessionToken === 'string' ? saved.sessionToken : null;
  } catch {
    return null;
  }
};

/**
 * Compare two version strings (e.g., "1.0" vs "1.1")
 * Returns: -1 if a < b, 0 if a === b, 1 if a > b
 */
const compareVersions = (a: string, b: string): number => {
  const partsA = a.split('.').map(Number);
  const partsB = b.split('.').map(Number);
  const maxLen = Math.max(partsA.length, partsB.length);

  for (let i = 0; i < maxLen; i++) {
    const numA = partsA[i] || 0;
    const numB = partsB[i] || 0;
    if (numA < numB) return -1;
    if (numA > numB) return 1;
  }
  return 0;
};

/**
 * Filter announcements to only show those newer than lastSeenVersion
 */
const getNewAnnouncements = (
  announcements: VersionAnnouncement[],
  lastSeenVersion: string | null
): VersionAnnouncement[] => {
  if (!lastSeenVersion) {
    // First time user - show all announcements (latest first)
    return announcements;
  }

  return announcements.filter(a => compareVersions(a.version, lastSeenVersion) > 0);
};

const App: React.FC = () => {
  const { t } = useTranslation();
  // Decision D3b: bumped when the team session token changes (the password
  // change made here, or a token adopted from another tab), so the effect that
  // persists the open session stores the new one. Without it the facilitator
  // who changed the password would be signed out by the next reload, since the
  // old token would still be the stored one. The re-render also refreshes the
  // token the Dashboard hands its feedback board.
  const [tokenVersion, setTokenVersion] = useState(0);
  useEffect(() => onSessionTokenChanged(() => setTokenVersion((version) => version + 1)), []);
  // Why the login screen is shown, when it was not the user's choice: the
  // team's password was changed (a key, never a sentence — see i18n/notice.ts).
  const [signedOutNotice, setSignedOutNotice] = useState<Notice>(null);
  // Counts the sign-outs of this page life: the ref at once, the state from
  // the render that shows the sign-out. The saved session is restored on a
  // page load, never after a sign-out: a sign-out that keeps another tab's
  // newer saved session (decision D3b) would otherwise be undone at once by
  // the restore below, and a revoked session would sign out and back in for
  // ever. The state tells the effect that saves the open session whether its
  // commit was rendered before the latest sign-out.
  const signOutsRef = useRef(0);
  const [signOuts, setSignOuts] = useState(0);
  // Decision D3b: whether this client's team session was revoked, for the
  // banner above the Dashboard.
  const sessionRevoked = useSyncExternalStore(subscribeToRevocation, isSessionRevoked, isSessionRevoked);
  const [currentTeam, setCurrentTeam] = useState<Team | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [view, setView] = useState<'LOGIN' | 'DASHBOARD' | 'SESSION' | 'HEALTH_CHECK' | 'SUPER_ADMIN'>('LOGIN');
  const [superAdminToken, setSuperAdminToken] = useState<string | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [activeHealthCheckId, setActiveHealthCheckId] = useState<string | null>(null);
  const [inviteData, setInviteData] = useState<InviteData | null>(null);
  const [pendingSessionId, setPendingSessionId] = useState<string | null>(null);
  const [pendingHealthCheckId, setPendingHealthCheckId] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  // Whether the saved team session and the saved console session have been
  // tried: until both are, the login screen is not the home page yet, and the
  // automatic sign-in (OIDC_AUTO_LOGIN) waits, or it would leave for the
  // provider in front of a team a reload was about to open.
  const [teamRestoreSettled, setTeamRestoreSettled] = useState(false);
  const [consoleRestoreSettled, setConsoleRestoreSettled] = useState(false);
  const [dashboardTab, setDashboardTab] = useState<'ACTIONS' | 'RETROS' | 'HEALTH_CHECKS' | 'MEMBERS' | 'SETTINGS'>('ACTIONS');

  // Single sign-on (docs/agents/sso.md). `ssoLanding` reads a return from the
  // provider once per page load (`?sso=`), with the invitation the join screen
  // remembered across it; the snapshot says whether it is on and who is
  // signed in. Off, none of what follows does anything.
  const [ssoReturn] = useState(() => ssoLanding());
  const [ssoError, setSsoError] = useState<SsoErrorReason | null>(ssoReturn?.kind === 'error' ? ssoReturn.reason : null);
  const sso = useSso();
  const ssoSignedIn = sso.enabled && sso.user !== null;
  useEffect(() => {
    void refreshSso();
  }, []);

  // The team screen on show, or null for the login screen: App renders
  // nothing else. A team held with no team screen to show — the view left on
  // LOGIN by something answered after a sign-out, SUPER_ADMIN with no console
  // session, a participant with nothing to join — used to render App's main
  // shell with nothing in it, until a reload.
  const teamScreen: 'DASHBOARD' | 'SESSION' | 'HEALTH_CHECK' | null =
    !currentTeam || !currentUser ? null
    : view === 'DASHBOARD' ? 'DASHBOARD'
    : view === 'SESSION' && activeSessionId ? 'SESSION'
    : view === 'HEALTH_CHECK' && activeHealthCheckId ? 'HEALTH_CHECK'
    : null;

  // Announcement system state
  const [showAnnouncements, setShowAnnouncements] = useState(false);
  const [versionInfo, setVersionInfo] = useState<AppVersion | null>(null);
  const [lastSeenVersion, setLastSeenVersion] = useState<string | null>(() =>
    localStorage.getItem(LAST_SEEN_VERSION_KEY)
  );

  const SESSION_PATH_REGEX = /^\/session\/([^/]+)/;
  const HEALTH_CHECK_PATH_REGEX = /^\/healthcheck\/([^/]+)/;

  // Compute unread announcements
  const unreadAnnouncements = useMemo(() => {
    if (!versionInfo) return [];
    return getNewAnnouncements(versionInfo.announcements, lastSeenVersion);
  }, [versionInfo, lastSeenVersion]);

  const hasUnreadAnnouncements = unreadAnnouncements.length > 0;

  useEffect(() => {
    dataService.hydrateFromServer().finally(() => setHydrated(true));
  }, []);

  // Fetch version info
  useEffect(() => {
    const fetchVersionInfo = async () => {
      try {
        const response = await appFetch('/api/version');
        if (!response.ok) return;

        const data: AppVersion = await response.json();
        setVersionInfo(data);
      } catch (err) {
        console.warn('Failed to fetch version info:', err);
      }
    };

    fetchVersionInfo();
  }, []);

  // Auto-show announcements popup when user reaches dashboard with unread announcements.
  // It reads the team's id and the viewer's role, never the objects: the open
  // team is replaced by a new object whenever a save or an avatar pick lands,
  // and each replacement brought back a note the facilitator had just put off.
  const announcementTeamId = currentTeam?.id;
  const announcementRole = currentUser?.role;
  useEffect(() => {
    if (!versionInfo || !announcementTeamId || !announcementRole) return;
    // Only show announcements to facilitators
    if (announcementRole !== 'facilitator') return;
    // Only show on dashboard view
    if (view !== 'DASHBOARD') return;

    if (hasUnreadAnnouncements) {
      setShowAnnouncements(true);
    }
  }, [versionInfo, announcementTeamId, announcementRole, view, hasUnreadAnnouncements]);

  const handleOpenAnnouncements = () => {
    setShowAnnouncements(true);
  };

  const handleDismissAnnouncements = () => {
    setShowAnnouncements(false);
  };

  const handleMarkAnnouncementsAsRead = () => {
    if (versionInfo) {
      localStorage.setItem(LAST_SEEN_VERSION_KEY, versionInfo.current);
      setLastSeenVersion(versionInfo.current);
    }
    setShowAnnouncements(false);
  };

  // Restore SuperAdmin session on page load
  useEffect(() => {
    if (!hydrated) return;
    if (superAdminToken) {
      setConsoleRestoreSettled(true);
      return;
    }

    const restoreSuperAdminSession = async () => {
      const savedToken = localStorage.getItem('retro-super-admin-session');
      if (!savedToken) return;

      try {
        const res = await appFetch('/api/super-admin/validate-session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionToken: savedToken })
        });

        if (res.ok) {
          setSuperAdminToken(savedToken);
          setView('SUPER_ADMIN');
        } else if (res.status === 401) {
          // Token invalid or expired
          localStorage.removeItem('retro-super-admin-session');
        }
      } catch {
        // Startup/network errors are transient; keep the token and retry on next load.
      }
    };

    restoreSuperAdminSession().finally(() => setConsoleRestoreSettled(true));
  }, [hydrated, superAdminToken]);

  useEffect(() => {
    if (!hydrated) return;
    if (currentTeam || signOutsRef.current > 0) {
      setTeamRestoreSettled(true);
      return;
    }

    // If the URL contains an invite payload, skip restoring local session state.
    // So does an invitation remembered across a sign-in with the provider.
    const params = new URLSearchParams(window.location.search);
    if (params.has('join') || ssoReturn?.invite) {
      setTeamRestoreSettled(true);
      return;
    }

    const restoreSession = async () => {
      try {
        const pathMatch = localPath(window.location.pathname).match(SESSION_PATH_REGEX);
        const healthCheckPathMatch = localPath(window.location.pathname).match(HEALTH_CHECK_PATH_REGEX);
        const sessionFromPath = pathMatch?.[1] || null;
        const healthCheckFromPath = healthCheckPathMatch?.[1] || null;
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return;
        const saved = JSON.parse(raw);

        // Check if already authenticated
        let team = dataService.getTeam(saved.teamId);
        if (!team && saved.sessionToken) {
          // Restore session using the secure session token only. No password
          // is persisted locally (stage 7e): invite links are minted from a
          // server-derived invite credential instead.
          const restored = await dataService.restoreSession(saved.sessionToken);
          // Never reopen a team once the user signed out.
          if (signOutsRef.current > 0) return;
          if (!restored) return;
          if ('failure' in restored) {
            // Deleted only when the token can never work again (a 401 or a
            // 404). A refused or failed answer — the restore meter, a
            // database hiccup, no network — keeps it for the next load: it
            // used to sign out everyone behind one address at once.
            if (restored.failure === 'rejected') localStorage.removeItem(STORAGE_KEY);
            return;
          }
          team = restored.team;
        }

        if (!team) return;

        let user = team.members.find(m => m.id === saved.userId) || team.members.find(m => m.email && m.email === saved.userEmail);
        if (!user && saved.userName) {
          const participants = [
            ...team.retrospectives.flatMap(r => r.participants || []),
            ...(team.healthChecks || []).flatMap(h => h.participants || [])
          ];
          const found = participants.find(p => p.id === saved.userId || p.name === saved.userName);
          if (found) {
            dataService.persistParticipants(team.id, [found]);
            user = found;
          }
        }

        if (!user) return;

        setCurrentTeam(team);
        setCurrentUser(user);

        // Check for health check path first
        if (healthCheckFromPath) {
          const hcExists = team.healthChecks?.some(h => h.id === healthCheckFromPath);
          if (hcExists) {
            setActiveHealthCheckId(healthCheckFromPath);
            setView('HEALTH_CHECK');
            return;
          } else {
            window.history.replaceState({}, document.title, appPath('/'));
          }
        }

        if (sessionFromPath) {
          const sessionExists = team.retrospectives.some(r => r.id === sessionFromPath);
          if (sessionExists) {
            setActiveSessionId(sessionFromPath);
            setView('SESSION');
            return;
          } else {
            window.history.replaceState({}, document.title, appPath('/'));
          }
        } else if (saved.view === 'SESSION' && saved.activeSessionId) {
          // Session was in URL but no longer there - check if session still exists
          const sessionExists = team.retrospectives.some(r => r.id === saved.activeSessionId);
          if (sessionExists) {
            setActiveSessionId(saved.activeSessionId);
            setView('SESSION');
            return;
          }
          setView('DASHBOARD');
          setActiveSessionId(null);
          return;
        } else if (saved.view === 'HEALTH_CHECK' && saved.activeHealthCheckId) {
          // Health check was in URL but no longer there - check if it still exists
          const hcExists = team.healthChecks?.some(h => h.id === saved.activeHealthCheckId);
          if (hcExists) {
            setActiveHealthCheckId(saved.activeHealthCheckId);
            setView('HEALTH_CHECK');
            return;
          }
          setView('DASHBOARD');
          setActiveHealthCheckId(null);
          return;
        }

        setView(saved.view || 'DASHBOARD');
      } catch (err) {
        console.warn('Unable to restore previous session', err);
      }
    };

    restoreSession().finally(() => setTeamRestoreSettled(true));
  }, [hydrated, currentTeam, ssoReturn]);

  // Persists the open session, for a reload and for the other tabs of this
  // browser. It no longer removes the key when no team is open: the sign-out
  // paths below do that, each by its own rule, and the restore deletes a saved
  // session only when it can never work again (the key used to be removed on
  // every page load, before the restore had even answered).
  useEffect(() => {
    // A commit rendered before the latest sign-out. React runs a commit's
    // effects in a later task, so a sign-out clicked in between is handled
    // first, and React then runs these effects before rendering it — after
    // the sign-out removed the saved session, which this wrote back with the
    // team still in it (appSignOut.test.tsx forces that order).
    if (signOuts !== signOutsRef.current) return;
    // Only a team screen is saved: it is what a reload restores.
    if (!teamScreen || !currentTeam || !currentUser) return;

    // Decision D3b: the key is shared by every tab of the browser, and each
    // one rewrites it whenever its team changes. A tab still holding the token
    // from before a password change must never write it over the newer token
    // another tab stored: the other tab would be signed out by its next
    // reload. Of two tokens of one team, the one issued later wins.
    const sessionToken = newerToken(readStoredToken(currentTeam.id), dataService.getSessionToken());

    const payload = {
      teamId: currentTeam.id,
      userId: currentUser.id,
      userEmail: currentUser.email,
      userName: currentUser.name,
      view,
      activeSessionId,
      activeHealthCheckId,
      // Only the session token is persisted (stage 7e): the plaintext team
      // password never touches localStorage anymore — invite links are minted
      // from a server-derived invite credential and changing the password
      // prompts for the current one after a restore.
      sessionToken,
    };

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Storage unavailable (a private window): a reload signs in again.
    }
  }, [currentTeam, currentUser, view, activeSessionId, activeHealthCheckId, hydrated, tokenVersion, signOuts, teamScreen]);

  useEffect(() => {
    if (view !== 'DASHBOARD' || !currentTeam) return;

    dataService.refreshFromServer({ maxAgeMs: DASHBOARD_REFRESH_MAX_AGE_MS }).then(() => {
      const refreshedTeam = dataService.getTeam(currentTeam.id);
      if (!refreshedTeam) return;

      // A refresh updates the team that is open; it never opens one. The
      // answer can arrive after a sign-out (Logout, or "Log in again" once the
      // session was revoked): setting the team again left the view on LOGIN
      // with a team, which rendered App's empty shell.
      setCurrentTeam((open) => (open?.id === refreshedTeam.id ? refreshedTeam : open));

      if (currentUser) {
        const refreshedUser = refreshedTeam.members.find(m => m.id === currentUser.id);
        if (refreshedUser) {
          setCurrentUser((open) => (open?.id === refreshedUser.id ? refreshedUser : open));
        }
      }
    });
    // Only refresh when entering the dashboard (view changes) or when the
    // team changes. Do NOT depend on currentUser to avoid infinite re-render
    // loops caused by object reference changes after each refresh cycle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, currentTeam?.id]);

  useEffect(() => {
    if (!hydrated) return;

    if (view === 'SESSION' && activeSessionId) {
      const sessionPath = appPath(`/session/${activeSessionId}`);
      if (window.location.pathname !== sessionPath) {
        window.history.replaceState({}, document.title, sessionPath);
      }
    } else if (view === 'HEALTH_CHECK' && activeHealthCheckId) {
      const healthCheckPath = appPath(`/healthcheck/${activeHealthCheckId}`);
      if (window.location.pathname !== healthCheckPath) {
        window.history.replaceState({}, document.title, healthCheckPath);
      }
    } else if (window.location.pathname !== appPath('/')) {
      window.history.replaceState({}, document.title, appPath('/'));
    }
  }, [view, activeSessionId, activeHealthCheckId, hydrated]);

  // `keepNewerSession`: a sign-out this tab did not choose (its session was
  // revoked or expired) leaves the saved session alone when it holds a newer
  // token of the same team than this tab's — another tab's, after a password
  // change made there — so that tab's next reload still finds it. Logging out
  // by hand removes it as before: that is the user signing this browser out.
  const signOut = useCallback(({ keepNewerSession }: { keepNewerSession: boolean }) => {
    const stored = keepNewerSession ? readStoredToken(currentTeam?.id) : null;
    const mine = dataService.getSessionToken();
    const keep = !!stored && stored !== mine && newerToken(mine, stored) === stored;
    signOutsRef.current += 1;
    setSignOuts(signOutsRef.current);
    // dataService forgets the team as well. It used to stay signed in, so its
    // getTeam kept answering the team to whatever was answered after the
    // sign-out, which could open it again. The writes queued before the
    // sign-out are still sent (dataService.logout). The same for a revoked
    // session (decision D3b): once signed out, this page has nothing a token
    // adopted from another tab could bring back, and the saved session that
    // tab's reload needs is kept below.
    dataService.logout();
    setCurrentTeam(null);
    setCurrentUser(null);
    setView('LOGIN');
    if (!keep) {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Nothing stored that could be removed.
      }
    }
  }, [currentTeam]);

  // Leaving the team: the header's Logout, a participant leaving a session, a
  // team just deleted. A single sign-on stays (51.0, the owner's request:
  // "quitter une équipe conserve la session SSO"), so the login screen shows
  // the person's other teams, each one click away.
  const handleLeaveTeam = useCallback(() => signOut({ keepNewerSession: false }), [signOut]);
  // "Sign out of your account", the header's second door while someone is
  // signed in (docs/agents/sso.md): the team session and the single sign-on
  // both end, and on a shared computer the next person finds none of this
  // person's teams, nor the teams this browser opened (`forgetRecentTeams`),
  // which Logout keeps. With OIDC_PROVIDER_LOGOUT the provider's session ends as
  // well, when the server sees a sign-in. The header offers it only while this
  // tab sees someone signed in (`ssoSignedIn`). A tab that says nobody while
  // the browser holds a sign-in (one made in another tab, or a read that
  // failed as the page loaded) reaches the login screen, which reads the
  // session again and offers its own sign-out. Single sign-on turned off
  // since: the server answers 404 and nothing changes. A failure (a pod restarting,
  // a dropped connection) is tried once more: the person is walking away.
  // Failing again, the login screen says so beside the sign-in still there,
  // and this page links nothing to it (`signOutFailed`). The automatic
  // sign-in never undoes it (`signOutSso` puts its brake on).
  const handleSignOutAccount = useCallback(() => {
    forgetRecentTeams();
    signOut({ keepNewerSession: false });
    signOutSso()
      .catch((err: unknown) => (err instanceof SsoRequestError && err.code === 'sso_disabled' ? null : signOutSso()))
      .then((endSessionUrl) => {
        if (endSessionUrl) return leaveForEndSession(endSessionUrl, dataService.whenPersisted());
        return undefined;
      })
      .catch(() => {
        // Said by the login screen's single sign-on panel (`signOutFailed`).
      });
  }, [signOut]);
  const handleSessionExpired = useCallback(() => signOut({ keepNewerSession: true }), [signOut]);
  // A participant with nothing to join in the team: no health check in
  // progress and no retrospective at all. Participants never stay on the
  // Dashboard, so there is no screen for them; the login screen says why.
  const signOutNothingToJoin = useCallback((teamName: string) => {
    signOut({ keepNewerSession: false });
    setSignedOutNotice({ key: 'login.notice.nothingToJoin', params: { teamName } });
  }, [signOut]);

  // Puts dataService's copy of the open team on screen, cloned so a team the
  // cache changed in place still renders. Like the refresh above, it updates
  // the team that is open and never opens one: the Dashboard calls it after
  // its own awaits (a save, a feedback sent), so it can run after a sign-out.
  const showLatestTeam = useCallback((teamId: string) => {
    const updated = dataService.getTeam(teamId);
    if (!updated) return;
    const copy: Team = JSON.parse(JSON.stringify(updated));
    setCurrentTeam((open) => (open?.id === copy.id ? copy : open));
  }, []);

  // The avatar map a pick answered, merged member by member into the open
  // team's (the newer entry of each: the team on screen may have been read
  // after that pick's write, by a refresh answered first), on a new team
  // object so every screen holding the team draws it (the header, the
  // Members tab, a session). Only onto the team still open: an answer
  // arriving after a sign-out opens nothing.
  const showTeamAvatars = useCallback((teamId: string, memberAvatars: Record<string, MemberAvatarChoice>) => {
    setCurrentTeam((open) => (open?.id === teamId ? { ...open, memberAvatars: mergeMemberAvatars(open, memberAvatars) } : open));
  }, []);

  // The viewer's own name as the rename route stored it (AGENTS.md, *Avatars*,
  // "Your own name"), put on the person signed in and on their row of the open
  // team, as new objects, so every screen draws it at once: the top bar, the
  // Members tab, a session (whose join follows the name, useSessionJoinName),
  // and the saved session a reload restores. Only onto the team and person
  // still open, and never after a sign-out: an answer arriving then opens
  // nothing, as a sign-out is final for everything still on its way.
  const renameSelf = useCallback(async (teamId: string, memberId: string, name: string, sessionId?: string): Promise<string> => {
    const signOutsAtStart = signOutsRef.current;
    const stored = await dataService.renameMember(memberId, name, sessionId);
    if (signOutsRef.current !== signOutsAtStart) return stored.name;
    setCurrentTeam((open) => (open?.id === teamId
      ? { ...open, members: open.members.map((member) => (member.id === memberId ? { ...member, ...stored } : member)) }
      : open));
    setCurrentUser((open) => (open?.id === memberId ? { ...open, ...stored } : open));
    return stored.name;
  }, []);

  // Decision D3b: the team's password was changed and this client's token is
  // revoked. A session and the Dashboard say so themselves, with "Log in
  // again" — useSessionRevoked in a session, DashboardRevokedBanner here — so
  // a participant halfway through a card, or anyone halfway through a
  // feedback or a reply to one, can still copy it: those drafts live only on
  // the screen, and signing out at once took them away. Everywhere else the
  // login screen comes at once, saying why.
  useEffect(() => {
    const react = () => {
      setSignedOutNotice({ key: 'login.notice.sessionRevoked' });
      if (currentTeam && view !== 'SESSION' && view !== 'HEALTH_CHECK' && view !== 'DASHBOARD') {
        signOut({ keepNewerSession: true });
      }
    };
    if (isSessionRevoked()) react();
    return onSessionRevokedChange((revoked) => {
      if (revoked) react();
      // Cleared while still signed in: another tab's token took over, and
      // the reason no longer applies to this tab.
      else if (currentTeam) setSignedOutNotice(null);
    });
  }, [currentTeam, view, signOut]);

  // Participants should never remain on the dashboard; force them into a session or log them out.
  useEffect(() => {
    if (!hydrated || !currentTeam || !currentUser) return;
    if (currentUser.role !== 'participant') return;
    if (view !== 'DASHBOARD') return;

    // Check for active health check first
    const targetHealthCheck =
      (activeHealthCheckId && currentTeam.healthChecks?.find(h => h.id === activeHealthCheckId)) ||
      currentTeam.healthChecks?.find(isSessionInProgress);

    if (targetHealthCheck) {
      setActiveHealthCheckId(targetHealthCheck.id);
      setView('HEALTH_CHECK');
      return;
    }

    const targetSession =
      (activeSessionId && currentTeam.retrospectives.find(r => r.id === activeSessionId)) ||
      currentTeam.retrospectives.find(r => r.status === 'IN_PROGRESS') ||
      currentTeam.retrospectives[0];

    if (targetSession) {
      setActiveSessionId(targetSession.id);
      setView('SESSION');
      return;
    }

    signOutNothingToJoin(currentTeam.name);
  }, [hydrated, currentTeam, currentUser, view, activeSessionId, activeHealthCheckId, signOutNothingToJoin]);

  // Check for invitation link on mount
  useEffect(() => {
    // New links (stage 7e) carry an invite credential; older links embed
    // the plaintext password and keep working until stage 7d. Answers whether
    // it was one.
    const openInvitation = (decoded: InviteData | null | undefined): boolean => {
      if (!decoded || typeof decoded !== 'object' || !decoded.id || !decoded.name || !(decoded.password || decoded.inviteCredential)) return false;
      // Clear any previously persisted session state so invitees cannot be
      // redirected back into an older retrospective from the same browser.
      localStorage.removeItem(STORAGE_KEY);
      setCurrentTeam(null);
      setCurrentUser(null);
      setInviteData(decoded);
      // Store session ID to open after join (retro or health check)
      if (decoded.sessionId || decoded.session?.id) {
        setPendingSessionId(decoded.sessionId || decoded.session?.id || null);
      }
      const healthCheck = decoded as InviteData & { healthCheckSessionId?: string; healthCheckSession?: { id?: string } };
      if (healthCheck.healthCheckSessionId || healthCheck.healthCheckSession?.id) {
        setPendingHealthCheckId(healthCheck.healthCheckSessionId || healthCheck.healthCheckSession?.id || null);
      }
      return true;
    };

    const params = new URLSearchParams(window.location.search);
    const joinParam = params.get('join');
    if (joinParam) {
      try {
        // Decode UTF-8 encoded base64 string. Replace spaces (converted from +) for legacy links
        // and support URL-encoded payloads for QR codes.
        const normalized = decodeURIComponent(joinParam.replace(/\s/g, '+'));
        const decoded = JSON.parse(decodeURIComponent(escape(atob(normalized))));
        if (openInvitation(decoded)) {
          // Clean the URL without reloading
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      } catch (e) {
        console.error('Invalid invitation link');
      }
      return;
    }

    // The invitation the join screen remembered while the browser was at the
    // single sign-on provider: the same link, opened again on the way back,
    // whether the sign-in succeeded or not.
    openInvitation(ssoReturn?.invite as InviteData | null | undefined);
  }, [ssoReturn]);

  const ensureSessionForInvite = (team: Team, preferredSessionId?: string | null) => {
    if (!preferredSessionId) return null;

    const existing = team.retrospectives.find(r => r.id === preferredSessionId);
    if (existing) return existing.id;

    const placeholder = dataService.ensureSessionPlaceholder(team.id, preferredSessionId);
    return placeholder?.id ?? null;
  };

  const ensureHealthCheckForInvite = (team: Team, preferredHealthCheckId?: string | null) => {
    if (!preferredHealthCheckId) return null;

    const existing = team.healthChecks?.find(h => h.id === preferredHealthCheckId);
    if (existing) return existing.id;

    const placeholder = dataService.ensureHealthCheckPlaceholder(team.id, preferredHealthCheckId);
    return placeholder?.id ?? null;
  };

  const openActiveSessionIfParticipant = (team: Team, fallbackSessionId?: string | null) => {
    // If user is a participant, automatically join the active retrospective
    // Prefer the invited session when provided
    const invitedSessionId = ensureSessionForInvite(team, fallbackSessionId);

    const active = invitedSessionId
      ? team.retrospectives.find(r => r.id === invitedSessionId)
      : team.retrospectives.find(r => r.status === 'IN_PROGRESS');

    if (active) {
      setActiveSessionId(active.id);
      setView('SESSION');
      return true;
    }

    return false;
  };

  const handleLogin = (team: Team) => {
    setSignedOutNotice(null);
    setSsoError(null);
    setCurrentTeam(team);
    setCurrentUser(team.members[0]); // Default to facilitator on login
    setInviteData(null);
    setView('DASHBOARD');
  };

  const handleJoin = (team: Team, user: User) => {
    setSignedOutNotice(null);
    setSsoError(null);
    setCurrentTeam(team);
    setCurrentUser(user);

    // Check for health check invite first
    if (pendingHealthCheckId) {
      const healthCheckId = ensureHealthCheckForInvite(team, pendingHealthCheckId);
      if (healthCheckId) {
        setPendingHealthCheckId(null);
        setPendingSessionId(null);
        setInviteData(null);
        setActiveHealthCheckId(healthCheckId);
        setView('HEALTH_CHECK');
        return;
      }
    }

    const opened = openActiveSessionIfParticipant(team, pendingSessionId);

    // Clear invitation specific state once we've attempted to open a session
    setPendingSessionId(null);
    setPendingHealthCheckId(null);
    setInviteData(null);

    if (!opened) {
      if (user.role === 'participant') {
        // Try health checks first
        const fallbackHealthCheck = team.healthChecks?.find(isSessionInProgress);
        if (fallbackHealthCheck) {
          setActiveHealthCheckId(fallbackHealthCheck.id);
          setView('HEALTH_CHECK');
        } else {
          const fallbackActive = pendingSessionId
            ? team.retrospectives.find(r => r.id === pendingSessionId)
            : team.retrospectives[0];
          if (fallbackActive) {
            setActiveSessionId(fallbackActive.id);
            setView('SESSION');
          } else {
            // Setting the view to LOGIN with the team set rendered App's
            // empty shell, and saved it for the next page load.
            signOutNothingToJoin(team.name);
          }
        }
      } else {
        setView('DASHBOARD');
      }
    }
  };


  // A team the signed-in person opened from the login screen
  // (docs/agents/sso.md): as its facilitator, the Dashboard, as a password
  // login opens it; as a member, what that member joins, as an invitation
  // does. The server checked the member is on the roster; one gone since is
  // refused here rather than shown as the facilitator.
  const handleSsoEnter = (entry: SsoEntry) => {
    const team = dataService.openTeamWithSessionToken(entry.team, entry.sessionToken);
    if (entry.role === 'facilitator') {
      handleLogin(team);
      return;
    }
    const member = team.members.find((candidate) => candidate.id === entry.memberId && candidate.role !== 'facilitator');
    if (!member) {
      dataService.logout();
      throw new Error('The linked member is no longer on the roster');
    }
    handleJoin(team, member);
  };

  // A team opened with its own access — its password, an invitation link —
  // while someone is signed in is linked to their account: the next sign-in
  // finds it (docs/agents/sso.md). Once per team, user and token in this page.
  // A session opened by single sign-on is already linked, and only a session
  // opened with the team password links a facilitator: the server refuses any
  // other, so the request is not sent.
  // A link that failed (a pod restarting, one of the previous release during a
  // rolling update) is asked again after each of these waits, then left: the
  // next page load or token asks afresh.
  // Nothing is linked while a sign-out this page sent has failed: the person
  // asked to leave, and the next one at that computer opens their own teams.
  const ssoSignOutFailed = sso.signOutFailed;
  const ssoLinked = useRef(new Set<string>());
  const ssoLinkFailures = useRef(new Map<string, number>());
  const [ssoLinkRetry, setSsoLinkRetry] = useState(0);
  const openTeamId = currentTeam?.id ?? null;
  const openUserId = currentUser?.id ?? null;
  const openUserRole = currentUser?.role ?? null;
  useEffect(() => {
    if (!ssoSignedIn || ssoSignOutFailed || !teamScreen || !openTeamId || !openUserId) return;
    const sessionToken = dataService.getSessionToken();
    const via = sessionTokenVia(sessionToken);
    if (!sessionToken || via === 'sso') return;
    const asFacilitator = openUserRole === 'facilitator';
    if (asFacilitator && via !== 'team-password') return;
    const key = `${openTeamId}|${openUserId}|${sessionToken}`;
    if (ssoLinked.current.has(key)) return;
    ssoLinked.current.add(key);
    const link = () => linkSsoTeam({ teamId: openTeamId, sessionToken, memberId: asFacilitator ? null : openUserId });
    // A member who has just joined is still on the way to the roster (the
    // queued `/members` write): the link waits for it, or the server, which
    // checks the member is on the roster, would not find them.
    void (asFacilitator ? link() : dataService.whenPersisted().then(link)).then((linked) => {
      if (linked) return;
      const failures = (ssoLinkFailures.current.get(key) ?? 0) + 1;
      ssoLinkFailures.current.set(key, failures);
      if (failures > SSO_LINK_RETRY_MS.length) return;
      window.setTimeout(() => {
        ssoLinked.current.delete(key);
        setSsoLinkRetry((retries) => retries + 1);
      }, SSO_LINK_RETRY_MS[failures - 1]);
    });
  }, [ssoSignedIn, ssoSignOutFailed, teamScreen, openTeamId, openUserId, openUserRole, tokenVersion, ssoLinkRetry]);

  // The login screen's recent teams (components/login/recentTeams.ts): each
  // team this browser opens, whatever the door — the team list and its
  // password, single sign-on, an invitation link, a reload that restores it.
  useEffect(() => {
    if (openTeamId) rememberRecentTeam(openTeamId);
  }, [openTeamId]);

  const handleOpenSession = (sessionId: string) => {
    if (currentUser?.role === 'participant') return;
    setActiveSessionId(sessionId);
    setView('SESSION');
  };

  const handleOpenHealthCheck = (healthCheckId: string) => {
    if (currentUser?.role === 'participant') return;
    setActiveHealthCheckId(healthCheckId);
    setView('HEALTH_CHECK');
  };

  const handleSuperAdminLogin = (sessionToken: string) => {
    setSuperAdminToken(sessionToken);
    localStorage.setItem('retro-super-admin-session', sessionToken);
    setView('SUPER_ADMIN');
  };

  const handleSuperAdminExit = async () => {
    await dataService.refreshFromServer();
    setSuperAdminToken(null);
    localStorage.removeItem('retro-super-admin-session');
    setView('LOGIN');
  };


  if (!hydrated) {
    return <div className="h-screen flex items-center justify-center text-slate-500">{t('app.loadingWorkspace')}</div>;
  }

  if (view === 'SUPER_ADMIN' && superAdminToken) {
    return (
      <SuperAdmin
        sessionToken={superAdminToken}
        onExit={handleSuperAdminExit}
      />
    );
  }

  if (!teamScreen || !currentTeam || !currentUser) {
    // The automatic sign-in (OIDC_AUTO_LOGIN) is for the home page as the
    // browser arrives: once nothing a reload restores will open instead, with
    // no invitation to join and nothing to say about a sign-out. The login
    // screen adds its own conditions (its view, a reset link) and the
    // snapshot's (`automaticSignInAllowed`).
    const autoSignInReady = teamRestoreSettled
      && consoleRestoreSettled
      && !superAdminToken
      && signOuts === 0
      && !inviteData
      && !signedOutNotice;
    // Keyed by the sign-outs, so a sign-out starts the login screen afresh: a
    // participant signed out from the join form lands on the team list, where
    // the notice says why, not back on the form they just submitted.
    return (
      <TeamLogin
        key={signOuts}
        autoSignIn={autoSignInReady}
        onLogin={handleLogin}
        onJoin={handleJoin}
        inviteData={inviteData}
        onSuperAdminLogin={handleSuperAdminLogin}
        signedOutNotice={signedOutNotice}
        onSsoEnter={handleSsoEnter}
        ssoSignInError={ssoError}
      />
    );
  }

  // Common Header Logic
  const renderHeader = () => {
    if (!currentUser || !currentTeam) return null;
    return (
        <AppHeader
            teamName={currentTeam.name}
            currentUser={currentUser}
            onHome={() => setView('DASHBOARD')}
            announcementsAvailable={!!versionInfo}
            unreadCount={hasUnreadAnnouncements ? unreadAnnouncements.reduce((acc, a) => acc + a.items.length, 0) : null}
            onOpenAnnouncements={handleOpenAnnouncements}
            onLogout={handleLeaveTeam}
            // The account's own door, only while someone is signed in: leaving
            // the team keeps the sign-in (docs/agents/sso.md).
            onSignOutAccount={ssoSignedIn ? handleSignOutAccount : undefined}
            avatarId={memberAvatarId(currentTeam, currentUser.id)}
            avatarChoice={memberAvatar(currentTeam, currentUser.id)?.id ?? null}
            // A cleared choice is a choice: the one-time avatar hint shows only to someone who never used the picker.
            hasAvatarChoice={memberAvatar(currentTeam, currentUser.id) !== null}
            onPickAvatar={async (avatarId) => {
                const teamId = currentTeam.id;
                showTeamAvatars(teamId, await dataService.setMemberAvatar(currentUser.id, avatarId));
            }}
            avatarPickerDisabled={sessionRevoked}
            onRename={(name) => renameSelf(currentTeam.id, currentUser.id, name)}
        />
    );
  };

  return (
    <div className="h-screen flex flex-col text-slate-700 overflow-hidden bg-slate-50">
        {view === 'DASHBOARD' && (
            <>
                {renderHeader()}
                {sessionRevoked && <DashboardRevokedBanner onLogInAgain={handleSessionExpired} />}
                {/* The header stays usable when the Dashboard fails to render
                    (docs/agents/session-shared.md → *When a screen fails*). */}
                <ErrorBoundary>
                <Dashboard
                    team={currentTeam}
                    currentUser={currentUser}
                    onOpenSession={handleOpenSession}
                    onOpenHealthCheck={handleOpenHealthCheck}
                    onRefresh={() => showLatestTeam(currentTeam.id)}
                    onDeleteTeam={handleLeaveTeam}
                    initialTab={dashboardTab}
                />
                </ErrorBoundary>
            </>
        )}
        {view === 'SESSION' && activeSessionId && (
            // A render error shows a translated fallback, not a blank page
            // (docs/agents/session-shared.md → *When a screen fails*).
            <ErrorBoundary key={activeSessionId}>
            <Session
                team={currentTeam}
                currentUser={currentUser}
                onTeamAvatars={showTeamAvatars}
                // Told the session's id, so the server shows the new name in it at once.
                onRename={(name) => renameSelf(currentTeam.id, currentUser.id, name, activeSessionId)}
                sessionId={activeSessionId}
                // A refused socket join means the team credential is gone or
                // expired (audit H12): send the user back to the login screen
                // rather than to a dashboard that cannot authenticate either.
                onSessionExpired={handleSessionExpired}
                onExit={() => {
                    // Refresh data before exiting
                    showLatestTeam(currentTeam.id);

                    if (currentUser?.role === 'participant') {
                      handleLeaveTeam();
                      return;
                    }

                    setDashboardTab('RETROS');
                    setView('DASHBOARD');
                }}
            />
            </ErrorBoundary>
        )}
        {view === 'HEALTH_CHECK' && activeHealthCheckId && (
            <ErrorBoundary key={activeHealthCheckId}>
            <HealthCheckSession
                team={currentTeam}
                currentUser={currentUser}
                onTeamAvatars={showTeamAvatars}
                onRename={(name) => renameSelf(currentTeam.id, currentUser.id, name, activeHealthCheckId)}
                sessionId={activeHealthCheckId}
                // See the retrospective session above (audit H12).
                onSessionExpired={handleSessionExpired}
                onExit={() => {
                    // Refresh data before exiting
                    showLatestTeam(currentTeam.id);

                    if (currentUser?.role === 'participant') {
                      handleLeaveTeam();
                      return;
                    }

                    setDashboardTab('HEALTH_CHECKS');
                    setView('DASHBOARD');
                }}
            />
            </ErrorBoundary>
        )}

        {/* Announcement Modal */}
        {showAnnouncements && versionInfo && (
            <AnnouncementModal
                announcements={versionInfo.announcements}
                currentVersion={versionInfo.current}
                onDismiss={handleDismissAnnouncements}
                onMarkAsRead={handleMarkAnnouncementsAsRead}
                showLaterButton={hasUnreadAnnouncements}
            />
        )}
    </div>
  );
};

export default App;
