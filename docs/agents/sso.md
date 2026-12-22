# Single Sign-On (OpenID Connect)

> Part of the agent guide, moved out of `AGENTS.md` so that it is read when its area is touched, not loaded into every session. A section named in italics elsewhere (*Avatars*, *The look*, *Jira*…) is a file of this folder: the index in `AGENTS.md` says which.

RetroGemini can let people sign in with their organization's account through
any OpenID Connect provider: Keycloak, Microsoft Entra ID, Okta, Authentik,
ADFS, Google, Zitadel, Dex… **It is optional and off by default.** Off, nothing
changes: the routes answer that it is off, the login screen shows nothing of
it, and no request goes to a provider.

A sign-in does **not** replace the team password or the invitation links: it
remembers them. The first time someone signs in, they reach their teams the way
they always did — the team password (the facilitator's access) or an
invitation link (a participant's) — and each team they open that way is
**linked** to their account. Every later sign-in lists those teams and opens
them in one click, without the password or the link, from every list of the
login screen: the panel's, the favourites, the teams opened last and the team
list.

Two optional behaviours sit on top, each off by default: the **automatic
sign-in** (`OIDC_AUTO_LOGIN`), where the home page goes to the provider by
itself, and the **provider logout** (`OIDC_PROVIDER_LOGOUT`), where signing out
of the account ends the provider's session too.

## Files

| File | What it holds |
|---|---|
| `server/services/oidcConfig.js` | The `OIDC_*` variables, read and checked once (pure) |
| `server/services/oidcService.js` | The conversation with the provider (`openid-client`), the sealed flow cookie, `createSingleSignOn` (the startup check and its log line) |
| `server/services/ssoLinks.js` | The rules of a link (pure): the identity id, which link wins, when a link opens its team |
| `server/routes/oidcRoutes.js` | The seven routes under `/api/auth/oidc/`, the cookies, the audit rows |
| `server/services/dataStore.js` | `loadSsoIdentity` / `updateSsoIdentity`: the `oidc-identity:{id}` rows |
| `server/services/sessionTokens.js` | The `via` claim of team session tokens, the `sso-identity` token type |
| `services/ssoService.ts` | The browser's snapshot (`useSso`), the route calls, the return from the provider (`ssoLanding`) |
| `components/login/SsoPanel.tsx` | The login screen's panel: sign in, who is signed in, the linked teams |
| `components/login/SsoLinkHint.tsx` | The line under the password, creation and join forms |
| `components/login/ssoMessages.ts` | The message of a refused enter, shared by the panel and the team list |
| `components/TeamLogin.tsx` | The team list's linked rows, which open by the sign-in; the automatic sign-in's trip to the provider |
| `components/AppHeader.tsx` | The header's Logout (leaves the team) and "Sign out of your account" |
| `App.tsx` | Linking the team opened, opening a linked team, leaving the team, signing out of the account, when the automatic sign-in may run |

## Configuration

Every value is an environment variable; nothing in the repository names an
organization, a URL of one, or a secret.

| Variable | Meaning | Default |
|---|---|---|
| `OIDC_ENABLED` | `true` turns single sign-on on; anything else leaves it off | off |
| `OIDC_ISSUER_URL` | The provider's issuer, exactly as its discovery document names it (Keycloak: `https://<host>/realms/<realm>`, no trailing slash). Discovery reads `<issuer>/.well-known/openid-configuration` | required |
| `OIDC_CLIENT_ID` | The client registered at the provider | required |
| `OIDC_CLIENT_SECRET` | Its secret (a confidential client). Unset: a public client, which proves itself with PKCE alone | none |
| `OIDC_TOKEN_AUTH_METHOD` | `client_secret_basic`, `client_secret_post` or `none` | `client_secret_basic` with a secret, `none` without |
| `OIDC_SCOPES` | Space- or comma-separated; `openid` is always added | `openid profile email` |
| `OIDC_REDIRECT_URI` | The callback address, ending with `/api/auth/oidc/callback`. Unset, it is derived from each request (its `PROXY_BASE_URL` mount, else its own origin) | derived |
| `OIDC_PROVIDER_NAME` | What the button says: "Sign in with …" (40 characters at most) | `SSO` |
| `OIDC_PROVIDER_LOGOUT` | `true`: signing out of the account also ends the provider's session (RP-initiated logout), when the provider publishes an `end_session_endpoint` | off |
| `OIDC_AUTO_LOGIN` | `true`: the home page goes to the provider by itself when nobody is signed in (*The automatic sign-in*) | off |

**Single sign-on refuses to run without a stable `SESSION_TOKEN_SECRET`** that
is not one of the templates' example values (`tokenService.canSealSecrets`):
the identity cookie is signed, and the flow cookie sealed, with keys derived
from it. A per-process secret would sign everyone out at every restart and make
every second pod refuse the callback; a published value would let anyone forge
a sign-in. The pod logs one `[SSO]` line at startup saying whether it is on, or
which value keeps it off — never the client secret, which
`structuredLog.js` redacts by value too.

**HTTP.** The provider may be reached over plain HTTP (an intranet without
TLS); the server warns at startup unless it is on the machine itself, and
says what it costs: the ID token is trusted because TLS vouches for the token
endpoint it comes from (its signature is not checked again, see *The
sign-in*), so over plain HTTP anyone on the network path between the server
and the provider can sign in as anyone. The redirect address follows the
application's own scheme.

**Network and trust.** The server calls the provider (discovery, the token
and UserInfo) through Node's `fetch`: an internal CA goes in
`NODE_EXTRA_CA_CERTS`, a proxy needs `NODE_USE_ENV_PROXY=1` with
`HTTPS_PROXY` / `NO_PROXY`, as for Jira and the AI endpoint (*Deployment*). The
browser goes to the provider itself; the CSP is untouched, since a sign-in is a
navigation, never a request of the page.

### Registering the client at the provider

What every provider needs, here in Keycloak's words:

- **Client type** OpenID Connect, **Standard flow** (authorization code) on,
  everything else (implicit, direct access grants, service accounts) off.
- **Client authentication** on for a confidential client (then set
  `OIDC_CLIENT_SECRET`), off for a public one.
- **PKCE**: RetroGemini always sends `S256`; set *Proof Key for Code Exchange
  Code Challenge Method* to `S256` to require it.
- **Valid redirect URIs**: `https://<the application's address>/api/auth/oidc/callback`,
  one per address people use (a `PROXY_BASE_URL` mount adds
  `https://<proxy host>/<prefix>/api/auth/oidc/callback`).
- **Valid post logout redirect URIs** (only with `OIDC_PROVIDER_LOGOUT=true`):
  the application's address itself, `https://<host>/`.
- **Web origins**: none needed; the browser never calls the provider from a script.
- **Who may sign in** is the provider's decision: restrict the client there
  (Keycloak: a client role checked by the authentication flow, or a
  dedicated realm). RetroGemini opens no team to a sign-in on its own: only
  the teams its person linked with the team's own access. The one thing a
  sign-in grants by itself is the company directory search (*Company
  directory*): every account the provider signs in on this client, guests
  and external accounts included if it admits them, can search the directory
  from any team session, a team it created itself included. Restrict the
  client to the people who may see the directory's names and addresses, or
  leave `DIRECTORY_*` unset.

Elsewhere: Entra ID's issuer is `https://login.microsoftonline.com/<tenant id>/v2.0`,
with the tenant's id (a GUID), never its domain name, `organizations` or
`common`: the ID tokens name the id, and a sign-in whose ID token names
another issuer than `OIDC_ISSUER_URL` is refused (`reason=failed`, the server
log naming both). Set `OIDC_TOKEN_AUTH_METHOD=client_secret_post` there. ADFS's
`https://<adfs host>/adfs`, Okta's `https://<org>.okta.com/oauth2/default`.

## The sign-in

1. **`GET /api/auth/oidc/login`** — the panel's "Sign in with …" link. The
   server generates `state`, `nonce` and a PKCE verifier, seals them with the
   callback address in a cookie (AES-256-GCM, key `deriveKey('oidc-flow/v1')`,
   ten minutes) and sends the browser to the provider. The provider is
   discovered on the first sign-in, not at boot: a provider that is down never
   stops a pod, and a failed discovery is tried again by the next sign-in.
2. **`GET /api/auth/oidc/callback`** — the provider's answer. The flow cookie
   is cleared whatever happens (one answer per sign-in), its `state` compared
   before anything is sent anywhere, then `openid-client` exchanges the code
   and checks the ID token's claims (`iss`, `aud`, `exp`, `iat`, `nonce`, the
   `iss` response parameter). Not its signature: the token comes straight
   from the token endpoint, which TLS authenticates (OpenID Connect Core
   3.1.3.7); a check against the published keys would refuse the providers
   that sign with the client secret (HS256) and protect nothing over plain
   HTTP, where whoever answers for the token endpoint answers for the keys
   too. An ID token whose issuer is
   not `OIDC_ISSUER_URL` (the library lets Entra ID and Azure AD B2C tokens
   name another) is refused, both issuers in the log: its cookie would be
   refused on every later request. A profile missing from the
   ID token, or an email claim that is not one valid address, is completed
   from UserInfo, best-effort. The server sets the
   identity cookie and sends the browser to `<base>?sso=signed-in`; a failure
   goes to `<base>?sso=error&reason=…` (`denied`, `expired`, `unavailable`,
   `failed`, `disabled`), which the login screen says in words. The
   provider's error code is logged only when it is one (letters, digits,
   `_ . -`, 64 at most), else as `invalid`: the callback's address is
   anyone's text. Past the rate limit (120 a minute per address and pod),
   `/login` and `/callback` send the browser back with
   `reason=unavailable`, never to a page of JSON.
