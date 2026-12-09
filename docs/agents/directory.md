# Company directory (invitations)

> Part of the agent guide, moved out of `AGENTS.md` so that it is read when its area is touched, not loaded into every session. A section named in italics elsewhere (*Avatars*, *The look*, *Jira*…) is a file of this folder: the index in `AGENTS.md` says which.

The invitation dialog of a retrospective or a health check can find a colleague
in the organization's directory by first or last name, and mail them the
invitation from the session (51.0). **It is optional and off by default.** Off,
nothing changes: the dialog shows no search, the routes say so, and no request
leaves the server.

The directory **adds a way to fill the list; it removes none.** Typing addresses
stays under the search, labelled "Or type email addresses", and the dialog says
in words when the directory cannot be searched or finds nobody. A person found
is invited exactly as a typed address is: `createMemberInvite` creates (or
finds, or restores) the team member with that address, named as the directory
names them, and the email and the link are the ones the dialog always made.

**Single sign-on gives no directory search.** OpenID Connect signs a person in
and says who they are; it has no request that lists or finds other people. The
directory is therefore a separate integration, which the server reaches with
its own client and its own rights, whichever provider signs people in, and
whether single sign-on is on or not (*Single Sign-On*).

## Files

| File | What it holds |
|---|---|
| `server/services/directoryConfig.js` | The `DIRECTORY_*` variables, read and checked once (pure); the plain-HTTP warning |
| `server/services/directoryService.js` | The three adapters (the request each directory takes, the people it answers), the client-credentials token and its cache, `createDirectory` (the startup check and its log line) |
| `utils/directoryQuery.js` | How a query is cut into words, and when it is long enough: shared by the server and the dialog |
| `server/routes/directoryRoutes.js` | `POST /api/directory/status` and `POST /api/directory/search` (*API*) |
| `services/directorySearch.ts` | The browser's two calls |
| `components/invite/DirectorySearch.tsx` | The search field, its status line and the people found |
| `components/InviteModal.tsx` | Where the search sits, the people chosen, the address field kept |
| `__tests__/helpers/fakeOidcProvider.mjs` | The suite's provider is a Keycloak directory too (`/admin/realms/<realm>/users`, client credentials) |

## Configuration

| Variable | Meaning |
|---|---|
| `DIRECTORY_PROVIDER` | `graph`, `keycloak` or `scim`. Unset: the directory is off, and the other variables are not read |
| `DIRECTORY_URL` | The API's base address, without a query: `https://graph.microsoft.com/v1.0`, `https://sso.example.org/admin/realms/<realm>`, a SCIM service's base |
| `DIRECTORY_TOKEN_URL` | The OAuth 2.0 token endpoint the server takes its token from (client credentials grant) |
| `DIRECTORY_CLIENT_ID` | The client the directory's administrator registered for RetroGemini |
| `DIRECTORY_CLIENT_SECRET` | Its secret (a Secret, never a ConfigMap; redacted from the logs by value) |
| `DIRECTORY_SCOPE` | The scope asked for. `graph` defaults to `https://graph.microsoft.com/.default`; the others ask for none unless set |
| `DIRECTORY_TOKEN` | Instead of the four above: a static bearer token, for a SCIM service that issues one. Redacted from the logs by value |

A value that cannot work (an unknown provider, a missing or relative address, an
address with credentials, a query or a fragment, a client without its secret, a
token with a space) leaves the directory **off**, with one error line at startup
that names the variable and never its value:
`[Directory] DIRECTORY_PROVIDER is set, but DIRECTORY_URL is missing: directory search stays off`.
On, one line says what it reaches, and as which client:
`[Directory] Directory search is on: keycloak at https://…, as client retrogemini at https://…/token`.
A directory over plain HTTP outside the loopback addresses is accepted with a
startup warning: the token and the people's names and addresses cross the
network in clear.

### The rights each directory needs

The server searches **as itself**: the person searching needs no right in the
directory, and gets none.

| Directory | `DIRECTORY_PROVIDER` | Request | Rights the client needs |
|---|---|---|---|
| Microsoft Entra ID | `graph` | `GET /users?$filter=startswith(givenName,'…') or startswith(surname,'…') or startswith(displayName,'…') or startswith(mail,'…')&$select=id,displayName,givenName,surname,mail,accountEnabled&$top=10` | An app registration with the **application** permission `User.Read.All` on Microsoft Graph, **granted by an administrator** (admin consent), and a client secret. The token comes from `https://login.microsoftonline.com/<tenant>/oauth2/v2.0/token` with the scope `https://graph.microsoft.com/.default`; the secret is sent in the body (`client_secret_post`) |
| Keycloak | `keycloak` | `GET /admin/realms/<realm>/users?search=…&max=10&briefRepresentation=true&enabled=true` | A confidential client with **Service accounts** on, and, on its service account, the `realm-management` client role **`view-users`**. The token comes from the realm's `/protocol/openid-connect/token`; the client authenticates with HTTP Basic |
| A SCIM 2.0 service | `scim` | `GET /Users?filter=…&count=10&attributes=userName,name,displayName,emails,active` | Read access to the `Users` resource, as the service grants it: an OAuth client (client credentials, HTTP Basic) or a static bearer token (`DIRECTORY_TOKEN`) |

