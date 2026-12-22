import { test, expect, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { dismissAnnouncementsIfPresent } from '../e2e/helpers/announcements';
import { audit } from '../e2e/helpers/axe';
import { watchForViolations } from './helpers';
import { createRetroFromDialog } from '../e2e/helpers/newRetro';

/**
 * Single sign-on in a real browser (`docs/agents/sso.md`), against the built
 * application under its CSP and the suite's own OpenID provider, whose sign-in
 * form a person fills like a real one (`playwright.sso.config.ts`).
 *
 * Every rule has its unit test (`__tests__/oidcSignOn.test.ts` on the server,
 * `appSso` and `ssoPanel` in the browser); what only this shows is that the
 * pieces meet: the cookies set on a redirect reach the next request, the
 * address the provider sends back to is the application's, an invitation
 * survives the trip to the provider, and the team opened by the next sign-in,
 * in another browser, is the one the first linked.
 */

const STAMP = Date.now();
const PASSWORD = 'sso-e2e-team-password';
const SIGN_IN = 'Sign in with Test SSO';
const SIGN_OUT_ACCOUNT = 'Sign out of your account';
// The suite's second server, with the automatic sign-in on (`playwright.sso.config.ts`).
const AUTO_LOGIN_APP = 'http://127.0.0.1:34301';
const PROVIDER_SIGN_IN_FORM = 'Sign in to the test provider';

// Each test's browsers, closed after it: a page left open is what a failure's
// report would show instead of the test's own.
const contexts: BrowserContext[] = [];
const newPage = async (browser: Browser) => {
  const context = await browser.newContext();
  contexts.push(context);
  return context.newPage();
};

test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((context) => context.close()));
});

/** Fills the test provider's sign-in form; `stay` keeps the provider's own session. */
const signInAtProvider = async (page: Page, username: string, { stay = false } = {}) => {
  await expect(page.getByRole('heading', { name: PROVIDER_SIGN_IN_FORM })).toBeVisible();
  await page.getByLabel('Username').fill(username);
  if (stay) await page.getByLabel('Stay signed in at the test provider').check();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
};

/** Signs `username` in at the test provider, from a page that shows the link `linkName`. */
const signIn = async (page: Page, username: string, linkName = SIGN_IN) => {
  await page.getByRole('link', { name: linkName }).click();
  await signInAtProvider(page, username);
};

/**
 * A row of the login screen's team list, by its team: its name starts with the
 * team's initials. A team this browser opened, or starred, is listed above all
 * teams as well: the list of every team, the last group, holds its last row.
 */
const teamRow = (scope: Page | Locator, team: string, linked: boolean) =>
  scope.getByRole('button', { name: new RegExp(linked ? `${team} Opens with your account` : `${team} \\d+ member`) }).last();

const fillTeamForm = async (page: Page, name: string) => {
  await page.getByPlaceholder('e.g. Design Team').fill(name);
  await page.locator('input[type="password"]').fill(PASSWORD);
  await page.getByLabel('Recovery Email').fill('lead@example.org');
  await page.getByRole('button', { name: 'Create & Join' }).click();
  await expect(page.getByText(`${name} Dashboard`)).toBeVisible({ timeout: 10_000 });
  await dismissAnnouncementsIfPresent(page);
};

/** The teams the browser's sign-in opens, as the server says. */
const linkedTeams = async (page: Page) => {
  const response = await page.request.get('/api/auth/oidc/session');
  return ((await response.json()).teams ?? []) as { teamName: string; role: string; status: string }[];
};

