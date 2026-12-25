// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, type Signal, signal, untracked } from '@angular/core';
import { TmPager } from '@tellma/core-ui/pager';
import {
  type TmActionResult,
  TmApi,
  type TmEntityDescriptor,
  type TmId,
  type TmJsonObject,
  TmPageActions,
  type TmQueryRowSet,
  type TmSearchQuery,
  type TmSearchSnapshot,
  TmTelemetry,
  TmUrls,
} from '@tellma/core';
import { TmPageState, type TmPageStateKey } from '@tellma/core/memory';

import type { TmDetailsMode, TmDetailsStatus } from './tm-details-context';

// Paging through search results (spec 0031 §12): a record opened from a
// search page steps to its neighbours in the list's order, across page
// boundaries, through the search page's snapshot, which the record's
// navigation names in its state. A step within the page pushes one history
// entry per record and remembers the snapshot with the neighbour
// highlighted; a step across an edge reads the neighbour page through the
// snapshot's own request and remembers it as a new snapshot, which
// supersedes the list's entry; a return across an edge reads the entry's
// page again. A chunk of its own, which the host loads with the first
// record opened from a search page.

/** What the host gives its pager. Internal. */
export interface TmDetailsPagingHost {
  /** The entity's descriptor. */
  readonly descriptor: Signal<TmEntityDescriptor>;
  /** The record's mode: the pager steps in view mode only. */
  readonly mode: Signal<TmDetailsMode>;
  /** The read's state. */
  readonly status: Signal<TmDetailsStatus>;
  /** The header's title, as text. */
  readonly title: Signal<string>;
  /** The id of the record on screen; `null` while none shows, or in create mode. */
  readonly shown: Signal<TmId | null>;
  /** Says something in the polite status region. */
  announce(message: string): void;
  /** Navigates as the host's own navigation. */
  navigate(url: string, extras: { readonly replaceUrl: boolean; readonly state?: Readonly<Record<string, unknown>> }): Promise<boolean>;
}

/** Where the record sits in its snapshot, and where each arrow goes. */
export interface TmDetailsPagerView {
  /** The record's index among the snapshot's ids; -1 when it holds none. */
  readonly index: number;
  /** The record's 1-based position in the whole result: the page's skip, plus its index; `null` when the snapshot does not hold it. */
  readonly position: number | null;
  /** The total, `null` when unknown. */
  readonly total: number | null;
  /** Whether the total is a lower bound. */
  readonly capped: boolean;
  /** Where Previous goes: a neighbour on the page, the page before, or nowhere. */
  readonly previous: 'within' | 'edge' | null;
  /** Where Next goes: a neighbour on the page, the page after, or nowhere. */
  readonly next: 'within' | 'edge' | null;
}

/** What a query read answers, as far as the pager reads it. */
interface TmDetailsPageWire {
  /** The rows. */
  readonly rows: TmQueryRowSet;
  /** The count of matching rows, at most the entity's cap. */
  readonly count?: number;
  /** Whether the count reached the entity's cap. */
  readonly countCapped?: boolean;
  /** In a search tree, the ancestors of the matched rows. */
  readonly ancestors?: TmQueryRowSet;
}

/** Neither arrow blocked. */
const OPEN = { previous: false, next: false } as const;

/** An invocation that ran. */
const DONE: TmActionResult = { outcome: 'done' };

/**
 * A number from a request body's member, or a fallback.
 *
 * @param value - The member's value.
 * @param fallback - The fallback.
 * @returns The number.
 */
function numberOf(value: unknown, fallback: number): number {
  return typeof value === 'number' ? value : fallback;
}

/**
 * Whether two ids name one record, whatever their JSON form: a `long` key
 * may be a number on one side and its decimal text on the other.
 *
 * @param a - One id.
 * @param b - The other.
 * @returns Whether they are equal.
 */
function same(a: TmId | null | undefined, b: TmId | null | undefined): boolean {
  return a !== null && a !== undefined && b !== null && b !== undefined && String(a) === String(b);
}

