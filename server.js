import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

import { createDataStore } from './server/services/dataStore.js';
import { createLogService } from './server/services/logService.js';
import { createMailerService } from './server/services/mailerService.js';
import { createTeamService } from './server/services/teamService.js';
import { createTokenService } from './server/services/sessionTokens.js';
import { createVersionService } from './server/services/versionService.js';
import { createBackupService } from './server/services/backupService.js';
import { createAiService } from './server/services/aiService.js';
import { startSocketAdapter } from './server/services/socketAdapter.js';
import { registerSocketHandlers } from './server/services/socketHandlers.js';
import { createBoundedCache, parseSessionCacheMaxBytes } from './server/services/boundedCache.js';
import { escapeHtml, sanitizeEmailLink, secureCompare, hashResetToken, pruneResetTokens } from './server/services/security.js';
import { createShutdownHandler } from './server/services/shutdown.js';
import { createSecurityHeaders } from './server/services/securityHeaders.js';
import { createJsonCompression } from './server/services/jsonCompression.js';
import { createRequestContext } from './server/services/logContext.js';
import { createSecurityEventLog } from './server/services/securityEvents.js';
import { createLiveSessionPatch, createLiveSessionRename } from './server/services/liveSessionRename.js';
import { createProposalReviews } from './server/services/proposalReviews.js';
import { createSessionRevocation } from './server/services/sessionRevocation.js';

import { registerAiRoutes } from './server/routes/aiRoutes.js';
import { registerCoreRoutes } from './server/routes/coreRoutes.js';
import { registerFeedbackRoutes } from './server/routes/feedbackRoutes.js';
import { registerPasswordResetRoutes } from './server/routes/passwordResetRoutes.js';
import { registerPublicRoutes } from './server/routes/publicRoutes.js';
import { registerStaticRoutes } from './server/routes/staticRoutes.js';
import { createPublicOriginResolver } from './server/services/publicOrigin.js';
import { migrateLegacyPasswords } from './server/services/passwordMigration.js';
import { healStoredEmails } from './server/services/emailMigration.js';
import { registerSuperAdminRoutes } from './server/routes/superAdminRoutes.js';
import { registerTeamRoutes } from './server/routes/teamRoutes.js';
import { createSingleSignOn } from './server/services/oidcService.js';
import { registerOidcRoutes } from './server/routes/oidcRoutes.js';
import { createDirectory } from './server/services/directoryService.js';
import { registerDirectoryRoutes } from './server/routes/directoryRoutes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const server = createServer(app);

const trustProxySetting = (() => {
  if (process.env.TRUST_PROXY === 'true') return true;
  if (process.env.TRUST_PROXY === 'false') return false;
  if (process.env.TRUST_PROXY) {
    const numericValue = Number(process.env.TRUST_PROXY);
    return Number.isNaN(numericValue) ? true : numericValue;
  }
  return process.env.NODE_ENV === 'production' ? 1 : false;
})();

app.set('trust proxy', trustProxySetting);

const corsOrigin = process.env.CORS_ORIGIN || '*';

const socketMaxBufferSize = (() => {
  const parsed = Number(process.env.SOCKET_MAX_BUFFER_SIZE);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 1e6;
})();

const io = new Server(server, {
  path: '/socket.io',
  maxHttpBufferSize: socketMaxBufferSize,
  cors: {
    origin: corsOrigin,
    methods: ['GET', 'POST']
  }
});

const SUPER_ADMIN_PASSWORD = process.env.SUPER_ADMIN_PASSWORD;

const dataStore = createDataStore({ rootDir: __dirname });
const versionService = createVersionService({ rootDir: __dirname });
const mailerService = createMailerService();
const logService = createLogService();
const tokenService = createTokenService({
  secureCompare,
  superAdminPassword: SUPER_ADMIN_PASSWORD,
  tokenSecret: process.env.SESSION_TOKEN_SECRET
});
const teamService = createTeamService({ dataStore, tokenService });
const backupService = createBackupService({ dataStore, logService });

// Audit H45 — the durable, append-only trace of privileged actions. Built here
// and handed to every registrar that records one: the registrars default it to
// a no-op so their test harnesses need no change, which means *this* wiring is
// the load-bearing part. `__tests__/securityEventAudit` asserts it against this
// file, since no unit test of a route can notice the argument going missing.
const securityEvents = createSecurityEventLog({ dataStore });
const aiService = createAiService({ dataStore });
// Bounded so a long-lived pod doesn't accumulate every session it has ever
// served. Session state is always recoverable from the data store, so the
// cache only needs the most recently active sessions. Two caps: a count, and
// the total JSON size of the cached sessions — whose sizes come from the
// store, which remembers the text length of every session it parsed or wrote
// (no second serialization on the join and write paths).
const sessionCache = createBoundedCache({
  max: Number(process.env.SESSION_CACHE_MAX) || 500,
  maxBytes: parseSessionCacheMaxBytes(),
  sizeHint: dataStore.sessionTextLength
});