Each word typed must start a first name, a last name, a display name or an
address (`and` between words, `or` between fields): "jean dup" finds Jean
Dupont, and so does "dupont". Keycloak's `search` takes each word as the start
of the username, a name or the address.

### Directories identified but not built

The request asked, when single sign-on offers no directory search, for the API
and the rights of a separate integration. The three above are built; these are
identified, and each would be one more adapter in `directoryService.js` (its
request and its mapping), with its variables on every deployment surface:

| Directory | API | Rights | Why it is not built |
|---|---|---|---|
| Active Directory, or another LDAP directory reached directly | LDAP(S) search on the users' base: `(&(objectClass=user)(\|(givenName=…*)(sn=…*)(displayName=…*)(mail=…*)))`, attributes `givenName`, `sn`, `displayName`, `mail`, `userAccountControl` | A service account (a bind DN and its password) with **read** on the user objects; nothing else. LDAPS (636) or StartTLS | It needs an LDAP client library, a new runtime dependency and a non-HTTP port to open from the pods. An Entra ID tenant synchronized from the AD is searched through `graph` instead |
| Okta | `GET /api/v1/users?search=profile.firstName sw "…" or profile.lastName sw "…"` | A service app with the OAuth scope **`okta.users.read`** (client credentials with a private key JWT), or an API token of a read-only administrator | Okta's client credentials take a signed JWT, not a secret; an Okta that exposes SCIM is searched through `scim` |
| Google Workspace | Admin SDK Directory API `GET /admin/directory/v1/users?customer=my_customer&query=givenName:…*` | A service account with **domain-wide delegation** of the scope `https://www.googleapis.com/auth/admin.directory.user.readonly`, acting as an administrator | It needs a signed JWT assertion and an impersonated administrator |

## The search

- **Who may search.** The directory lists everyone in the organization, so it
  is shown only to a person the organization's provider signed in: the single
  sign-on identity cookie, read on every request (`identityOf`, which
  `registerOidcRoutes` returns), never the role in the session nor how the
  team session was opened. A team credential is still required, since the
  search is made from a team session, but it says nothing about who holds it:
  anyone who reaches the application creates a team, and its password, in one
  request (51.0 review). Everyone else, a facilitator who opened the team with
  its password included, types addresses as before. **Without single sign-on
  nobody searches**, and the pod says so at startup:
  `[Directory] Directory search needs single sign-on (OIDC_ENABLED=true): nobody can search the directory until it is on`.
- **The browser never reaches the directory.** The server searches and
  answers the dialog, so the CSP is unchanged (*Security headers*) and a phone
  on a network that cannot reach the directory still gets its answer.
- **`/status` never asks the directory.** The dialog asks on opening whether it
  may search, and the answer only says whether a directory is configured and
  this session may use it: a directory that is down shows the search, and its
  failure is said on the first search.
- **The words.** A query is cut into at most four words, letters, digits and
  `. - _ @ '` kept, and must hold two letters or digits in all
  (`utils/directoryQuery.js`, shared with the dialog, which does not send a
  shorter one). Each word is escaped for its directory: a quote doubled for
  Graph, a JSON string for SCIM.
- **What comes back.** Ten people at most, each a name and an address: no
  identifier, no photo, nothing else the directory holds. A disabled account
  (`accountEnabled: false`, `enabled: false`, `active: false`) and a person
  without an address are left out; the address is checked and lowercased by the
  rule the server and the screens share (`utils/emailAddress.js`), and a second
  person with the same address is dropped. SCIM's address is the primary one,
  else the work one, else the first. The name becomes the new member's name in
  the roster, so it is cleaned by the rule a member's own name follows
  (`utils/memberName.js`): an override or another character that reorders the
  text or draws nothing is dropped, and a name the rule refuses (nothing left,
  or longer than 60 characters) gives way to the address.
- **The token.** Taken with the client credentials grant, kept until a minute
  before it expires, shared by the searches that ask for it at the same time,
  and taken again once when the directory answers 401 (a token revoked early).
  Only the token refused is forgotten: a search that set out with it can be
  refused after another one already took a new one, which stays. Five seconds
  for each request; a directory that does not answer in time is unavailable,
  never waited on. An answer the search does not read (a refusal it retries
  past, a refused client, a failing directory) is cancelled at once, so its
  connection does not wait for the collector.
- **No redirect, no endless answer.** Neither request follows a redirect
  (`redirect: 'manual'`): a 307 or a 308 would send the token request's body,
  the client's secret in it for Graph, wherever the answer points, and what
  another address answers is not the directory's. A redirect fails like any
  answer that is not 2xx. An answer is read up to 1 MiB
  (`DIRECTORY_RESPONSE_MAX_BYTES`), far more than a token or ten people take;
  past it the rest is cancelled and the directory is unavailable. It is the
  rule `server/services/outboundHttp.js` keeps for the server's other calls.
