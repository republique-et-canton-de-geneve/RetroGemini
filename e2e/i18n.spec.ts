import { test, expect, type Locator, type Page } from '@playwright/test';
import { dismissAnnouncementsIfPresent } from './helpers/announcements';
import { ICEBREAKER_QUESTIONS } from '../i18n/content/icebreakers';
import { createRetroFromDialog } from './helpers/newRetro';

/**
 * The two language choices, end to end:
 *  1. the **interface** language is detected from the browser and can be
 *     overridden with the switcher, and the override survives a reload;
 *  2. the **template** language of a retro is chosen when it starts and is
 *     independent of the interface language — an English screen can run a
 *     French retro (French columns and icebreaker, English chrome).
 *
 * Unit tests cover each piece; this spec is the one place the browser's own
 * locale, localStorage and the live session are exercised together.
 */

const TEAM_PASSWORD = 'testpass123456';

const createTeam = async (page: Page, teamName: string) => {
  await page.getByRole('button', { name: '+ New Team' }).click();
  await expect(page.getByRole('heading', { name: 'Create New Team' })).toBeVisible();
  await page.getByPlaceholder('e.g. Design Team').fill(teamName);
  await page.locator('input[type="password"]').fill(TEAM_PASSWORD);
  await page.getByLabel('Recovery Email').fill('facilitator@example.com');
  await page.getByRole('button', { name: 'Create & Join' }).click();
  await expect(page.getByText(`${teamName} Dashboard`)).toBeVisible({ timeout: 10_000 });
  await dismissAnnouncementsIfPresent(page);
};

test.describe('interface language', () => {
  test.describe('on a French browser', () => {
    test.use({ locale: 'fr-CH' });

    test('opens in French, and the switcher brings English back for good', async ({ page }) => {
      await page.goto('/');
      await page.waitForLoadState('networkidle');

      await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
      const switcher = page.getByRole('group', { name: 'Langue' }).first();
      await expect(switcher.getByRole('button', { name: 'Français' })).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByRole('button', { name: '+ New Team' })).toHaveCount(0);

      await switcher.getByRole('button', { name: 'English' }).click();

      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page.getByRole('button', { name: '+ New Team' })).toBeVisible();

      // The explicit choice outranks the browser on the next visit.
      await page.reload();
      await page.waitForLoadState('networkidle');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page.getByRole('button', { name: '+ New Team' })).toBeVisible();
    });
  });
});

test.describe('template language', () => {
  test('starts a French retro from an English screen', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await createTeam(page, `E2E-I18n-${Date.now()}`);

    await page.getByRole('button', { name: 'New Retrospective' }).click();
    await expect(page.getByRole('heading', { name: 'Start New Retrospective' })).toBeVisible();

    await page.getByTestId('template-language-fr').click();
    await expect(page.getByTestId('template-language-fr')).toHaveAttribute('aria-pressed', 'true');
    const template = page.getByTestId('retro-template-start_stop_continue');
    await expect(template).toContainText('Commencer, Arrêter, Continuer');
    // The dialog itself stays in the interface language, and its footer names
    // the chosen format in the template language.
    await expect(page.getByRole('heading', { name: 'Start New Retrospective' })).toBeVisible();
    await expect(page.getByTestId('new-retro-chosen-format')).toHaveText('Format: Commencer, Arrêter, Continuer');

    await createRetroFromDialog(page, 'start_stop_continue');

    await expect(page.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 10_000 });
    // The French default question, as the content module writes it (with the
    // no-break space French typography puts before "?").
    await expect(page.getByTestId('icebreaker-question-input')).toHaveValue(ICEBREAKER_QUESTIONS.fr[0]);
    await expect(page.getByTestId('icebreaker-question-input')).toHaveAttribute('lang', 'fr');

    await page.getByRole('button', { name: 'Start Session' }).click();
    await page.getByRole('button', { name: 'BRAINSTORM', exact: true }).click();

    // Column headers render the icon ligature next to the title, so match the
    // title as a substring of the header rather than as an exact name.
    for (const title of ['Commencer', 'Arrêter', 'Continuer']) {
      await expect(page.getByText(title).first()).toBeVisible({ timeout: 10_000 });
    }
    await expect(page.getByRole('button', { name: 'Next Phase' })).toBeVisible();
  });
});

/**
 * The "Start New Retrospective" dialog in both languages
 * (docs/agents/content-library.md): from the narrowest phone to a computer's
 * screen, nothing in it reaches past its sides and nothing in it scrolls
 * sideways; its footer, which names the format chosen, is in view, and its
 * Create button is what a tap lands on. With the formats alone and with the
 * custom template's editor open, in the wide fallback font the headers are
 * measured in (below), French with its own format names.
 */