// Incident ISS: a Dashboard rename must reach the live session, not only the
// team record. Built on the same cache the socket handlers read and write, so
// the next socket write on this pod is checked against the renamed state.
// `registerTeamRoutes` defaults it to a no-op for its test harnesses, which
// makes this wiring the load-bearing part — `__tests__/liveSessionRename`
// asserts it against this file.
const liveSessionRename = createLiveSessionRename({ dataStore, sessionCache, io });
// The same carry for the Jira routes (registered from inside
// `registerTeamRoutes`): an issue key written on the team record is stamped
// into the live session, so every participant's screen shows the link. The
// same default and the same source assertion as the rename above.
const liveSessionPatch = createLiveSessionPatch({ dataStore, sessionCache, io });
// 49.0: every action added in a session is checked by the AI, with no screen
// involved. The socket handlers claim a due action in the write that makes it
// due and run its check after the answer; the verdict reaches the live session
// through the same patch as a Jira key. `registerSocketHandlers` defaults it to
// a no-op, so this wiring is load-bearing — `__tests__/socketActionChecks`
// asserts it against this file.
const proposalReviews = createProposalReviews({ aiService, livePatch: liveSessionPatch });

// Built here, before the routes, so the Jira batch can ask whether the pod is
// draining (`isShuttingDown`) and start no new creation once it is; the signal
// handlers are installed when the server starts. `registerTeamRoutes` defaults
// the question to "never", so this wiring is the load-bearing part —
// `__tests__/jiraIssues.test.ts` asserts it against this file.
const shutdown = createShutdownHandler({
  io,
  server,
  dataStore,
  backupService
});

// Mutable runtime flags shared with route handlers. `multiPodAdapter` is set
// once the Socket.IO adapter is initialized (during startServer, after routes
// are registered); the restore handler reads it to decide whether to broadcast
// a cross-pod session-cache invalidation, avoiding the in-memory adapter's
// "serverSideEmit not supported" warning on single-pod deployments.
// `socketAdapter` carries the full state behind that boolean — which adapter
// was *expected* and whether it is active — because the boolean alone cannot
// distinguish a single-pod deployment from a lost cross-pod adapter (audit
// H50). `/health` renders it; nothing gates traffic on it.
const serverRuntime = { multiPodAdapter: false, socketAdapter: null };

// Decision D3b: a password rotation revokes the team's session tokens. Every
// HTTP route refuses them at once (each request reads the team's session
// epoch); this cuts the live-session sockets, on this pod and — through the
// adapter, which `serverRuntime` says is up — on the others. Built before the
// routes that rotate, which receive it, and handed to the socket handlers,
// which attach the sweep. Every registrar defaults it to a no-op, so this
// wiring is the load-bearing part — `__tests__/sessionRevocationWiring`
// asserts it against this file.
const sessionRevocation = createSessionRevocation({ io, serverRuntime });

logService.attachConsole();

// Audit H44: mounted before every route — including `/health` and the SPA
// fallback — for the same reason the security headers are. A request that
// reaches a handler outside this context produces log lines nothing can tie
// together, which is the whole failure H44 describes. `next` runs *inside* the
// context, so everything the request awaits, however deep, carries the same id
// without any handler naming it.
app.use(createRequestContext());

// Audit H36: mounted before every route and before the static handler, so no
// response can escape the headers — including /health, the SPA fallback and any
// route added later. Registering it after `registerCoreRoutes` would leave that
// one uncovered, which is exactly the kind of gap this finding was about.
app.use(createSecurityHeaders());

// Gzip for JSON answers of 1 KiB and more (synthesis item 9). After the
// security headers, which are therefore already set when an answer is
// compressed, and compression never touches them: the CSP reaches every
// compressed answer. Before the first route, so `/api/version` is covered.
// It wraps `res.json` only: files, streams, Buffers and Socket.IO are never
// touched (see the module for why a handler must not throw after answering).
app.use(createJsonCompression());

registerCoreRoutes({ app, versionService, serverRuntime });

app.use(express.json({ limit: '1mb' }));

// Audit H4: one resolver for both mail routes, so the origin policy is decided
// in a single place rather than per route. The two routes use it differently —
// the reset route requires a configured origin, the invite route falls back to
// the request's — and each explains why at its own call site.
const publicOrigin = createPublicOriginResolver();
const { resolveEmailLink } = publicOrigin;

registerPublicRoutes({
  app,
  dataStore,
  teamService,
  mailerService,
  logService,
  escapeHtml,
  sanitizeEmailLink,
  resolveEmailLink
});

registerTeamRoutes({
  app,
  dataStore,
  teamService,
  tokenService,
  mailerService,
  logService,
  escapeHtml,
  securityEvents,
  liveSessionRename,
  liveSessionPatch,
  sessionRevocation,
  isShuttingDown: shutdown.isShuttingDown
});

registerFeedbackRoutes({
  app,
  dataStore,
  teamService,
  mailerService,
  logService,
  escapeHtml
});