3. The application reads `?sso=` once (`ssoLanding`), removes it from the
   address, and asks `GET /api/auth/oidc/session` who is signed in.

**From an invitation's join screen.** `?join=` leaves the address as soon as
App reads it, so the join screen's "Sign in with … to find this team again
next time" remembers the invitation in the tab first (`sessionStorage`, for one
sign-in and fifteen minutes at most) and App opens it again on the way back —
whether the sign-in succeeded or was cancelled, so a guest who changes their
mind still joins. A sign-in started from the team list forgets it.

Any pod can answer any step: the flow cookie holds everything step 2 needs.

## The automatic sign-in

With `OIDC_AUTO_LOGIN=true`, `/session` says `autoLogin: true` and the login
screen's team list goes to the provider by itself when nobody is signed in:
it shows "Signing you in with …" and follows the panel's own link
(`signInAutomatically` in `services/ssoService.ts`). It is an ordinary
authorization request, without `prompt=none`: a provider that remembers the
person sends them straight back, signed in, their linked teams one click away;
one that does not shows its own sign-in form. Nothing else changes: the first
access to a team keeps its password or invitation, and the password form stays
one click away.

**When it runs.** Only on the team list (never on a reset link, an invitation,
a form being filled or a notice such as "nothing to join"), and only once the
page has settled: the team and console sessions restored or found absent, no
super-admin session, no sign-out made in that page (`autoSignInReady` in
`App.tsx`). A team session restored from the browser opens its team, as
before.

