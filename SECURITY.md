# Security Policy

## Reporting Security Issues

If you discover a security vulnerability, please report it responsibly:

1. **Do not** open a public issue
2. Email the maintainers with details of the vulnerability
3. Allow time for the issue to be addressed before public disclosure

## Security Features

### Data Privacy

- **Self-hosted**: All data stays on your server
- **No external services**: No third-party analytics, tracking, or data collection
- **No telemetry**: The application does not phone home

### Container Security

- **Non-root execution**: Container runs as unprivileged user
- **Minimal base image**: Node 26 Alpine for reduced attack surface
- **Security context**: OpenShift-compatible security settings
- **Capability dropping**: All Linux capabilities dropped

### Network Security

- **TLS support**: Configure via reverse proxy (nginx, OpenShift Route)
- **Security headers**: X-Frame-Options, X-Content-Type-Options, etc.
- **Health endpoints**: `/health` and `/ready` for monitoring. Both are anonymous by necessity (the kubelet carries no credential). `/health` reports the cross-pod Socket.IO adapter's strategy and whether it is active, which is deployment configuration rather than a secret — the environment variables that select it are documented publicly. It deliberately does **not** return the underlying error text, which names internal hosts, ports and database grants; that detail goes to the pod log and the super-admin log ring
- **Rate limiting**: Per-IP limits on authentication, password-reset and feedback-notification endpoints; unauthenticated calls to AI endpoints are also throttled per IP (authenticated team requests are not limited)
- **Response compression**: JSON answers of 1 KiB and more are gzipped by the application (`server/services/jsonCompression.js`), and the bundle is precompressed at build time. BREACH-style attacks do not apply, and the decisive reason is that **no credential a cross-site page can use is ambient**: team and super-admin tokens travel in the JSON body, read from `localStorage` by the app's own script. The one cookie that proves who is signed in, the single sign-on identity cookie (only with `OIDC_ENABLED=true`, 47.0, `docs/agents/sso.md`; the sign-in's ten-minute flow cookie proves nobody, and only the callback, which answers a redirect, reads it), was weighed against this: it is `SameSite=Lax`, so a cross-site page's own requests never carry it (only a top-level navigation does); the routes that act on it are `POST` routes that accept JSON alone (`415 json_required`), which a cross-site page cannot send with credentials, since the API grants no CORS preflight; and the one `GET` route it opens, `/api/auth/oidc/session`, answers who is signed in and their linked teams, never a token, and reflects no input. The company directory's two `POST` routes (`/api/directory/*`, 51.0) read it too, and only after a team credential that a JSON body alone can carry (the server parses no other body). A cross-site page therefore cannot make a victim's browser send an authenticated request, which is exactly what the attack needs (many requests reflecting attacker input next to the victim's secret, whose sizes it measures). In depth: the session token in the login, create and single sign-on `enter` answers is minted fresh on every call; `/invite-credential` and `/wifi-config` answer under 1 KiB, so they are never compressed, and carry no caller input; super-admin answers carry no team-controlled secret; and on a plain-HTTP deployment an observer reads the bodies directly, so compression reveals nothing more. If another cookie-borne credential is ever introduced, or the identity cookie loses `SameSite=Lax` or its routes their JSON-only rule, revisit this before anything else

### Session Tokens

- Team and super-admin sessions use **stateless HMAC-signed tokens** with explicit type, issue time, expiry and nonce claims
- Set `SESSION_TOKEN_SECRET` to the same value on every pod so tokens survive restarts and non-sticky routing; without it, a process-local random secret is used and sessions do not survive restarts
- Tampered tokens, tokens signed with another secret, and expired tokens are rejected
- All team and feedback endpoints accept a valid team session token as an **alternative credential** to the team password; the token must be minted for the exact team being addressed, so a token for one team never authorizes requests against another. Rotating `SESSION_TOKEN_SECRET` therefore also invalidates the token path into team data until clients log in again
- The web client sends its session token alongside the password on all routine team and feedback calls; the server checks the token first (it is cheap to validate) and falls back to password verification, so rotating `SESSION_TOKEN_SECRET` never locks out a client that still holds a valid password. A token revoked by a password change (below) is refused even when the old password is sent beside it; beside the *current* password the request authenticates through the password, as with any stale token
- **Changing the team password signs out every session opened before** (decision D3b). Each team session token carries the team's *session epoch*, a random value kept in a row of its own (`team-auth:{teamId}`), and a token is valid only while its epoch is the team's current one. Changing the password from the dashboard, through an emailed reset or from the super-admin console gives the team a new epoch in the same transaction as the new password, so every token minted before stops working at once: on every team, feedback, Jira and AI route (`401 session_revoked`), and on the live-session socket, where a revoked token cannot join and a socket already joined with one is cut — on its own pod at once, on the others through the cross-pod adapter, and within a minute by each pod's periodic sweep when the adapter is down. The client that changed the password receives a token under the new epoch and stays signed in, and so do its other tabs in the same browser, which take the new token over. A restore that changes which password opens a team (a whole-store restore that rolls a password back, or a team brought back after its deletion) does the same for that team; one that keeps a team's password signs nobody out
- The epoch never travels: it is not on the team record, not sent to any client, not in any backup archive, and no restore or merge rolls it back. It is random rather than a counter, so a database rollback followed by a new rotation can never reuse an earlier value and revive the tokens minted under it
- **Residuals of the session epoch, stated on purpose:**
  - **During the rolling update that ships it, and after a rollback to 41.0**, an older pod neither writes nor checks the epoch: a password change it serves revokes no session, and a token revoked elsewhere still works on it, until the last older pod is replaced. A 41.0 pod accepts the tokens this release mints (the claim is additive on the unchanged token format), so the rollout signs nobody out
  - **Tokens minted before the release, or by an older pod during the rollout, carry no epoch.** They keep working until they expire, unless the team's password is changed after they were issued; that decision compares issue times across pods, so a token issued within the clock skew between two pods of a change can survive it, or be refused once
  - **A request already past authentication finishes**: a Jira batch chunk in flight completes, and its next chunk is refused
  - **When the answer to a password change is lost** (the network), the rotating browser keeps its old token, which is revoked: it signs in again with the new password
  - **The login limiter is unchanged** (20 rejected attempts per 15 minutes per IP and team name): a room of people retrying the *old* password after being signed out can reach it from one address. The login screen tells them to use the new password or ask for a new invitation link