test('a facilitator links the team they create, and the next sign-in opens it elsewhere', async ({ browser }, testInfo) => {
  const team = `SSO Platform ${STAMP}`;
  const page = await newPage(browser);
  const violations = watchForViolations(page);

  await page.goto('/');
  await expect(page.getByRole('link', { name: SIGN_IN })).toBeVisible();
  await audit(page, testInfo, 'sso-login-signed-out');

  await signIn(page, 'alice');
  await expect(page.getByRole('heading', { name: 'Signed in as Alice Martin' })).toBeVisible();
  // The return from the provider leaves nothing in the address.
  expect(new URL(page.url()).search).toBe('');
  await expect(page.getByText(/No team is linked to your account yet/)).toBeVisible();

  await page.getByRole('button', { name: '+ New Team' }).click();
  await expect(page.getByText('Signed in as Alice Martin: this team will be linked to your account.')).toBeVisible();
  await fillTeamForm(page, team);
  await expect.poll(() => linkedTeams(page)).toEqual([expect.objectContaining({ teamName: team, role: 'facilitator', status: 'ok' })]);

  // Leaving the team keeps the sign-in: the team list opens the linked team
  // without its password, from all teams and from the favourites alike.
  await page.getByRole('button', { name: 'Logout Team' }).click();
  await expect(page.getByRole('heading', { name: 'Signed in as Alice Martin' })).toBeVisible();
  await teamRow(page, team, true).click();
  await expect(page.getByText(`${team} Dashboard`)).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Logout Team' }).click();
  await page.getByRole('switch', { name: `Add ${team} to favorites` }).last().click();
  const favorites = page.getByRole('group', { name: 'Favorites' });
  await expect(favorites.getByRole('switch', { name: `Remove ${team} from favorites` })).toBeChecked();
  await audit(page, testInfo, 'sso-login-linked-favorite');
  await teamRow(favorites, team, true).click();
  await expect(page.getByText(`${team} Dashboard`)).toBeVisible({ timeout: 10_000 });

  // Both doors fit the header at a phone's width, in both languages.
  await page.setViewportSize({ width: 320, height: 800 });
  for (const language of ['fr', 'en'] as const) {
    await page.getByTestId(`language-option-${language}`).click();
    await expect(page.locator('html')).toHaveAttribute('lang', language);
    const fit = await page.locator('header').first().evaluate((header) => {
      const doors = [...header.querySelectorAll('button')]
        .filter((button) => ['logout', 'no_accounts'].includes(button.textContent?.trim() ?? ''));
      return {
        overflow: header.scrollWidth - header.clientWidth,
        doors: doors.length,
        inView: doors.every((door) => {
          const box = door.getBoundingClientRect();
          return box.left >= 0 && box.right <= window.innerWidth;
        }),
      };
    }, undefined);
    expect(fit, `the header at 320px (${language})`).toEqual({ overflow: 0, doors: 2, inView: true });
  }
  await page.setViewportSize({ width: 1280, height: 900 });

  // Signing out of the account, the header's other door, ends it.
  await page.getByRole('button', { name: SIGN_OUT_ACCOUNT }).click();
  await expect(page.getByRole('link', { name: SIGN_IN })).toBeVisible();
  expect((await (await page.request.get('/api/auth/oidc/session')).json()).user).toBeNull();
  // Signed out, the same row asks for the password again.
  await expect(teamRow(page, team, false)).toBeVisible();

  // Another browser: no password, one click.
  const elsewhere = await newPage(browser);
  await elsewhere.goto('/');
  await signIn(elsewhere, 'alice');
  // The linked teams come folded while they all open (51.1), the team list
  // keeping the room; one press unfolds them.
  const linked = elsewhere.getByRole('button', { name: /teams? linked to your account/ });
  await expect(linked).toHaveAttribute('aria-expanded', 'false');
  await linked.click();
  const open = elsewhere.getByRole('button', { name: `${team} facilitator` });
  await expect(open).toBeVisible();
  await audit(elsewhere, testInfo, 'sso-login-signed-in');
  await open.click();
  await expect(elsewhere.getByText(`${team} Dashboard`)).toBeVisible({ timeout: 10_000 });
  // A team opened by single sign-on is restored on a reload like any other.
  await elsewhere.reload();
  await expect(elsewhere.getByText(`${team} Dashboard`)).toBeVisible({ timeout: 10_000 });

  expect(await violations()).toEqual([]);
});

test('a participant signs in from an invitation\'s join screen, and the next sign-in rejoins as that member', async ({ browser }) => {
  const team = `SSO Mobile ${STAMP}`;

  // The facilitator, signed in nowhere: a team, a retrospective, its invitation link.
  const facilitator = await newPage(browser);
  await facilitator.goto('/');
  await facilitator.getByRole('button', { name: '+ New Team' }).click();
  await fillTeamForm(facilitator, team);
  await facilitator.getByRole('button', { name: 'New Retrospective' }).click();
  await createRetroFromDialog(facilitator, 'start_stop_continue');
  await expect(facilitator.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 10_000 });
  await facilitator.locator('button[title="Invite / Join"]').click();
  await facilitator.getByRole('button', { name: 'CODE & LINK' }).click();
  const linkElement = facilitator.locator('code').first();
  await expect(linkElement).toContainText('?join=', { timeout: 10_000 });
  const inviteUrl = (await linkElement.textContent()) ?? '';
  await facilitator.getByRole('button', { name: 'Done' }).click();

  // The participant opens it, and signs in from its join screen: the
  // invitation is remembered across the trip to the provider.
  const participant = await newPage(browser);
  await participant.goto(inviteUrl);
  await expect(participant.getByRole('heading', { name: `Join ${team}` })).toBeVisible();
  await signIn(participant, 'bob', 'Sign in with Test SSO to find this team again next time');
  await expect(participant.getByRole('heading', { name: `Join ${team}` })).toBeVisible();
  await expect(participant.getByText('Signed in as Bob Keller: this team will be linked to your account.')).toBeVisible();
  await participant.getByPlaceholder('e.g. John Doe').fill('Bob');
  await participant.getByRole('button', { name: 'Join Retrospective' }).click();
  await expect(participant.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => linkedTeams(participant)).toEqual([expect.objectContaining({ teamName: team, role: 'participant', status: 'ok' })]);

  // Another browser rejoins as Bob, with neither the link nor a name to type.
  const elsewhere = await newPage(browser);
  await elsewhere.goto('/');
  await signIn(elsewhere, 'bob');
  await elsewhere.getByRole('button', { name: /teams? linked to your account/ }).click();
  await elsewhere.getByRole('button', { name: `${team} participant` }).click();
  await expect(elsewhere.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 15_000 });
});

