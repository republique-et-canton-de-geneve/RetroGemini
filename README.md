# RetroGemini

[![CI](https://github.com/republique-et-canton-de-geneve/RetroGemini/actions/workflows/ci.yml/badge.svg)](https://github.com/republique-et-canton-de-geneve/RetroGemini/actions/workflows/ci.yml)
[![Docker Pulls](https://img.shields.io/docker/pulls/jpfroud/retrogemini)](https://hub.docker.com/r/jpfroud/retrogemini)
[![License: Unlicense](https://img.shields.io/badge/license-Unlicense-blue.svg)](LICENSE)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/republique-et-canton-de-geneve/RetroGemini)

**Private-by-design, real-time Scrum retrospectives and team health checks for organizations that need to keep their data on their own infrastructure.**

RetroGemini was created at the **State of Geneva** and is already used by around **30 internal teams**. Because candid retrospective feedback can be sensitive, our public administration cannot send it to external cloud services. RetroGemini keeps the complete application and its data under the organization's control.

This makes it a strong fit for public-sector, healthcare, finance, regulated, privacy-conscious, and air-gapped environments — or simply for teams that prefer to own their tools and data.

> No external service is required at runtime. SMTP and OpenAI-compatible AI features are optional and disabled unless you configure them.

If RetroGemini solves a problem for your organization, please [star the repository](https://github.com/republique-et-canton-de-geneve/RetroGemini) so more self-hosting and Agile teams can find it.

![Start, Stop, Continue retrospective board with six fictional demo cards](public/assets/screenshots/retro-board-demo.jpg)

*Demo board with fictional data.*

![Welcome phase of a retrospective: the happiness check with its vote chart, the phase bar and timer on top, and the participants panel on the right](public/assets/screenshots/retro-welcome-demo.webp)

*Welcome phase of a retrospective: the happiness check, the phase bar and shared timer, and the live participants panel.*

![Health Checks tab of the dashboard: one row per dimension and one column per session, with the average score and the distribution of votes](public/assets/screenshots/health-check-trends.webp)

*Health Checks tab of the dashboard: the score of each dimension, session after session.*

## Try it in 60 seconds

You only need Docker:

```bash
docker run --pull=always -d \
  --name retrogemini \
  -p 8080:8080 \
  -v retro-data:/data \
  jpfroud/retrogemini:latest
```

Open [http://localhost:8080](http://localhost:8080), create a team, and start a retrospective.

The named Docker volume keeps your test data across container restarts. For a production deployment, also set a stable `SESSION_TOKEN_SECRET`, use HTTPS through your reverse proxy, and review the configuration below.

### One-click temporary demo

The **Deploy to Render** button above creates a free personal evaluation instance from the Docker image tagged `latest`.

Render's free web services sleep after 15 minutes without traffic and use an ephemeral filesystem. The demo's SQLite data is therefore cleared whenever the service sleeps, restarts, or redeploys. Use this path to explore the product, not for a real team deployment.

## What teams get

| Area | Capabilities |
| --- | --- |
| Retrospectives | Start/Stop/Continue, 4Ls, Mad/Sad/Glad, Sailboat, KALM, DAKI, Starfish, Rose/Thorn/Bud, Hot Air Balloon, Speed Car, Lean Coffee, Three Little Pigs, Plus/Delta, WRAP, FLAP, Hopes and Fears, Pre-mortem, Remember the Future, After Action Review, SWOT, Energy Levels, Mountain Climb, What? So What? Now What?, Circles and Soup, Iceberg, and custom templates — each available in English or French, chosen per retrospective from a searchable list sorted by kind |
| Languages | English and French interface for facilitators, guests and the administration console, detected from the browser and switchable at any time; "What's New" reads in your language and invitation emails follow the sender's language |
| Guided facilitation | Icebreaker, Brainstorm, Group, Vote, Discuss, Review, and Close phases, with contextual tips and timeboxes, and the same shared countdown timer in retrospectives and health checks; the Icebreaker draws from about a hundred questions per language in seven categories, and draws who answers next among the people connected; the facilitator can require every vote to be cast before anyone finishes, reset everyone's votes, and choose which topics are discussed (all, those with votes, or the most voted), and each person can search the cards of the board and the topics of the Discuss step; the Welcome step opens with a five-point check-in question the facilitator chooses from six (the sprint's mood, energy, psychological safety, team collaboration, workload and confidence), each answer named in words and each question charted in Insights |
| Open boards | A retrospective with no phases, kept open for as long as you need: everyone adds, groups, moves and votes on cards from one screen (a Lean Coffee, a standing board), anonymously or not, with a participants panel listing who is connected right now. The newest cards come first, and each person can sort by votes or search the cards. The facilitator can hide the cards, turn voting off, hide the vote count and allow unlimited votes; a retrospective in progress switches between guided and open board, both ways, without losing a card |
| Live collaboration | Real-time WebSocket sync, participant presence, who is writing or proposing an action shown at the top of the participants panel, each person's votes left in the Vote phase and who wants to move on from the topic in Discuss, each card signed with its author's name and avatar, an avatar each person can choose (hidden in anonymous sessions) and a name each person can change for themselves, anonymous brainstorming, comments, grouping, and voting |
| Continuous improvement | Action proposals, assignees, carry-over between sessions, ROTI follow-up, reports, and team health trends, from nine built-in health check models written in English and French (team health, Scrum values, psychological safety, DevOps practices, remote and hybrid work, well-being…) or the team's own |
| Sharing results | Download a retrospective's or health check's summary as Markdown or CSV, print it or save it as a PDF, from its Review and Close steps or the Dashboard, and, when email is configured, send it to the team's members; the Actions tab saves every action of the team as CSV. Files are made in the browser, and a summary never says who wrote, voted or rated what |
| Insights | A dashboard tab that reads the team's history over the last 3, 6 or 12 months or all time: sessions held, participants, cards per retrospective, actions created and closed with the median time to close, the ROTI, mood, participation and action-impact trends as charts that also open as tables, and the words the team writes most on its cards |
| Team agreements | The working agreements a team keeps, each with its number, the same on every screen, listed on the Dashboard where the facilitator adds, edits, archives and deletes them; during a retrospective or a health check anyone proposes one, everyone gives a straw vote and the facilitator accepts or rejects it, the Open Actions step reminds the team of them and the review lists those the session accepted |
| Kudos and quick polls | In a retrospective or a health check, anyone thanks a teammate with a kudos (six kinds and a short message, the sender hidden in an anonymous session) and asks the room a quick poll (yes/no, agreement, likelihood, satisfaction, T-shirt sizes, 0 to 5 or options of one's own); in a retrospective, both are written like a card, right in a column's field, and drawn on it; a poll's results show as the answers come in, unless its author or the facilitator hides them, who answered what is never shown, both are listed in the session's summary, and the Dashboard counts the kudos each member received |
| Team administration | Password-protected workspaces with a mandatory recovery email, member management, invitations, favorites and recently opened teams, search, feedback hub, backup, and restore (the whole store or a single team, also from a backup file) |
| Optional AI | OpenAI-compatible ticket grouping, an analysis of every action added to a retrospective or health check (a concrete action, one that needs more detail, or not an action, with its reason), a rewording of an action for its author or the facilitator, retrospective summaries, and cross-retrospective release analysis. Each action is sent to the LLM as soon as it is added or reworded, with its topic, what the team wrote on it and the topic's other proposals, unless the facilitator turns the analysis off for the session |
| Optional Jira | Create the actions of a retrospective or health check as Jira issues in one click, from the Review step, the Close step (the follow-up actions accepted after the ROTI) or the Dashboard, on Jira Data Center or Jira Cloud, each action then linked to its issue; once the team names its board and its members' Jira users, each issue also goes into the board's sprint or column and is assigned to the action's assignee |
| Optional single sign-on | Sign in with your organization's account through any OpenID Connect provider (Keycloak, Microsoft Entra ID, Okta, Authentik, ADFS…): the teams you opened once with their password or an invitation link are listed at every later sign-in and open in one click |
| Enterprise deployment | SQLite or PostgreSQL, multi-pod Socket.IO adapters, Redis support, rolling-update recovery, proxies, custom CAs, Kubernetes, and OpenShift |
| Privacy | Self-hosted assets, no CDN dependency, offline and air-gapped operation, non-root container, and organization-controlled storage |

## Why RetroGemini

- **Your retrospective data stays with you.** The core application makes no external service calls and can run on an isolated network.
- **It is designed for real facilitation.** Sessions follow a clear workflow rather than presenting an unstructured sticky-note board.
- **It supports the work after the retro.** Actions, decisions, health checks, reports, and follow-up remain visible over time.
- **It starts small and scales.** Use one Docker container with SQLite, or PostgreSQL plus Redis/PostgreSQL adapters for multiple pods.
- **It has real organizational usage.** The product is shaped by feedback from approximately 30 teams at the State of Geneva.
- **It is open source with a permissive public-domain license.** Use, adapt, and redistribute it without vendor lock-in.

## Docker Compose

```bash
git clone https://github.com/republique-et-canton-de-geneve/RetroGemini.git
cd RetroGemini
docker compose up -d app
```

The application is available at [http://localhost:8080](http://localhost:8080), with data persisted in the `retro-data` volume.

## Production example

Generate and keep a stable secret in your secret manager, then run:

```bash
docker run --pull=always -d \
  --name retrogemini \
  --restart unless-stopped \
  -p 8080:8080 \
  -v /path/to/retrogemini-data:/data \
  -e SESSION_TOKEN_SECRET='replace-with-a-long-random-secret' \
  -e SUPER_ADMIN_PASSWORD='replace-with-a-strong-admin-password' \
  jpfroud/retrogemini:latest
```

Put RetroGemini behind an HTTPS reverse proxy before exposing it outside a trusted network.

## Deployment options

### Docker

Build the image yourself if you do not want to pull the published image:

```bash
docker build -t retrogemini .
docker run -d \
  --name retrogemini \
  -p 8080:8080 \
  -v /path/to/data:/data \
  retrogemini
```

### Kubernetes / OpenShift

See [the Kubernetes and OpenShift guide](k8s/README.md). The container runs as a non-root user and exposes `/health` and `/ready` probes.

### Railway

1. Fork this repository.
2. Create a Railway project from your fork.
3. Add a persistent volume mounted at `/data`.
4. Deploy using the included `Dockerfile` and `railway.toml`.

Without a persistent volume, SQLite data is ephemeral and will be lost during redeployments.

## Configuration

All configuration is provided through environment variables. See [`.env.example`](.env.example) for the complete list.

| Variable | Description | Default |
| --- | --- | --- |
| `PORT` | Server port | `3000` (`8080` in Docker) |
| `DATABASE_URL` | PostgreSQL connection URL; PostgreSQL is used instead of SQLite when set | SQLite |
| `POSTGRES_HOST` | PostgreSQL host — the discrete alternative to `DATABASE_URL`, used when it is unset (what the Kubernetes manifests supply from the PostgreSQL Secret) | None |
| `POSTGRES_PORT` | PostgreSQL port | `5432` |
| `POSTGRES_USER` | PostgreSQL user | None |
| `POSTGRES_PASSWORD` | PostgreSQL password | None |
| `POSTGRES_DB` | PostgreSQL database name | None |
| `DATA_STORE_PATH` | SQLite database path | `/data/data.sqlite` |
| `REDIS_URL` | Redis connection for the multi-pod Socket.IO adapter | Disabled |
| `REDIS_HOST` / `REDIS_PORT` / `REDIS_PASSWORD` | Redis connection as discrete values, when `REDIS_URL` is not used | Disabled |
| `SMTP_HOST` | SMTP server for invitations and notifications | Disabled |
| `SMTP_PORT` | SMTP server port | `587` |
| `SMTP_SECURE` | Use TLS for SMTP | `false` |
| `SMTP_USER` | SMTP username | None |
| `SMTP_PASS` | SMTP password | None |
| `FROM_EMAIL` | Sender email address | `SMTP_USER` |
| `SUPER_ADMIN_PASSWORD` | Enable the super-admin panel | Disabled |
| `SESSION_TOKEN_SECRET` | Stable HMAC secret for sessions, invitation credentials and the WebSocket join handshake; use the same value on every pod (without it, a restart drops live participants out of their session); required to save a team's Jira token (encrypted with a key derived from it), and rotating it makes every team enter its token again | Random per process |
| `BACKUP_ENABLED` | Enable automatic server-side backups | `true` |
| `BACKUP_INTERVAL_HOURS` | Hours between automatic backups | `24` |
| `BACKUP_MAX_COUNT` | Maximum automatic backups to keep | `7` |
| `BACKUP_ON_STARTUP` | Create a backup when the server starts | `true` |
| `RESTORE_MAX_BODY_MB` | Maximum compressed restore or import upload size (the uploaded restore and the Backups tab's file import) | `128` |
| `RESTORE_MAX_DECOMPRESSED_MB` | Maximum decompressed restore or import size | `512` |
| `AUTH_RATE_LIMIT_MAX` | **Rejected** team-create / restore-session credentials per IP per 15 minutes. Only `401` responses count, so a legitimate user is never blocked however often they reload, and a session a password change revoked is not counted either. Counted **per pod** (no shared store, so a multi-pod deployment allows up to `replicas ×` this value) | `5` |
| `PUBLIC_BASE_URL` | Canonical public URL used to build mailed links. **Required to send password-reset email** — that mail carries a live token and its caller is anonymous, so without a configured origin the route answers `501 public_base_url_not_configured` rather than trusting the request's `Host`. Invitations are authenticated and fall back to the request origin when it is unset. May include a sub-path | None (invitations fall back to the request origin) |
| `CORS_ORIGIN` | Restrict Socket.IO CORS to specific origin(s) | `*` |
| `PROXY_BASE_URL` | Optional additional HTTPS application URL, such as `https://tools.example.org/retrogemini/`. The proxy preserves Host and strips the prefix. Assets, APIs, WebSockets and generated links use that prefix for its exact configured host. | Disabled |
| `TRUST_PROXY` | Express trust-proxy setting | `1` in production |
| `LOG_FORMAT` | `json` writes one line of JSON per log record — timestamp, level, source, message and the request/socket correlation id — which a cluster log aggregator can query; `text` keeps the human-readable console output. Secrets are redacted in both | `json` in production, `text` otherwise |
| `OIDC_ENABLED` | `true` turns on the optional [single sign-on](#single-sign-on-openid-connect); off, the application is exactly as without it. Requires a stable `SESSION_TOKEN_SECRET` | Disabled |
| `OIDC_ISSUER_URL` | The OpenID provider's issuer, exactly as its discovery document names it (Keycloak: `https://<host>/realms/<realm>`). Use `https`: plain `http` is accepted for an intranet without TLS, but then anyone on the network path can sign in as anyone | None |
| `OIDC_CLIENT_ID` | The client registered at the provider | None |
| `OIDC_CLIENT_SECRET` | Its secret; unset for a public client, which proves itself with PKCE alone | None |
| `OIDC_TOKEN_AUTH_METHOD` | `client_secret_basic`, `client_secret_post` or `none` | `client_secret_basic` with a secret, `none` without |
| `OIDC_SCOPES` | Scopes asked for; `openid` is always added | `openid profile email` |
| `OIDC_REDIRECT_URI` | The callback address, ending with `/api/auth/oidc/callback` | Derived from each request |
| `OIDC_PROVIDER_NAME` | The login button says "Sign in with …" | `SSO` |
| `OIDC_PROVIDER_LOGOUT` | `true`: signing out of the account also ends the provider's session (RP-initiated logout) | `false` |
| `OIDC_AUTO_LOGIN` | `true`: the home page sends whoever is not signed in yet straight to the provider (never from an invitation link, never again after a failed sign-in or a sign-out, so the team password stays available) | `false` |
| `DIRECTORY_PROVIDER` | `graph` (Microsoft Entra ID), `keycloak` or `scim`: turns on the optional [company directory](#company-directory) in the invitation dialog, for people signed in with single sign-on; unset, it is off | Disabled |
| `DIRECTORY_URL` | The directory's API: `https://graph.microsoft.com/v1.0`, `https://<host>/admin/realms/<realm>`, or a SCIM base address | None |
| `DIRECTORY_TOKEN_URL` | The OAuth 2.0 token endpoint the server gets its own token from (client credentials grant) | None |
| `DIRECTORY_CLIENT_ID` | The client the server searches as | None |
| `DIRECTORY_CLIENT_SECRET` | Its secret | None |
| `DIRECTORY_SCOPE` | The scope asked for | `https://graph.microsoft.com/.default` for `graph`, none otherwise |
| `DIRECTORY_TOKEN` | Instead of the client, a bearer token the directory issued (a SCIM server's) | None |
| `WIFI_SSID` | Wi-Fi name for an optional offline-network QR code | Disabled |
| `WIFI_PASSWORD` | Wi-Fi password for the optional QR code | Disabled |
| `PG_POOL_MAX` | PostgreSQL connections **per pod**; keep `replicas × PG_POOL_MAX` under the database's `max_connections` | `10` |
| `SESSION_CACHE_MAX` | Live sessions cached in memory per pod (bounds memory only — session state is always recoverable from the database) | `500` |
| `SESSION_CACHE_MAX_MB` | Total size, in MB of session JSON, of the per-pod session cache, beside `SESSION_CACHE_MAX`'s count (bounds memory only; the session just written is never evicted) | `32` |
| `SOCKET_MAX_BUFFER_SIZE` | Maximum Socket.IO message size in bytes (caps one session update) | `1000000` |
| `SOCKET_UPDATE_RATE` | Sustained session updates per second allowed per socket. Off by default and off in the shipped manifest — enable it only if the deployment is reachable beyond your internal network, or if a runaway client is actually observed. Start at `20` (timer sync is ~1/s per client). A throttled write is healed with the authoritative state and re-sent, never dropped | `0` (disabled) |
| `SOCKET_UPDATE_BURST` | Short update burst allowed above the sustained rate | `2 × rate` |
| `LAST_CONNECTION_DEBOUNCE_MS` | Minimum interval between refreshes of a team's last-connection date on join (avoids a write storm when a whole session reconnects) | `300000` |
| `ROSTER_BROADCAST_DEBOUNCE_MS` | Debounce window for coalescing roster rebroadcasts (avoids an O(N²) reconnect stampede); `0` broadcasts synchronously | `250` |

### Data persistence

RetroGemini supports two database backends:

- **SQLite** for a simple single-container or single-pod deployment.
- **PostgreSQL** for production and multi-pod deployments.

For SQLite, the server tries these locations in order:

1. `DATA_STORE_PATH`
2. `/data/data.sqlite`
3. `/tmp/data.sqlite` — ephemeral
4. `./data.sqlite`

A warning is logged when ephemeral storage is used.

For multiple pods, Socket.IO uses Redis when `REDIS_URL` or `REDIS_HOST` is configured. Otherwise it uses the PostgreSQL adapter when PostgreSQL is the data store.

### Corporate proxy and custom CA

The server makes outbound HTTP calls for three optional features only: the AI
endpoint, [Jira](#jira) and the [single sign-on](#single-sign-on-openid-connect) provider. **Node.js does not read `HTTP_PROXY` or
`HTTPS_PROXY` on its own**, so setting them alone changes nothing. Set
`NODE_USE_ENV_PROXY=1` as well — Node.js's own switch (Node 22.21 / 24.5 and
later; the image runs Node 26), not a RetroGemini setting — and list in
`NO_PROXY` every host the server must reach directly: an internal Jira or LLM
endpoint above all, which a corporate proxy usually cannot reach.

```bash
export NODE_USE_ENV_PROXY=1
export HTTPS_PROXY=http://proxy.example.com:8080
export HTTP_PROXY=http://proxy.example.com:8080
export NO_PROXY=localhost,127.0.0.1,jira.internal.example
export NODE_EXTRA_CA_CERTS=/path/to/corporate-ca.crt
```

`NODE_EXTRA_CA_CERTS` adds your organization's CA, for an internal Jira or LLM
endpoint or a TLS-inspecting proxy; prefer it to the "allow self-signed
certificates" switches of the AI and Jira settings, which turn certificate
checking off. SMTP does not go through the HTTP proxy. The same variables can be
configured in Docker Compose, Kubernetes, or OpenShift.

### Jira

Teams can create their actions as Jira issues. In the Review step of a
retrospective or health check, one click sends the session's new actions not yet
in Jira, and the previous actions a retrospective shows are sent one at a time;
at the Close step, the follow-up actions the team accepts after the ROTI are sent
one at a time too; in the Dashboard's Actions tab, one click sends every open
action listed there, or each one on its own. Each action then shows its issue key
as a link. Jira Data Center / Server and Jira Cloud are served by the same code.
It stays off until it is set up in two places:

1. **The super administrator connects the deployment's one Jira** in the
   administration console's *Jira* card: turn it on, enter the **Jira base
   URL** (`https://jira.example.org`, or with its context path,
   `https://intranet.example.org/jira`), press **Test** — an anonymous call that
   shows Jira's version and whether it is Cloud, saving nothing — then save.
   Changing the address later makes every team enter its token again: a token
   is bound to the address it was checked against and is never sent anywhere
   else.
2. **Each team saves one Jira token** in the Dashboard's *Settings → Jira*, and
   chooses where its issues go: a project and an issue type, the sub-tasks of
   one parent issue, or the sub-tasks of a parent issue RetroGemini creates for
   each retrospective or health check (and one for the Dashboard's actions),
   plus labels (`retrospective` by default). In both sub-task modes, another
   parent issue can be named when the actions are sent. The team can also name
   its Jira board there, and each member's Jira user: each issue then goes into
   the active sprint of a Scrum board (else the next one; a sub-task follows its
   parent) or into the column chosen on a Kanban board, and is assigned to the
   Jira user of its action's assignee. The issue is created even when Jira
   refuses either step, and the results say so beside its key.
   - **Data Center / Server:** a personal access token (Jira 8.14 or later),
     with the email left empty.
   - **Cloud:** the account's email and a **classic API token**, not an API
     token "with scopes", which works only through Atlassian's API gateway and
     not against your site's address. Cloud API tokens expire within a year:
     plan to replace it.
   - **Use a technical account.** The token belongs to the team: anyone signed
     in to the team, through an invitation link included, can create issues
     with it through RetroGemini, change where they go, look up which
     projects, issue keys and boards its account can see, and search the Jira
     users it can see by login, name or email, to whom the team's issues are
     then assigned. Each issue carries the name the requester's browser sent,
     which RetroGemini cannot verify. Give that account access to the team's
     projects only.

The token is write-only: checked against Jira when it is saved, encrypted at rest
with a key derived from `SESSION_TOKEN_SECRET`, never sent back to a browser, and
not in backup archives (see [SECURITY.md](SECURITY.md)). Saving one therefore
**requires a stable `SESSION_TOKEN_SECRET`** other than the templates' example
value, kept in a secret store and never next to the database dumps (the two
together open every team's token), and rotating that secret makes every team
enter its token again — a newly issued one when the rotation follows a leak.
After restoring an application archive into a new database, re-enter the Jira
settings in the console, and every team its token
([k8s/README.md](k8s/README.md#jira)). **After any restore to an older state**,
an action sent to Jira after the backup can show as not in Jira: check the
team's Jira project before pressing "Create in Jira (N)".

**The server talks to Jira, never the browser** — the Content-Security-Policy
forbids the browser from doing so, and Jira Data Center sends no CORS headers.
The application pods therefore need **egress to Jira**, the proxy settings above
when Jira is reached through a proxy (with an internal Jira in `NO_PROXY`), and
`NODE_EXTRA_CA_CERTS` when Jira's certificate comes from an internal CA. No new
environment variable is involved.

What an issue holds: the action's text as its summary (one line, at most 255
characters), and a description naming the retrospective or health check, its
date, the card the action came from, quoted in full, or for an action on a
group the group's title and the full text of each of its cards, one per line,
in the board's order (in anonymous sessions too, never naming an author), and
who asked, written in the session's template language; the labels come from
the team's target. Cards are never shortened; only Jira's own limits shorten
the issue: the summary is the action's text up to 255 characters, and a
description longer than 32,767 characters lists as many whole cards as fit and
says how many more are in RetroGemini. The name of the person who asked is cut
at 80 characters. An action whose card no longer exists (its retrospective was
deleted) quotes the context saved with it, which may be shortened. In the mode with a parent issue per session, each
parent issue carries the session's name and date (the team's name for the
Dashboard's parent) and who asked, in the same language. Required custom fields are not supported: Jira's own
message is shown instead. An action already linked to an issue is never sent
again, and two clicks at once create one issue. When Jira's answer is lost, the
action says it may already be in Jira and asks the facilitator to check before
creating it anyway — which creates a second issue if the first one exists. The
other cases where an action can reach Jira twice (a merged team whose source
teams are not deleted yet, a rolling update from a release before Jira, a
restore to an older state) are listed with the residuals in
[SECURITY.md](SECURITY.md#jira-tokens). Nothing
comes back from Jira: closing the issue does not close the action.

### Single sign-on (OpenID Connect)

People can sign in with their organization's account through any OpenID
Connect provider: Keycloak, Microsoft Entra ID, Okta, Authentik, ADFS, Google…
It is off unless `OIDC_ENABLED=true`, and off it changes nothing.

A sign-in does not replace the team password or the invitation links: it
remembers them. The first time, people open their teams the way they always
did — the team password (the facilitator's access) or an invitation link (a
participant's) — and each team they open that way is linked to their account.
Every later sign-in lists those teams on the login screen and opens them in one
click, as the facilitator or as the member they joined as. Changing a team's
password retires every link to that team, as it already signs out every
session and voids every invitation link; a member taken off the roster loses
theirs. A linked team opens without its password from every list of the login
screen, the favourites included. Leaving a team keeps the sign-in; "Sign out of
your account", in the top bar and on the login screen, ends it, and with
`OIDC_PROVIDER_LOGOUT=true` the provider's session as well. With
`OIDC_AUTO_LOGIN=true` the home page goes straight to the provider, and
someone already signed in there comes back without a form; a failed sign-in or
a sign-out leaves the team password on screen instead of trying again.

1. **Register a client at the provider**: the authorization code flow, the
   redirect URI `https://<your application address>/api/auth/oidc/callback`
   (one per address people use), confidential with a secret or public (PKCE
   `S256` is always sent). Who may sign in is decided there.
2. **Set the variables** of the [configuration table](#configuration) —
   `OIDC_ENABLED`, `OIDC_ISSUER_URL`, `OIDC_CLIENT_ID` and, for a confidential
   client, `OIDC_CLIENT_SECRET` — beside a stable `SESSION_TOKEN_SECRET`, which
   signs and encrypts the sign-in cookies. On Kubernetes and OpenShift, they
   live in `k8s/secrets-templates/oidc-secret.yaml`.
3. **Read the `[SSO]` line** each pod logs at startup: it says whether single
   sign-on is on, or which value keeps it off.

The provider must be reachable from the server (an internal CA in
`NODE_EXTRA_CA_CERTS`, a proxy as above). The sign-in cookies are HttpOnly,
and `__Host-` prefixed over HTTPS. The model, the provider-side settings, the
residuals and the tests are in [`docs/agents/sso.md`](docs/agents/sso.md).

### Company directory

The invitation dialog of a retrospective or health check can find a colleague
in the organization's directory by first or last name, and mail them the
invitation from the session. It is off unless `DIRECTORY_PROVIDER` is set, and
typing addresses always stays: when the directory is off, unreachable or finds
nobody, the dialog says so and the address field is right there.

The server searches as itself, with a client an administrator grants read
access to the directory's users; the person searching needs no right in the
directory. The search is shown only to people signed in with
[single sign-on](#single-sign-on-openid-connect): a team password proves
nothing about who holds it, since anyone who reaches the application can
create a team. Without single sign-on, nobody searches and addresses are typed.

| Directory | `DIRECTORY_PROVIDER` | API | Rights the client needs |
| --- | --- | --- | --- |
| Microsoft Entra ID | `graph` | Microsoft Graph `GET /users` | Application permission `User.Read.All`, with an administrator's consent |
| Keycloak | `keycloak` | Admin REST API `GET /admin/realms/<realm>/users` | A confidential client with "Service accounts" on, and the `realm-management` role `view-users` |
| Any SCIM 2.0 service | `scim` | `GET /Users` with a filter | Read access to users, as the service grants it |

An OpenID Connect sign-in gives no way to search a directory: whichever
provider signs people in, the directory is this separate integration. The
directories the product does not speak to yet (an Active Directory or another
LDAP directory reached directly, Okta, Google Workspace), the API and rights
each would need, and the tests are in
[`docs/agents/directory.md`](docs/agents/directory.md).

## Architecture

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS
- **Backend:** Express 5, Socket.IO 4
- **Storage:** SQLite with WAL mode or PostgreSQL
- **Scale-out:** Redis or PostgreSQL Socket.IO adapter
- **Container:** Node 26 Alpine, non-root user
- **Delivery:** JSON answers over 1 KiB are gzipped, the hashed bundle is precompressed at build time and cached for a year, and `index.html` is revalidated on every load, with no proxy configuration needed

The application is designed to survive rolling updates: session state is persisted, WebSocket clients reconnect automatically, and participants rejoin their active session.

## Quality and security

Every pull request runs linting, TypeScript checks, unit and integration tests, a production build, dependency review, CodeQL analysis, and container vulnerability scanning.

Useful local checks:

```bash
npm run lint
npm run type-check
npm test
npm run build
npm run test:e2e
```

See [MAINTENANCE.md](MAINTENANCE.md), [HARDENING_STATUS.md](HARDENING_STATUS.md), [SECURITY.md](SECURITY.md), and [ACCESSIBILITY.md](ACCESSIBILITY.md) for details.

Accessibility is gated on every pull request — an axe-core run over the main flows (with two participants of different colours), the super-admin console tab by tab and its dialogs, the Jira screens and the backup import card, every audited state capped at zero in `e2e/helpers/axe.ts` → `BASELINE`, and `eslint-plugin-jsx-a11y` inside the lint budget. Both are ratchets: the number they allow may fall, never rise. [ACCESSIBILITY.md](ACCESSIBILITY.md) states what is tested, what was fixed, and what is still missing.

## Development

Requirements: Node.js 22+ and npm.

```bash
npm install
npm run start
```

In another terminal:

```bash
npm run dev
```

The backend runs on port 3000 and the Vite development server on port 5173.

## Built with AI assistance, not dependent on AI

RetroGemini was developed with extensive assistance from Gemini, Claude, and Codex. That describes the development process, not a runtime dependency: the application works without an internet connection or an AI service.

Administrators can optionally connect an OpenAI-compatible model for grouping suggestions, summaries and a check of each action as it is added. Those features remain off until explicitly configured; once they are, every session checks its actions unless its facilitator turns the analysis off.

## Contributing

Bug reports, feature requests, documentation improvements, translations, and code contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

If you deploy RetroGemini, consider opening a discussion or issue to share your environment and feedback. Real-world deployment notes help other organizations adopt it.

## License

RetroGemini is released into the public domain under [The Unlicense](LICENSE). You may use, copy, modify, and distribute it for any purpose without conditions.
