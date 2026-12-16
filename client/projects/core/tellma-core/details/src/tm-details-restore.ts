// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { afterNextRender, afterRenderEffect, DestroyRef, type Injector, type Signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import {
  type TmDetailsSnapshot,
  TmDisplayNames,
  TmEntities,
  type TmJson,
  type TmJsonObject,
  TmLocalization,
  type TmStringTree,
  TmTelemetry,
} from '@tellma/core';
import { TmPageState, tmPageStateKey } from '@tellma/core/memory';

import type { TmDetailsChildTarget, TmDetailsCollectionPlace, TmDetailsRecordState } from './tm-details-record';

// Returning to a record (spec 0031 §13, §14): the page state's snapshots of
// the records the tab showed, and the child-row deep link. It is a chunk of
// its own that the details host loads beside its first read, so the page
// state's code stays off the route; a snapshot is only ever remembered
// through it, so none exists before it has loaded.

/** The deep link's English strings, merged under `tm.detailsRestore` on first use; a language pack carries the same tree. */
export const TM_DETAILS_RESTORE_STRINGS_EN = {
  showingLine: 'Showing line {id}',
  showing: 'Showing {name}',
  noTarget: "This page doesn't show {label}.",
  rowMissing: 'That line no longer exists.',
} as const satisfies TmStringTree;

/** A remembered snapshot, and whether a write or a permissions move since has made it stale. */
export interface TmDetailsRecall {
  /** The snapshot. */
  readonly snapshot: TmDetailsSnapshot;
  /** Whether it is stale: it renders at once, and a read refreshes it. */
  readonly stale: boolean;
}

/** What the deep link reads from the details host and asks of it. Internal: the details host builds it. */
export interface TmDetailsLinkHost {
  /** The app's injector, which outlives the page. */
  readonly injector: Injector;
  /** Whether the record is still on screen. */
  live(): boolean;
  /** Whether the layout is a `page` hatch, which shows the row itself. */
  readonly hatch: boolean;
  /** Says something in the polite status region. */
  announce(message: string): void;
  /** Shows a notice in the status strip. */
  notice(text: Signal<string>): void;
  /** Removes `child` from the page's URL, replacing its history entry. */
  clear(): Promise<unknown>;
}

/** How a child-row link ended, as `tm.details.child-link` records it. */
type TmChildLinkOutcome = 'found' | 'row-missing' | 'no-target';

/**
 * Recalls the tab's snapshot of the page being opened, or of another
 * page, under its route's key, which is the page's URL without its
 * query. Internal: the details host reads it through this chunk.
 *
 * @param injector - An injector reaching the app's router and page state.
 * @param url - Another page's URL, such as a clone's source's; the page being opened when omitted.
 * @returns The snapshot and whether it is stale, or `undefined` when the tab holds none.
 */
export function ɵtmRecallDetailsSnapshot(injector: Injector, url?: string): TmDetailsRecall | undefined {
  const router = injector.get(Router);
  const pageState = injector.get(TmPageState);
  // The navigation that opens the page is still current while its route activates; the router's URL is the page's after.
  const target = router.currentNavigation()?.finalUrl;
  const key = tmPageStateKey(url ?? (target === undefined ? router.url : router.serializeUrl(target)));
  const snapshot = pageState.recall<TmDetailsSnapshot>(key);
  return snapshot === undefined ? undefined : { snapshot, stale: pageState.isStale(key) };
}

/**
 * Remembers a record's snapshot under its page's key. On leaving, the
 * entry is replaced and a stale mark set since the last landing stays; on
 * a landing, an entry the tab already holds is replaced and its stale mark
 * clears, since the page now holds the latest copy. Internal: the details
 * host calls it.
 *
 * @typeParam T - The record's type.
 * @param injector - An injector reaching the app's page state.
 * @param url - The page's URL, as it was opened.
 * @param record - The record, landed: its server copy, tabs, cards and latest scroll.
 * @param on - Whether the page leaves the record or a read or a write landed it.
 */
