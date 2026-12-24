// Temporary diagnosis: many first loads and reloads of the tenant home, counting the pages that fall silent.
import type { Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { blockServiceWorkerOffChromium, test } from '../support/acme';

const BUDGET = Number(process.env['PROBE_SECONDS'] ?? '60') * 1_000;

async function ask(read: () => Promise<unknown>, ms: number): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<string>((r) => (timer = setTimeout(() => r('SILENT'), ms)));
  const answer = read().then(
    (v) => `ok ${String(v)}`,
    (e: unknown) => `error ${String(e).split('\n')[0]}`,
  );
  const out = await Promise.race([answer, late]);
  clearTimeout(timer);
  return out;
}
const main = (page: Page) => () =>
  page.evaluate(() => (window as { __tmBoot?: { state: string } }).__tmBoot?.state);

async function load(page: Page, go: () => Promise<unknown>): Promise<string | null> {
  const started = Date.now();
  const loaded = await ask(async () => (await go(), 'loaded'), 15_000);
  const first = await ask(main(page), 8_000);
  if (first.startsWith('ok run')) return null;
  const [again, title] = await Promise.all([
    ask(main(page), 8_000),
    ask(() => page.title(), 8_000),
  ]);
  const text = await ask(() => page.locator('tm-app-bar').innerText({ timeout: 4_000 }), 5_000);
  return `load ${loaded}; main ${first}, again ${again}; title ${title}; text ${text.replace(/\s+/g, ' ').slice(0, 60)}; ${Date.now() - started} ms`;
}

test.describe('probe', () => {
  test.describe.configure({ mode: 'parallel', timeout: BUDGET + 120_000 });
  blockServiceWorkerOffChromium();
  for (const kind of ['first-a', 'first-b', 'reload']) {
    test(`${kind} @cross-engine`, async ({ page: signedIn, context, cast }) => {
      await signInAs(signedIn, cast.user);
      const end = Date.now() + BUDGET;
      let firsts = 0;
      let reloads = 0;
      const silent: string[] = [];
      while (Date.now() < end) {
        const page = await context.newPage();
        await page.setViewportSize({ width: 1440, height: 900 });
        firsts++;
        let fault = await load(page, () => page.goto('/1'));
        if (fault !== null) silent.push(`first ${firsts}: ${fault}`);
        for (let i = 0; kind === 'reload' && fault === null && i < 5; i++) {
          reloads++;
          fault = await load(page, () => page.reload());
          if (fault !== null) silent.push(`reload ${reloads}: ${fault}`);
        }
        if (fault !== null) console.log(`PROBE-FAULT ${kind} ${silent.at(-1)}`);
        await ask(() => page.close(), 5_000);
      }
      console.log(
        `PROBE-TALLY ${kind} firsts=${firsts} reloads=${reloads} silentFirst=${silent.filter((s) => s.startsWith('first')).length} silentReload=${silent.filter((s) => s.startsWith('reload')).length}`,
      );
    });
  }
});