**Its brakes**, so that it never loops and the password always stays a way in
(`automaticSignInAllowed`):

- **Once per tab.** The tab notes the trip before it leaves
  (`sessionStorage`, `retro-sso-auto-paused`), and every return notes it too.
  Only a read of the session that finds the person clears it (`readSession`),
  so that a later expiry may go again. Any other return (cancelled, refused,
  failed, a provider down), or a sign-in the server then does not accept (a
  cookie it cannot read, an identity it refuses), keeps it, so the login
  screen says why and stays, with its link and the team passwords. A reload of
  that tab does not go again, and neither does Back from the provider's own
  form: a page the browser brings back from its back/forward cache would keep
  its "Signing you in" state, so `pageshow` (`event.persisted`) shows the link
  again (`TeamLogin.tsx`).
- **A voluntary sign-out** (the header's "Sign out of your account" or the
  panel's "Sign out") stops it in that browser (`localStorage`,
  `retro-sso-auto-off`) until the person presses "Sign in with …" again.
- **`/?sso=off`** reaches the login screen without the trip, for that tab: a
  bookmark for someone who works with the team password, or an operator whose
  provider is down.
- **A reset link** brakes its tab the same way (`TeamLogin.tsx`): the person
  came for a team password, so the team list the reset ends on, once the
  link has left the address, stays for the new password to open the team.
- A browser that refuses storage counts as braked: no automatic sign-in.

On a shared computer, set `OIDC_PROVIDER_LOGOUT=true` with it: without it, the
provider still remembers the person who signed out of RetroGemini, and the
next "Sign in with …" there comes back as them.

## The cookies