test('a password change retires the link, and the new password links it again', async ({ browser }) => {
  const team = `SSO Rotating ${STAMP}`;
  const page = await newPage(browser);
  await page.goto('/');
  await signIn(page, 'carol');
  await page.getByRole('button', { name: '+ New Team' }).click();
  await fillTeamForm(page, team);
  await expect.poll(() => linkedTeams(page)).toEqual([expect.objectContaining({ teamName: team, status: 'ok' })]);

  // Changed from another browser, by someone who holds the password.
  const login = await page.request.post('/api/team/login', { data: { teamName: team, password: PASSWORD } });
  const { team: stored } = await login.json();
  const changed = await page.request.post(`/api/team/${stored.id}/password`, { data: { password: PASSWORD, newPassword: `${PASSWORD}-2` } });
  expect(changed.status()).toBe(200);

  // Leaving the team keeps the sign-in, and the login screen reads the links
  // again as it comes up: this one no longer opens its team, from the panel
  // or from the team list.
  await page.getByRole('button', { name: 'Logout Team' }).click();
  await expect(page.getByText(/The team password has changed/)).toBeVisible();
  await expect(page.getByRole('button', { name: `${team} facilitator` })).toHaveCount(0);
  await expect(teamRow(page, team, true)).toHaveCount(0);

  // The new password, once: linked again. The panel's row of a revoked link
  // holds no button but its "Remove … from your account".
  await teamRow(page, team, false).click();
  await page.getByLabel('Password').fill(`${PASSWORD}-2`);
  await page.getByRole('button', { name: 'Enter Workspace' }).click();
  await expect(page.getByText(`${team} Dashboard`)).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => linkedTeams(page)).toEqual([expect.objectContaining({ teamName: team, status: 'ok' })]);
});

// *Signing out*: the header's "Sign out of your account" is the last thing
// someone does at a shared computer. A sign-out the server refuses (a pod
// restarting) is tried once more, then said on the login screen; until one
// succeeds, a team the next person opens in that tab is not linked to the
// account still signed in.
test('a sign-out that fails is said, and links nothing from that tab until one succeeds', async ({ browser }) => {
  const team = `SSO Shared ${STAMP}`;
  const next = `SSO Next ${STAMP}`;
  const page = await newPage(browser);
  await page.goto('/');
  await signIn(page, 'bob');
  await page.getByRole('button', { name: '+ New Team' }).click();
  await fillTeamForm(page, team);
  // Bob is linked to teams of the tests before too: only this one and the
  // next person's count here.
  const names = async () => (await linkedTeams(page)).map((linked) => linked.teamName);
  await expect.poll(names).toContain(team);

  let refused = 0;
  await page.route('**/api/auth/oidc/logout', (route) => {
    refused += 1;
    return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'unavailable' }) });
  });
  await page.getByRole('button', { name: SIGN_OUT_ACCOUNT }).click();
  await expect(page.getByRole('alert')).toHaveText('You could not be signed out. Please try again.');
  expect(refused).toBe(2);
  await expect(page.getByRole('heading', { name: 'Signed in as Bob Keller' })).toBeVisible();
  // The teams this browser opened went with the sign-out Bob asked for, though
  // the server refused it: the next person does not find his at the top.
  await expect(page.getByRole('button', { name: new RegExp(team) }).last()).toBeVisible();
  await expect(page.getByRole('group', { name: 'Recently opened' })).toHaveCount(0);

  // The next person at this computer creates their own team in this tab.
  await page.getByRole('button', { name: '+ New Team' }).click();
  await expect(page.getByPlaceholder('e.g. Design Team')).toBeVisible();
  await expect(page.getByText(/this team will be linked to your account/)).toHaveCount(0);
  await fillTeamForm(page, next);

  // Once the server answers again, signing out ends it; Bob's next sign-in
  // finds his team, and not the one the next person created.
  await page.unroute('**/api/auth/oidc/logout');
  await page.getByRole('button', { name: SIGN_OUT_ACCOUNT }).click();
  await expect(page.getByRole('link', { name: SIGN_IN })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await signIn(page, 'bob');
  await expect(page.getByRole('heading', { name: 'Signed in as Bob Keller' })).toBeVisible();
  const linkedNow = await names();
  expect(linkedNow).toContain(team);
  expect(linkedNow).not.toContain(next);
});