registerPasswordResetRoutes({
  app,
  dataStore,
  mailerService,
  escapeHtml,
  sanitizeEmailLink,
  hashResetToken,
  pruneResetTokens,
  publicOrigin,
  securityEvents,
  sessionRevocation
});

registerSuperAdminRoutes({
  app,
  io,
  dataStore,
  tokenService,
  mailerService,
  logService,
  escapeHtml,
  superAdminPassword: SUPER_ADMIN_PASSWORD,
  sessionCache,
  backupService,
  aiService,
  serverRuntime,
  securityEvents,
  sessionRevocation,
  proposalReviews
});

registerAiRoutes({
  app,
  tokenService,
  teamService,
  aiService,
  dataStore,
  sessionCache
});

// Optional single sign-on through OpenID Connect (docs/agents/sso.md). Off
// unless OIDC_ENABLED=true; one startup line says whether it is on, and why
// not when it was asked for and cannot run. The routes are registered either
// way: off, they answer that it is off, and nothing else changes.
const oidc = registerOidcRoutes({
  app,
  sso: createSingleSignOn({ env: process.env, tokenService }),
  tokenService,
  teamService,
  dataStore,
  securityEvents
});

// Optional company directory, searched from the invitation dialog
// (docs/agents/directory.md). Off unless DIRECTORY_PROVIDER is set; one
// startup line says whether it is on, and why not when it was asked for and
// cannot run. Off, its routes answer that it is off. Only a person single
// sign-on signed in searches it, so without single sign-on nobody does.
registerDirectoryRoutes({
  app,
  directory: createDirectory({ env: process.env }),
  teamService,
  ssoEnabled: oidc.enabled,
  signedInIdentity: oidc.identityOf
});

registerSocketHandlers({ io, dataStore, sessionCache, tokenService, sessionRevocation, proposalReviews });

// The built frontend, last: the hashed bundle precompressed and cached for a
// year, everything else revalidated, a missing asset a text 404 that keeps the
// CSP, and the SPA fallback (synthesis item 9, AGENTS.md → *Compression and
// caching*). Boots without a build, as the default e2e job runs it.
registerStaticRoutes({ app, distDir: join(__dirname, 'dist') });

const PORT = process.env.PORT || 3000;

const startServer = async () => {
  try {
    await dataStore.initDatabase();
    await dataStore.migrateFromLegacyFormat();
    // Decision D1: hash any team record still holding a plaintext password.
    // Runs after the format migration (which may have just written legacy
    // records) and before the startup backup, so the snapshot below captures
    // the upgraded records rather than re-preserving the plaintext. Never
    // throws — a failed team stays legacy, still authenticates, and is retried
    // on the next boot.
    await migrateLegacyPasswords({ dataStore });
    // Clean the email addresses stored before `utils/emailAddress.js` existed
    // (a recovery address saved as `…@etat.ge.ch;` made password reset
    // impossible for its team). Same placement and the same guarantee as the
    // password pass: before the startup backup, and it never throws.
    await healStoredEmails({ dataStore });
    // Remove the Jira secrets whose team is gone: a pod from before team
    // secrets deletes a team without its secret during a rolling update, and a
    // token saved while its team was being deleted can land after the record.
    // Same guarantee as the two passes above: one line, and never a failed
    // boot — a leftover row is unreachable until the next sweep, nothing more.
    try {
      const removed = await dataStore.sweepOrphanedTeamSecrets();
      console.info(`[Server] Jira team secrets: ${removed} orphaned row(s) removed`);
    } catch (err) {
      console.warn('[Server] Jira team secrets: the orphan sweep could not run; it runs again at the next start', err);
    }
    // The same for the session epochs (decision D3b): a deletion whose last
    // step failed, or one served by a pod from before this release, leaves
    // the team's `team-auth:` row behind. Never a failed boot either.
    try {
      const removed = await dataStore.sweepOrphanedTeamAuthRows();
      console.info(`[Server] Team session epochs: ${removed} orphaned row(s) removed`);
    } catch (err) {
      console.warn('[Server] Team session epochs: the orphan sweep could not run; it runs again at the next start', err);
    }
    // Publishes the adapter state onto `serverRuntime` and, when a configured
    // adapter failed, logs loudly and retries in the background (audit H50).
    // Never throws and never blocks the listen below: a pod with no cross-pod
    // adapter still serves its own participants correctly.
    await startSocketAdapter({ io, dataStore, runtime: serverRuntime });
    await backupService.createStartupBackup();
    backupService.startScheduler();

    server.listen(PORT, () => {
      console.log(`[Server] Running on port ${PORT}`);
      // Audit H44: say which format the pod emits. An operator tailing logs
      // that look wrong needs to know whether LOG_FORMAT took effect, and a
      // setting that is only visible by inspecting the output is one an
      // operator cannot confirm they set correctly.
      console.log(`[Server] Log format: ${logService.format}`);
    });

    process.once('SIGTERM', shutdown);
    process.once('SIGINT', shutdown);
  } catch (err) {
    console.error('[Server] Failed to start:', err);
    process.exit(1);
  }
};

startServer();