- **The identity cookie** carries an `sso-identity` token (`sessionTokens.js`):
  the identity id, the issuer, the subject, the name and the email, signed,
  for **twelve hours**. Its own type, so it is never a team session token and no
  team token passes for it. A sign-in made under another `OIDC_ISSUER_URL` is
  no sign-in.
- **HttpOnly**: no script of the page ever reads it — not even ours, which asks
  the server instead.
- **`__Host-` over HTTPS** (`Secure`, `Path=/`, no `Domain`): a site on a
  sibling subdomain — another application of the same cluster domain — cannot
  plant its own sign-in in this application's browser. Over plain HTTP, where
  `Secure` cannot be set, the names carry no prefix, and **a name sent twice is
  read as none**: that is what a planted copy looks like.
- **`SameSite=Lax`**, which the callback needs (it arrives by a top-level
  navigation from the provider).
- **The POST routes demand a JSON body** (`415 json_required` otherwise): a
  sibling subdomain is the same *site*, so `Lax` would not keep the cookie off
  its forms, but a JSON request cannot be sent cross-origin without a CORS
  preflight, which this server never answers. The refusal comes **before any
  rate limiter counts the request** (`jsonPost` in `oidcRoutes.js`): any site
  can make a browser send posts that are not JSON, and counted, they used up
  the address's budget until its person's own sign-out was refused (found by
  the 47.0 review).

## Links

A link is stored on the person's record, never on the team record (see
*Data Persistence*): `teams[<teamId>] = { role, memberId?, sessionEpoch, linkedAt }`.