export function ɵtmRememberDetailsSnapshot<T>(injector: Injector, url: string, record: TmDetailsRecordState<T>, on: 'leave' | 'land'): void {
  const pageState = injector.get(TmPageState);
  const key = tmPageStateKey(url);
  const { view } = record;
  const { scroll } = view;
  const snapshot: TmDetailsSnapshot = {
    entity: untracked(record.entity) as TmJsonObject,
    related: record.ɵrelatedRows(),
    extras: untracked(record.extras),
    tabs: untracked(view.tabs),
    cards: untracked(view.cards),
    scroll: { body: scroll.body, aside: scroll.aside, panels: { ...scroll.panels } },
  };
  // A write to an entity the snapshot embeds, its related rows' or one the declaration names, makes it stale too.
  const { descriptor } = record;
  const embeds = descriptor.declaration['embeds'];
  const shows = [
    ...new Set([...Object.keys(snapshot.related), ...(Array.isArray(embeds) ? (embeds as readonly string[]) : [])].filter((name) => name !== descriptor.name)),
  ];
  // A volatile entity's record is held stale, so a return reads it again.
  const volatile = descriptor.declaration['volatile'] === true;
  if (on === 'leave') {
    pageState.remember(key, snapshot, { keepStale: true, shows, volatile });
  } else if (pageState.recall(key) !== undefined) {
    pageState.remember(key, snapshot, { shows, volatile });
  }
}

/** The scroll offsets each record's restored snapshot still has to apply, as its scrollers render. */
const pendingScroll = new WeakMap<object, { body: number | null; readonly scrollers: Map<string, number> }>();

/** The user's moves of the band that end the hold on a restored offset. */
const HOLD_ENDS = ['wheel', 'pointerdown', 'keydown', 'touchstart'] as const;

/**
 * Applies a restored snapshot's scroll after the next render: the band's
 * once, held while the layout settles, and each scroller's (the aside's,
 * a scrollable card's) once it has registered. Internal: the details host
 * calls it as the record lands and as each scroller registers.
 *
 * @typeParam T - The record's type.
 * @param record - The record on screen.
 * @param band - The band.
 * @param scrollers - The record's scrollers, by id.
 */
export function ɵtmRestoreDetailsScroll<T>(record: TmDetailsRecordState<T>, band: HTMLElement, scrollers: ReadonlyMap<string, HTMLElement>): void {
  // The snapshot's offsets move to this chunk's own list as they first apply.
  let pending = pendingScroll.get(record);
  const restore = record.view.restore;
  if (pending === undefined) {
    if (restore === null) {
      return;
    }
    record.view.restore = null;
    const offsets: [string, number][] = [...Object.entries(restore.panels), ['aside', restore.aside]];
    pending = { body: restore.body, scrollers: new Map(offsets.filter(([, offset]) => offset > 0)) };
    pendingScroll.set(record, pending);
  }
  const waiting = pending;
  // The record's own injector: a record replaced before the render applies nothing.
  afterNextRender(
    () => {
      if (waiting.body !== null) {
        hold(record, band, waiting.body);
        waiting.body = null;
      }
      for (const [id, element] of scrollers) {
        const offset = waiting.scrollers.get(id);
        if (offset !== undefined) {
          element.scrollTop = offset;
          waiting.scrollers.delete(id);
        }
      }
    },
    { injector: record.injector },
  );
}

/**
 * Sets the band's restored offset and holds it while the layout still
 * settles: a tab's content or a card rendering after the first frame
 * would otherwise move it, as the browser keeps the visible content in
 * place. The hold ends once the user moves the band, after a second, or
 * with the record.
 *
 * @param record - The record.
 * @param band - The band.
 * @param offset - The offset, in pixels.
 */