test.describe('the new retrospective dialog fits in both languages', () => {
  const SIZES = [
    { width: 320, height: 568 },
    { width: 768, height: 1024 },
    { width: 1280, height: 900 },
  ];

  const LANGUAGES = [
    { language: 'en', opener: 'New Retrospective', title: 'Start New Retrospective', custom: 'Custom template', cancel: 'Cancel' },
    { language: 'fr', opener: 'Nouvelle rétrospective', title: 'Démarrer une nouvelle rétrospective', custom: 'Modèle personnalisé', cancel: 'Annuler' },
  ] as const;

  /** What reaches furthest past the dialog's sides, what scrolls sideways, and whether its footer is in view. */
  const dialogFit = (dialog: Locator) =>
    dialog.evaluate(async (panel) => {
      await document.fonts.ready;
      const edges = panel.getBoundingClientRect();
      let pastSides = 0;
      let furthest = '';
      for (const element of panel.querySelectorAll('*')) {
        if (element.getClientRects().length === 0) continue;
        const box = element.getBoundingClientRect();
        const by = Math.max(edges.left - box.left, box.right - edges.right);
        if (by > pastSides) {
          pastSides = by;
          furthest = `<${element.tagName.toLowerCase()}> ${(element.textContent ?? '').trim().slice(0, 40)}`;
        }
      }
      const sideways = [panel, ...panel.querySelectorAll('*')]
        .filter((box) => ['auto', 'scroll'].includes(getComputedStyle(box).overflowX) && box.scrollWidth > box.clientWidth)
        .map((box) => box.getAttribute('data-testid') ?? `<${box.tagName.toLowerCase()} class="${box.getAttribute('class') ?? ''}">`);
      const inView = (element: Element | null | undefined) => {
        if (!element) return false;
        const box = element.getBoundingClientRect();
        return box.width > 0
          && box.left >= Math.max(0, edges.left) - 0.5 && box.right <= Math.min(window.innerWidth, edges.right) + 0.5
          && box.top >= Math.max(0, edges.top) - 0.5 && box.bottom <= Math.min(window.innerHeight, edges.bottom) + 0.5;
      };
      const create = panel.querySelector('[data-testid="new-retro-create"]');
      if (!create) throw new Error('no Create button in the dialog');
      const centre = create.getBoundingClientRect();
      return {
        pastSides,
        furthest,
        sideways,
        chosen: inView(panel.querySelector('[data-testid="new-retro-chosen-format"]')),
        // Cancel and Create, side by side or one above the other.
        buttons: [...(create.parentElement?.querySelectorAll('button') ?? [])].map((button) => inView(button)),
        createTappable: create.contains(document.elementFromPoint(centre.left + centre.width / 2, centre.top + centre.height / 2)),
      };
    });

  test('nothing in it reaches past its sides, and its footer is in view, from 320 to 1280px', async ({ page }) => {
    // Icons keep their own font: only the inherited text font is replaced.
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style');
        style.textContent = "body { font-family: 'DejaVu Sans', sans-serif !important; }";
        document.head.appendChild(style);
      });
    });
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await createTeam(page, `E2E-I18n-New-Retro-${Date.now()}`);

    for (const { language, opener, title, custom, cancel } of LANGUAGES) {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.getByTestId(`language-option-${language}`).click();
      await expect(page.locator('html')).toHaveAttribute('lang', language);
      await page.getByRole('button', { name: opener }).click();
      const dialog = page.getByRole('dialog', { name: title });
      await expect(dialog).toBeVisible();
      for (const editor of [false, true]) {
        if (editor) {
          await dialog.getByRole('radio', { name: custom }).check();
          await expect(dialog.locator('#custom-template-name')).toBeVisible();
        }
        for (const size of SIZES) {
          await page.setViewportSize(size);
          const fit = await dialogFit(dialog);
          const where = `${editor ? 'with the custom template’s editor' : 'with the formats alone'}, at ${size.width} × ${size.height} (${language})`;
          expect(fit.pastSides, `${fit.furthest} reaches past the dialog's sides, ${where}`).toBeLessThanOrEqual(0.5);
          expect(fit.sideways, `the boxes that scroll sideways, ${where}`).toEqual([]);
          expect(fit.chosen, `the format chosen in view, ${where}`).toBe(true);
          expect(fit.buttons, `Cancel and Create in view, ${where}`).toEqual([true, true]);
          expect(fit.createTappable, `Create is what a tap lands on, ${where}`).toBe(true);
        }
      }
      await page.setViewportSize({ width: 1280, height: 900 });
      await dialog.getByRole('button', { name: cancel, exact: true }).click();
      await expect(dialog).toHaveCount(0);
    }
  });
});

/**
 * French labels run about a quarter longer than English ones, and the language
 * switcher added a control to three crowded headers. What this guards, and how
 * the first version of it missed both:
 *  - every header control stays inside the viewport — the timer included, which
 *    both session headers carry — and the back arrow is the element a tap
 *    actually lands on (it once sat under the timer, so "back" paused
 *    everyone's timer instead);
 *  - each width is measured after a **re-render**: until 54.0 the session
 *    header drew a control from `window.innerWidth` at render time, and
 *    resizing a page rendered at 1280px never showed the phone layout. It lays
 *    out with CSS breakpoints alone since, and the re-render still catches a
 *    control that goes back to reading the width. Switching the
 *    language re-renders every header without a request. A reload per width
 *    did too, but it spent about 80 of the 120 `/api/team/*` reads one IP may
 *    make per minute, and the invite specs that run next were refused their
 *    invite link;
 *  - the phase bar is the part that gives way: from 1280px it shows every phase
 *    in both languages, and below that the current phase stays in view, also
 *    after a resize or a language switch.
 *
 * The app serves its own typeface (Geist, since 45.0), which falls back to the
 * system font while its file is on its way or when it is blocked. The test
 * therefore renders in DejaVu Sans, the wide font Linux falls back to: it
 * measures the worst case, the same everywhere, and a header that fits it has
 * room for the narrower fonts phones and laptops use. (Until 45.0 the app
 * asked for Inter, which CI did not have: CI's fallback overflowed by a pixel
 * where a developer's machine had 19 to spare.)
 */