**How a link is made — `POST /api/auth/oidc/link { teamId, sessionToken, memberId? }`.**
The client sends it by itself (`App.tsx`) whenever a team screen is open, a
person is signed in, and the session was not opened by single sign-on: after a
password login, a team creation, an invitation join, or a sign-in made while a
team was already open. The proof is a current session token of that team.
It is sent once per team, member and token in a page; one that fails (a pod
restarting, a pod of the previous release answering the route with the
application's page during a rolling update) is sent again after 5 s, 30 s and
2 min while the team stays open (`SSO_LINK_RETRY_MS`), then left until the
next page load or token.

- **A facilitator link needs a session opened with the team password.** Team
  session tokens carry an additive `via` claim (`team-password`, `invite`,
  `sso`): `/api/team/login` mints `team-password` when the password
  authenticated (an old link embedding the password included), `invite`
  otherwise; team creation and the password change mint `team-password`; the
  SSO entry mints `sso`. A token from before this release has none and links
  no facilitator (`403 sso_password_required`); the next password login does.
- **A participant link needs a member of the roster** who is not the
  facilitator row (`404 member_not_found`, `403 sso_password_required`). Any
  current session token proves the team access; which member is the person is
  as soft as it is on the join screen today.
- **A facilitator link is never replaced by a participant one** while it is
  current: a facilitator who opens their own invitation link stays the
  facilitator. A participant link follows the latest member chosen.
- Linking again changes nothing and records nothing.
- **At most `SSO_MAX_LINKS` (100) teams per person** (`409 sso_link_limit`
  for a new one; a team already linked can always be linked again): every
  `/session` reads each link's team, so a record cannot grow without end.

**When a link opens its team** (`linkStatus`): the team exists, **its session
epoch is still the one the link was made under**, and, for a participant, the
member is still on the roster. Changing the team password gives the team a new
epoch and revokes every session and invitation link (decision D3b): it retires
every link to the team too. The facilitator who changed it keeps theirs — the
password route answers a `team-password` token and the client links it again —
everyone else links again with the new password or a new invitation link. A
participant taken off the roster loses theirs. A whole-store restore that
changes a team's password rotates its epoch, so it retires its links as well.

**`POST /api/auth/oidc/enter { teamId }`** mints a team session token
(`via: 'sso'`) under the team's current epoch, read before the record as the
password login does, and answers `{ team, sessionToken, role, memberId }`.
The token carries the link's role too, the additive `role` claim
(`facilitator`, `participant`), signed beside `via: 'sso'` only: a
participant's link opens no facilitator seat. The agreement routes read it
(*Team agreements*); an `sso` token without it, minted by the release before
or by an older pod during the rollout, keeps the meaning it had, the
facilitator seat, until it expires (seven days).
The client opens it as a password login (the facilitator: the Dashboard, the
facilitator row) or as an invitation (a member: what that member joins).
`409 sso_link_revoked` / `409 sso_member_removed` say why it did not open.

**`GET /api/auth/oidc/session`** answers the links with their status and the
team's current name; a link to a deleted team leaves the record there. The
links are read eight at a time, and a team whose summary PostgreSQL refuses (a
lone surrogate or a NUL escape in its text, read as `jsonb`) is read from its
full record, as the socket handlers' roster is: one such team must not hide
every team of everyone linked to it.
**`POST /api/auth/oidc/unlink`** removes one; the record goes with the last.

**From every list.** The login screen's team list (the favourites, the teams
this browser opened last, the search's matches and all teams) marks each team
a current link opens ("Opens
with your account", a key icon, before the member count) and opens it by
`/enter` as the panel does, one team at a time (`aria-disabled` while it
opens). A link that no longer opens its team (its password changed, the member
left the roster, a server that cannot answer) lands on that team's password
form, saying why (`enterErrorKey`), and the snapshot is read again. A team with
no current link asks for its password, as before.

**The panel's list folds away** (51.1). Signed in, the panel says who, then
"N teams linked to your account": a button with `aria-expanded` and
`aria-controls` that unfolds the linked teams, each with its role and its
"Remove … from your account". It comes folded while every link opens its team,
so the team list below keeps the room on a laptop screen: each of those teams
opens from it too. A link that needs attention (`revoked`, `member_removed`)
unfolds it, its reason read without a click, and removing a team keeps it
unfolded. Unfolded, it shows about four rows and scrolls past them.

## Signing out

Leaving a team and signing out of the account are two doors (51.0, the
owner's request: "quitter une équipe conserve la session SSO", with "une action
distincte pour se déconnecter du compte").

- **The header's Logout leaves the team** and keeps the single sign-on, as do
  a participant leaving a session, a deleted team and a revoked or expired
  team session: the login screen shows the person's other teams, each one
  click away.
- **"Sign out of your account"**, the header's second button while someone is
  signed in (icon `no_accounts`, its name in `aria-label` and `title`), ends
  the team session and the single sign-on: on a shared computer the next
  person must not find this person's teams one click away. For the same reason
  it forgets the teams this browser opened, which the team list shows at its
  top (53.0, `forgetRecentTeams` in `components/login/recentTeams.ts`), before
  the request goes, so a refused sign-out forgets them too; Logout keeps them,
  and the favourites, which someone chose, stay. It also stops the
  automatic sign-in in that browser (*The automatic sign-in*). It sends
  `POST /api/auth/oidc/logout` whatever the tab believes: a
  sign-in made in another tab, or a `/session` read that failed as the page
  loaded, leaves the tab saying nobody while the browser holds the cookie
  (off, the route answers 404 and nothing changes). With
  `OIDC_PROVIDER_LOGOUT=true` the browser then goes to the
  provider's `end_session_endpoint` (`client_id` and
  `post_logout_redirect_uri`, no `id_token_hint`: Keycloak then asks for a
  confirmation, which is acceptable for a sign-out) once the writes queued
  before the sign-out are sent, three seconds at most (`leaveForEndSession`):
  `dataService.logout()` keeps the credentials for them, but a page that has
  left sends nothing. The route answers that address only when the request
  carried a current identity cookie, read before it is cleared: someone who
  opened a team with its password and never signed in here stays in the
  application (`endSessionUrl: null`), as before single sign-on.
- **A sign-out that fails is said, and links nothing.** The route has a
  budget of its own (`logoutLimiterMax`, 120 a minute per address and pod),
  so an address's busy writes never refuse it. "Sign out of your account"
  tries a failed sign-out once more (a pod restarting, a dropped connection); failing
  again, the snapshot says so (`signOutFailed` in `services/ssoService.ts`)
  until a sign-out succeeds: the panel shows "You could not be signed out.
  Please try again." beside the sign-in still there, App links no team to it
  from that page, and the forms' hint promises no link. On a shared computer
  the next person's teams would otherwise become the previous person's.
  `404 sso_disabled` is not a failure: there was nothing to end.
- **The panel's "Sign out"** does what "Sign out of your account" does to the
  single sign-on and to the teams this browser opened (`onSignOut`, which
  `TeamLogin` gives it), in one try: a failure is said at once, and pressing it
  again tries again.

## Data and audit

- **`oidc-identity:{id}`**, one row per person who linked at least one team,
  `id` the base64url SHA-256 of `issuer + "\n" + subject`. It stores the
  issuer, the subject, the name and the email as the provider last gave them
  (the email cleaned and kept only when it is one valid address, the rule of
  *Email addresses*), when it was created and last signed in, and the links. Created at the first
  link, refreshed at each sign-in, removed with the last link: nobody who never
  linked a team is stored. Written only through `updateSsoIdentity` (row lock,
  synchronous updater, `SSO_IDENTITY_DELETE` removes it). **A changed
  `OIDC_ISSUER_URL`** (a new provider host, a renamed realm) gives everyone a
  new, empty identity, since the id digests the issuer: their links must be
  made again, and the rows of the old issuer, which nobody can reach to unlink
  any more, stay until an operator deletes them (each row names its `issuer`;
  see *The console does not show the links* below).
- **Not in any archive** (an archive holds `team:` rows and `retro-meta`), so a
  restore never brings a link back and never removes one; a merge creates a new
  team id, which no link names.
- **Audit**: `team.sso-link` and `team.sso-unlink`, actor
  `sso:<the provider's subject>`, target the team, detail the role (and, for a
  link, the credential that proved the access), never a token. Opening a team
  by single sign-on is not recorded, as a password login is not.

## Zero downtime

- The flow cookie is sealed with a key every pod derives from the same secret,
  so the callback may land on another pod, or on a pod started since.
- The `via` and `role` claims are additive: a pod of the previous release
  accepts the new tokens and ignores them. **Stated residual — the rollout
  that brings `role`:** an `sso` token minted before it (or by an older pod
  during it) names no role and still opens the facilitator seat of the
  agreement routes until it expires, seven days at most.
- `autoLogin` in `/session` is additive: a pod of the previous release does not
  send it, which the client reads as off, so that load does not go to the
  provider by itself.
- **Stated residual — the rollout that brings the routes.** A pod of the
  previous release answers `/api/auth/oidc/*` with the application's page: the
  client reads `/session` as "off" (the panel stays hidden on that load), and a
  sign-in whose callback lands on such a pod shows the login screen with the
  code in the address. Signing in again works once the rollout ends; the code
  is single-use and useless without the PKCE verifier, which only the cookie
  holds.

## Stated residuals

- **A provider that disables a person** stops their next sign-in. Their
  identity cookie lives at most twelve hours, and a team session it opened its
  seven days, like any team session; changing the team password cuts both.
- **One facilitator row per team**: every facilitator, linked or not, enters as
  the team's facilitator row, as with the password.
- **No super-admin single sign-on**, and no mapping of provider groups or
  roles: who may sign in is decided at the provider, what a sign-in opens by
  the team's own access.
- **No directory search.** OpenID Connect says who signed in, never who else
  exists: finding a colleague to invite is a separate integration, with its
  own client and rights (*Company directory*, `directory.md`). That search is
  shown only to a person signed in here, whoever the provider signs in (see
  *Who may sign in* above): `registerOidcRoutes` returns `identityOf`, which
  the directory's routes read on every request.
- **A login screen open in another tab keeps the teams it shows** after a
  sign-out forgot the teams this browser opened: it reads them once, as it
  comes up, and shows the list it read until it is reloaded or a team opens
  from it.
- **The console does not show the links.** An operator reads them in the
  database: `SELECT key, value FROM kv_store WHERE key LIKE 'oidc-identity:%'`.
- **Rate limits are per pod**, like every limiter of the application. The GET
  routes' budgets (`/login`, `/callback`, `/session`) can still be used up from
  another site, whose page can make a browser load them: for that minute the
  address's people cannot sign in, and the panel may not show. Signing out
  (a `POST` with its own budget) does not depend on them.
- **The sign-out waits for the provider's address** with
  `OIDC_PROVIDER_LOGOUT=true` on a pod that has not discovered the provider
  yet: up to ten seconds when the provider is slow or down. A tab closed in
  that time never receives the cleared cookie; the next page load still shows
  the sign-in, with its Sign out. When that discovery fails, the address is
  `null` and the browser stays here: RetroGemini's sign-in is ended, the
  provider's is not, and nothing says so; the next "Sign in with …" there may
  then be silent, as without `OIDC_PROVIDER_LOGOUT` (noted by the 47.0 review).
- **A provider over plain HTTP authenticates nothing** (the owner's decision,
  2026-12-02, after the 47.0 review): accepted for intranets without TLS, with
  the startup warning that anyone on the network path can sign in as anyone.
  The ID token's signature is not checked (see *The sign-in*), which is what
  OpenID Connect allows when TLS vouches for the token endpoint.
- **The automatic sign-in's brakes live in the browser.** Someone who clears
  the site's data gets the automatic sign-in again on their next visit, and a
  provider that keeps failing is visited once per new tab. Neither loops: each
  trip ends on the login screen, which says why.
- **Teams are linked without a question** (as the feature was asked for; noted
  by the 47.0 review): the hint under the password, creation and join forms
  names the account the team will be linked to, and nothing more. A sign-in
  left on a shared computer collects the teams the next person opens there
  until its twelve hours end or someone signs out, as a team session left in
  the browser already opens its team for seven days. Over plain HTTP, where
  the cookies cannot be `__Host-`, a sibling subdomain can plant its own
  identity cookie in a browser that holds none, and collect the same way the
  links of the teams opened in it: one more reason to serve the application
  over HTTPS.

## Tests that guard it

| Test | Holds |
|---|---|
| `__tests__/oidcSignOn.test.ts` | End to end on the server, against `__tests__/helpers/fakeOidcProvider.mjs`: off changes nothing; PKCE, state and nonce; linking by password and by invitation; the link's role in the token `/enter` mints (a participant's refused the team's agreements, a facilitator's accepted); the epoch, the roster and deletion; every failure ends on the application; the cookies (`__Host-`, duplicates, JSON only, the proxy mount); provider logout; `autoLogin` said only when single sign-on is on; the edges the review found (a team summary PostgreSQL refuses, a provider error that is not a code, the link cap, the rate limit's redirect, an issuer the configuration does not name, a sign-out after another site's posts and the address's own writes used up the budget) |
| `__tests__/oidcConfig.test.ts` | Off unless asked for; off with a reason for every unusable value; the plain-HTTP warning; `OIDC_AUTO_LOGIN` only when `true` |
| `__tests__/ssoLinks.test.ts` | The link rules: the identity id, no downgrade, the cap, the status |
| `__tests__/ssoIdentityStore.test.ts` | The row on a real store: locked writes, deletion, never in a team scan, an archive or a restore; the identity token, the `via` claim and the `role` claim (signed beside `sso` only) |
| `__tests__/securityEventAudit.test.ts` | `team.sso-link` / `team.sso-unlink` recorded, and `registerOidcRoutes` given the recorder in `server.js` |
| `__tests__/ssoService.test.ts`, `__tests__/ssoPanel.test.tsx`, `__tests__/appSso.test.tsx` | The browser: defensive reads, the panel (contrast measured), automatic linking and its retries, entering, leaving the team (the sign-in stays) and signing out of the account (whatever the tab believes, and only once the queued writes are sent), a sign-out that failed (tried once more, said, nothing linked and no link promised while it stands), the teams this browser opened (forgotten by both sign-outs, a refused one included, kept by Logout), the invitation remembered across a sign-in; linked teams opening from the team list and the favourites, and the password form when a link no longer opens; the automatic sign-in and every brake (off, a restored team, an error return, the opt-out, an invitation, `?sso=off`, a reset link and the team list a reset ends on, storage that throws), and Back bringing the page back from the browser's cache (the link again, no second trip) |
| `e2e-prod/sso.spec.ts` (`npm run test:e2e:sso`) | The built application under its CSP with a real browser and the fake provider's sign-in form: create a team signed in, leave it and open it again from the team list and the favourites, sign out of the account, sign in again elsewhere and open it; join by invitation and reopen as that member; a password change retires the link; a refused sign-out is said, forgets the teams this browser opened, and links nothing from that tab; the automatic sign-in on the suite's second server (`OIDC_AUTO_LOGIN=true`): a cancelled trip is said and not repeated, a person the provider remembers comes straight back signed in, a sign-out stops it in that browser; at 150% zoom (1280x553), the team list's first team whole in view under the signed-in panel, and the page's own scroll reaching the last (54.0, *The look*); axe at zero on the panel |
| `__tests__/deploymentManifestParity.test.ts` | Every `OIDC_*` variable on every deployment surface |