### Invite Credentials

- Newly minted invite links embed a dedicated **invite credential**: a stateless HMAC-signed token scoped to one team, derived on demand for any authenticated session and signed with the same `SESSION_TOKEN_SECRET`
- The credential is bound to a per-team **invite epoch** stored on the team record. Changing the team password (from the dashboard, the super-admin panel or an email reset) bumps the epoch, which **revokes every outstanding invite link at once** — the revocation ability password-embedding links never had
- Invite credentials do not expire with time (invite links have always lived until the password rotated); joining with one issues a normal, expiring session token
- The credential never contains or reveals the team password. Older invite links that embed the plaintext password keep working through the password-verify path until stage 7d removes it
- **A stable `SESSION_TOKEN_SECRET` is required for durable invite links**: without it the signing secret is process-local and random, so newly minted invite links (like sessions) stop working after every restart or when routed to another pod. The server logs an explicit startup warning in that configuration. The secret is deliberately never stored in the database or in backups — a leaked backup must not allow forging session tokens or invite credentials

### Single Sign-On (OpenID Connect)

Optional and off unless `OIDC_ENABLED=true` (`docs/agents/sso.md`).

- **The authorization code flow with PKCE (`S256`), `state` and `nonce`**, through `openid-client`, an OpenID Certified relying-party library, which checks the ID token's `iss`, `aud`, `exp`, `iat` and `nonce` claims. Its signature is not checked again: the token comes straight from the provider's token endpoint, which TLS authenticates (OpenID Connect Core 3.1.3.7). **A provider reached over plain HTTP** is accepted for intranets without TLS, with a warning at startup, but there nothing authenticates its answers: anyone on the network path between the server and the provider can sign in as anyone. Use HTTPS. Nothing of the sign-in is stored on the server until it completes: `state`, `nonce` and the PKCE verifier travel in a ten-minute cookie encrypted with AES-256-GCM, which also binds the provider's answer to the browser that asked
- **Who signed in is an HttpOnly cookie** holding a signed `sso-identity` token (twelve hours), a type no team session token passes for. Over HTTPS both cookies are `__Host-` prefixed (`Secure`, `Path=/`, no `Domain`), so a site on a sibling subdomain cannot plant its own sign-in; a cookie name sent twice reads as no sign-in. The POST routes demand a JSON body, which no other site can send with the cookie without a CORS preflight this server never answers
- **It refuses to run on a weak signing secret**: without a stable `SESSION_TOKEN_SECRET`, or with a template's example value, single sign-on stays off — a forged identity cookie would open every team linked to that person
- **A sign-in opens no team by itself.** It opens only the teams its person linked with the team's own access: the team password links a team as its facilitator (the session token's `via` claim says the password opened it), an invitation link as one of its members. A link remembers the team's session epoch, so changing the team password retires every link to the team, as it revokes every session and invitation link; a participant taken off the roster loses theirs. Who may sign in at all is decided at the provider
- **The company directory is searched only by a person signed in this way** (51.0, `docs/agents/directory.md`): a team credential proves nothing about who holds it, since anyone who reaches the application can create a team. Without single sign-on nobody searches it. This is the one thing a sign-in grants on its own: **every account the provider signs in on this client can search the directory**, from any team session, a team it created itself included, for the names and addresses the directory's client may read. Who that is (guests or external accounts, if the provider admits them) is decided at the provider: restrict the client there to the people who may see the directory, or leave `DIRECTORY_*` unset. Searches are limited per pod (120 a minute per address)
- **Audit**: linking and unlinking are recorded (`team.sso-link`, `team.sso-unlink`) with the provider's subject as the actor
- **Personal data**: each person who linked a team has one row, `oidc-identity:{id}`, holding the provider's issuer and subject, the name and email it gave at the last sign-in, and the links. It is created at the first link and removed with the last, is never on a team record or in a backup archive, and has no other retention rule, like the rest of the product. A changed `OIDC_ISSUER_URL` leaves the rows of the old issuer in place, out of their people's reach: an operator deletes them (`docs/agents/sso.md`)
- **Residuals, stated on purpose:**
  - **Disabling a person at the provider** stops their next sign-in; their identity cookie lives at most twelve hours and a team session it opened its usual seven days. Changing the team password cuts both
  - **Which member a participant is** is as soft as on the join screen: anyone holding an invitation link may choose any member who is not the facilitator, and a sign-in then remembers that choice. Since 51.0 that includes the member a session names as its facilitator, who drives that session (*Session-shared*): the team's facilitator can take the role back from the band under the session's header at any time
  - **Over plain HTTP** the cookies cannot be `Secure` or `__Host-` prefixed: a planted copy is caught only when it duplicates the real one. Use HTTPS
  - **Leaving a team keeps the sign-in**: on a shared computer, the person leaves with "Sign out of your account", which ends RetroGemini's own sign-in, so their teams are not one click away, and forgets the teams that browser opened, which the login screen lists at the top (53.0; leaving a team keeps them). It leaves the provider's session alone unless `OIDC_PROVIDER_LOGOUT=true`; the next sign-in there may then be silent. Its route counts a request only once it is JSON, which no other site can send, and on a budget of its own; a sign-out that still fails is tried once more, then said on the login screen, and that page links no team to the sign-in left behind
  - **The automatic sign-in** (`OIDC_AUTO_LOGIN=true`, off by default) only sends the browser to the provider's ordinary sign-in; it opens no team by itself. It goes once per tab, never after a voluntary sign-out in that browser until the person signs in again, and never again after a return that did not sign in, so a provider that fails cannot loop. On shared computers, set `OIDC_PROVIDER_LOGOUT=true` with it

