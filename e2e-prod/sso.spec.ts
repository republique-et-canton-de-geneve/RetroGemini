import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { dismissAnnouncementsIfPresent } from '../e2e/helpers/announcements';
import { audit } from '../e2e/helpers/axe';
import { watchForViolations } from './helpers';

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

/** Signs `username` in at the test provider, from a page that shows the link `linkName`. */
const signIn = async (page: Page, username: string, linkName = SIGN_IN) => {
  await page.getByRole('link', { name: linkName }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to the test provider' })).toBeVisible();
  await page.getByLabel('Username').fill(username);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
};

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

  // The header's Logout ends the sign-in too.
  await page.getByRole('button', { name: 'Logout Team' }).click();
  await expect(page.getByRole('link', { name: SIGN_IN })).toBeVisible();
  expect((await (await page.request.get('/api/auth/oidc/session')).json()).user).toBeNull();

  // Another browser: no password, one click.
  const elsewhere = await newPage(browser);
  await elsewhere.goto('/');
  await signIn(elsewhere, 'alice');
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
  await facilitator.locator('text=Start, Stop, Continue').first().click();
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

  await page.getByRole('button', { name: 'Logout Team' }).click();
  await signIn(page, 'carol');
  await expect(page.getByText(/The team password has changed/)).toBeVisible();
  await expect(page.getByRole('button', { name: `${team} facilitator` })).toHaveCount(0);

  // The new password, once: linked again. The team list's row, whose name
  // starts with the team's initials; the panel's row of a revoked link holds
  // no button but its "Remove … from your account".
  await page.getByRole('button', { name: new RegExp(`${team} \\d+ member`) }).click();
  await page.getByLabel('Password').fill(`${PASSWORD}-2`);
  await page.getByRole('button', { name: 'Enter Workspace' }).click();
  await expect(page.getByText(`${team} Dashboard`)).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => linkedTeams(page)).toEqual([expect.objectContaining({ teamName: team, status: 'ok' })]);
});

// *Signing out*: the header's Logout is the last thing someone does at a
// shared computer. A sign-out the server refuses (a pod restarting) is tried
// once more, then said on the login screen; until one succeeds, a team the
// next person opens in that tab is not linked to the account still signed in.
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
  await page.getByRole('button', { name: 'Logout Team' }).click();
  await expect(page.getByRole('alert')).toHaveText('You could not be signed out. Please try again.');
  expect(refused).toBe(2);
  await expect(page.getByRole('heading', { name: 'Signed in as Bob Keller' })).toBeVisible();

  // The next person at this computer creates their own team in this tab.
  await page.getByRole('button', { name: '+ New Team' }).click();
  await expect(page.getByPlaceholder('e.g. Design Team')).toBeVisible();
  await expect(page.getByText(/this team will be linked to your account/)).toHaveCount(0);
  await fillTeamForm(page, next);

  // Once the server answers again, the Logout ends it; Bob's next sign-in
  // finds his team, and not the one the next person created.
  await page.unroute('**/api/auth/oidc/logout');
  await page.getByRole('button', { name: 'Logout Team' }).click();
  await expect(page.getByRole('link', { name: SIGN_IN })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await signIn(page, 'bob');
  await expect(page.getByRole('heading', { name: 'Signed in as Bob Keller' })).toBeVisible();
  const linkedNow = await names();
  expect(linkedNow).toContain(team);
  expect(linkedNow).not.toContain(next);
});
