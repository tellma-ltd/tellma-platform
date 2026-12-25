// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, type InputSignal, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  TmApi,
  ɵTmClientMetadataStore,
  TmDisplayNames,
  type TmId,
  TmLocalization,
  TmPermissions,
  TmServerText,
  TmTelemetry,
  TmUrls,
} from '@tellma/core';
import { TmDetailsTab, TmDetailsTabs } from '@tellma/core/details';
import { TM_NOW } from '@tellma/core-ui';
import { TmAlert } from '@tellma/core-ui/alert';
import { TmButton } from '@tellma/core-ui/button';
import { TmIcon, type TmIconSource } from '@tellma/core-ui/icon';
import { TmSearchField } from '@tellma/core-ui/search-field';
import { TmSegment, TmSegmented } from '@tellma/core-ui/segmented';
import { TmSkeleton } from '@tellma/core-ui/skeleton';
import ChevronDown from 'lucide/dist/esm/icons/chevron-down.mjs';
import CircleCheck from 'lucide/dist/esm/icons/circle-check.mjs';
import CircleDashed from 'lucide/dist/esm/icons/circle-dashed.mjs';
import CircleSlash from 'lucide/dist/esm/icons/circle-slash.mjs';

import { tmProblemText } from '../roles/tm-role-problems';
import { tmRegisterAdminStrings } from '../tm-admin-strings';
import { ɵinjectTmMembershipWindowWords } from '../users/tm-membership-window-words';
import { tmAccessEndText } from './tm-access-until';
import {
  type TmAccessDecision,
  type TmAccessOutcome,
  type TmAccessPair,
  tmAccessChunks,
  tmAccessDecisions,
  tmAccessKey,
  tmAccessMatches,
  tmAccessPairs,
  tmAccessSearchText,
} from './tm-access-wire';
import { tmRegisterUserAccessStrings } from './tm-user-access-strings';

// The Access tab's body (spec 0032 §4.6): every securable of the metadata
// but the wildcard, in the registry's order, checked for the user through
// `access/check` in chunks of 200, the endpoint's cap, two in flight. Rows
// show as their chunks land, grouped by resource, each named by
// TmPermissions.label with the raw pair below it and its outcome at its
// end. A row is a disclosure button: Enter, Space or a click shows its
// reasons, the role grants with their filters and ends, the bespoke
// criteria, the system user, the permissions that are not in effect and a
// link to the access page on the pair. A search over labels and raw names,
// an All / Allowed / Not allowed filter and Refresh sit above the rows; a
// language switch re-renders them with no request. A new user, Refresh and
// the body's destruction abort the checks in flight. On the user page the
// body sits in a record tab (spec 0031 §6.6), which stays rendered, hidden
// and inert, once visited: leaving the tab aborts the checks in flight
// (spec 0032 §14) and keeps the rows that landed, and coming back checks the
// pairs still without a decision.

/** The most securables one check sends: the endpoint's cap. */
const CHUNK = 200;

/** The checks in flight at once. */
const IN_FLIGHT = 2;

/** The rows a filter keeps. */
type TmAccessFilter = 'all' | 'allowed' | 'denied';

/** Where the checks stand. */
type TmAccessStatus = 'idle' | 'loading' | 'ready' | 'error';

/** One row: a pair, its words and its decision. */
interface TmAccessRow {
  /** The pair's key. */
  readonly key: string;
  /** The pair. */
  readonly pair: TmAccessPair;
  /** Its label, such as "Sales invoices: Create and edit". */
  readonly label: string;
  /** Its raw names, as an error shows them: `acme.SalesInvoice · Save`. */
  readonly raw: string;
  /** The reasons' element id. */
  readonly id: string;
  /** The decision. */
  readonly decision: TmAccessDecision;
}

/** The rows of one resource. */
interface TmAccessGroup {
  /** The resource. */
  readonly resource: string;
  /** Its label, such as "Sales invoices". */
  readonly label: string;
  /** Its rows, in the registry's order. */
  readonly rows: TmAccessRow[];
}

