// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TmFakeApi, type TmFakeApiCall } from '@tellma/core-testing';

import { TmApi } from '../api/tm-api';
import { TmApiError } from '../api/tm-api-error';
import { tmUnhandled } from '../routes/tm-app.testing.util';
import type { TmMeLocaleResult } from '../state/launch/tm-launch-docs';
import { TmCacheRefresher } from '../state/sync/tm-cache-refresher';
import { TM_STATE_PARTS } from '../state/tm-state-parts';
import { TmLocaleWrite } from './tm-locale-write';

// The locale write alone, over the fake API and a refresher that only
// knows the routed tenant: each test scripts the answers, holds them in
// flight as it needs, and moves the clock past the coalescing delay. A
// refused write keeps its members for Try again, which My settings offers.

/** A write's answer the test settles when it chooses. */
interface Held {
  /** Lands the write, with the server's usual result unless the test gives one. */
  readonly land: (result?: TmMeLocaleResult) => void;
  /** Fails the write. */
  readonly fail: (error: unknown) => void;
}

/** What a test drives and inspects. */
interface Rig {
  readonly write: TmLocaleWrite;
  readonly api: TmFakeApi;
  readonly adopt: ReturnType<typeof vi.fn>;
  readonly routed: ReturnType<typeof signal<number | null>>;
}

/** The write result the server answers with. */
const RESULT: TmMeLocaleResult = { modifiedAt: '2026-11-02T00:00:00.0000000+00:00', preferencesTag: 'P2' };

/** Creates the writer in tenant 17. */
function rig(): Rig {
  const routed = signal<number | null>(17);
  const adopt = vi.fn();
  const refresher = {
    ɵpartition: () => {
      const tenantId = routed();
      return tenantId === null ? null : { kind: 'tenant', sub: 'u1', tenantId };
    },
    adopt,
    ɵwriting: () => () => undefined,
  };
  TestBed.configureTestingModule({
    providers: [TmFakeApi, { provide: TmApi, useExisting: TmFakeApi }, { provide: TmCacheRefresher, useValue: refresher }],
  });
  const api = TestBed.inject(TmFakeApi);
  api.respond('users/me/locale', RESULT);
  const write = TestBed.inject(TmLocaleWrite);
  TestBed.tick();
  return { write, api, adopt, routed };
}

/**
 * Holds every later write of the route in flight.
 *
 * @param api - The fake API.
 * @returns The held answers, in order.
 */
function hold(api: TmFakeApi): Held[] {
  const held: Held[] = [];
  api.respond(
    'users/me/locale',
    () =>
      new Promise((resolve, reject) => {
        held.push({ land: (result = RESULT) => resolve(result), fail: reject });
      }),
  );
  return held;
}

/** The writes and sends of the locale route, as tenant and body. */
function sent(api: TmFakeApi): { readonly kind: string; readonly tenantId: number | undefined; readonly body: unknown }[] {
  return api
    .calls()
    .filter((call: TmFakeApiCall) => call.route === 'users/me/locale')
    .map((call) => ({ kind: call.kind, tenantId: (call.options as { readonly tenantId?: number } | undefined)?.tenantId, body: call.body }));
}

/** Moves the clock past the coalescing delay, and lets the answers and effects run. */
async function later(ms = 600): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await settle();
}