function hold<T>(record: TmDetailsRecordState<T>, band: HTMLElement, offset: number): void {
  band.scrollTop = offset;
  const content = band.firstElementChild;
  if (content === null) {
    return;
  }
  const observer = new ResizeObserver(() => (band.scrollTop = offset));
  observer.observe(content);
  const release = (): void => {
    observer.disconnect();
    clearTimeout(timer);
    for (const type of HOLD_ENDS) {
      band.removeEventListener(type, release);
    }
  };
  const timer = setTimeout(release, 1000);
  for (const type of HOLD_ENDS) {
    band.addEventListener(type, release, { passive: true });
  }
  record.injector.get(DestroyRef).onDestroy(release);
}

/**
 * Forgets a record's snapshot, as a read refused with `forbidden` or
 * `not-found` does, so the next return reads it. Internal: the details
 * host calls it.
 *
 * @param injector - An injector reaching the app's page state.
 * @param url - The page's URL, as it was opened.
 */
export function ɵtmForgetDetailsSnapshot(injector: Injector, url: string): void {
  injector.get(TmPageState).forget(tmPageStateKey(url));
}

/**
 * Shows the child row a link names once the record's layout has rendered:
 * the tab that shows its collection opens, else the collection's grid
 * outside tabs is found; the grid scrolls to the row and flashes it once,
 * focus staying where it is, and the polite region names the row. A
 * missing tab and grid, or a missing row, shows a notice instead. A page
 * hatch shows the row on its own, reading the target as it renders. Either
 * way the target then clears and `child` leaves the URL. Internal: the
 * details host calls it once per link.
 *
 * @typeParam T - The record's type.
 * @param host - The details host.
 * @param record - The record.
 */
export async function ɵtmDetailsShowChild<T>(host: TmDetailsLinkHost, record: TmDetailsRecordState<T>): Promise<void> {
  const target = untracked(record.ɵlink);
  if (target === null) {
    return;
  }
  host.injector.get(TmLocalization).ɵregisterStrings('detailsRestore', TM_DETAILS_RESTORE_STRINGS_EN);
  // The layout renders the record first, and a hatch reads the target as it does (spec 0031 §14.3).
  await rendered(record);
  if (!host.live()) {
    return;
  }
  if (!host.hatch) {
    const outcome = await show(host, record, target);
    if (!host.live()) {
      return;
    }
    if (outcome !== null) {
      host.injector.get(TmTelemetry).event('tm.details.child-link', { outcome });
    }
  }
  // Spec 0031 §14.1 step 4: a reload, pin or recent never shows the row again; a later link sets a new target.
  if (untracked(record.ɵlink) === target) {
    record.ɵlink.set(null);
  }
  await host.clear();
}

/**
 * Opens the tab or finds the grid that shows the target's collection, then reveals the row.
 *
 * @param host - The details host.
 * @param record - The record.
 * @param target - The row.
 * @returns How the link ended; `null` when the collection's grid never became ready, which shows its own failure.
 */
