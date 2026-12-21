# Audit Trail of Privileged Actions (audit H45)

> Part of the agent guide, moved out of `AGENTS.md` so that it is read when its area is touched, not loaded into every session. A section named in italics elsewhere (*Avatars*, *The look*, *Jira*…) is a file of this folder: the index in `AGENTS.md` says which.


Every privileged action writes one row to `security_events`: the action, the
actor, the outcome, the target, the source IP, the timestamp and the
**correlation id** of the request that produced it (H44's id, so a row joins to
the log lines around it). It survives the pod, which the in-memory log ring does
not — that was the whole finding: after a rolling update there was no evidence
a restore had ever happened.

`server/services/securityEvents.js` owns it. Four rules when you touch it:

- **`record(req, event)` takes the request first, on purpose.** The source IP is
  a required field of every row, and a signature that takes the request cannot
  be called in a way that forgets it. Do not "simplify" it to take a plain
  object.
- **Clearing the log viewer is a recorded action** (`logs.clear`), for a reason
  worth keeping: it is the one action whose *purpose* can be to remove evidence.
  The row lands in the database, which the clear does not touch. The clear
  itself empties only the ring of the pod that answers it: with several
  replicas the others keep their entries, and the console's confirmation says
  so rather than promising the entries are gone (`adminLogs.clearDialog.body`).
- **The action names are a closed set** (`SECURITY_ACTIONS`). A typo writes a
  row nobody will ever find — a hole in the trail that looks exactly like an
  action that never happened — so an unknown name is refused and logged rather
  than stored. Adding a privileged route means adding its action to that set,
  and `__tests__/securityEventAudit.test.ts` fails if a declared action is never
  emitted.
- **Append-only means the *application* has no path that changes or removes a
  row.** `dataStore` exposes exactly `appendSecurityEvent` and
  `listSecurityEvents`, and a test pins that surface. The database does not
  enforce it; say it that way rather than claiming more.
- **A failed audit write never fails the operation it records.** A restore that
  worked must not be reported as failed because an `INSERT` did not.

> ⚠️ **The registrars default `securityEvents` to a no-op, so the load-bearing
> wiring is in `server.js`.** That default is what lets the other 130 test files
> stay unchanged — and it is also what would let a forgotten `server.js`
> argument leave every suite green while production records nothing. The guard
> is a source assertion in `__tests__/securityEventAudit.test.ts` that reads
> `server.js` and checks each registrar receives it. It proves the argument is
> written, not that it runs — the same limit H44's middleware has.

**The console's settings and its feedback moderation are recorded too.** Each
of these routes changed what the deployment does, or what everyone reads, with
no row behind it. The decision for each, kept beside its action in
`SECURITY_ACTIONS`:

- `ai-settings.update` — every save of the AI settings, `test-ai`'s included:
  the previous console's Test saves the form it sends (with `enabled: true`)
  before it tests, and that save went unrecorded. The detail holds the address,
  the model, the TLS choice, the route (`save`, `update-ai-settings`,
  `test-ai`) and `keyChange` (`none`, `kept`, `set`, `replaced`, `removed`,
  `dropped`), **never the key**. The field is not named `apiKey` on purpose:
  `redactSecrets` would replace its value, and the point is to read what became
  of the key.
- `backup.update` — a label or the protection changed: unprotecting hands a
  backup to the retention purge, and a protected snapshot can be the only copy
  of what a restore or a deletion replaced. Target the backup id, detail the
  fields changed.
- `info-message.update` — the banner every visitor reads, the login screen
  included: the one place the credential holder speaks to everyone in the
  deployment's name (a phishing message among them). The detail keeps whether
  it was cleared, its length and its first 200 code units, because the next
  banner overwrites it.
- `admin-email.change` — where every feedback and every new-team mail goes.
  Recorded as a team's recovery address is: whether it was cleared, never the
  address.
- `new-team-notification.change` — turning off the mail that announces a new
  team removes a signal, the reason `logs.clear` is recorded.
- `feedback.comment` — text written into a team's record in the
  administrator's name and mailed to the team; the row names the comment
  (team, comment id, length), which keeps the text.
- `feedback.delete` — a team's feedback removed with its comments and
  screenshots, no backup taken. Target the feedback id, detail the team and
  where it was (`from`: the team's record or the orphaned feedbacks). Recorded
  only when a feedback was deleted: an id that matched nothing, or a feedback
  its team deleted between the route's read and its write, answers
  `404 feedback_not_found` and records nothing (it answered `200`).

**Not recorded: a feedback's read flag and status** (`feedbacks/update`). They
are workflow flags the console sets back with one click, and the status mail's
text is fixed. The whole-store restore and the restore from a stored backup
were already recorded (`backup.restore`).

**Single sign-on adds two actions** (`sso.md`): `team.sso-link` and
`team.sso-unlink`, whose actor is `sso:<the provider's subject>` — the only rows
of the trail that name a person, and only through the provider's own id.

**The summary e-mail adds one** (`export-share.md`):
`team.session-summary-email`, whenever a facilitator mails a session's summary
to members, sent or not. Its detail says which session (`sessionType`,
`sessionId`), how many mails left and how many failed, and which credential sent
it (`credential`): never an address, nor who received it. It is recorded because
it sends what a session said out of the application, through the deployment's
mail identity.

**Reading the trail is `k8s/README.md` → *Reading the audit trail*.** There is
deliberately no endpoint and no super-admin panel: a viewer is a user-visible
feature (bump `X`, one changelog bullet), and this is a hardening change.

**It stores IP addresses.** That is new persistent personal data in a product
whose position is "no retention rule, internal deployment". Documented in
`SECURITY.md`; revisit it if the application ever becomes reachable from
outside.