### AI Endpoints

- All `/api/ai/*` endpoints require a valid team session token; anonymous network callers cannot drive the internal LLM
- AI is disabled by default and configured through the super-admin panel

## Security Considerations

### Team Passwords

Team passwords are **hashed at rest** (scrypt via Node's crypto module — memory-hard, salted per record). **Only a scrypt record authenticates**: a stored value in any other shape is refused, so a team record predating password hashing cannot be used to log in. Converting one is the startup migration's job alone (`server/services/passwordMigration.js`), which runs on every boot **and after either restore route** — that hook is what normally keeps a rollback to a pre-hashing archive from stranding teams. It is a best-effort pass, not a guarantee: it counts per-team failures and neither the restore routes nor the boot sequence fail on them, so a team whose conversion fails (a write conflict, a store error) cannot log in until a later boot converts it successfully. Check the migration line in the super-admin log viewer after restoring an old archive — it reports `N record(s) hashed, M failed` on every boot, including the clean one. The authentication path itself performs no writes. "At rest" covers stored data only — a verified password is also held in the running process's memory (see *Verified Passwords in Process Memory* below).

**The minimum length is 8 characters, and it is the whole policy.** Every path that *sets* a password — team creation, the team's own password change, the emailed password reset and the super-admin override — enforces the same rule from a single module (`utils/passwordPolicy.js`), which the React forms read too, so the screens and the routes cannot drift apart. There is still **no complexity, dictionary or reuse check, and no account lockout**: character-class rules are no longer recommended by either NIST SP 800-63B or OWASP ASVS, and a breached-password check would need an external service that is out of scope for an air-gapped deployment.

**Why 8 and not ASVS 2.1.1's 12.** A deliberate choice, not an oversight. The team password is a *shared* secret — read aloud or written on a whiteboard, then typed by a dozen people on phone keyboards — whereas ASVS's 12 assumes a personal password held in a password manager. The security difference on the reachable axis is nil: with `loginLimiter` allowing 20 failed attempts per 15 minutes per IP and team name (~3 800 guesses a day at two replicas), four lowercase characters fall in about two months while eight take on the order of 10⁴ years. Those figures are the login route's; the other routes that verify the password are bounded more loosely (below, pending decision D24), where eight random lowercase characters still take some fifty-seven years on average at two replicas but four fall within a day. Online guessing is already out of reach at 8 — the limiter binds, not the entropy — and the remaining gap to 12 only matters against an *offline* attack on stolen scrypt hashes, which implies a compromise with worse consequences than a guessed team password. The defect this closes was never the search space: four characters force `1234`, the team name or the sprint number, which are guessed on the first attempt and which no rate limiter can defend against.

**The rule binds on write, never on verification.** A team whose password predates it keeps logging in with the short one indefinitely; it becomes compliant the next time the password is changed. This is deliberate — refusing to verify would lock every existing team out of its own history, and an availability cost is a security property too. The consequence to state plainly: **raising the minimum does not retroactively strengthen the passwords already in use**, so an operator who wants the floor to apply everywhere has to ask teams to rotate.

Guessing is braked differently depending on the route. `/api/team/login` meters it: **20 rejected attempts per fifteen minutes, keyed on the client IP together with the team name, and counted per pod** — so a two-replica deployment admits roughly 3 800 guesses a day there from one address against one team. (`AUTH_RATE_LIMIT_MAX`, documented elsewhere as 5, governs team creation and session restore, neither of which verifies a guessed password.) **Every other team route that accepts the password does not** — `POST /api/team/:teamId` and its sub-routes, `/api/feedbacks/*` and the Jira team routes are bounded only by general per-IP request limiters, counted per pod (team reads 120 a minute, team writes 300, the template routes 300, the avatar route 300 and the own-name route 300 with limiters of their own, feedback 120 + 60, Jira 120 + 60 + 60). Those are independent instances whose budgets add up, to 1 740 a minute per pod, and team ids are public (`/api/team/list`), so a guesser gets over a thousand attempts a minute from one address against one team. Whether to meter a rejected password on those routes the way the login route does is open as decision D24 (`HARDENING_STATUS.md` → H53). A team password is a *shared* secret protecting that team's entire history.

What the browser and invite links hold:

- **Newly minted invite links carry an invite credential, not the password** (see Invite Credentials above). Links minted before this change embed the plain team password in the URL and still work, because they authenticate through the ordinary password path; treat those older invite emails and chat messages as containing the team password, and rotate the password to invalidate them.
- **The browser never persists the team password.** Saved-session data holds only the session token; a session restored after a page refresh mints invite links through the server-derived invite credential, and changing the team password from a restored session prompts for the current password.

For production deployments:

- Use strong, unique passwords for each team
- Consider network-level access controls
- Deploy behind a VPN or authenticated proxy for sensitive environments

### Verified Passwords in Process Memory

`server/services/passwordHashing.js` keeps a bounded in-memory verification cache: once a password verifies against a scrypt record, the plaintext is kept in a `Map` keyed by that stored hash string, so the next request presenting the same password costs a constant-time buffer compare instead of a fresh scrypt derivation. A team credential is checked on every team and feedback API call, and clients holding only a password resend it each time, so without the cache every such call would pay the full memory-hard derivation.

- **Only successful verifications are cached**, and every successful verification is by definition against a scrypt record — a stored value in any other shape never authenticates, so nothing else can reach the cache.
- **The cache is bounded to 1000 entries per process**; when it is full, the oldest inserted entry is evicted before a new one is added. Eviction follows insertion order, not recency of use: a cache hit does not refresh an entry's position, so a password presented on every request is still evicted once 1000 other records have been cached after it. Eviction only drops the reference — the plaintext buffer is not zeroed, so its bytes remain in the heap until it is garbage collected and that memory is reused.
- **It lives in process memory only** — never written to the database, a file or a backup — and each pod has its own. There is no expiry: an entry stays until the bound evicts it or the process exits. A password change produces a new stored hash, so an old entry can never authenticate the new credential; it simply lingers unused until evicted.

For an operator this means the memory of a running server process is credential material: a core dump, a heap snapshot, a debugger attached to the process, or memory swapped to disk can expose the cache's up-to-1000 team passwords in clear text. Treat that as a floor rather than a ceiling: a credential being verified at that instant is in the same memory whether or not the cache holds it. Mitigate it the usual way — restrict host and container access, disable core dumps, and treat pod memory dumps and heap snapshots as secrets.

This is a conscious trade-off (scrypt cost per request against plaintext residency in RAM), not an oversight. It **qualifies** the "hashed at rest" statement above — stored records and backups still hold only hashes for upgraded teams — rather than contradicting it.

### Backups and Team Passwords

Server-side backups and downloaded backup archives contain each team's stored credential — a scrypt hash for every record the startup migration has converted, which on a current deployment is all of them. **Archives created before password hashing shipped contain every password in clear text.** Restoring one puts those records back, which is why both restore routes re-run the password migration over the restored data: the records are converted immediately rather than on each team's next login, because a non-scrypt record cannot authenticate at all. Treat backup files and the super-admin credential with the same care as the database itself:

- Restrict access to the backup volume/table and to `/api/super-admin/backups/download`
- Store downloaded archives in an encrypted location and delete them when no longer needed

**An imported file has the power of a backup.** The console's Backups tab can import a backup file (`/api/super-admin/backups/import`), which then sits in the list like any other backup: a whole-store restore from it sets every team's password, and a single-team restore of a team deleted since sets that team's. Import only files this deployment, or one you operate, produced. The import itself writes nothing but the backup row — no team, setting or secret — and it is recorded with the file's SHA-256 (`backup.import`, below), so the trail names the file a later restore came from. Imported rows are never removed automatically, nor are the protected snapshots each restore takes first: delete them once they are no longer needed.

**What an archive does and does not contain.** It carries teams (with their members, retrospectives, health checks, actions and feedbacks), the team-name index, password-reset tokens and orphaned feedbacks. It does **not** carry `global-settings` — AI configuration, admin email, the info banner — nor live session state, nor anything of Jira: neither the connection (`jira-settings`) nor any team's token (`team-secret:{teamId}`, see *Jira tokens* below). Restoring into a fresh, empty database therefore restores the data but not the deployment's global configuration, which has to be re-entered from the super-admin panel.

### AI / LLM Configuration

AI is disabled by default and configured only from the super-admin panel. Four properties of that configuration matter to an operator, and all four are deliberate:

- **The API key is write-only, and stored unencrypted.** `/api/super-admin/ai-settings` answers whether a key is stored (`apiKeySet`), never the key: the console says "A key is saved" and can replace or remove it, like a team's Jira token. A key never follows the address to another server (another scheme, host or port), though the routes differ in how: the console's save (`/api/super-admin/ai-settings/save`) refuses such a move with `400 ai_api_key_required` unless it carries a key again or removes the stored one, while the previous console's saves, still served during a rolling update (`update-ai-settings`, and `test-ai` when it is sent a form), store the new address and **drop** the stored key, which then has to be entered again. Either way the super-admin credential alone no longer reads the key back, nor sends it to a host of the caller's choice with *Test*. The key is still stored in clear in the `global-settings` record of the application database (sealing it at rest is not done), and it is *not* included in backup archives (those carry team data only): access to the database is access to a live third-party API credential. During a rolling update, pods of the previous release still return the key to the console until they are replaced (*AI settings* in `docs/agents/api.md`).
- **The address is checked** (`utils/aiSettings.js`): http or https, no user name or password, no query or fragment, no whitespace, 2048 characters at most. Any host is allowed, plain http included (decision D20: internal models).
- **`allowSelfSignedCerts` disables TLS certificate verification** on the outbound call to the LLM (`rejectUnauthorized: false`). It exists for internal endpoints whose enterprise CA the container does not trust; prefer mounting that CA (see *Corporate proxy and custom CA* in the README) and leave the switch off.
- **Enabling AI exports retrospective and health check content** — ticket text, group titles, participant-authored notes, health check rating comments and the actions the team proposes, which routinely name colleagues — to whatever `apiUrl` is configured. Part of it leaves without anyone asking (49.0): every action of a retrospective or a health check is sent as soon as it is added or reworded, with the session's name, its topic and what the team wrote on it (the cards and their comments; for a health check, the dimension, its descriptions and the team's rating comments), the other topics' titles and the topic's other proposals, never an author's name. That analysis is on by default in every session, and only the facilitator's switch, session by session, or turning AI off stops it. Record that endpoint in the deployment's data-processing documentation before enabling the feature, and prefer an endpoint inside the same trust boundary as the application.