/**
 * The page size a snapshot's request reads at: the skip over the pages
 * before it, else the first page's take.
 *
 * @param snapshot - The snapshot.
 * @returns The size.
 */
export function tmDetailsPageSize(snapshot: TmSearchSnapshot): number {
  const body = snapshot.request?.body;
  const page = snapshot.query.page ?? 1;
  const skip = numberOf(body?.['skip'], 0);
  return page > 1 && skip > 0 ? Math.round(skip / (page - 1)) : numberOf(body?.['take'], snapshot.ids.length);
}

/**
 * The last page the server serves at a size: its skip window, divided by
 * the size and rounded up.
 *
 * @param size - The page size.
 * @param window - The entity's skip window.
 * @returns The last page.
 */
export function tmDetailsMaxPage(size: number, window: number): number {
  return Math.max(1, Math.ceil(window / Math.max(1, size)));
}

/**
 * The rows a page reads, as the search page reads them: a whole page, but
 * the last one the skip window serves, which reads what is left of it.
 *
 * @param page - The 1-based page.
 * @param size - The page size.
 * @param window - The entity's skip window.
 * @returns The take.
 */
export function tmDetailsPageTake(page: number, size: number, window: number): number {
  return page < tmDetailsMaxPage(size, window) ? size : Math.min(size, window - (page - 1) * size);
}

/**
 * A page's total and whether it is a lower bound, from its read's answer:
 * a short page ends the rows, so its total is exact whatever the count
 * said; a capped count is a lower bound.
 *
 * @param skip - The page's skip.
 * @param take - The page's take.
 * @param wire - The answer.
 * @returns The total, `null` when unknown, and whether it is capped.
 */
export function tmDetailsPageTotal(skip: number, take: number, wire: TmDetailsPageWire): { readonly total: number | null; readonly capped: boolean } {
  const shown = wire.rows.rows.length;
  const short = shown < take && (shown > 0 || skip === 0);
  if (wire.countCapped === true) {
    return short ? { total: skip + shown, capped: false } : { total: wire.count ?? skip + shown, capped: true };
  }
  if (typeof wire.count === 'number') {
    return { total: wire.count, capped: false };
  }
  return short ? { total: skip + shown, capped: false } : { total: null, capped: false };
}

/**
 * The ids of a page's rows, in order: each row's key cell.
 *
 * @param descriptor - The entity's descriptor.
 * @param set - The rows.
 * @returns The ids; none when the select carries no key.
 */
export function tmDetailsPageIds(descriptor: TmEntityDescriptor, set: TmQueryRowSet): TmId[] {
  const key = descriptor.key.property;
  const at = set.columns.findIndex((column) => column.path?.length === 1 && column.path[0] === key);
  return at < 0 ? [] : set.rows.map((row) => row[at] as TmId);
}

/**
 * Where a record sits in a snapshot, and where each arrow goes: within the
 * page's ids, or across an edge while the snapshot has a request to read
 * the neighbour page with and that page exists. Without a request, paging
 * stays within the ids.
 *
 * @param snapshot - The search snapshot.
 * @param id - The record's id.
 * @param window - The entity's skip window.
 * @returns The view.
 */
export function tmDetailsPagerView(snapshot: TmSearchSnapshot, id: TmId | null, window: number): TmDetailsPagerView {
  const { ids, request, result } = snapshot;
  const index = ids.findIndex((candidate) => same(candidate, id));
  const total = result?.total ?? null;
  const capped = result?.capped ?? false;
  if (index < 0) {
    return { index, position: null, total, capped, previous: null, next: null };
  }
  const page = snapshot.query.page ?? 1;
  const position = numberOf(request?.body['skip'], 0) + index + 1;
  const last = position >= (total ?? Number.POSITIVE_INFINITY) && !capped;
  return {
    index,
    position,
    total,
    capped,
    previous: index > 0 ? 'within' : request !== null && page > 1 ? 'edge' : null,
    next:
      index < ids.length - 1 ? 'within' : request !== null && page < tmDetailsMaxPage(tmDetailsPageSize(snapshot), window) && !last ? 'edge' : null,
  };
}