- **The dialog.** It searches 300 ms after the last keystroke, cancels the
  search a newer one replaces, and says in its status line, read by screen
  readers, what is happening: too short, searching, the count found, nobody,
  unavailable. Each person is a toggle button with `aria-pressed`; the arrow
  keys go from the field to the results and back, and Enter in the field sends
  nothing. A person who is already a member with that address is that
  member's toggle above (one row, one state); anyone else joins "From the
  directory", each with a button that removes them. A toggle's `aria-pressed`
  says what a click on it does: an address typed below is not picked, so its
  result is not pressed until it is. The invitations go once per address,
  whatever its capitals (a member's, a typed one and a pick can be the same).

## Privacy and audit

- **The query is in no log.** A failed search logs
  `[Directory] A search failed: <reason>`, where the reason is the stage that
  failed (`token endpoint answered 401`, `directory unreachable`…), never the
  words, the people or the token. The answers carry `Cache-Control: no-store`.
- **Nothing is stored** until someone is invited: then the invitation stores
  the member, as a typed address does.
- **A search is not a privileged action** (*Audit trail*): it reads what the
  organization already shows its members and changes nothing, so it writes no
  row to `security_events`. The invitation it leads to is recorded as every
  invitation is.

## Zero downtime

Both routes are new and stateless, and the dialog treats any failure of
`/status` as "no directory": during a rolling update, a page served by the new
release that reaches an old pod shows the dialog without the search, as before.
The token cache is per pod; a new pod takes its own token on its first search.

## Stated residuals

- **Rate limits are per pod**, like every limiter of the application: 120
  searches a minute per address, and 20 refused credentials in 15 minutes.
- **The directory decides who is listed.** Ten results at most, and only what
  the client may read: a person the directory hides from it is not found, and
  is typed.
- **Single sign-on is required.** A deployment without it never offers the
  search, however its teams are opened: there, the only proof of membership
  would be a team password, which anyone who reaches the application can make.
- **A person signed in searches from any team session**, an invitation link's
  included: the rule is who they are, not their role in the session nor how
  it was opened.
- **Whoever the provider signs in searches.** Every account it signs in on
  RetroGemini's client, guests and external accounts included if it admits
  them, may search from a team it created itself: the sign-in is the only
  proof (decision D1, 51.0). Restrict the client at the provider to the people
  who may see the directory (*Single sign-on*, "Who may sign in"), or leave
  `DIRECTORY_*` unset; `SECURITY.md` says the same.
- **No LDAP, Okta or Google adapter** (see above); no directory per team: one
  directory per deployment, as one provider signs people in.

## Tests that guard it

| Test | Holds |
|---|---|
| `__tests__/directoryConfig.test.ts` | Off unless asked for; off with a reason for every unusable value, never its value; the scope default; the plain-HTTP warning |
| `__tests__/directoryService.test.ts` | The words; each name by the member-name rule (an override dropped, a name too long or empty given way to the address); Graph's filter and its token body against a fake fetch, a disabled account, and the token cache on a fake clock; SCIM's filter, address and `active`; Keycloak against the fake provider (namesakes, a disabled account, no address, a token revoked early, a wrong secret); a later refusal of the old token keeps the new one; every answer not read is cancelled; a redirect is never followed, on either request (two local servers, two origins); an answer past its limit is refused and the rest cancelled, one of exactly its limit read; every failure is `DirectoryUnavailableError`; the startup lines never hold a secret |
| `__tests__/directoryRoutes.test.ts` | On a real store with the team routes: who may search (a person single sign-on signed in, whichever way the team session was opened; nobody else, not even with the team password or a team created moments ago), refused credentials, too short, unavailable without the query in the logs, off, the search budget, the startup line without single sign-on |
| `__tests__/oidcSignOn.test.ts` | The routes as `server.js` wires them, with the real sign-in cookie: refused before the sign-in, searched after it, refused again after the sign-out; never shown with single sign-on off |
| `__tests__/directorySearchClient.test.ts` | The browser's calls: a failure is "no directory", the error codes, an abort is not an error, malformed people dropped |
| `__tests__/inviteModalDirectory.test.tsx` | The dialog: no search without a directory, the debounce, the status line, choosing and removing, a member found is the member's toggle, a typed address is not pressed until picked and is invited once, the keyboard path, the invitation sent with the directory's name |
| `e2e-prod/sso.spec.ts` (`npm run test:e2e:sso`) | The built application with the suite's provider as its directory: a facilitator signed in with single sign-on finds Bob by his last name (and neither a disabled account nor one without an address), chooses him, finds nobody else, and sends; axe at zero on the dialog (`invite-directory`) |
| `__tests__/deploymentManifestParity.test.ts`, `__tests__/structuredLogging.test.ts` | Every `DIRECTORY_*` variable on every deployment surface; the two secrets redacted by value |