### Jira tokens

The Jira integration is off until the super administrator configures **one**
Jira address for the deployment in the console (`jira-settings`, no secret in
it). Each team then stores **one** Jira credential in its settings — a Data
Center personal access token, or a Cloud email and API token — which every
issue the team creates through RetroGemini uses. How that credential is kept:

- **Outside the team record**, in a row of its own, `team-secret:{teamId}`. The
  team record is sent to every member's browser, written whole by several
  routes, copied by merges and restores, and included in every backup archive;
  this row is none of those. No route returns the token, not even in part: the
  settings show who it belongs to and when it was saved, as Jira reported them.
- **Encrypted at rest** with AES-256-GCM (16-byte authentication tag, checked),
  under a key derived by HKDF from `SESSION_TOKEN_SECRET` (purpose
  `jira-token/v1`): a database dump alone does not hand over a Jira credential
  — provided the dump and the secret are kept apart. Keep `SESSION_TOKEN_SECRET`
  in a secret store, never next to the dumps: a dump together with the secret
  decrypts every team's token, and a Data Center personal access token often
  has no expiry. Storing a token is refused without a stable
  `SESSION_TOKEN_SECRET`, and under the example value the deployment templates
  ship (`change-me-to-a-long-random-secret`, `change-me`), whose key anyone can
  derive (`503 jira_secret_unavailable`, and a startup warning): a key derived
  from the per-process fallback would die with the pod and differ on every
  replica. Rotating `SESSION_TOKEN_SECRET` makes every stored token unreadable;
  each team's settings then say so and ask for the token again. **When the
  rotation follows a suspected leak of the secret or of a dump**, each team
  revokes its token in Jira and saves a newly issued one: entering the same
  token again leaves it decryptable from every earlier dump.
