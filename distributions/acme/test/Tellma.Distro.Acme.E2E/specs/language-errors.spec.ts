// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Page } from '@playwright/test';
import { signInAs, tmIsServerPath, warmUp } from '@tellma/core-testing/e2e';

import { ACME_PERF_MULTIPLIER, ACME_TEXT, type AcmeLanguage, expect, test } from '../support/acme';
import { SHELL_TEXT, openSessionMenu, sessionButton } from '../support/shell';

// The language, formats and errors flows (spec 0024 §13), and the zone
// labels. A language switch runs from the session menu; the other flows
// each need a surface not built yet: the pages whose reads fail, Language &
// region, and the grids. They are listed here, pending, and turn on with
// those surfaces.

/** The language submenu's rows: each language by its native name. */
const NATIVE_NAMES: Readonly<Record<AcmeLanguage, string>> = { en: 'English', ar: 'العربية' };

/** The longest a language switch may take, from the click to the page in the new language, in milliseconds. */
const SWITCH_MS = 100;

/** What the page probe records of a language switch. */
interface SwitchProbe {
  /** Milliseconds from the click to the first frame in the new language; unset before it. */
  __acmeSwitchMs?: number;
  /** The server requests the page made from the click to that frame. */
  __acmeSwitchRequests?: string[];
}

/**
 * Opens the live tenant's home warm, as the user, with the user's locale
 * writes aborted: a switch changes the device alone, never the account the
 * flows of the run share.
 *
 * @param page - The page.
 * @param email - The user.
 * @param lang - The project's language.
 */
async function openHome(page: Page, email: string, lang: AcmeLanguage): Promise<void> {
  await page.context().route(
    (url) => url.pathname.endsWith('/users/me/locale'),
    (route) => route.abort(),
  );
  await signInAs(page, email);
  await warmUp(page, '/1');
  await page.goto('/1');
  await expect(sessionButton(page, lang)).toBeVisible();
  await page.waitForLoadState('networkidle');
}

/**
 * Switches the page to another language from the session menu.
 *
 * @param page - The page, on a tenant page.
 * @param lang - The language it shows.
 * @param other - The language to switch to.
 * @param probe - Whether to time the click's switch with the page probe, before the click.
 */
async function switchLanguage(
  page: Page,
  lang: AcmeLanguage,
  other: AcmeLanguage,
  probe = false,
): Promise<void> {
  const menu = await openSessionMenu(page, lang);
  await menu.getByRole('menuitem', { name: new RegExp(`^${SHELL_TEXT[lang].language}`) }).click();
  const row = page.getByRole('menuitemradio', { name: NATIVE_NAMES[other] });
  await expect(row).toBeVisible();
  if (probe) {
    // The probe starts at the click, and checks each frame for the new
    // language on the document and in the home's heading; the server
    // requests the page makes meanwhile are counted.
    const home = ACME_TEXT[other].home;
    await page.evaluate(
      ({ other, source, flags }) => {
        const probe = window as SwitchProbe;
        const requests: string[] = [];
        probe.__acmeSwitchRequests = requests;
        const fetch = window.fetch.bind(window);
        window.fetch = (input, init) => {
          if (probe.__acmeSwitchMs === undefined) {
            requests.push(
              new URL(input instanceof Request ? input.url : String(input), location.href).pathname,
            );
          }
          return fetch(input, init);
        };
        const heading = typeof source === 'string' ? new RegExp(source, flags) : null;
        document.addEventListener(
          'click',
          () => {
            const start = performance.now();
            const check = (): void => {
              const text = document.querySelector('h1')?.textContent?.trim() ?? '';
              if (
                document.documentElement.lang === other &&
                (heading === null || heading.test(text))
              ) {
                probe.__acmeSwitchMs = performance.now() - start;
              } else {
                requestAnimationFrame(check);
              }
            };
            requestAnimationFrame(check);
          },
          { capture: true, once: true },
        );
      },
      {
        other,
        source: typeof home === 'string' ? null : home.source,
        flags: typeof home === 'string' ? '' : home.flags,
      },
    );
  }
  await row.click();
}

test.describe('language, formats and errors', () => {
  test('a language switch re-renders in place', async ({ page, lang, cast }) => {
    const other: AcmeLanguage = lang === 'en' ? 'ar' : 'en';
    await openHome(page, cast.user, lang);
    // A mark on the document: a reload or a new document would lose it.
    await page.evaluate(() => ((window as { __acmeKept?: boolean }).__acmeKept = true));

    await switchLanguage(page, lang, other);

    await expect(page.locator('html')).toHaveAttribute('lang', other);
    await expect(page.locator('html')).toHaveAttribute('dir', other === 'ar' ? 'rtl' : 'ltr');
    await expect(
      page.getByRole('heading', { level: 1, name: ACME_TEXT[other].home }),
    ).toBeVisible();
    await expect(sessionButton(page, other)).toBeVisible();
    await expect(page).toHaveURL('/1');
    expect(await page.evaluate(() => (window as { __acmeKept?: boolean }).__acmeKept)).toBe(true);
  });

  test('language-switch: no request, and under 100 ms @perf', async ({ page, lang, cast }) => {
    const other: AcmeLanguage = lang === 'en' ? 'ar' : 'en';
    await openHome(page, cast.user, lang);
    // The other language's strings are on the device once it has shown once, as on a warm launch.
    await switchLanguage(page, lang, other);
    await expect(page.locator('html')).toHaveAttribute('lang', other);
    await switchLanguage(page, other, lang);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await page.waitForLoadState('networkidle');

    await switchLanguage(page, lang, other, true);

    await expect
      .poll(() => page.evaluate(() => (window as SwitchProbe).__acmeSwitchMs))
      .toBeDefined();
    const { ms, requests } = await page.evaluate(() => ({
      ms: (window as SwitchProbe).__acmeSwitchMs!,
      requests: (window as SwitchProbe).__acmeSwitchRequests ?? [],
    }));
    test.info().annotations.push({ type: 'language switch', description: `${Math.round(ms)} ms` });
    expect(requests.filter(tmIsServerPath)).toEqual([]);
    expect(ms).toBeLessThanOrEqual(SWITCH_MS * ACME_PERF_MULTIPLIER);
  });

  // A page whose read fails (specs 0030, 0031), answered through fakeProblem.
  test.fixme('an error dialog for each forbidden reason', async () => {});
  // Language & region (spec 0032).
  test.fixme('regional-formats: Acme in ar with Latin digits shows 1,234,567.89 and a Sunday-first date picker', async () => {});
  test.fixme('regional-formats: a Language & region change re-renders every tab with one request', async () => {});
});

test.describe('time zones', () => {
  // The device-zone prompt's flows are in device-zone.spec.ts. Zone labels
  // in grids (spec 0024 §7.8 over spec 0030's grids) turn on with the grids.
  test.fixme('zone-labels: labels present or absent with the device in London against a Riyadh preference @cross-engine', async () => {});
});