// *The automatic sign-in* (OIDC_AUTO_LOGIN, the suite's second server): the
// home page goes to the provider by itself, once per tab. A provider that
// remembers the person sends them straight back, signed in. A sign-in that
// does not come back signed in, and a sign-out, leave the login screen as it
// is, its sign-in link and the team passwords ready: nothing loops.
test('the automatic sign-in comes straight back from a provider that remembers the person, and never loops', async ({ browser }, testInfo) => {
  const team = `SSO Auto ${STAMP}`;
  const context = await browser.newContext({ baseURL: AUTO_LOGIN_APP });
  contexts.push(context);
  // Every trip a page makes to the provider's authorization endpoint (its
  // sign-in form posts there too: not a trip).
  const trips = (page: Page) => {
    const seen: string[] = [];
    page.on('request', (request) => {
      if (request.isNavigationRequest() && request.method() === 'GET' && request.url().includes('/protocol/openid-connect/auth')) {
        seen.push(request.url());
      }
    });
    return seen;
  };
  // Long enough for a redirect the page would make once its state has settled.
  const settle = (page: Page) => page.waitForTimeout(1500);

  // A first visit goes to the provider by itself; cancelled there, the login
  // screen says so and stays, with the sign-in link and the team list.
  const page = await context.newPage();
  const violations = watchForViolations(page);
  const pageTrips = trips(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: PROVIDER_SIGN_IN_FORM })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('alert')).toHaveText('The sign-in was cancelled.');
  await expect(page.getByRole('link', { name: SIGN_IN })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('link', { name: SIGN_IN })).toBeVisible();
  await settle(page);
  expect(pageTrips).toHaveLength(1);
  await audit(page, testInfo, 'sso-auto-login-cancelled');

  // Signed in from the link, the provider asked to remember the person; a
  // team created then is linked. Leaving it keeps the sign-in, and the page
  // does not go back to the provider.
  await page.getByRole('link', { name: SIGN_IN }).click();
  await signInAtProvider(page, 'alice', { stay: true });
  await expect(page.getByRole('heading', { name: 'Signed in as Alice Martin' })).toBeVisible();
  await page.getByRole('button', { name: '+ New Team' }).click();
  await fillTeamForm(page, team);
  await page.getByRole('button', { name: 'Logout Team' }).click();
  await expect(page.getByRole('heading', { name: 'Signed in as Alice Martin' })).toBeVisible();
  await settle(page);
  expect(pageTrips).toHaveLength(2);

  // Another tab, where RetroGemini's own sign-in has ended but the provider's
  // has not: the home page goes to the provider by itself and comes straight
  // back signed in, its linked team one click away. Nobody fills a form.
  await context.clearCookies({ name: 'rg-sso' });
  const other = await context.newPage();
  const otherTrips = trips(other);
  await other.goto('/');
  await expect(other.getByRole('heading', { name: 'Signed in as Alice Martin' })).toBeVisible({ timeout: 15_000 });
  expect(new URL(other.url()).search).toBe('');
  expect(otherTrips).toHaveLength(1);
  await teamRow(other, team, true).click();
  await expect(other.getByText(`${team} Dashboard`)).toBeVisible({ timeout: 10_000 });

  // Signing out of the account: the login screen stays, and neither a reload
  // nor a new tab goes back to the provider by itself.
  await other.getByRole('button', { name: SIGN_OUT_ACCOUNT }).click();
  await expect(other.getByRole('link', { name: SIGN_IN })).toBeVisible();
  await other.reload();
  await expect(other.getByRole('link', { name: SIGN_IN })).toBeVisible();
  await settle(other);
  const later = await context.newPage();
  const laterTrips = trips(later);
  await later.goto('/');
  await expect(later.getByRole('link', { name: SIGN_IN })).toBeVisible();
  await settle(later);
  expect(otherTrips).toHaveLength(1);
  expect(laterTrips).toHaveLength(0);
  await expect(teamRow(later, team, false)).toBeVisible();

  expect(await violations()).toEqual([]);
});