- **Bound to its team and to its Jira.** The additional authenticated data is
  `team-secret:<teamId>|<canonical base URL>`, so a row copied onto another
  team, or read after the super administrator changed the address, does not
  decrypt: a token is never sent to an address other than the one it was
  checked against. The clear `baseUrl` stored beside the ciphertext is a
  diagnosis only (it tells "the address changed" from "the key changed") and is
  never called.
- **Not in backup archives**, and neither is the connection; both are pinned by
  `__tests__/archiveContract.test.ts`. A whole-store restore keeps the secrets
  of the teams that existed before it and are in the archive, and removes the
  rest; a single-team restore of a team deleted since removes any leftover row
  before recreating it (`503 team_secret_delete_failed` when it cannot). A
  team's deletion removes its secret first, and a startup sweep removes any
  row whose team is gone (a pod from before this release deletes a team without
  its secret during a rolling update).
- **Never logged, never audited by value.** The routes never log a request
  body; the log redactor blanks `Bearer` and `Basic` credentials and any key
  named like a token, secret or API key (`apiToken`, `jiraToken`, …). The audit
  trail records `team.jira-token-change` with `cleared` and the credential that
  authenticated (`via`) — never the token or the email — and the console's
  changes as `jira-settings.update`.
- **Only the server calls Jira, and only at the configured address**: REST paths
  of its own, keys and ids validated before use, redirects never followed (one
  would carry the `Authorization` header elsewhere), answers capped at 1 MB,
  and only parsed fields passed on to a browser. The console's **Test** is the
  one call to an address taken from a request: it is reachable with the
  super-admin credential only, sends no credential, and is discussed in
  `HARDENING_STATUS.md` (the expected CodeQL `js/request-forgery` alert).

Residuals, stated rather than discovered:

- **Any team credential manages and uses the token** (maintainer decision,
  2026-10-20). "Facilitators only" is a rule of the screens, not of the routes:
  anyone who can sign in to the team — through an invitation link included —
  can set, replace and remove the token and the team's target, create issues
  with it in any project the token's account can reach, with any requester name
  in the description (the name the requester's browser sends, which nothing
  verifies), and look up through the issue-type lookup whether a project or an
  issue key exists, an issue's project and a project's issue types — metadata
  of anything the account can see, never issue content, bounded by the routes'
  per-IP limiter. Changing the stored target changes where the facilitator's
  issues go, quoted card and group context included, once their screen reads the
  team's Jira settings again (on entering Review, when the Close step's ROTI
  follow-up shows, on a reconnect): every creation, the per-action one
  included, sends the target the screen last read, never one saved behind its
  back (the batch dialog shows it). In the mode that gives each retrospective or health check
  a parent issue, the same credential can also create one parent issue per
  session (and one for the team dashboard), send a batch under a parent of its
  choosing anywhere the account reaches, and re-point a session's later
  actions to it. Since 50.0 it can also set the team's board, which reads a
  board's name, sprints and columns, and each member's Jira user, which
  searches Jira's users by login, name or email (only the login or account id
  and the display name of the match are stored, never an email), so that
  issues are assigned to any user the account may assign. Since 51.0 a member
  without a stored Jira user is matched by the address on their roster row:
  the server searches Jira's users for that address when it checks the
  assignees before a creation and when it assigns, and answers only the
  match's display name, never an address Jira holds — so a team credential
  can learn whether an address on its roster has a Jira account, and whether
  that account may be assigned issues in a project or under an issue. Nothing
  of it is stored or logged. Use a technical account restricted to the team's
  projects.
- **Changing the team password revokes every session token**, the Jira routes
  included (see *Session Tokens*). A batch chunk already past authentication
  finishes; its next chunk is refused.