/** One reason a row lists. */
type TmAccessReason =
  | {
      /** A role's permission. */
      readonly kind: 'role';
      /** The role's name. */
      readonly name: string;
      /** The role's page, or `null` when the reader cannot open it. */
      readonly href: string | null;
      /** Whether the role applies to everyone. */
      readonly isPublic: boolean;
      /** The permission's filter, or `null` for every record. */
      readonly filter: string | null;
      /** When the membership behind it ends, as its words show it; `null` for no end. */
      readonly until: string | null;
    }
  | {
      /** A bespoke criterion. */
      readonly kind: 'bespoke';
      /** Its reason's text, such as "Their own records". */
      readonly text: string;
      /** Its filter as readable text, or `null`. */
      readonly filter: string | null;
    }
  | {
      /** The system user's grant. */
      readonly kind: 'system';
    }
  | {
      /** A permission that is not in effect. */
      readonly kind: 'problem';
      /** The role's name. */
      readonly name: string;
      /** The role's page, or `null`. */
      readonly href: string | null;
      /** Why it grants nothing. */
      readonly text: string;
    };

/** The ids of the bodies on the page, so each one's element ids are its own. */
let nextBody = 0;

/**
 * The Access tab's body: what a user can do, and why. Internal: the
 * `tm-user-access` shell loads it in a chunk of its own.
 */