// *Company directory* (docs/agents/directory.md): the suite's provider is the
// first server's directory too. A facilitator signed in with single sign-on
// finds a colleague by name in the retrospective's invitation dialog and
// invites them; nobody found, the addresses are typed as before. Who may
// search (a person single sign-on signed in, never a team password alone) is
// the route's, and is tested there (`__tests__/directoryRoutes.test.ts`, and
// `__tests__/oidcSignOn.test.ts` with the real sign-in cookie).
test('a facilitator signed in finds a colleague in the directory and invites them from the retrospective', async ({ browser }, testInfo) => {
  const team = `SSO Directory ${STAMP}`;
  const page = await newPage(browser);
  const violations = watchForViolations(page);
  await page.goto('/');
  await signIn(page, 'alice');
  await expect(page.getByRole('heading', { name: 'Signed in as Alice Martin' })).toBeVisible();
  await page.getByRole('button', { name: '+ New Team' }).click();
  await fillTeamForm(page, team);
  await page.getByRole('button', { name: 'New Retrospective' }).click();
  await createRetroFromDialog(page, 'start_stop_continue');
  await expect(page.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 10_000 });
  await page.locator('button[title="Invite / Join"]').click();

  const search = page.getByRole('searchbox', { name: 'Search the directory' });
  await search.fill('keller');
  // Bob, and neither Dora (disabled) nor Erin (no address).
  await expect(page.getByText('1 person found. Choose who to invite.')).toBeVisible();
  const bob = page.getByRole('button', { name: /^Bob Keller/ });
  await bob.click();
  await expect(bob).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('list', { name: 'From the directory' })).toContainText('Bob Keller');
  await audit(page, testInfo, 'invite-directory');

  // Nobody, and the addresses are right there.
  await search.fill('zzz');
  await expect(page.getByText('Nobody found for “zzz”. You can type their address below.')).toBeVisible();
  await expect(page.getByLabel('Or type email addresses')).toBeVisible();

  // This server mails nothing (no SMTP): the invitation is made all the same,
  // and its link is there to share.
  await page.getByRole('button', { name: 'Send invites' }).click();
  await expect(page.getByText('Invite links ready')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('bob@example.org').first()).toBeVisible();

  expect(await violations()).toEqual([]);
});

// *The login screen at 150%*: the default zoom of some of the canton's
// computers lays a 1920x1080 screen out at 1280 CSS pixels across and leaves
// some 550 of them down. Signed in, the account's panel stands above the team
// list. The list used to sit in a card capped at the window, under the brand,
// and only a box inside the card scrolled: under the panel, that box was left
// no height at all, and no team showed. The page holds the list now, its first
// teams in view at once, and scrolls to the last
// (`e2e/login-team-picker.spec.ts` measures the rest of the layout).
test('at 150% zoom, the team list shows under the account panel, and the page scrolls to its last team', async ({ browser }) => {
  const prefix = `SSO Zoom ${STAMP}`;
  const context = await browser.newContext({ viewport: { width: 1280, height: 553 }, deviceScaleFactor: 1.5 });
  contexts.push(context);
  const page = await context.newPage();
  // Six teams or more, the search field's threshold: the long list of the report.
  for (let index = 1; index <= 6; index += 1) {
    const created = await page.request.post('/api/team/create', {
      data: { name: `${prefix} ${index}`, password: PASSWORD, facilitatorEmail: 'lead@example.org' },
    });
    expect(created.status(), `${prefix} ${index}`).toBe(201);
  }
  await page.goto('/');
  await signIn(page, 'alice');
  await expect(page.getByRole('heading', { name: 'Signed in as Alice Martin' })).toBeVisible();
  await expect(page.getByPlaceholder('Search teams...')).toBeVisible();

  // The list's first team, whichever the server lists first, whole and
  // without a scroll: the capped card showed the top of its first row.
  const firstTeam = page.getByRole('button', { name: /\d+ members?|Opens with your account/ }).first();
  await expect(firstTeam).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  // The page's own scroll reaches the last of them.
  await page.getByPlaceholder('Search teams...').fill(prefix);
  const last = teamRow(page, `${prefix} 6`, false);
  await expect(last).toBeAttached();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(last).toBeInViewport();
});