- **Enabling Jira exports retrospective content to it**: each issue carries the
  action's text and context — the full text of the card it came from or, for
  an action on a group, the group's title and the full text of every card in
  the group (never their authors), quoted in anonymous sessions too
  (maintainer decision, 2026-10-20; full cards and group cards since
  2026-10-22) — the retrospective's or health check's name and date, and the
  requester's name. An issue's readers in Jira may be wider than the team.
  A session's parent issue carries the session's name and date (or the team's
  name, for the dashboard's parent) and the requester's name.
  The batch dialog previews exactly what is sent. Since 51.0 a member's email
  address on the roster is also sent to Jira, as a user search, when their
  action's issue is assigned by it. Record Jira as a recipient in the
  deployment's data-processing documentation.
- **"Allow self-signed certificates" turns certificate checking off** for every
  team's token on its way to Jira. Mount the issuing CA with
  `NODE_EXTRA_CA_CERTS` instead and leave the switch off.
- **A team deleted since the backup, brought back by either restore**, returns
  without its token, for good: its secret was deleted with it. The team enters
  a token again. It also returns with the Jira links the backup held, not the
  ones made since (see the next point).
- **An action can reach Jira twice.** A linked action is never sent again and
  two clicks at once create one issue, but four paths still create a second
  one: "Create anyway" after a lost answer, when the first issue does exist; a
  merged team and its source teams, each of which can create an issue for the
  same action until the sources are deleted; during a rolling update, a pod
  from a release before Jira, whose whole-session writes can drop a link
  written meanwhile; and **a restore to an older state**. Both restores carry
  the current record's links onto the actions the backup holds, but nothing
  carries a link that no current record holds, or the link of an action the
  backup lacks. So an action sent to Jira after the backup comes back unlinked
  when the record it was linked on is gone — an application archive restored
  into a new database, a team deleted since the backup and brought back by
  either restore, a `pg_dump` of an older state — and when the restore removed
  the action and a client still holding it saves it again: a participant still
  in a retrospective created after the backup, a client connected during a
  whole-store restore, a tab opened before the restore that edits it. The next
  "Create in Jira" creates it again as soon as the team's token works — at once
  after a `pg_dump` restored with the same `SESSION_TOKEN_SECRET`. After a
  restore to an older state, check the team's Jira project before creating
  actions again; for a team deleted from the console, restore its protected
  "Pre-delete snapshot", which holds every link. Each such issue repeats the
  action's content in Jira.

### Avatars

Each member can choose a picture in place of their initials (45.0). The choice
is stored on the team record, `memberAvatars[memberId] = { id, at }`, written
by one route, `POST /api/team/:teamId/member/avatar`.

- **Any team credential can set any member's avatar.** The route checks the
  credential (password or session token, an invitation-link login included),
  the shape of the member id and the avatar id — not who is asking, which it
  cannot know: a credential names a team, not a person. "Your own avatar" is a
  rule of the screens. The harm is bounded to a picture from the list below,
  shown beside a member's name, and the next choice replaces it.
- **Inside a session, a participant can change the picture shown for another
  participant there.** A live session's participant list is written by every
  client of the session, like its cards, and each entry carries a copy of its
  person's choice and of the time it was made. A client can therefore put any
  picture of the list, with any time, on another person's entry in that
  session, as it already can a name or a colour. The team's own record is out
  of its reach (only the route writes it), nothing but a picture of the list
  is ever drawn, and no other session or screen shows what was planted; a
  picture planted with the very time of the person's stored choice is not
  drawn either by a browser whose copy of the team holds that choice. A later
  choice of the person replaces it: any choice, the picture already stored
  picked again and a first "My initials" included (each is stored dated like
  a new picture, at least a millisecond after any choice it replaces, or by
  the server's clock alone after the largest date a number counts exactly,
  which has no next one, and stamped into the session it was made in), when
  the planted time is older than that choice; and for a time planted ahead of
  the clock, a choice made in that session, where the route's stamp replaces
  a time more than five minutes ahead of the server's clock (no choice wrote
  it). A time planted less than five minutes ahead stands until it has
  passed: that is how far two servers' clocks are allowed to differ. A
  choice made elsewhere does not reach that session while a planted time is
  ahead of it. The browsers compare the two times and never judge one by
  their own clock: a browser whose clock is wrong would otherwise write over
  a newer choice made in the person's other browser, and the two would undo
  each other without end.
- **The id is checked against a closed list and refused, never coerced.** An
  avatar id is one of the application's own ids (`utils/avatars.js`), or `null`
  for none; anything else is answered `400 invalid_avatar`. The map is rebuilt
  from its valid entries on every write, so junk another path left heals, and
  it is capped at 500 entries. A date is whole milliseconds that a number
  counts exactly: a value nothing could be dated after (1e300) is not a date,
  on the map or on a session's copy, so it cannot outrank every later choice.
  During a rolling update, the update route of a server from before 45.0
  accepts the whole map from any team credential (it keeps the keys it does
  not know): the readers take it as data, the next choice through the route
  rebuilds it, and the most it does is set a member's picture.
- **A picture is drawn from data, never from markup or a URL.** Each picture is
  a list of shapes in a closed vocabulary (eight SVG element types, seven
  colour classes, a fixed list of attributes) compiled into the bundle, and the
  screen draws it with React; a stored value only selects one of them, after it
  has been checked against the list, and is never written into the page as
  markup, an image source or a class. A value the client does not know draws
  the initials. Nothing is fetched: there is no
  upload and no remote image, so the CSP's `img-src` is not involved.
- **An anonymous session shows no chosen avatar.** One resolver decides what a
  session draws and answers nothing while the session is anonymous, because a
  picture beside a card would say who wrote it; a source test refuses any other
  read of an avatar in the components. This is what the screens show, like
  the rest of an anonymous session: its data still carries each participant's
  entry, avatar included, as it carries each card's author.
- **Nothing of it is in a URL or a log.** The choice travels in the request
  body, and the route logs no member id, avatar id or choice: a failure logs
  the error alone. A choice is not a privileged action and writes no row to the
  audit trail.