/**
 * A query on another page: `page` left out on the first, as the canonical query leaves it.
 *
 * @param query - The query.
 * @param page - The page.
 * @returns The query.
 */
function onPage(query: TmSearchQuery, page: number): TmSearchQuery {
  const rest: { -readonly [K in keyof TmSearchQuery]: TmSearchQuery[K] } = { ...query };
  delete rest.page;
  return page > 1 ? { ...rest, page } : rest;
}

/**
 * The details page's pager: the record's position in the search results,
 * "52 / 293", and the Previous and Next arrows, which invoke the page's
 * actions. It is not drawn, and takes no room, while the snapshot does not
 * hold the record, so Refresh ends the row. Internal: the frame renders it.
 */
@Component({
  selector: 'tm-details-pager',
  imports: [TmPager],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-details-pager', '[class.tm-details-pager--hidden]': '!paging().shown()' },
  styles: `
    :host {
      display: inline-flex;
    }

    /* Not drawn while the snapshot does not hold the record, and no room kept: Refresh then ends the row. */
    :host(.tm-details-pager--hidden) {
      display: none;
    }
  `,
  template: `
    <tm-pager
      mode="item"
      [index]="paging().position()"
      [total]="paging().total()"
      [totalIsLowerBound]="paging().capped()"
      [hasPrevious]="paging().hasPrevious()"
      [hasNext]="paging().hasNext()"
      [disabled]="!paging().live()"
      (previous)="step('previous')"
      (next)="step('next')"
    />
  `,
})
export class TmDetailsPager {
  readonly #actions = inject(TmPageActions);

  /** The pager's state. */
  readonly paging = input.required<TmDetailsPaging>();

  /**
   * Invokes a step's page action, as every view of one does.
   *
   * @param direction - The step's direction.
   */
  protected step(direction: 'previous' | 'next'): void {
    void this.#actions.invoke(`details.${direction}`, {}, 'user');
  }
}

/**
 * The pager of a record opened from a search page: its source snapshot, its
 * position, its arrows, its steps and its page actions. Internal: the host
 * creates it in its injection context once the chunk has loaded, and
 * follows each routed record into it.
 */
export class TmDetailsPaging {
  /** The pager's component, which the frame renders in the header's trailing group. */
  readonly component = TmDetailsPager;

  readonly #host: TmDetailsPagingHost;
  readonly #pageState = inject(TmPageState);
  readonly #api = inject(TmApi);
  readonly #urls = inject(TmUrls);
  readonly #telemetry = inject(TmTelemetry);

  /** The search page's key, under which its snapshot is remembered; `null` on a record opened elsewhere. */
  #from: TmPageStateKey | null = null;

  /** The search snapshot. */
  readonly #snapshot = signal<TmSearchSnapshot | null>(null);

  /** The record the pager stands on: the routed one, or the one a step goes to, from the click. */
  readonly #target = signal<TmId | null>(null);

  /** How far an edge step under way has moved the position, before its page is read. */
  readonly #moving = signal(0);

  /** The arrows an empty or failed read of the neighbour page blocked. */
  readonly #blocked = signal<{ readonly previous: boolean; readonly next: boolean }>(OPEN);

  /** Whether a page of results is being read. */
  readonly #reading = signal(false);

  /** The record a step goes to, whose name is announced once it lands. */
  readonly #landing = signal<TmId | null>(null);

  /** Aborts the page read under way. */
  #abort: AbortController | null = null;

  /** The record the last navigation routed to, whatever the pager stood on while its page was read. */
  #routed: TmId | null = null;