test.describe('headers fit in both languages', () => {
  const WIDTHS = [320, 390, 768, 1024, 1280];
  // The headers are also measured where a facilitator's gets one more control
  // back, at the narrowest width of each step, where it has the least room:
  // their count from 360px, the sync chip from 400px and their avatar from
  // 440px. The team agreements' button had pushed the header 17px over at
  // 360px and 15px at 400px, unmeasured between 320 and 390px.
  const HEADER_WIDTHS = [320, 360, 390, 400, 440, 768, 1024, 1280];

  // The fonts are awaited first (AGENTS.md, *Headers are measured*): a header measured in the
  // fallback font before Geist arrives says nothing about the one people see.
  // With `count`, the participants' count reads that instead while the header
  // is measured (a two-digit "12/15", wider than any count a test session
  // reaches), and reads its own value again before the measurement returns:
  // the text node React holds is changed in place, never replaced.
  const measure = (page: Page, count?: string) =>
    page.evaluate(async (count) => {
      await document.fonts.ready;
      const header = document.querySelector('header')!;
      const width = window.innerWidth;
      const countText = [...header.querySelectorAll('span.material-symbols-outlined')]
        .find(s => s.textContent?.trim() === 'groups')?.nextElementSibling?.firstChild ?? null;
      const ownCount = countText?.nodeValue ?? null;
      if (count && countText) countText.nodeValue = count;
      const inView = (el: Element | null | undefined) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.left >= 0 && r.right <= width + 0.5;
      };
      const button = (icon: string) =>
        [...header.querySelectorAll('button')].find(b => b.textContent?.includes(icon));
      const back = button('arrow_back');
      let backTappable: boolean | null = null;
      if (back) {
        const r = back.getBoundingClientRect();
        backTappable = back.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      }
      const bar = header.querySelector('.phase-nav-btn')?.parentElement ?? null;
      const barShown = !!bar && bar.getBoundingClientRect().width > 0;
      const active = bar?.querySelector('.phase-nav-btn.active') ?? null;
      let activeInView: boolean | null = null;
      if (barShown && active) {
        const a = active.getBoundingClientRect();
        const b = bar!.getBoundingClientRect();
        activeInView = a.left >= b.left - 0.5 && a.right <= b.right + 0.5;
      }
      // The viewer's own avatar (45.0), where the avatar picker opens: null
      // where the header does not draw it at this width.
      const avatar = header.querySelector('[data-viewer-avatar]');
      const avatarShown = !!avatar && avatar.getBoundingClientRect().width > 0;
      // The one-time avatar hint, a band right under the header for whoever
      // never chose an avatar: null where it is not drawn (a facilitator's
      // in a session below 440px, with their avatar).
      const hint = document.querySelector('[data-avatar-hint]');
      const hintShown = !!hint && hint.getBoundingClientRect().height > 0;
      const measured = {
        overflow: header.scrollWidth - header.clientWidth,
        hint: hintShown ? inView(hint) && [...hint!.querySelectorAll('button')].every(inView) : null,
        hintOverflow: hintShown ? hint!.scrollWidth - hint!.clientWidth : null,
        pageOverflow: document.documentElement.scrollWidth - width,
        avatar: avatarShown ? inView(avatar) : null,
        // The session tools' button (team agreements, polls, kudos): null where not drawn.
        // Below lg only: from lg the side panel's rail opens each tool.
        agreements: (() => {
          const opener = header.querySelector('[data-testid="session-agreements-button"]');
          return opener && opener.getBoundingClientRect().width > 0 ? inView(opener) : null;
        })(),
        // The side panel's rail (from lg): in view, and the words of its
        // buttons that do not fit theirs, on one line. Null where not drawn.
        rail: (() => {
          const rail = document.querySelector('[data-testid="session-rail"]');
          if (!rail || rail.getBoundingClientRect().width === 0) return null;
          const cut = [...rail.querySelectorAll('[data-rail-item]')]
            .filter((item) => {
              const label = item.querySelector('[data-rail-label]')!;
              const range = document.createRange();
              range.selectNodeContents(label);
              const text = range.getBoundingClientRect();
              const box = item.getBoundingClientRect();
              return range.getClientRects().length !== 1 || text.left < box.left - 0.5 || text.right > box.right + 0.5;
            })
            .map((item) => item.querySelector('[data-rail-label]')!.textContent ?? '');
          return { inView: inView(rail), cut };
        })(),
        // The participants' count, found by its icon: null where not drawn.
        count: (() => {
          const chip = [...header.querySelectorAll('span.material-symbols-outlined')]
            .find(s => s.textContent?.trim() === 'groups')?.parentElement;
          return chip && chip.getBoundingClientRect().width > 0 ? inView(chip) : null;
        })(),
        switcher: inView(header.querySelector('[data-testid="language-switcher"]')),
        logout: back ? null : inView(button('logout')),
        invite: back ? inView(button('qr_code_2')) : null,
        // Both session headers carry the shared timer; its play button is the
        // facilitator's way to start it below md, where +30/+1 step aside.
        timer: back ? inView(button('play_arrow') ?? button('pause')) : null,
        backTappable,
        // The sync chip when it is not "Live": offline, signed out, or "Not
        // saving" while sync is stalled. Found by its icon, whatever the language.
        chip: (() => {
          const icon = [...header.querySelectorAll('span.material-symbols-outlined')]
            .find(s => ['cloud_off', 'sync_problem', 'lock'].includes(s.textContent?.trim() ?? ''));
          return icon ? inView(icon.parentElement) : null;
        })(),
        // Below 400px the chip steps aside and the full-width banner under the
        // header says the same thing.
        banner: inView([...document.querySelectorAll('[role="status"], [role="alert"]')]
          .find(el => /cloud_off|sync_problem|lock/.test(el.textContent ?? ''))),
        barHidden: barShown ? bar!.scrollWidth - bar!.clientWidth : null,
        activeInView,
        countText: countText?.nodeValue ?? null,
      };
      if (count && countText) countText.nodeValue = ownCount;
      return measured;
    }, count);

  // The timer at its widest: 99:59 is the most it accepts (MAX_TIMER_SECONDS),
  // and five characters is what a 15-minute retro Group phase shows anyway.
  const setTimerToItsWidest = async (page: Page) => {
    await page.getByRole('button', { name: /, set the timer$/ }).click();
    await page.getByRole('textbox', { name: 'Minutes' }).fill('99');
    await page.getByRole('textbox', { name: 'Seconds' }).fill('59');
    await page.keyboard.press('Enter');
    await expect(page.locator('header span.font-mono.font-bold.text-lg')).toHaveText('99:59');
  };

  const assertEveryWidth = async (
    page: Page,
    screen: 'dashboard' | 'retro' | 'open board' | 'health check',
    state: 'live' | 'chip shown' = 'live'
  ) => {
    for (const width of HEADER_WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      // French first: the page is in English, so each click is a real switch
      // and re-renders the header at this width.
      for (const language of ['fr', 'en'] as const) {
        await page.getByTestId(`language-option-${language}`).click();
        await expect(page.locator('html')).toHaveAttribute('lang', language);
        const m = await measure(page);
        const where = `${screen}${state === 'live' ? '' : `, ${state}`} at ${width}px (${language})`;
        expect(m.overflow, `header overflow, ${where}`).toBe(0);
        expect(m.switcher, `language switcher in view, ${where}`).toBe(true);
        // The avatar hint under the header (nobody here has chosen an
        // avatar): wherever it is drawn, it and its buttons fit, and nothing
        // pushes the page sideways.
        if (m.hint !== null) {
          expect(m.hint, `avatar hint and its buttons in view, ${where}`).toBe(true);
          expect(m.hintOverflow, `avatar hint overflow, ${where}`).toBe(0);
        }
        expect(m.pageOverflow, `page overflow, ${where}`).toBeLessThanOrEqual(0);
        if (screen === 'dashboard') {
          expect(m.logout, `logout in view, ${where}`).toBe(true);
          // The dashboard's top bar draws the viewer's avatar at every width.
          expect(m.avatar, `own avatar in view, ${where}`).toBe(true);
          // And the hint with it: the facilitator here never chose one, so
          // the measurement above is never vacuous.
          expect(m.hint, `avatar hint drawn, ${where}`).not.toBeNull();
        } else {
          expect(m.invite, `invite in view, ${where}`).toBe(true);
          expect(m.timer, `timer play button in view, ${where}`).toBe(true);
          expect(m.backTappable, `back arrow is what a tap hits, ${where}`).toBe(true);
          // A facilitator's header shows their avatar from 440px (AGENTS.md, *Avatars*;
          // a participant's at every width), and wherever it is drawn it fits.
          // The health check's header follows the same rule.
          if (width >= 440) expect(m.avatar, `own avatar in view, ${where}`).toBe(true);
          else expect(m.avatar, `own avatar left to the Dashboard below 440px, ${where}`).toBeNull();
          // The session tools' button shows below lg, the facilitator's only
          // way to the tools there (docs/agents/session-tools.md); from md to
          // lg it steps aside while the sync chip's label says something other
          // than "Live". From lg the side panel's rail opens each tool instead,
          // every word of it inside its button.
          if (width >= 1024) {
            expect(m.agreements, `session tools button left to the rail, ${where}`).toBeNull();
            expect(m.rail, `side panel rail drawn, ${where}`).not.toBeNull();
            expect(m.rail!.inView, `side panel rail in view, ${where}`).toBe(true);
            expect(m.rail!.cut, `rail words out of their buttons, ${where}`).toEqual([]);
          } else {
            expect(m.rail, `no side panel below lg, ${where}`).toBeNull();
            if (width >= 768 && state === 'chip shown') {
              expect(m.agreements, `session tools button stepped aside for the chip, ${where}`).toBeNull();
            } else expect(m.agreements, `session tools button in view, ${where}`).toBe(true);
          }
          // Below 360px the facilitator's count gives way to that button.
          if (width < 360) expect(m.count, `participants' count left out below 360px, ${where}`).toBeNull();
          else if (width < 1024) expect(m.count, `participants' count in view, ${where}`).toBe(true);
          // A two-digit count ("12/15", 12 of 15 finished) still fits, beside
          // the session tools button, wherever the count is drawn.
          if (m.count) {
            const wide = await measure(page, '12/15');
            expect(wide.countText, `two-digit count drawn, ${where}`).toBe('12/15');
            expect(wide.overflow, `header overflow with a two-digit count, ${where}`).toBe(0);
            expect(wide.count, `two-digit count in view, ${where}`).toBe(true);
            expect(wide.agreements, `session tools button beside a two-digit count, ${where}`).toBe(m.agreements);
            expect(wide.switcher, `language switcher beside a two-digit count, ${where}`).toBe(true);
            expect(wide.invite, `invite beside a two-digit count, ${where}`).toBe(true);
            expect((await measure(page)).countText, `own count back, ${where}`).toBe(m.countText);
          }
          if (state === 'chip shown') {
            if (width >= 400) expect(m.chip, `sync chip in view, ${where}`).toBe(true);
            else expect(m.banner, `sync banner in view instead of the chip, ${where}`).toBe(true);
          }
          if (m.barHidden !== null) {
            expect(m.activeInView, `current phase visible in the phase bar, ${where}`).toBe(true);
            // The whole bar is the live state's promise. With a sync chip's label
            // shown the bar is the part that gives way (it scrolls, and keeps the
            // current phase in view, asserted above): about 33px at 1280px in
            // French, for a state that lasts until the user acts on its banner.
            if (width >= 1280 && state === 'live') expect(m.barHidden, `whole phase bar visible, ${where}`).toBe(0);
          }
        }
      }
    }
    await page.setViewportSize({ width: 1280, height: 900 });
  };

  // A sync chip other than "Live" is news: offline, signed out, or "Not saving"
  // while sync is stalled (incident ISS). Both session headers are measured with
  // one shown too: from 400px the chip must fit, below it the chip steps aside
  // and the banner under the header must be on screen instead (this state was
  // never measured, and the offline chip overflowed the retro header by 33px at
  // 320px in French). Offline is the state a test can force; the stalled chip
  // has the same footprint (an icon below md, a label from md on).
  const assertEveryWidthWithChipShown = async (page: Page, screen: 'retro' | 'health check') => {
    await page.context().setOffline(true);
    await expect(page.locator('header').getByText('cloud_off', { exact: true })).toBeVisible({ timeout: 60_000 });
    await assertEveryWidth(page, screen, 'chip shown');
    await page.context().setOffline(false);
    await expect(page.locator('header').getByText('cloud_off', { exact: true })).toHaveCount(0, { timeout: 60_000 });
  };

  // The bar under a retro's header carries the phase's controls, Next Phase
  // among them, inside a box that clips what overflows, so nothing may end up
  // past its edge. The open board's switch pushed Next Phase out of the guided
  // bars at 1024 and 1280px in French (42.0 review): the right-hand group now
  // wraps to a line of its own, and the board's bar is one list that wraps.
  // Guided bars are measured from 1024px, where a facilitator runs a retro;
  // the board's at every width.
  const assertActionBarFits = async (page: Page, screen: string, widths: readonly number[]) => {
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      for (const language of ['fr', 'en'] as const) {
        await page.getByTestId(`language-option-${language}`).click();
        await expect(page.locator('html')).toHaveAttribute('lang', language);
        const m = await page.evaluate(() => {
          const bar = document.querySelector<HTMLElement>('[data-testid="phase-action-bar"]');
          if (!bar) return null;
          const box = bar.getBoundingClientRect();
          const outside = [...bar.querySelectorAll<HTMLElement>('h2, label, select, input, button')]
            .filter((el) => el.getClientRects().length > 0)
            .filter((el) => {
              const r = el.getBoundingClientRect();
              return r.left < box.left - 0.5 || r.right > box.right + 0.5;
            })
            .map((el) => (el.textContent ?? '').trim() || el.getAttribute('aria-label') || el.tagName);
          return { overflow: bar.scrollWidth - bar.clientWidth, outside };
        });
        const where = `${screen} bar at ${width}px (${language})`;
        expect(m, `action bar on screen, ${where}`).not.toBeNull();
        expect(m!.overflow, `action bar overflow, ${where}`).toBe(0);
        expect(m!.outside, `controls past the action bar's edge, ${where}`).toEqual([]);
      }
    }
    await page.setViewportSize({ width: 1280, height: 900 });
  };

  // The six kinds of kudos are radio tiles, an icon and a word each: with the
  // longest single word chosen, every word stays inside its tile and clear of
  // the chosen tile's tick, the longest on one line, and the Kudos tab scrolls
  // only downwards, from the narrowest phone to the dialog's full width. 520px
  // is where a second column starts; 640px is where the dialog's padding grows.
  // With two columns at 320px and three from 640px, "Congratulations" ran out
  // of its tile, over its tick and off the tab (27px at 320px).
  const KUDOS_WIDTHS = [320, 390, 520, 640, 1280];
  const measureKudosKinds = (panel: Locator, longest: string) =>
    panel.evaluate((element, chosenWord) => {
      const textOf = (node: Element) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return range;
      };
      const spill: string[] = [];
      for (const word of element.querySelectorAll('[data-kudos-kind-word]')) {
        const tile = word.closest('label')!.getBoundingClientRect();
        const text = textOf(word).getBoundingClientRect();
        const tick = word.closest('label')!.querySelector('[data-kudos-kind-tick]')?.getBoundingClientRect();
        // Beside the tick, not under it: a tile may draw its tick above the word.
        const overTick = tick !== undefined && text.right > tick.left + 0.5 && text.top < tick.bottom - 0.5 && text.bottom > tick.top + 0.5;
        const out = text.left < tile.left - 0.5 || text.right > tile.right + 0.5 || overTick;
        if (out) spill.push(word.textContent ?? '');
      }
      const chosen = [...element.querySelectorAll('[data-kudos-kind-word]')].find((word) => word.textContent === chosenWord);
      return { overflow: element.scrollWidth - element.clientWidth, spill, lines: chosen ? textOf(chosen).getClientRects().length : 0 };
    }, longest);
  const assertKudosKindsFit = async (page: Page, dialog: Locator, where: string, longest: string) => {
    await dialog.getByRole('tab', { name: 'Kudos' }).click();
    await dialog.getByText(longest, { exact: true }).click();
    await expect(dialog.getByRole('radio', { name: longest })).toBeChecked();
    for (const width of KUDOS_WIDTHS) {
      await page.setViewportSize({ width, height: 700 });
      const m = await measureKudosKinds(dialog.getByRole('tabpanel'), longest);
      const at = `${where} at ${width}px`;
      expect(m.overflow, `kudos tab overflow, ${at}`).toBe(0);
      expect(m.spill, `kudos words out of their tiles or over the tick, ${at}`).toEqual([]);
      expect(m.lines, `"${longest}" on one line, ${at}`).toBe(1);
    }
    await page.setViewportSize({ width: 320, height: 700 });
  };

  // From lg the kudos open in the side panel's drawer, 20rem wide whatever the
  // window: its tiles laid out by the drawer's width (one column), every word
  // inside its tile, in both languages. The drawer then goes back to the
  // participants, as the header's measurements expect it.
  const assertKudosKindsFitTheDrawer = async (page: Page, where: string) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const rail = page.getByTestId('session-rail');
    for (const [language, longest] of [['en', 'Congratulations'], ['fr', 'Impressionnant']] as const) {
      await page.getByTestId(`language-option-${language}`).click();
      await expect(page.locator('html')).toHaveAttribute('lang', language);
      await rail.locator('[data-rail-item="kudos"]').click();
      const drawer = page.getByTestId('session-tool-drawer');
      await expect(drawer).toHaveAttribute('data-tool', 'kudos');
      await drawer.getByText(longest, { exact: true }).click();
      await expect(drawer.getByRole('radio', { name: longest })).toBeChecked();
      const m = await measureKudosKinds(drawer.locator('[class~="@container"]'), longest);
      const at = `${where}, side panel at 1280px (${language})`;
      expect(m.overflow, `kudos drawer overflow, ${at}`).toBe(0);
      expect(m.spill, `kudos words out of their tiles or over the tick, ${at}`).toEqual([]);
      expect(m.lines, `"${longest}" on one line, ${at}`).toBe(1);
      await rail.locator('[data-rail-item="participants"]').click();
      await expect(page.getByTestId('participants-panel')).toBeVisible();
    }
    await page.getByTestId('language-option-en').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  };

  // A column's field is as wide as its column: about 294px on a phone, down to
  // 230px beside the open side panel. At rest, with the answers a poll can
  // offer open under it and with the kudos' kinds, nothing passes its edge, and
  // the longest kind stays on one line in its tile, clear of the tick, in the
  // three layouts these widths give: one, two and three tiles to a line.
  const assertComposerFits = async (page: Page, widths: readonly number[]) => {
    const composer = page.locator('[data-card-composer]').first();
    const tools = composer.locator('button[aria-expanded]');
    const pastItsEdge = () => composer.evaluate((field) => {
      const edge = field.getBoundingClientRect();
      return [...field.querySelectorAll('button, input, label, li, p, textarea')]
        .map((element) => ({ element, box: element.getBoundingClientRect() }))
        .filter(({ box }) => box.width > 0 && (box.left < edge.left - 0.5 || box.right > edge.right + 0.5))
        .map(({ element }) => (element.textContent ?? '').trim() || element.tagName);
    });
    const layouts = new Set<number>();
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      for (const [language, longest] of [['en', 'Congratulations'], ['fr', 'Impressionnant']] as const) {
        await page.getByTestId(`language-option-${language}`).click();
        await expect(page.locator('html')).toHaveAttribute('lang', language);
        const at = `a column's field at ${width}px (${language})`;
        await expect(tools, `the poll and the kudos offered, ${at}`).toHaveCount(2);
        expect(await pastItsEdge(), `past its edge at rest, ${at}`).toEqual([]);
        await tools.nth(0).click();
        await expect(tools.nth(0)).toHaveAttribute('aria-expanded', 'true');
        expect(await pastItsEdge(), `past its edge, the poll's answers open, ${at}`).toEqual([]);
        await tools.nth(1).click();
        await composer.getByText(longest, { exact: true }).click();
        await expect(composer.getByRole('radio', { name: longest })).toBeChecked();
        expect(await pastItsEdge(), `past its edge, the kinds open, ${at}`).toEqual([]);
        const m = await measureKudosKinds(composer, longest);
        expect(m.overflow, `overflow, ${at}`).toBe(0);
        expect(m.spill, `kudos words out of their tiles or over the tick, ${at}`).toEqual([]);
        expect(m.lines, `"${longest}" on one line, ${at}`).toBe(1);
        layouts.add(await composer.locator('fieldset label').first().evaluate((tile) => getComputedStyle(tile.parentElement!).gridTemplateColumns.split(' ').length));
        await tools.nth(1).click();
      }
    }
    expect([...layouts].sort(), 'every layout of the kinds measured').toEqual([1, 2, 3]);
    await page.getByTestId('language-option-en').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.setViewportSize({ width: 1280, height: 900 });
  };

  // Below lg the header's button opens the session tools dialog, where the
  // facilitator accepts, rejects and adds agreements: on the narrowest phone
  // too, its button is what a tap reaches, the dialog opens (on the
  // agreements, nothing being news) with the field that adds one, and Escape
  // gives the focus back.
  const assertAgreementsOpenOnTheNarrowestPhone = async (page: Page, where: string) => {
    await page.setViewportSize({ width: 320, height: 700 });
    const opener = page.getByTestId('session-agreements-button');
    await opener.click();
    const dialog = page.getByRole('dialog', { name: 'Session tools' });
    await expect(dialog, `session tools dialog opens, ${where} at 320px`).toBeVisible();
    // Its three tabs fit the phone: none is cut off by the dialog's edge.
    const tabsFit = await dialog.getByRole('tablist').evaluate((list) => list.scrollWidth <= list.clientWidth);
    expect(tabsFit, `session tools tabs fit, ${where} at 320px`).toBe(true);
    await expect(dialog.getByRole('textbox', { name: 'Add an agreement' })).toBeVisible();
    await assertKudosKindsFit(page, dialog, where, 'Congratulations');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    // In French too, the longer language: one word a tab ("Accords d’équipe"
    // overflowed by about 55px in this font).
    await page.getByTestId('language-option-fr').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await opener.click();
    const french = page.getByRole('dialog', { name: 'Outils de la session' });
    await expect(french, `session tools dialog opens, ${where} at 320px (fr)`).toBeVisible();
    const frenchTabsFit = await french.getByRole('tablist').evaluate((list) => list.scrollWidth <= list.clientWidth);
    expect(frenchTabsFit, `session tools tabs fit, ${where} at 320px (fr)`).toBe(true);
    await assertKudosKindsFit(page, french, `${where} (fr)`, 'Impressionnant');
    await page.keyboard.press('Escape');
    await expect(french).toHaveCount(0);
    await page.getByTestId('language-option-en').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.setViewportSize({ width: 1280, height: 900 });
  };

  // The viewer's own avatar opens the avatar picker (AGENTS.md, *Avatars*): asserted in
  // French, the longer language, where a phone has the least room.
  const assertPickerOpens = async (page: Page, where: string, widths: readonly number[]) => {
    for (const width of widths) {
      await page.setViewportSize({ width, height: 844 });
      await page.getByTestId('language-option-fr').click();
      await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
      const opener = page.locator('header [data-viewer-avatar]');
      await expect(opener, `own avatar shown, ${where} at ${width}px`).toBeVisible();
      expect((await measure(page)).avatar, `own avatar in view, ${where} at ${width}px`).toBe(true);
      await expect(opener).toHaveAccessibleName(/, changer mon nom ou mon avatar$/);
      await opener.click();
      const picker = page.getByRole('dialog', { name: 'Mon nom et mon avatar' });
      await expect(picker, `picker opens, ${where} at ${width}px`).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(picker).toHaveCount(0);
      await expect(opener).toBeFocused();
    }
    await page.getByTestId('language-option-en').click();
    await page.setViewportSize({ width: 1280, height: 900 });
  };

  test('the viewer\'s avatar opens the picker on a phone, for a participant too', async ({ page, browser }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const teamName = `E2E-I18n-Avatar-${Date.now()}`;
    await createTeam(page, teamName);
    await assertPickerOpens(page, 'dashboard', [320, 390]);

    await page.getByRole('button', { name: 'New Retrospective' }).click();
    await createRetroFromDialog(page, 'start_stop_continue');
    await expect(page.getByTestId('icebreaker-question-input')).toBeVisible({ timeout: 10_000 });
    // A facilitator's header shows the avatar from 440px.
    await assertPickerOpens(page, 'retro, facilitator', [440]);

    await page.locator('button[title="Invite / Join"]').click();
    await page.getByRole('button', { name: 'CODE & LINK' }).click();
    const link = page.locator('code').first();
    await expect(link).toContainText('?join=', { timeout: 10_000 });
    const inviteUrl = (await link.textContent()) ?? '';
    await page.getByRole('button', { name: 'Done' }).click();

    const guestContext = await browser.newContext({ viewport: { width: 320, height: 844 } });
    try {
      const guest = await guestContext.newPage();
      await guest.goto(inviteUrl);
      await guest.waitForLoadState('networkidle');
      const notInList = guest.getByRole('button', { name: "I'm not in the list" });
      const nameField = guest.getByPlaceholder('e.g. John Doe');
      // isVisible() answers at once, whatever its timeout: wait for the form to
      // draw one of its two ways in, then choose (__tests__/e2eVisibilityWaits.test.ts).
      await expect(notInList.or(nameField).first()).toBeVisible({ timeout: 10_000 });
      if (await notInList.isVisible()) await notInList.click();
      await nameField.fill('Guest Avatar');
      await guest.getByRole('button', { name: 'Join Retrospective' }).click();
      await expect(guest.getByRole('heading', { name: 'Icebreaker' })).toBeVisible({ timeout: 15_000 });
      await assertPickerOpens(guest, 'retro, participant', [320, 390]);
      // A participant's header keeps the session tools button below lg, on the narrowest phone too.
      await guest.setViewportSize({ width: 320, height: 844 });
      await guest.getByTestId('language-option-fr').click();
      const narrow = await measure(guest);
      expect(narrow.agreements, 'session tools button in view, retro, participant at 320px (fr)').toBe(true);
      expect(narrow.overflow, 'header overflow, retro, participant at 320px (fr)').toBe(0);
    } finally {
      await guestContext.close();
    }
  });

  test('dashboard and session headers keep every control on screen', async ({ page }) => {
    // Icons keep their own font: only the inherited text font is replaced.
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style');
        style.textContent = "body { font-family: 'DejaVu Sans', sans-serif !important; }";
        document.head.appendChild(style);
      });
    });
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await createTeam(page, `E2E-I18n-Fit-${Date.now()}`);

    await assertEveryWidth(page, 'dashboard');
    await dismissAnnouncementsIfPresent(page);

    await page.getByRole('button', { name: 'New Retrospective' }).click();
    await createRetroFromDialog(page, 'start_stop_continue');
    await expect(page.getByTestId('icebreaker-question-input')).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Start Session' }).click();
    // A late phase: an active phase the bar leaves off-screen would show here.
    await page.getByRole('button', { name: 'REVIEW', exact: true }).click();
    await expect(page.locator('.phase-nav-btn.active')).toHaveText(/REVIEW/);
    await setTimerToItsWidest(page);

    await assertEveryWidth(page, 'retro');
    await assertEveryWidthWithChipShown(page, 'retro');
    await assertAgreementsOpenOnTheNarrowestPhone(page, 'retro, facilitator');
    await assertKudosKindsFitTheDrawer(page, 'retro, facilitator');

    // The bars under the header with the most on them: the facilitator's
    // settings, the switch to an open board and Next Phase.
    await page.getByRole('button', { name: 'BRAINSTORM', exact: true }).click();
    await assertActionBarFits(page, 'brainstorm', [1024, 1280]);
    await assertComposerFits(page, [320, 390, 1024, 1280, 1440, 1920]);
    await page.getByRole('button', { name: 'VOTE', exact: true }).click();
    await assertActionBarFits(page, 'vote', [1024, 1280]);

    // The open board's header (42.0): no phase bar, the board's name in its
    // place. Switching is a phase change, so the timer is set to its widest
    // again.
    await page.getByRole('button', { name: 'Switch to an open board' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Open board' })).toBeVisible({ timeout: 10_000 });
    await setTimerToItsWidest(page);
    await assertEveryWidth(page, 'open board');
    await assertActionBarFits(page, 'open board', WIDTHS);

    await page.getByRole('button', { name: 'Leave the retrospective' }).click();
    await page.getByRole('button', { name: 'Health Checks' }).click();
    await page.getByText('START HEALTH CHECK').click();
    await page.getByRole('button', { name: 'Start Health Check', exact: true }).click();
    await expect(page.getByText('Rate each health dimension')).toBeVisible({ timeout: 10_000 });
    await setTimerToItsWidest(page);

    await assertEveryWidth(page, 'health check');
    await assertEveryWidthWithChipShown(page, 'health check');
    await assertAgreementsOpenOnTheNarrowestPhone(page, 'health check, facilitator');
  });

  test('the administration console header keeps its controls on screen', async ({ page }) => {
    // The console is not a <header>: its title row gained the language
    // switcher beside the exit button and, side by side, they pushed the exit
    // button off a 390px screen. Same font pinning as above.
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style');
        style.textContent = "body { font-family: 'DejaVu Sans', sans-serif !important; }";
        document.head.appendChild(style);
      });
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Super Admin Access' }).click();
    await page.getByLabel('Super Admin Password').fill('e2e-super-admin-password');
    await page.getByRole('button', { name: 'Access Admin Panel' }).click();
    await expect(page.getByRole('heading', { name: /Super Admin Dashboard/ })).toBeVisible({ timeout: 10_000 });

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      for (const language of ['fr', 'en'] as const) {
        await page.getByTestId(`language-option-${language}`).click();
        await expect(page.locator('html')).toHaveAttribute('lang', language);
        const m = await page.evaluate(() => {
          const viewport = window.innerWidth;
          const exit = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('logout'));
          const switcher = document.querySelector('[data-testid="language-switcher"]');
          const inView = (el: Element | null | undefined) => {
            if (!el) return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.left >= 0 && r.right <= viewport + 0.5;
          };
          let exitTappable = false;
          if (exit) {
            const r = exit.getBoundingClientRect();
            exitTappable = exit.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
          }
          return {
            overflow: document.documentElement.scrollWidth - viewport,
            exit: inView(exit),
            exitTappable,
            switcher: inView(switcher),
          };
        });
        const where = `console at ${width}px (${language})`;
        expect(m.overflow, `page overflow, ${where}`).toBeLessThanOrEqual(0);
        expect(m.switcher, `language switcher in view, ${where}`).toBe(true);
        expect(m.exit, `exit button in view, ${where}`).toBe(true);
        expect(m.exitTappable, `exit button is what a tap hits, ${where}`).toBe(true);
      }
    }
  });
});