- **A name follows the same rule, and a session's dated name is the server's
  to vouch for (48.0).** `POST /api/team/:teamId/member/name`, where a person
  changes their own name, checks the team credential as the avatar route
  does, not who is asking: any team credential can rename any member, as
  `/members` always could. The route dates the name with the server's clock,
  and a dated name outranks a socket's name and an older copy of the team on
  every screen. Only that route writes the date: `/members` and `/update`
  store no date a client sends, and keep the stored name and date over any
  copy that does not carry exactly the stored date, so no credential can pin
  a name above the person's own later rename. Every client of a live session
  writes its participant list, dates included, so the server keeps a
  participant's date only when the stored session or the team record holds
  that very name and date; any other date is dropped and the name kept, and
  the roster and the record put such a name right, as they always have.
  During a rolling update a server from before 48.0 vouches for no date, and
  stores a roster as it was sent.

### Fonts and icons

The interface typeface (Geist, Geist Mono) and the icon font (Material Symbols)
are served by the deployment itself, from `public/fonts/`, and the
`font-src 'self'` directive of the CSP refuses any other origin. Nothing is
loaded from a font service, so a browser on a network without internet access
draws the same screens and tells no third party who opened them.
`e2e-prod/production-csp.spec.ts` loads the built application under its
production policy, checks that the text font and the icon font are each
loaded by name, and fails on any request that leaves the application's origin.

### Database Security

- SQLite database is unencrypted at rest
- The PostgreSQL deployment shipped in `k8s/` stores its data on an ordinary PersistentVolumeClaim with no application-level encryption; encryption at rest, if required, comes from the cluster's storage class
- Ensure the data volume has appropriate filesystem permissions
- Regular backups are recommended. The application's own backups live in a `backups` table **inside the same database they protect**, so they survive a bad restore or an accidental deletion but not the loss of the volume — keep an independent `pg_dump` outside the cluster as well (see `k8s/README.md`)

### CORS Configuration

The Socket.IO server accepts connections from any origin by default. For production:

- Deploy behind a reverse proxy that handles CORS
- Use network policies to restrict access

### SMTP Credentials

- SMTP credentials are passed via environment variables
- Do not commit credentials to source control
- Use secrets management in Kubernetes/OpenShift

### Logs, and what does not reach them

Logs leave the pod. The platform's aggregator stores them, and the super admin
can export the in-memory ring, so a secret written into a log line is a secret
that has left the deployment. Redaction therefore happens at the single point
every record passes through (`server/services/structuredLog.js`), before stdout
**and** before the ring — not at the call sites, where the next one added would
miss it.

Two mechanisms, because neither covers the other:

- **By value.** The process knows its own `SESSION_TOKEN_SECRET`,
  `SUPER_ADMIN_PASSWORD`, `POSTGRES_PASSWORD`, `SMTP_PASS`, `REDIS_PASSWORD`,
  `WIFI_PASSWORD`, `DATABASE_URL`, `REDIS_URL` and `OIDC_CLIENT_SECRET`. Any
  line containing one is blanked whatever wording produced it — an interpolated
  connection string, a helpful error message, a dumped config object. Only
  values of 8 characters or more, so a variable holding `true` cannot blank that
  word out of every line.
- **By key pattern.** For the secrets the process does *not* hold — the
  operator's LLM API key lives in the database, so no value sweep can see it —
  any key whose name ends in `password`, `passwd`, `api_key`, `apikey`,
  `secret`, `token`, `authorization` or `auth` (so `apiToken`, `jiraToken`,
  `x-api-key` too), `Bearer <token>`, and a `Basic <credential>` that decodes to
  `user:password` are matched by shape. Ordinary words are left alone: `tokens`,
  `tokenize` and `secretary` do not end in the word.

**What this is not.** It is a safety net, not a licence to log a credential
deliberately. A secret this process does not hold, in a line whose shape matches
nothing above, still reaches the log.

**The correlation id is caller-influenced and bounded on purpose.** An inbound
`X-Request-Id` is adopted so a trace can start at the edge, but only when it
matches `[A-Za-z0-9._-]{1,64}`. JSON encoding already stops log injection; the
length and charset check is what stops anyone who can reach the deployment from
having a megabyte written to the platform's log store on every request.

### The audit trail of privileged actions

The super admin is **one shared password** with no per-administrator identity
and no second factor. It reads every team's data, renames and deletes teams,
downloads and restores backups, and reconfigures the LLM endpoint.

Since 30.11 every one of those leaves a row in a `security_events` table beside
`backups`, carrying the action, the actor, the outcome, the target, the source
IP, the timestamp and the correlation id of the request that produced it. The
row survives the pod, which the in-memory log ring does not — before this, a
rolling update erased the only record that a restore had ever happened.

What is recorded: super-admin authentication (**success and failure**), team
deletion, team rename (both the team-side and the super-admin route), a team
merge (`team.merge`), a change to a team's recovery email (`team.recovery-email-change`,
from the Dashboard or the console — that address is where a password-reset
link is mailed), password changes (all three paths: the team's own rotation, a
super-admin reset, and a reset-token confirmation), backup creation, download, restore and deletion —
including the uploaded-archive restore and the whole-store download — a backup file imported into the
Backups list (`backup.import`, with the file's SHA-256 and the new backup's id, which later
`backup.restore` / `team.restore` rows carry), the restore of a single team
from a backup (`team.restore`), a backup's label or protection changed
(`backup.update`: unprotecting hands it to the retention purge), every AI
reconfiguration (`ai-settings.update`, the console's Test included, since it
saves the form it is sent first; the detail says what became of the key,
`keyChange`, never the key), the info banner every visitor reads
(`info-message.update`, with its first 200 characters), the console's
notification address (`admin-email.change`, whether it was cleared, never the
address) and its new-team mail turned on or off
(`new-team-notification.change`), an administrator's comment on a team's
feedback (`feedback.comment`) and the deletion of one (`feedback.delete`), the console's Jira connection (`jira-settings.update`: the
address every team's token is sent to, and whether certificates are checked), a
team's Jira token being saved, replaced or removed (`team.jira-token-change`,
with `cleared` and the credential that authenticated, `via`; never the token or
the email — see *Jira tokens*), a team linked to or removed from a person's
single sign-on (`team.sso-link`, `team.sso-unlink`, actor
`sso:<the provider's subject>`), and **clearing the log viewer**. That last one is not in the
audit finding's own list and belongs there: wiping the log ring is the one
action whose purpose can be to remove evidence, and the row survives it, because
the row is in the database and the ring is in memory.