/** Lets the pending answers and effects run. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
    TestBed.tick();
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('TmLocaleWrite', () => {
  it("never merges one tenant's members into another's, even behind a write in flight", async () => {
    const { write, api, routed } = rig();
    const held = hold(api);
    write.queue(17, { region: 'US' }, {});
    await later();
    // A second change in tenant 17 waits behind its write.
    write.queue(17, { digits: 'Latin' }, {});

    // The tab enters tenant 18 and changes a member there.
    routed.set(18);
    await settle();
    write.queue(18, { language: 'ar' }, {});
    await later();

    // Tenant 17's first write lands; its queued change follows, to tenant 17.
    held[0].land();
    await settle();
    expect(sent(api)).toEqual([
      { kind: 'write', tenantId: 17, body: { region: 'US' } },
      { kind: 'write', tenantId: 18, body: { language: 'ar' } },
      { kind: 'write', tenantId: 17, body: { digits: 'Latin' } },
    ]);
    held.slice(1).forEach((answer) => answer.land());
    await settle();
    expect(write.state()).toBe('saved');
  });

  it("keeps an offline write's members for its tenant while another tenant writes", async () => {
    const { write, api } = rig();
    api.respond('users/me/locale', (call: TmFakeApiCall) => {
      if ((call.options as { readonly tenantId?: number }).tenantId === 17 && !api.online()) {
        throw new TmApiError({ kind: 'offline' });
      }
      return RESULT;
    });
    api.setOnline(false);
    await settle();
    write.queue(17, { region: 'US' }, {});
    await later();
    expect(write.state()).toBe('saving');

    write.queue(18, { language: 'ar' }, {});
    await later();
    api.setOnline(true);
    await settle();

    expect(sent(api)).toEqual([
      { kind: 'write', tenantId: 17, body: { region: 'US' } },
      { kind: 'write', tenantId: 18, body: { language: 'ar' } },
      { kind: 'write', tenantId: 17, body: { region: 'US' } },
    ]);
    expect(write.state()).toBe('saved');
  });

  it('lets a later write supersede an offline wait, so the changes queued during it follow at once', async () => {
    const { write, api, adopt } = rig();
    api.respond('users/me/locale', () => {
      throw new TmApiError({ kind: 'offline' });
    });
    write.queue(17, { region: 'US' }, {});
    await later();

    // The server answers again without the tab seeing an offline spell.
    const held = hold(api);
    write.queue(17, { timeZone: 'Africa/Cairo' }, {});
    await later();
    write.queue(17, { digits: 'Latin' }, {});
    await later();
    held[0].land();
    await settle();
    held[1].land();
    await settle();

    expect(sent(api).map((call) => call.body)).toEqual([
      { region: 'US' },
      { region: 'US', timeZone: 'Africa/Cairo' },
      { digits: 'Latin' },
    ]);
    expect(adopt).toHaveBeenCalledTimes(2);
    expect(write.state()).toBe('saved');
  });

  it('tries an offline write again on a backoff while the server still counts as reachable, and then saves', async () => {
    const { write, api } = rig();
    let attempts = 0;
    api.respond('users/me/locale', () => {
      // The watchdog's outcome-unknown leaves the server counted reachable.
      if (++attempts < 3) {
        throw new TmApiError({ kind: 'offline', code: 'outcome-unknown' });
      }
      return RESULT;
    });
    write.queue(17, { region: 'US' }, {});
    await later();
    expect(api.online()).toBe(true);
    expect(sent(api)).toHaveLength(1);

    // The first try again comes after 5 s, the second after 10 s more.
    await later(4_999);
    expect(sent(api)).toHaveLength(1);
    await later(1);
    expect(sent(api)).toHaveLength(2);
    await later(10_000);

    expect(sent(api).map((call) => call.body)).toEqual([{ region: 'US' }, { region: 'US' }, { region: 'US' }]);
    expect(write.state()).toBe('saved');
  });

  it('reports a failure once the tries are spent, and keeps the members for the next change', async () => {
    const { write, api } = rig();
    api.respond('users/me/locale', () => {
      throw new TmApiError({ kind: 'offline', code: 'outcome-unknown' });
    });
    write.queue(17, { region: 'US' }, {});
    await later();
    for (const wait of [5_000, 10_000, 20_000, 30_000]) {
      await later(wait);
    }
    expect(sent(api)).toHaveLength(5);
    expect(write.state()).toBe('failed');
    await later(60_000);
    expect(sent(api)).toHaveLength(5);

    // The next change carries the members the failure kept.
    api.respond('users/me/locale', RESULT);
    write.queue(17, { digits: 'Latin' }, {});
    await later();
    expect(sent(api).at(-1)?.body).toEqual({ region: 'US', digits: 'Latin' });
    expect(write.state()).toBe('saved');
  });

  it("keeps a refused write's members and its refusal until a change replaces them or Try again sends them", async () => {
    const { write, api } = rig();
    const refusal = new TmApiError({ kind: 'validation', status: 422 });
    api.respond('users/me/locale', () => {
      throw refusal;
    });
    write.queue(17, { region: 'XX', digits: 'Latin' }, {});
    await later();
    expect(write.state()).toBe('failed');
    expect(write.failure(17)).toEqual({ members: { region: 'XX', digits: 'Latin' }, error: refusal });
    expect(write.failure(18)).toBeNull();
    expect(TestBed.inject(TM_STATE_PARTS).localeWrite).toBe(write);

    // A change of one member replaces its refused value; the other one's refusal still stands once the change lands.
    api.respond('users/me/locale', RESULT);
    write.queue(17, { region: 'US' }, {});
    expect(write.failure(17)?.members).toEqual({ digits: 'Latin' });
    await later();
    expect(sent(api).at(-1)?.body).toEqual({ region: 'US' });
    expect(write.state()).toBe('failed');

    // Try again sends the refused member at once, and the save ends saved.
    write.retry();
    expect(write.state()).toBe('saving');
    expect(sent(api).at(-1)?.body).toEqual({ digits: 'Latin' });
    await settle();
    expect(write.failure(17)).toBeNull();
    expect(write.state()).toBe('saved');
    expect(sent(api)).toHaveLength(3);
  });

  it('keeps a refused member out of the failure when a change made during its write replaces it', async () => {
    const { write, api } = rig();
    const held = hold(api);
    write.queue(17, { region: 'XX', digits: 'Native' }, {});
    await later();
    write.queue(17, { region: 'US' }, {});
    held[0].fail(new TmApiError({ kind: 'validation', status: 422 }));
    await settle();
    expect(write.failure(17)?.members).toEqual({ digits: 'Native' });
    // The change follows the refused write once its delay ends, and its own write carries the new value alone.
    await later();
    expect(sent(api).map((call) => call.body)).toEqual([{ region: 'XX', digits: 'Native' }, { region: 'US' }]);
  });

  it('records no failure when a change made during a refused write replaces every member it sent', async () => {
    const { write, api } = rig();
    const held = hold(api);
    write.queue(17, { region: 'XX' }, {});
    await later();
    write.queue(17, { region: 'US' }, {});
    held[0].fail(new TmApiError({ kind: 'validation', status: 422 }));
    await settle();
    expect(write.failure(17)).toBeNull();
    expect(write.state()).toBe('saving');

    // The change follows and lands: the save ends saved, and Try again has nothing to send.
    await later();
    expect(sent(api).map((call) => call.body)).toEqual([{ region: 'XX' }, { region: 'US' }]);
    held[1].land();
    await settle();
    expect(write.state()).toBe('saved');
    write.retry();
    expect(write.state()).toBe('saved');
    expect(sent(api)).toHaveLength(2);
  });

  it("keeps one tenant's refusal out of another tenant's state, which saves on its own", async () => {
    const { write, api, routed } = rig();
    const refusal = new TmApiError({ kind: 'validation', status: 422 });
    api.respond('users/me/locale', () => {
      throw refusal;
    });
    expect(write.stateOf(17)).toBe('idle');
    write.queue(17, { region: 'XX' }, {});
    expect(write.stateOf(17)).toBe('saving');
    await later();
    expect([write.state(), write.stateOf(17), write.stateOf(18)]).toEqual(['failed', 'failed', 'idle']);

    // The tab enters tenant 18, whose change saves while tenant 17's refusal stands.
    routed.set(18);
    await settle();
    api.respond('users/me/locale', RESULT);
    write.queue(18, { language: 'ar' }, {});
    expect(write.stateOf(18)).toBe('saving');
    await later();
    expect([write.state(), write.stateOf(17), write.stateOf(18)]).toEqual(['failed', 'failed', 'saved']);
  });

  it("reports a write whose offline tries ran out as its own tenant's failure, until it goes out again", async () => {
    const { write, api } = rig();
    api.respond('users/me/locale', () => {
      throw new TmApiError({ kind: 'offline', code: 'outcome-unknown' });
    });
    write.queue(17, { region: 'US' }, {});
    await later();
    expect(write.stateOf(17)).toBe('saving');
    for (const wait of [5_000, 10_000, 20_000, 30_000]) {
      await later(wait);
    }
    expect([write.stateOf(17), write.stateOf(18)]).toEqual(['failed', 'idle']);

    // A new change starts the tries afresh, and Try again sends at once.
    write.queue(17, { digits: 'Latin' }, {});
    expect(write.stateOf(17)).toBe('saving');
    await later();
    for (const wait of [5_000, 10_000, 20_000, 30_000]) {
      await later(wait);
    }
    expect(write.stateOf(17)).toBe('failed');
    api.respond('users/me/locale', RESULT);
    write.retry();
    expect(write.stateOf(17)).toBe('saving');
    await settle();
    expect([write.state(), write.stateOf(17)]).toEqual(['saved', 'saved']);
  });

  it('sends a write whose offline tries ran out at once on Try again, and does nothing with nothing to try', async () => {
    const { write, api } = rig();
    write.retry();
    expect(write.state()).toBe('idle');
    api.respond('users/me/locale', () => {
      throw new TmApiError({ kind: 'offline', code: 'outcome-unknown' });
    });
    write.queue(17, { region: 'US' }, {});
    await later();
    for (const wait of [5_000, 10_000, 20_000, 30_000]) {
      await later(wait);
    }
    expect(write.state()).toBe('failed');
    expect(sent(api)).toHaveLength(5);

    api.respond('users/me/locale', RESULT);
    write.retry();
    expect(sent(api)).toHaveLength(6);
    expect(sent(api).at(-1)?.body).toEqual({ region: 'US' });
    await settle();
    expect(write.state()).toBe('saved');
  });

  it('keeps the latest choice standing when an earlier write of the member lands, and after a later one fails', async () => {
    const { write, api } = rig();
    const held = hold(api);
    const effective = (stored: Readonly<Record<string, string>>): string | undefined => write.overlay(17, stored).language;
    write.queue(17, { language: 'ar' }, {});
    expect(effective({})).toBe('ar');
    await later();
    write.queue(17, { language: 'en' }, {});
    expect(effective({})).toBe('en');

    // The first write lands, storing Arabic: the later choice still stands.
    held[0].land({ ...RESULT, preferredLanguage: 'ar' });
    await settle();
    expect(effective({ language: 'ar' })).toBe('en');
    await later();
    expect(effective({ language: 'ar' })).toBe('en');

    // The second write is refused: the choice stands on what the first one stored.
    expect(held).toHaveLength(2);
    held[1].fail(new TmApiError({ kind: 'validation' }));
    await settle();
    expect(write.state()).toBe('failed');
    expect(effective({ language: 'ar' })).toBe('en');
    // Another device's change moves the stored value: the choice no longer stands, and is forgotten.
    expect(effective({ language: 'fr' })).toBe('fr');
    write.release(17, { language: 'fr' });
    expect(effective({ language: 'ar' })).toBe('ar');
  });

  it('keeps a choice made before the stored members arrive, whatever they are and though its write is refused, until they move', async () => {
    const { write, api } = rig();
    const held = hold(api);
    write.queue(17, { language: 'ar' }, undefined);
    expect(write.overlay(17, undefined)).toEqual({ language: 'ar' });
    await later();
    held[0].fail(new TmApiError({ kind: 'validation' }));
    await settle();
    expect(write.overlay(17, undefined)).toEqual({ language: 'ar' });

    // The stored members arrive: the choice stands over theirs from now on.
    expect(write.overlay(17, { language: 'en' })).toEqual({ language: 'ar' });
    write.release(17, { language: 'en' });
    expect(write.overlay(17, { language: 'en' })).toEqual({ language: 'ar' });
    // Another device's change moves the stored value.
    expect(write.overlay(17, { language: 'fr' })).toEqual({ language: 'fr' });
  });

  it('sends each queue to its own tenant when the page hides, and then shows nothing saving', async () => {
    const { write, api } = rig();
    write.queue(18, { language: 'ar' }, {});
    await settle();
    window.dispatchEvent(new Event('pagehide'));

    expect(sent(api)).toEqual([{ kind: 'send', tenantId: 18, body: { language: 'ar' } }]);
    expect(write.state()).toBe('idle');
    // The timer it replaced never fires a second copy.
    await later();
    expect(sent(api)).toHaveLength(1);
  });

  it("writes every waiting queue at once on a sign-out's flush, before its 600 ms are up", async () => {
    const { write, api } = rig();
    write.queue(17, { calendar: 'UQ' }, {});
    TestBed.inject(TM_STATE_PARTS).localeFlush?.();
    expect(sent(api)).toEqual([{ kind: 'write', tenantId: 17, body: { calendar: 'UQ' } }]);
    await later();
    expect(sent(api)).toHaveLength(1);
    expect(write.state()).toBe('saved');
  });

  it('keeps saving after a pagehide while a write is still in flight, until it lands', async () => {
    const { write, api } = rig();
    const held = hold(api);
    write.queue(17, { region: 'US' }, {});
    await later();
    write.queue(17, { digits: 'Latin' }, {});
    window.dispatchEvent(new Event('pagehide'));
    expect(write.state()).toBe('saving');

    held[0].land();
    await settle();
    expect(sent(api).map((call) => call.kind)).toEqual(['write', 'send']);
    expect(write.state()).toBe('saved');
  });

  describe("the app's end", () => {
    it('adopts nothing when a write lands after the app has ended', async () => {
      const { write, api, adopt } = rig();
      const held = hold(api);
      write.queue(17, { region: 'US' }, {});
      await later();

      // The app ends with the write in flight, and then it lands.
      const unhandled = await tmUnhandled(async () => {
        TestBed.resetTestingModule();
        held[0].land();
        await settle();
      });

      expect(adopt).not.toHaveBeenCalled();
      expect(sent(api)).toHaveLength(1);
      expect(unhandled).toEqual([]);
    });

    it('plans no further try when an offline failure lands after the app has ended', async () => {
      const { write, api } = rig();
      const held = hold(api);
      write.queue(17, { region: 'US' }, {});
      await later();

      // The failure leaves the server counted reachable, which would arm the backoff's timer.
      const unhandled = await tmUnhandled(async () => {
        TestBed.resetTestingModule();
        held[0].fail(new TmApiError({ kind: 'offline', code: 'outcome-unknown' }));
        await settle();
      });

      expect(vi.getTimerCount()).toBe(0);
      await later(60_000);
      expect(sent(api)).toHaveLength(1);
      expect(unhandled).toEqual([]);
    });

    it('sends nothing queued behind a write that lands after the app has ended', async () => {
      const { write, api } = rig();
      const held = hold(api);
      write.queue(17, { region: 'US' }, {});
      await later();
      // A second change's timer runs out while the first write is in flight, so it waits for that write.
      write.queue(17, { digits: 'Latin' }, {});
      await later();
      expect(sent(api)).toHaveLength(1);

      const unhandled = await tmUnhandled(async () => {
        TestBed.resetTestingModule();
        held[0].land();
        await settle();
      });

      expect(sent(api)).toHaveLength(1);
      expect(unhandled).toEqual([]);
    });
  });
});