  /** Where the record sits, while a snapshot holds it. */
  readonly view: Signal<TmDetailsPagerView | null> = computed(() => {
    const snapshot = this.#snapshot();
    return snapshot === null ? null : tmDetailsPagerView(snapshot, this.#target(), this.#host.descriptor().limits.maxSkipWindow);
  });

  /** Whether a page of results is being read, under the host's progress bar. */
  readonly reading: Signal<boolean> = this.#reading.asReadonly();

  /** The canonical URL of the list the record was opened from, on the page last read, which the crumb links to; `null` without a snapshot. */
  readonly list: Signal<string | null> = computed(() => this.#snapshot()?.canonical || null);

  /** Whether the pager shows: the snapshot holds the record; otherwise its slot stays empty at its width. */
  readonly shown: Signal<boolean> = computed(() => (this.view()?.position ?? null) !== null);

  /** The record's 1-based position in the result, moved on the click of a step. */
  readonly position: Signal<number> = computed(() => (this.view()?.position ?? 1) + this.#moving());

  /** The result's total, `null` when unknown. */
  readonly total: Signal<number | null> = computed(() => this.view()?.total ?? null);

  /** Whether the total is a lower bound. */
  readonly capped: Signal<boolean> = computed(() => this.view()?.capped ?? false);

  /** Whether Previous has a record to go to. */
  readonly hasPrevious: Signal<boolean> = computed(() => this.#has('previous'));

  /** Whether Next has a record to go to. */
  readonly hasNext: Signal<boolean> = computed(() => this.#has('next'));

  /**
   * Whether the arrows are live: in view mode. A step while a page read is
   * under way is refused rather than disabled, so the arrow keeps its focus.
   */
  readonly live: Signal<boolean> = computed(() => this.#host.mode() === 'view');

  /**
   * Registers the pager's page actions and announces each record a step lands on.
   *
   * @param host - The host.
   */
  constructor(host: TmDetailsPagingHost) {
    this.#host = host;
    const destroyRef = inject(DestroyRef);
    const actions = inject(TmPageActions);

    // --- Previous and Next, which the arrows and Alt+PageUp and Alt+PageDown invoke (spec 0031 §12.2) ---
    for (const direction of ['previous', 'next'] as const) {
      actions.register(
        {
          id: `details.${direction}`,
          labelKey: `tm.details.${direction}`,
          group: 'primary',
          order: direction === 'previous' ? 30 : 31,
          shortcut: direction === 'previous' ? 'Alt+PageUp' : 'Alt+PageDown',
          enabled: computed(() => this.live() && !this.#reading() && this.#has(direction)),
          invoke: () => this.#step(direction),
        },
        destroyRef,
      );
    }
    destroyRef.onDestroy(() => this.#abort?.abort());

    // --- Spec 0031 §18: the polite region names the record a step lands on ---
    effect(() => {
      const landing = this.#landing();
      if (landing !== null && host.status() === 'ready' && same(host.shown(), landing)) {
        untracked(() => {
          this.#landing.set(null);
          host.announce(host.title());
        });
      }
    });
  }

  /**
   * Follows the routed record: recalls the snapshot its navigation names,
   * reads the entry's page first when it is not the snapshot's (a return
   * across an edge), else remembers the snapshot with the record
   * highlighted. A record that names no snapshot, or one its snapshot does
   * not hold, shows no pager. A page read under way ends.
   *
   * @param id - The routed record's id.
   * @param from - The search page's key, from the navigation's state.
   * @param page - The list page the record's entry belongs to.
   */
  sync(id: TmId | null, from: string | null, page: number | null): void {
    // The read under way is let go at once, so its end, whenever it settles, leaves this navigation's state alone.
    this.#abort?.abort();
    this.#abort = null;
    this.#reading.set(false);
    this.#moving.set(0);
    // The record the previous navigation routed to, while the pager showed, whose place a return across an edge
    // keeps until the entry's page lands; not the edge record the pager stands on while a return's page is read.
    const before = (untracked(this.view)?.position ?? null) === null ? null : this.#routed;
    this.#routed = id;
    this.#target.set(id);
    if (!same(this.#landing(), id)) {
      this.#landing.set(null);
    }
    this.#from = from as TmPageStateKey | null;
    const snapshot = id === null || from === null ? undefined : this.#pageState.recall<TmSearchSnapshot>(from as TmPageStateKey);
    if (snapshot === undefined || snapshot.entity.toLowerCase() !== untracked(this.#host.descriptor).name.toLowerCase()) {
      this.#snapshot.set(null);
      return;
    }
    this.#blocked.set(OPEN);
    this.#snapshot.set(snapshot);
    // --- Back across an edge: the entry's page, read as an edge step reads it ---
    if (page !== null && page !== (snapshot.query.page ?? 1) && snapshot.request !== null) {
      // Spec 0031 §18: the pager keeps its place while the page is read, at the record next to the one it showed
      // when the return crosses one edge from it, rather than blinking out because the snapshot does not hold it.
      const crossed = page - (snapshot.query.page ?? 1);
      const edge = crossed < 0 ? 0 : snapshot.ids.length - 1;
      if (before !== null && Math.abs(crossed) === 1 && same(snapshot.ids[edge], before)) {
        this.#target.set(snapshot.ids[edge]!);
        this.#moving.set(crossed);
      }
      void this.#read(snapshot, page, 'page', id);
      return;
    }
    this.#highlight(snapshot, id);
  }

  /**
   * Whether an arrow has a record to go to: a neighbour on the page, or a
   * neighbour page no read has found empty.
   *
   * @param direction - The arrow.
   * @returns Whether it has.
   */
  #has(direction: 'previous' | 'next'): boolean {
    const goes = this.view()?.[direction] ?? null;
    return goes === 'within' || (goes === 'edge' && !this.#blocked()[direction]);
  }

  /**
   * One step: to the neighbour on the page, or across the edge once the
   * neighbour page is read; a page read under way refuses it.
   *
   * @param direction - The step's direction.
   * @returns How it ended.
   */
  async #step(direction: 'previous' | 'next'): Promise<TmActionResult> {
    const snapshot = untracked(this.#snapshot);
    const view = untracked(this.view);
    const goes = view?.[direction] ?? null;
    if (snapshot === null || view === null || goes === null || untracked(this.#reading)) {
      return { outcome: 'cancelled' };
    }
    this.#telemetry.event('tm.details.page', { direction, crossedPage: goes === 'edge' }, { sampled: true });
    const delta = direction === 'next' ? 1 : -1;
    if (goes === 'within') {
      this.#go(snapshot, snapshot.ids[view.index + delta]!);
      return DONE;
    }
    // --- At an edge: the position moves now, and the record stays under the bar until the page lands ---
    this.#moving.set(delta);
    await this.#read(snapshot, (snapshot.query.page ?? 1) + delta, direction, null);
    return DONE;
  }

  /**
   * Opens a record of the snapshot, as the search page's open does: one
   * history entry per record, carrying the source and the record's page,
   * with the snapshot remembered with the record highlighted first.
   *
   * @param snapshot - The snapshot.
   * @param id - The record's id.
   */
  #go(snapshot: TmSearchSnapshot, id: TmId): void {
    this.#target.set(id);
    this.#landing.set(id);
    this.#highlight(snapshot, id);
    const url = this.#urls.details(untracked(this.#host.descriptor).name, id);
    // The focus stays on the pager, which the user steps with.
    void this.#host.navigate(url, { replaceUrl: false, state: { tmFrom: this.#from, tmPage: snapshot.query.page ?? 1, tmPageFocus: false } });
  }

  /**
   * Remembers the snapshot with a record it holds highlighted, so the list
   * highlights the last record shown.
   *
   * @param snapshot - The snapshot.
   * @param id - The record's id.
   */
  #highlight(snapshot: TmSearchSnapshot, id: TmId | null): void {
    const held = snapshot.ids.find((candidate) => same(candidate, id));
    if (this.#from === null || held === undefined || same(snapshot.highlight, held)) {
      return;
    }
    const next = { ...snapshot, highlight: held };
    this.#pageState.remember(this.#from, next, { keepStale: true });
    this.#snapshot.set(next);
  }

  /**
   * Reads another page of the results through the snapshot's own request,
   * under its own signal, and remembers it as the new snapshot: its query
   * and canonical URL, its result and ids, the target highlighted, and the
   * list's entry it supersedes. An edge step then opens the page's first or
   * last record; an empty answer or a failure blocks its arrow instead.
   *
   * @param snapshot - The snapshot.
   * @param page - The page to read.
   * @param why - An edge step's direction, or `page` for a return across an edge.
   * @param record - On a return, the record that opened.
   */
  async #read(snapshot: TmSearchSnapshot, page: number, why: 'previous' | 'next' | 'page', record: TmId | null): Promise<void> {
    const request = snapshot.request!;
    const descriptor = untracked(this.#host.descriptor);
    const window = descriptor.limits.maxSkipWindow;
    const size = tmDetailsPageSize(snapshot);
    const skip = (page - 1) * size;
    const take = tmDetailsPageTake(page, size, window);
    // The list's own select, filters, named filters and order apply.
    const body: TmJsonObject = { ...request.body, skip, take, includeCount: true };
    this.#abort?.abort();
    const controller = new AbortController();
    this.#abort = controller;
    this.#reading.set(true);
    try {
      const wire = await this.#api.read<TmDetailsPageWire>(request.route, body, { signal: controller.signal });
      const from = this.#from;
      if (controller.signal.aborted || from === null) {
        return;
      }
      const ids = tmDetailsPageIds(descriptor, wire.rows);
      if (ids.length === 0 && why !== 'page') {
        this.#blocked.update((blocked) => ({ ...blocked, [why]: true }));
        return;
      }
      const target = why === 'next' ? ids[0] : why === 'previous' ? ids.at(-1) : ids.find((id) => same(id, record));
      // --- The new snapshot, which supersedes the list's entry: its canonical URL is the one a jump back lands on ---
      const query = onPage(snapshot.query, page);
      const canonical = this.#canonical(snapshot, query);
      const supersedes = snapshot.supersedes ?? snapshot.canonical;
      const next: TmSearchSnapshot = {
        entity: snapshot.entity,
        query,
        canonical,
        ...(supersedes !== canonical && { supersedes }),
        request: { route: request.route, body },
        result: { set: wire.rows, ...(wire.ancestors !== undefined && { ancestors: wire.ancestors }), ...tmDetailsPageTotal(skip, take, wire) },
        ids,
        selection: snapshot.selection,
        highlight: target ?? null,
        ...(snapshot.expanded !== undefined && { expanded: snapshot.expanded }),
      };
      this.#pageState.remember(from, next);
      this.#blocked.set(OPEN);
      this.#snapshot.set(next);
      if (why !== 'page' && target !== undefined) {
        this.#go(next, target);
      }
    } catch {
      // A failed read blocks its arrow; an aborted one belongs to a step another navigation replaced.
      if (!controller.signal.aborted && why !== 'page') {
        this.#blocked.update((blocked) => ({ ...blocked, [why]: true }));
      }
    } finally {
      if (this.#abort === controller) {
        this.#abort = null;
        this.#reading.set(false);
        this.#moving.set(0);
        // A return across an edge stands on its record once the entry's page is read, or has failed.
        if (why === 'page') {
          this.#target.set(record);
        }
      }
    }
  }

  /**
   * The canonical URL of the snapshot's results on another page: a search
   * page's, or a drill-through list's under the same payload.
   *
   * @param snapshot - The snapshot.
   * @param query - The query on the other page.
   * @returns The URL.
   */
  #canonical(snapshot: TmSearchSnapshot, query: TmSearchQuery): string {
    const urls = this.#urls;
    if (urls.describe(snapshot.canonical)?.kind !== 'list') {
      return urls.search(snapshot.entity, query);
    }
    const [path = ''] = snapshot.canonical.split(/[?#]/, 1);
    const at = snapshot.canonical.indexOf('#');
    const { payload } = urls.parseList(new URLSearchParams(), at < 0 ? '' : snapshot.canonical.slice(at));
    return payload === null ? snapshot.canonical : urls.list(path.slice(path.lastIndexOf('/') + 1), payload, query);
  }
}