**Append-only, precisely.** The application exposes exactly two operations
against that table, `appendSecurityEvent` and `listSecurityEvents`; there is no
update and no delete anywhere in the codebase, and a test asserts that surface.
The **database does not enforce it**: an operator with SQL access can delete
rows, and no application-level design prevents that. The guarantee is about the
application, not about the storage.

**Identity is attributed, not proven.** The rows answer *what happened, from
where, and whether it worked*. They do not answer *which person*, because one
credential is shared. That is a deliberate choice for a deployment whose
administrators can be named by the institution; per-administrator credentials
are a product change, not a configuration one. It stops being defensible the
day the credential is held by people who cannot be named individually. The
single sign-on rows (47.0) are the exception: `team.sso-link` and
`team.sso-unlink` name their actor `sso:<the provider's subject>`, the
provider's identifier for one person, attributed by that person's sign-in at
the provider rather than by a shared credential.

**It stores personal data: IP addresses, and with single sign-on a person's
identifier.** The source IP is what makes a failed-authentication row worth
having. The `sso:` actor is pseudonymous (the row holds no name or address,
but the provider maps the subject to one person). These are the only personal
data this table introduces. There is no retention rule and no purge — the same
position as the rest of the product (see the retention note below), and for the
same reason: an internal deployment for staff of the institution. The volume is
bounded by the rate limiters in front of the routes, not by a policy. If the
application ever becomes reachable from outside, this row is one of the things
that has to be revisited.

**Reading it.** There is deliberately no endpoint and no panel — a viewer is a
user-visible feature, and this is not one. `k8s/README.md` carries the SQL an
operator runs during an investigation.

**A failed audit write never fails the operation.** A restore that worked must
not be reported as failed because an `INSERT` did not. The loss is logged
loudly rather than swallowed; the reverse trade would let a database hiccup
take out administration entirely.

## Recommended Production Setup

1. **Deploy behind a reverse proxy** (nginx, Traefik, or platform ingress)
2. **Enable TLS** for all connections
3. **Use network policies** to restrict pod-to-pod communication
4. **Mount secrets** for SMTP credentials instead of environment variables
5. **Regular updates** of the base image and dependencies

## Dependency Security

Run regular security audits:

```bash
npm audit
```

Update dependencies regularly to address known vulnerabilities.

### Supply chain

What is in place, and what deliberately is not — a reviewer should be able to
tell the two apart without reading workflow files:

- **Every GitHub Action is pinned to a full commit SHA**, with the version in a
  trailing comment. This includes GitHub's and Docker's own actions: `@v7` is a
  tag its owner can move, so exempting first parties would have been a statement
  about who we trust rather than about what the reference guarantees. Dependabot
  updates a pinned SHA natively, so the ongoing cost is one pull request per
  release, and `__tests__/deploymentManifestParity.test.ts` fails any `uses:`
  that is not a 40-character SHA.
- **Every workflow declares least-privilege `GITHUB_TOKEN` permissions**, either
  at the top level or per job. The same test refuses a workflow that declares
  none, because silence resolves to a repository-administration setting that no
  pull request ever shows a reviewer.
- **Each release carries a CycloneDX SBOM** of the production dependency tree
  (`--omit dev`, matching the image's own `npm ci --omit=dev`), attached as a
  release asset. An air-gapped operator cannot query npm at install time, so the
  inventory has to travel with the release.
- **Automated scanning**: Dependabot with auto-merge for minor and patch
  updates, Trivy on the built image on every pull request, CodeQL code scanning,
  and `npm audit --omit=dev --audit-level=high` as a CI gate.
- **Not in place: image attestations and signatures.** The published image is
  neither signed (cosign) nor accompanied by SBOM/provenance attestations in the
  registry. Both change the production publish path, and nothing in CI can
  verify that a downstream registry mirror accepts an attestation index before a
  release depends on it. Recorded as a deliberate gap rather than an oversight.
- **AI development tooling runs third-party code in CI containers.** The
  repository's `.claude/` bootstrap clones an upstream skill set at its
  default-branch HEAD and runs its installer inside the ephemeral session
  container. That is an accepted **repository-level** exposure, not a bounded
  one: the installer runs as the session user and can reach the session's
  repository-scoped token. What narrows it is that the hook never runs on a
  developer machine, the token is scoped to this repository alone, and every
  resulting change still arrives through a reviewed pull request against a
  protected branch. It affects development tooling only — nothing in it reaches
  the runtime image. A checkout's `.gstack/`, gstack's state, can hold
  credentials of gstack's browser: its access token (`browse.json`), its
  cookies and localStorage and sessionStorage when session persistence is on
  (`session-state.json`), and the logs of the pages and requests it made,
  whose URLs gstack writes with their query values redacted. git ignores the
  directory, through its own `*` `.gitignore` or, for `.gstack/tmp/`,
  `.git/info/exclude`, and `.dockerignore` keeps it out of the Docker build
  context too (`__tests__/deploymentManifestParity.test.ts` → *Docker build
  context (.dockerignore)*).

## Version Support

Security updates are provided for the latest release only. We recommend always running the latest version.