async function show<T>(host: TmDetailsLinkHost, record: TmDetailsRecordState<T>, target: TmDetailsChildTarget): Promise<TmChildLinkOutcome | null> {
  const { injector } = host;
  const l10n = injector.get(TmLocalization);
  const text = (key: keyof typeof TM_DETAILS_RESTORE_STRINGS_EN, args?: Readonly<Record<string, string>>): Signal<string> =>
    l10n.ɵtext(`tm.detailsRestore.${key}`, args);
  const collection = record.descriptor.child(target.collection)!;

  // --- The tab that shows the collection, whose content then renders; else a grid outside tabs ---
  const tabbed = [...untracked(record.tabs).values()].some((tabs) => tabs.show(target.collection));
  if (tabbed) {
    await rendered(record);
  }
  const place = placeOf(record, target.collection);
  if (!tabbed && place === undefined) {
    const label = untracked(collection.label);
    host.notice(l10n.ɵtext('tm.detailsRestore.noTarget', { label }));
    return 'no-target';
  }

  // --- The row, in the working copy ---
  const entities = injector.get(TmEntities);
  const entity = untracked(() => entities.get(collection.entity));
  const key = entity.property(entity.key.property)?.json ?? 'id';
  const rows = (untracked(record.model) as Readonly<Record<string, TmJson | undefined>>)[collection.json];
  const list = Array.isArray(rows) ? rows : [];
  const index = list.findIndex((row) => row !== null && typeof row === 'object' && !Array.isArray(row) && String(row[key]) === String(target.id));
  if (index < 0) {
    host.notice(text('rowMissing'));
    return 'row-missing';
  }

  // --- The collection scrolls into view, which renders a deferred grid; the grid flashes the row ---
  if (place !== undefined) {
    place.scope?.reveal();
    await rendered(record);
    place.element.scrollIntoView({ block: 'nearest' });
    if (place.grid) {
      const found = await revealed(record, target);
      if (found === null) {
        return null;
      }
      if (!found) {
        host.notice(text('rowMissing'));
        return 'row-missing';
      }
    } else {
      place.element.querySelector(`[data-tm-row="${index}"]`)?.scrollIntoView({ block: 'nearest' });
    }
  }

  // --- The polite region names the row: its display name, else its line ---
  // The line's id in the user's digits, digit for digit, as the page writes ids. A row with no name of its own shows
  // that id as its display name, so comparing the name with it, rather than with the id's Latin text, holds in every
  // language's digits.
  const locale = untracked(l10n.locale);
  const line = String(target.id).replace(/\d/g, (digit) => Number(digit).toLocaleString(locale));
  let name = '';
  try {
    name = untracked(injector.get(TmDisplayNames).of(collection.entity, list[index] as TmJsonObject));
  } catch {
    // An entity whose display name the metadata cannot build is named by its line.
  }
  host.announce(untracked(name !== '' && name !== line ? text('showing', { name }) : text('showingLine', { id: line })));
  return 'found';
}

/**
 * Where a collection renders, by its name in any case.
 *
 * @param record - The record.
 * @param collection - The collection's name.
 * @returns The place, or `undefined` while none renders it.
 */
function placeOf<T>(record: TmDetailsRecordState<T>, collection: string): TmDetailsCollectionPlace | undefined {
  const folded = collection.toLowerCase();
  return [...record.places].find((place) => untracked(place.name).toLowerCase() === folded);
}

/** How long the link waits for the collection's grid to become ready, in milliseconds: a grid whose chunk cannot load never does. */
const GRID_WAIT = 1000;

/**
 * Reveals and flashes the row once the collection's grid has rendered its
 * rows and registered: from an after-render effect, since the grid's own
 * bindings update in the render before, so its rows are there.
 *
 * @param record - The record.
 * @param target - The row.
 * @returns Whether the grid found the row; `false` once the record has gone; `null` when the grid was not ready in time.
 */
function revealed<T>(record: TmDetailsRecordState<T>, target: TmDetailsChildTarget): Promise<boolean | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (found: boolean | null): void => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        watch.destroy();
        resolve(found);
      }
    };
    // A grid that is not ready in time, such as one whose chunk failed to load, ends the wait: the link still finishes.
    const timer = setTimeout(() => finish(null), GRID_WAIT);
    const watch = afterRenderEffect(
      () => {
        const grid = record.collections().get(target.collection);
        if (grid?.ready() === true) {
          untracked(() => finish(grid.reveal(target.id, { flash: true })));
        }
      },
      { injector: record.injector, manualCleanup: true },
    );
    record.injector.get(DestroyRef).onDestroy(() => finish(false));
  });
}

/**
 * Waits for the next render to finish, while the record lives.
 *
 * @param record - The record.
 * @returns A promise that settles after it, or at once when the record has gone.
 */
function rendered<T>(record: TmDetailsRecordState<T>): Promise<void> {
  return new Promise((resolve) => {
    try {
      afterNextRender(() => resolve(), { injector: record.injector });
      record.injector.get(DestroyRef).onDestroy(() => resolve());
    } catch {
      // A record already ended has nothing more to render.
      resolve();
    }
  });
}