@Component({
  selector: 'tm-user-access-body',
  imports: [RouterLink, TmAlert, TmButton, TmIcon, TmSearchField, TmSegment, TmSegmented, TmSkeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-user-access', '[attr.aria-busy]': "status() === 'loading' ? 'true' : null" },
  styles: `
    :host {
      display: grid;
      gap: var(--space-4);
      min-inline-size: 0;
    }

    /* The toolbar: the search, the filter and Refresh, wrapping on a narrow screen. */
    .tm-user-access__toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2) var(--space-3);
      align-items: center;
    }

    .tm-user-access__search {
      flex: 1 1 240px;
      max-inline-size: 360px;
    }

    .tm-user-access__line {
      margin: 0;
      color: var(--text-secondary);
      font-size: var(--text-sm);
    }

    /* A resource's rows under its label, no wider than a reader can follow from a permission to its outcome at
       the row's other end: on a wide screen a full-width row puts the two too far apart. */
    .tm-user-access__group {
      display: grid;
      gap: var(--space-1);
      max-inline-size: 720px;
    }

    /* The first chunk's placeholder takes the rows' width. */
    .tm-user-access__skeleton {
      max-inline-size: 720px;
    }

    .tm-user-access__heading {
      margin: 0;
      color: var(--text-strong);
      font-size: var(--text-sm);
      font-weight: var(--weight-semibold);
    }

    .tm-user-access__rows,
    .tm-user-access__reasons {
      display: grid;
      gap: var(--space-1);
      margin: 0;
      padding: 0;
      list-style: none;
    }

    /* A row: the disclosure button over the whole width, its reasons below. */
    .tm-user-access__toggle {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto;
      gap: var(--space-1) var(--space-2);
      align-items: center;
      inline-size: 100%;
      padding: var(--space-2);
      border: var(--border-width) solid var(--border-subtle);
      border-radius: var(--radius-md);
      background: var(--surface-card);
      color: var(--text-body);
      font: inherit;
      text-align: start;
      cursor: pointer;
    }

    .tm-user-access__toggle:hover {
      background: var(--surface-hover);
    }

    .tm-user-access__toggle:focus-visible {
      outline: var(--focus-ring-width) solid transparent;
      outline-offset: var(--focus-ring-offset);
      box-shadow: var(--focus-ring);
    }

    /* The chevron points to the inline end while the reasons are hidden. */
    .tm-user-access__chevron {
      transform: rotate(-90deg);
    }

    :host-context([dir='rtl']) .tm-user-access__chevron {
      transform: rotate(90deg);
    }

    .tm-user-access__toggle[aria-expanded='true'] .tm-user-access__chevron {
      transform: none;
    }

    .tm-user-access__names {
      display: grid;
      min-inline-size: 0;
    }

    .tm-user-access__label {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    /* The raw pair: monospaced and left to right in every language. */
    .tm-user-access__raw,
    .tm-user-access__filter {
      color: var(--text-secondary);
      font-family: var(--font-mono);
      font-size: var(--text-xs);
      overflow-wrap: anywhere;
    }

    .tm-user-access__outcome {
      display: inline-flex;
      gap: var(--space-1);
      align-items: center;
      white-space: nowrap;
    }

    .tm-user-access__outcome--unrestricted {
      color: var(--success);
    }

    /* The warning hue fails AA as text, so it marks the glyph alone, which meets the 3:1 a graphic needs; the words take the body ink. */
    .tm-user-access__outcome--filtered {
      color: var(--text-body);
    }

    .tm-user-access__outcome--filtered tm-icon {
      color: var(--warning);
    }

    .tm-user-access__outcome--denied {
      color: var(--text-secondary);
    }

    /* The reasons: indented under the row's names. */
    .tm-user-access__reasons {
      padding-block: var(--space-2);
      padding-inline: var(--space-8) var(--space-2);
      font-size: var(--text-sm);
    }

    .tm-user-access__reason {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1) var(--space-2);
      align-items: baseline;
    }

    .tm-user-access__muted {
      color: var(--text-secondary);
    }

    .tm-user-access__drift {
      color: var(--error);
      font-weight: var(--weight-semibold);
    }
  `,
  template: `
    @if (user() !== null) {
      <!-- The toolbar: the search over labels and raw names, the filter and Refresh -->
      <div class="tm-user-access__toolbar">
        <tm-search-field class="tm-user-access__search" [ariaLabel]="text('search')" [placeholder]="text('search')" [(value)]="query" />
        <tm-segmented [ariaLabel]="text('show')" [(value)]="filter">
          <tm-segment value="all" [label]="text('all')" />
          <tm-segment value="allowed" [label]="text('allowed')" />
          <tm-segment value="denied" [label]="text('denied')" />
        </tm-segmented>
        <button tmButton type="button" [pending]="status() === 'loading'" (click)="refresh()">{{ text('refresh') }}</button>
      </div>

      @if (status() === 'error') {
        <!-- A check failed: the rows landed so far stay, with Try again -->
        <tm-alert kind="error" live="assertive">
          {{ text('failed') }}
          <button tmButton type="button" variant="ghost" size="sm" (click)="refresh()">{{ retryText() }}</button>
        </tm-alert>
      }

      @if (status() === 'loading' && checked() === 0) {
        <!-- The first chunk is in flight -->
        <tm-skeleton class="tm-user-access__skeleton" [lines]="6" />
      } @else if (groups().length === 0 && checked() > 0) {
        <p class="tm-user-access__line">{{ text('noMatch') }}</p>
      }

      @for (group of groups(); track group.resource) {
        <!-- One resource's actions under its label -->
        <section class="tm-user-access__group">
          <h3 class="tm-user-access__heading">{{ group.label }}</h3>
          <ul class="tm-user-access__rows">
            @for (row of group.rows; track row.key) {
              @let open = expanded().has(row.key);
              <li class="tm-user-access__row" [attr.data-tm-pair]="row.key">
                <button type="button" class="tm-user-access__toggle" [attr.aria-expanded]="open" [attr.aria-controls]="open ? row.id : null" (click)="toggle(row.key)">
                  <tm-icon class="tm-user-access__chevron" size="sm" [svg]="chevron" />
                  <span class="tm-user-access__names">
                    <span class="tm-user-access__label">{{ row.label }}</span>
                    <span class="tm-user-access__raw" dir="ltr">{{ row.raw }}</span>
                  </span>
                  <span [class]="'tm-user-access__outcome tm-user-access__outcome--' + tone(row.decision.outcome)">
                    <tm-icon size="sm" [svg]="icon(row.decision.outcome)" />
                    {{ outcomeText(row.decision.outcome) }}
                  </span>
                </button>
                @if (open) {
                  <!-- The row's reasons, then the link to who else has the pair -->
                  <ul class="tm-user-access__reasons" [id]="row.id">
                    @for (reason of reasonsOf(row.decision); track $index) {
                      <li class="tm-user-access__reason" [attr.data-tm-reason]="reason.kind">
                        @if (reason.kind === 'role') {
                          <!-- A role's permission: the role, whether it applies to everyone, its end and its filter -->
                          @if (reason.href; as href) {
                            <a [routerLink]="href">{{ reason.name }}</a>
                          } @else {
                            <span>{{ reason.name }}</span>
                          }
                          @if (reason.isPublic) {
                            <span class="tm-user-access__muted">{{ text('publicRole') }}</span>
                          }
                          @if (reason.until; as until) {
                            <span class="tm-user-access__muted">{{ text('until', { time: until }) }}</span>
                          }
                          @if (reason.filter; as filter) {
                            <code class="tm-user-access__filter" dir="ltr">{{ filter }}</code>
                          }
                        } @else if (reason.kind === 'bespoke') {
                          <!-- A bespoke criterion: its reason and its filter -->
                          <span>{{ reason.text }}</span>
                          @if (reason.filter; as filter) {
                            <code class="tm-user-access__filter" dir="ltr">{{ filter }}</code>
                          }
                        } @else if (reason.kind === 'system') {
                          <span>{{ text('system') }}</span>
                        } @else {
                          <!-- A permission that grants nothing: its role and why -->
                          <span class="tm-user-access__drift">{{ text('notInEffect') }}</span>
                          @if (reason.href; as href) {
                            <a [routerLink]="href">{{ reason.name }}</a>
                          } @else {
                            <span>{{ reason.name }}</span>
                          }
                          <span class="tm-user-access__muted">{{ reason.text }}</span>
                        }
                      </li>
                    } @empty {
                      <li class="tm-user-access__reason tm-user-access__muted">{{ text('noGrant') }}</li>
                    }
                    <li class="tm-user-access__reason">
                      <a class="tm-user-access__who" [routerLink]="accessPage()" [queryParams]="row.pair">{{ text('whoElse') }}</a>
                    </li>
                  </ul>
                }
              </li>
            }
          </ul>
        </section>
      }
    }
  `,
})
export class TmUserAccessBody {
  readonly #api = inject(TmApi);
  readonly #l10n = inject(TmLocalization);
  readonly #names = inject(TmDisplayNames);
  readonly #permissions = inject(TmPermissions);
  readonly #server = inject(TmServerText);
  readonly #telemetry = inject(TmTelemetry);
  readonly #urls = inject(TmUrls);
  readonly #now = inject(TM_NOW);

  /** The user whose access the body shows; `null` shows nothing. */
  readonly user: InputSignal<TmId | null> = input<TmId | null>(null);

  /** The search's text. */
  protected readonly query = signal('');

  /** The rows the filter keeps. */
  protected readonly filter = signal<TmAccessFilter>('all');

  /** The pairs whose reasons show. */
  protected readonly expanded = signal<ReadonlySet<string>>(new Set());

  /** Where the checks stand. */
  protected readonly status = signal<TmAccessStatus>('idle');

  /** The decisions landed so far, by pair key. */
  readonly #decisions = signal<ReadonlyMap<string, TmAccessDecision>>(new Map());

  /** Bumped by Refresh and Try again, which check again. */
  readonly #refresh = signal(0);

  /** The checks in flight, aborted by the next run, by leaving the tab and by the body's destruction; `null` once they end. */
  #abort: AbortController | null = null;

  /** The user and the Refresh count the rows belong to, as `user:count`; `null` before the first check. */
  #run: string | null = null;

  /** Whether leaving the tab stopped the rows' run before it ended. */
  #interrupted = false;

  /** The record tab the body sits in, on the user page; `null` elsewhere. */
  readonly #tab = inject(TmDetailsTab, { optional: true });

  /** The record tabs around that tab. */
  readonly #tabs = inject(TmDetailsTabs, { optional: true });

  /**
   * Whether the body shows: always outside a record tab, else while its tab
   * is the selected one. Tabs with no selection yet show their first tab,
   * the only one whose content renders before a selection.
   */
  readonly #shown = computed(() => {
    if (this.#tab === null || this.#tabs === null) {
      return true;
    }
    const selected = this.#tabs.selected();
    return selected === undefined || selected === this.#tab.id();
  });

  /** The pairs to check: every securable but the wildcard, in the registry's order. */
  readonly #pairs: readonly TmAccessPair[] = tmAccessPairs(inject(ɵTmClientMetadataStore).peek()?.securables ?? []);

  /** This body's prefix for its element ids. */
  readonly #ids = `tm-user-access-${++nextBody}`;

  /** The windows' words, for a membership's end. */
  readonly #words = ɵinjectTmMembershipWindowWords();

  /** Try again's label. */
  protected readonly retryText = this.#l10n.ɵtext('tm.errors.retry');

  /** The access page, which the "Who else has this" links open on a pair. */
  protected readonly accessPage = computed(() => this.#urls.page('access'));

  /** The chevron of a row's disclosure. */
  protected readonly chevron = ChevronDown;

  /** How many pairs have their decision. */
  protected readonly checked = computed(() => this.#decisions().size);

  /** Every pair's words, in the active language: its label and its folded search text. */
  readonly #pairWords = computed(() =>
    this.#pairs.map((pair, index) => {
      const label = this.#permissions.label(pair.resource, pair.action)();
      return { pair, index, label, search: tmAccessSearchText(label, pair) };
    }),
  );

  /** The rows the search and the filter keep, grouped by resource in the registry's order. */
  protected readonly groups = computed<readonly TmAccessGroup[]>(() => {
    const decisions = this.#decisions();
    const query = this.query();
    const filter = this.filter();
    const groups = new Map<string, TmAccessGroup>();
    for (const { pair, index, label, search } of this.#pairWords()) {
      const key = tmAccessKey(pair);
      const decision = decisions.get(key);
      const allowed = decision?.outcome !== 'Denied';
      if (decision === undefined || (filter === 'allowed' && !allowed) || (filter === 'denied' && allowed) || !tmAccessMatches(search, query)) {
        continue;
      }
      // A resource's rows group under its label, the first time the registry names it.
      const folded = pair.resource.toLowerCase();
      let group = groups.get(folded);
      if (group === undefined) {
        group = { resource: pair.resource, label: this.#permissions.label(pair.resource)(), rows: [] };
        groups.set(folded, group);
      }
      group.rows.push({ key, pair, label, raw: `${pair.resource} · ${pair.action}`, id: `${this.#ids}-${index}`, decision });
    }
    return [...groups.values()];
  });

  /** Registers the strings, and checks the user's access as the user changes and on Refresh. */
  constructor() {
    tmRegisterAdminStrings(this.#l10n);
    tmRegisterUserAccessStrings(this.#l10n);
    inject(DestroyRef).onDestroy(() => this.#abort?.abort());

    // --- A new user, Refresh, or the tab left and shown again ---
    effect(() => {
      const user = this.user();
      const count = this.#refresh();
      const shown = this.#shown();
      untracked(() => this.#follow(user, `${user}:${count}`, shown));
    });
  }

  /**
   * A string of the tab's words.
   *
   * @param key - The key under `tm.admin.userAccess`.
   * @param args - Its arguments.
   * @returns The text.
   */
  protected text(key: string, args?: Readonly<Record<string, string>>): string {
    return this.#l10n.ɵtext(`tm.admin.userAccess.${key}`, args)();
  }

  /** Checks the user's access again. */
  protected refresh(): void {
    this.#refresh.update((count) => count + 1);
  }

  /**
   * Shows or hides a row's reasons.
   *
   * @param key - The row's pair key.
   */
  protected toggle(key: string): void {
    this.expanded.update((open) => {
      const next = new Set(open);
      if (!next.delete(key)) {
        next.add(key);
      }
      return next;
    });
  }

  /**
   * An outcome's tone, its class suffix.
   *
   * @param outcome - The outcome.
   * @returns The tone.
   */
  protected tone(outcome: TmAccessOutcome): string {
    return outcome.toLowerCase();
  }

  /**
   * An outcome's icon.
   *
   * @param outcome - The outcome.
   * @returns The icon.
   */
  protected icon(outcome: TmAccessOutcome): TmIconSource {
    return outcome === 'Unrestricted' ? CircleCheck : outcome === 'Filtered' ? CircleDashed : CircleSlash;
  }

  /**
   * An outcome's words.
   *
   * @param outcome - The outcome.
   * @returns "Allowed", "Allowed for some records" or "Not allowed".
   */
  protected outcomeText(outcome: TmAccessOutcome): string {
    return this.text(outcome === 'Unrestricted' ? 'unrestricted' : outcome === 'Filtered' ? 'filtered' : 'denied');
  }

  /**
   * A decision's reasons, in the active language: its grants, then the
   * permissions that would have reached it but are not in effect.
   *
   * @param decision - The decision.
   * @returns The reasons.
   */
  protected reasonsOf(decision: TmAccessDecision): readonly TmAccessReason[] {
    const words = this.#words();
    const now = this.#now();
    const reasons: TmAccessReason[] = decision.grants.map((grant): TmAccessReason => {
      switch (grant.kind) {
        case 'role':
          return {
            kind: 'role',
            name: grant.roleName,
            href: this.#urls.target('core.Role', grant.roleId),
            isPublic: grant.isPublic,
            filter: grant.filter,
            until: grant.endsAt === null ? null : tmAccessEndText(grant.endsAt, now, words),
          };
        case 'bespoke':
          return { kind: 'bespoke', text: this.#server.message(`Access_Reason_${grant.reason}`)(), filter: grant.filter };
        case 'system':
          return { kind: 'system' };
      }
    });
    for (const problem of decision.problems) {
      reasons.push({
        kind: 'problem',
        name: this.#names.label('core.Role', problem.roleId)() ?? String(problem.roleId),
        href: this.#urls.target('core.Role', problem.roleId),
        text: tmProblemText(this.#server, problem),
      });
    }
    return reasons;
  }

  /**
   * Starts, stops or resumes the checks as the user, Refresh and the tab's
   * selection change. Hidden, the body sends nothing: leaving the tab aborts
   * the checks in flight and keeps the rows that landed. Shown, a new user
   * or a Refresh checks every pair, and a run the tab's leaving stopped
   * resumes with the pairs still without a decision.
   *
   * @param user - The user, or `null` for none.
   * @param run - The user and the Refresh count, as `user:count`.
   * @param shown - Whether the body shows.
   */
  #follow(user: TmId | null, run: string, shown: boolean): void {
    if (!shown) {
      if (this.#abort !== null) {
        this.#abort.abort();
        this.#abort = null;
        this.#interrupted = true;
      }
      return;
    }
    // The run in flight, or one that ended, stands.
    if (run === this.#run && !this.#interrupted) {
      return;
    }
    const resume = run === this.#run;
    this.#run = run;
    this.#interrupted = false;
    void this.#check(user, resume);
  }

  /**
   * Checks the pairs for the user, in chunks of the endpoint's cap, two in
   * flight, showing each chunk's rows as it lands. A failed chunk aborts the
   * other and keeps the rows landed so far.
   *
   * @param user - The user, or `null` for none.
   * @param resume - Whether to keep the rows landed and check only the pairs without a decision.
   */
  async #check(user: TmId | null, resume: boolean): Promise<void> {
    this.#abort?.abort();
    const abort = new AbortController();
    this.#abort = abort;
    const kept = resume ? untracked(this.#decisions) : new Map<string, TmAccessDecision>();
    this.#decisions.set(kept);
    if (user === null) {
      this.#abort = null;
      this.status.set('idle');
      return;
    }
    this.status.set('loading');
    const chunks = tmAccessChunks(
      this.#pairs.filter((pair) => !kept.has(tmAccessKey(pair))),
      CHUNK,
    );
    const found = new Map<string, TmAccessDecision>(kept);
    const started = performance.now();
    let next = 0;

    // --- One lane: takes the next chunk until none is left ---
    const lane = async (): Promise<void> => {
      while (next < chunks.length && !abort.signal.aborted) {
        const chunk = chunks[next++]!;
        const answer = await this.#api.read<unknown>('access/check', { userId: user, securables: chunk }, { signal: abort.signal });
        // The decisions come in request order, each in its pair's place.
        tmAccessDecisions(answer).forEach((decision, index) => {
          const pair = chunk[index];
          if (decision !== null && pair !== undefined) {
            found.set(tmAccessKey(pair), decision);
          }
        });
        if (!abort.signal.aborted) {
          this.#decisions.set(new Map(found));
          // The roles of the permissions not in effect are named by their display names.
          const roles = [...found.values()].flatMap((decision) => decision.problems.map((problem) => problem.roleId));
          if (roles.length > 0) {
            this.#names.resolve('core.Role', [...new Set(roles)]);
          }
        }
      }
    };

    try {
      await Promise.all(Array.from({ length: Math.min(IN_FLIGHT, chunks.length) }, lane));
      if (!abort.signal.aborted) {
        this.#abort = null;
        this.status.set('ready');
        this.#telemetry.timing('tm.admin.users.access', performance.now() - started, { chunks: chunks.length });
      }
    } catch {
      if (!abort.signal.aborted) {
        // The other lane stops with this one; what landed stays shown.
        abort.abort();
        this.#abort = null;
        this.status.set('error');
      }
    }
  }
}
