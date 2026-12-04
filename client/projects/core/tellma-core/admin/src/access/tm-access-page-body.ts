// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  TmApi,
  TmApiError,
  ɵTmClientMetadataStore,
  type TmContextError,
  TmDisplayNames,
  TmEntities,
  type TmId,
  type TmJson,
  type TmJsonObject,
  TmLocalization,
  TmPermissions,
  ɵTM_ROUTE_ERROR_VIEWS,
  ɵTmRouteError,
  TmServerText,
  TmTelemetry,
  TmUrls,
} from '@tellma/core';
import { TM_NOW, ɵtmControlSize } from '@tellma/core-ui';
import { TmAlert } from '@tellma/core-ui/alert';
import { TmAvatar } from '@tellma/core-ui/avatar';
import { TmButton } from '@tellma/core-ui/button';
import { TmEntityPicker } from '@tellma/core-ui/entity-picker';
import { TmFormField } from '@tellma/core-ui/form-field';
import { TmGrid, TmGridColumn, TmGridDisplayDef, TmGridEmptyDef } from '@tellma/core-ui/grid';
import { TmSkeleton } from '@tellma/core-ui/skeleton';
import { TmTab, TmTabContent, TmTabGroup } from '@tellma/core-ui/tabs';
import { TmEntityField } from '@tellma/core/entity-editing';

import { tmProblemText } from '../roles/tm-role-problems';
import { TmAdminChunkError } from '../tm-admin-chunk-error';
import { tmRegisterAdminStrings } from '../tm-admin-strings';
import { ɵinjectTmMembershipWindowWords } from '../users/tm-membership-window-words';
import { ɵTmAccessPageState } from './tm-access-page-state';
import type { TmAccessPageTab } from './tm-access-page-url';
import { tmRegisterAccessPageStrings } from './tm-access-page-strings';
import { tmAccessEndText } from './tm-access-until';
import { type TmAccessHolders, type TmAccessPair, tmAccessHolders, tmAccessKey, tmAccessMatches, tmAccessPairs, tmAccessSearchText } from './tm-access-wire';
import { TmUserAccess } from './tm-user-access';

// The access page's tabs (spec 0032 §4.9), in a chunk of their own.
//
// By permission: a searchable picker over every securable but the wildcard,
// each named by TmPermissions.label and found by its raw names too; a pick
// replaces the URL and reads `access/holders`, which a new pick aborts. The
// answer shows as an Everyone banner when the public roles or the bespoke
// criteria grant every user, a grid of the holders the reader may see
// (avatar and name, linking to the By user tab; Allowed or Allowed for some
// records, with the access's end; the roles behind it, as links; and their
// filters, in mono, left to right), the capped and hidden counts, and a
// Not in effect disclosure of the permissions that grant nothing.
//
// By user: the user picker above the Access tab's component, with a link
// to the user's page. The entities' metadata the picker needs loads first;
// the picker, the edit side's entity field, loads in a deferred block of
// its own, with client-outdated or offline in its place if it does not.

/** The fewest body rows the holders' frame shows. */
const MIN_ROWS = 4;

/** The most body rows the holders' frame shows before the grid scrolls inside. */
const MAX_ROWS = 12;

/** A pair the picker offers. */
interface TmAccessChoice {
  /** The pair's key, the picker's id. */
  readonly key: string;
  /** The pair. */
  readonly pair: TmAccessPair;
  /** Its label. */
  readonly label: string;
  /** Its raw names, the option's description. */
  readonly raw: string;
  /** Its folded search text. */
  readonly search: string;
}

/** A role behind a holder's access, as a link. */
interface TmHolderRole {
  /** The role's id. */
  readonly id: number;
  /** The role's name. */
  readonly name: string;
  /** The role's page, or `null` when it has none. */
  readonly href: string | null;
}

/** A holder as the grid lists it. */
interface TmHolderRow {
  /** The user's id. */
  readonly id: number;
  /** The user's display name. */
  readonly name: string;
  /** The avatar's image, or `null` for the initials. */
  readonly imageSrc: string | null;
  /** The avatar's colour key: the user's. */
  readonly colorKey: string;
  /** The access, in words, with its end. */
  readonly access: string;
  /** The roles behind it. */
  readonly roles: readonly TmHolderRole[];
  /** The roles' names, as the cell's text. */
  readonly roleNames: string;
  /** The filters behind it, each once. */
  readonly filters: readonly string[];
  /** The filters, as the cell's text. */
  readonly filterText: string;
}

/** A role or a criterion that grants every user, as the Everyone banner lists it. */
interface TmEveryoneReason {
  /** The role's name, or the criterion's reason. */
  readonly text: string;
  /** The role's page, or `null`. */
  readonly href: string | null;
  /** Whether it is a public role. */
  readonly isPublic: boolean;
  /** Its filter, or `null` for every record. */
  readonly filter: string | null;
}

/** A permission that grants nothing, as the disclosure lists it. */
interface TmDriftRow {
  /** The permission's id. */
  readonly id: number;
  /** The role's name. */
  readonly role: string;
  /** The role's page, or `null`. */
  readonly href: string | null;
  /** The permission's pair, raw. */
  readonly raw: string;
  /** Why it grants nothing. */
  readonly text: string;
}

/** Where the holders' read stands. */
type TmHoldersRead =
  | { readonly kind: 'idle' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly holders: TmAccessHolders }
  | { readonly kind: 'error'; readonly error: unknown };

/**
 * A number member of a related row, or `null`.
 *
 * @param row - The row.
 * @param name - The member.
 * @returns The number.
 */
function numberIn(row: TmJson | undefined, name: string): number | null {
  const value = typeof row === 'object' && row !== null && !Array.isArray(row) ? (row as TmJsonObject)[name] : undefined;
  return typeof value === 'number' ? value : null;
}

/**
 * The access page's tabs: By permission and By user. Internal: the access
 * page loads it in a chunk of its own.
 */
@Component({
  selector: 'tm-access-page-body',
  imports: [
    RouterLink,
    TmAdminChunkError,
    TmAlert,
    TmAvatar,
    TmButton,
    TmEntityField,
    TmEntityPicker,
    TmFormField,
    TmGrid,
    TmGridColumn,
    TmGridDisplayDef,
    TmGridEmptyDef,
    TmSkeleton,
    TmTab,
    TmTabContent,
    TmTabGroup,
    TmUserAccess,
    ɵTmRouteError,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'tm-access-page-body',
    '[class.tm-access-page-body--sm]': "size() === 'sm'",
    '[class.tm-access-page-body--lg]': "size() === 'lg'",
    '[style.--tm-access-page-rows]': 'rows()',
  },
  styles: `
    :host {
      display: block;
      min-inline-size: 0;
    }

    /* The grid's own row heights, by the size the grid draws at. */
    :host(.tm-access-page-body--sm) {
      --grid-row-height: var(--grid-row-height-sm);
    }

    :host(.tm-access-page-body--lg) {
      --grid-row-height: var(--grid-row-height-lg);
    }

    .tm-access-page-body__tab {
      display: grid;
      gap: var(--space-4);
      padding-block-start: var(--space-4);
      min-inline-size: 0;
    }

    .tm-access-page-body__picker {
      max-inline-size: 480px;
    }

    .tm-access-page-body__line {
      margin: 0;
      color: var(--text-secondary);
      font-size: var(--text-sm);
    }

    .tm-access-page-body__list {
      display: grid;
      gap: var(--space-1);
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .tm-access-page-body__item {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1) var(--space-2);
      align-items: baseline;
    }

    .tm-access-page-body__muted {
      color: var(--text-secondary);
    }

    /* Filters and raw pairs: monospaced, left to right in every language. */
    .tm-access-page-body__mono {
      font-family: var(--font-mono);
      font-size: var(--text-xs);
      overflow-wrap: anywhere;
    }

    /* The frame: the header, the rows shown, the scroller's border and the status band. */
    .tm-access-page-body__frame {
      box-sizing: border-box;
      block-size: calc(var(--grid-row-height) * (var(--tm-access-page-rows) + 1) + 2 * var(--border-width) + var(--grid-status-height));
    }

    .tm-access-page-body__grid {
      display: block;
      block-size: 100%;
    }

    /* A holder: the avatar, then the name. */
    .tm-access-page-body__holder {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      min-inline-size: 0;
    }

    .tm-access-page-body__name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .tm-access-page-body__links {
      display: inline-flex;
      flex-wrap: wrap;
      gap: 0 var(--space-2);
    }

    .tm-access-page-body__drift > summary {
      cursor: pointer;
      color: var(--text-strong);
      font-weight: var(--weight-semibold);
    }

    .tm-access-page-body__drift > ul {
      padding-block-start: var(--space-2);
    }
  `,
  template: `
    <tm-tab-group [selectedId]="url().tab" (selectedIdChange)="showTab($event)">
      <!-- By permission: who holds a pair, and why -->
      <tm-tab id="permission" [label]="text('byPermission')">
        <ng-template tmTabContent>
          <div class="tm-access-page-body__tab">
            <tm-form-field class="tm-access-page-body__picker" [label]="text('permission')">
              <tm-entity-picker
                [search]="searchPairs"
                [itemId]="choiceId"
                [itemLabel]="choiceLabel"
                [itemDescription]="choiceRaw"
                [displayWith]="displayPair"
                [value]="pickedKey()"
                [placeholder]="text('permissionPlaceholder')"
                (valueChange)="pickPair($event)"
              />
            </tm-form-field>

            @switch (read().kind) {
              @case ('idle') {
                <p class="tm-access-page-body__line">{{ text('pickPermission') }}</p>
              }
              @case ('loading') {
                <tm-skeleton [lines]="6" />
              }
              @case ('error') {
                <!-- The read failed: Try again reads it again -->
                <tm-alert kind="error" live="assertive">
                  {{ text('failed') }}
                  <button tmButton type="button" variant="ghost" size="sm" (click)="reload()">{{ retryText() }}</button>
                </tm-alert>
              }
              @default {
                @if (everyone(); as banner) {
                  <!-- Everyone holds the pair: the public roles and the criteria that grant it -->
                  <tm-alert class="tm-access-page-body__everyone" kind="info" [heading]="banner.heading">
                    <ul class="tm-access-page-body__list">
                      @for (reason of banner.reasons; track $index) {
                        <li class="tm-access-page-body__item">
                          @if (reason.href; as href) {
                            <a [routerLink]="href">{{ reason.text }}</a>
                          } @else {
                            <span>{{ reason.text }}</span>
                          }
                          @if (reason.isPublic) {
                            <span class="tm-access-page-body__muted">{{ text('publicRole') }}</span>
                          }
                          @if (reason.filter; as filter) {
                            <code class="tm-access-page-body__mono" dir="ltr">{{ filter }}</code>
                          }
                        </li>
                      }
                    </ul>
                  </tm-alert>
                }

                <!-- The holders the reader may see, by display name -->
                <div class="tm-access-page-body__frame">
                  <tm-grid class="tm-access-page-body__grid" gridId="access:holders" [contentKey]="pickedKey() ?? ''" [data]="holders()" [rowId]="rowId" [readonly]="true" [size]="size()">
                    <tm-grid-column key="name" [header]="text('holder')" [width]="240">
                      <ng-container *tmGridDisplay="let value; row as row">
                        @let holder = holderOf(row);
                        <span class="tm-access-page-body__holder">
                          <tm-avatar size="xs" decorative [name]="holder.name" [src]="holder.imageSrc" [colorKey]="holder.colorKey" />
                          <a class="tm-access-page-body__name" [routerLink]="accessPage()" [queryParams]="{ tab: 'user', user: holder.id }">{{ holder.name }}</a>
                        </span>
                      </ng-container>
                    </tm-grid-column>
                    <tm-grid-column key="access" [header]="text('access')" [width]="260" />
                    <tm-grid-column key="roleNames" [header]="text('roles')" [width]="240">
                      <ng-container *tmGridDisplay="let value; row as row">
                        <span class="tm-access-page-body__links">
                          @for (role of holderOf(row).roles; track role.id) {
                            @if (role.href; as href) {
                              <a [routerLink]="href">{{ role.name }}</a>
                            } @else {
                              <span>{{ role.name }}</span>
                            }
                          }
                        </span>
                      </ng-container>
                    </tm-grid-column>
                    <tm-grid-column key="filterText" [header]="text('filters')" [width]="320">
                      <ng-container *tmGridDisplay="let value; row as row">
                        <span class="tm-access-page-body__links">
                          @for (filter of holderOf(row).filters; track filter) {
                            <code class="tm-access-page-body__mono" dir="ltr">{{ filter }}</code>
                          }
                        </span>
                      </ng-container>
                    </tm-grid-column>
                    <span *tmGridEmpty>{{ text('noHolders') }}</span>
                  </tm-grid>
                </div>

                @if (counts(); as line) {
                  <!-- A capped answer, or the holders the reader may not see -->
                  <p class="tm-access-page-body__line tm-access-page-body__counts">{{ line }}</p>
                }

                @if (drift().length > 0) {
                  <!-- The permissions that would have matched but grant nothing -->
                  <details class="tm-access-page-body__drift">
                    <summary>{{ text('notInEffect', { n: drift().length }) }}</summary>
                    <ul class="tm-access-page-body__list">
                      @for (problem of drift(); track problem.id) {
                        <li class="tm-access-page-body__item">
                          @if (problem.href; as href) {
                            <a [routerLink]="href">{{ problem.role }}</a>
                          } @else {
                            <span>{{ problem.role }}</span>
                          }
                          <code class="tm-access-page-body__mono" dir="ltr">{{ problem.raw }}</code>
                          <span class="tm-access-page-body__muted">{{ problem.text }}</span>
                        </li>
                      }
                    </ul>
                  </details>
                }
              }
            }
          </div>
        </ng-template>
      </tm-tab>

      <!-- By user: what a user can do, over the Access tab's component -->
      <tm-tab id="user" [label]="text('byUser')">
        <ng-template tmTabContent>
          <div class="tm-access-page-body__tab">
            @if (entitiesLoaded()) {
              <!-- The user picker: the edit side's entity field, which loads with this tab only -->
              @defer (on immediate) {
                <tm-form-field class="tm-access-page-body__picker" [label]="text('user')">
                  <tm-entity-field entity="core.User" [create]="false" [value]="url().user" (valueChange)="pickUser($event)" />
                </tm-form-field>
              } @placeholder {
                <tm-skeleton class="tm-access-page-body__picker" [lines]="1" />
              } @error {
                <tm-admin-chunk-error class="tm-access-page-body__picker" source="tm-access-page-user-picker" />
              }
              @if (url().user; as user) {
                @if (userPage(); as href) {
                  <p class="tm-access-page-body__line"><a [routerLink]="href">{{ text('openUser') }}</a></p>
                }
                <tm-user-access [user]="user" />
              } @else {
                <p class="tm-access-page-body__line">{{ text('pickUser') }}</p>
              }
            } @else if (entitiesFailed()) {
              <!-- The entities' metadata failed to load: the offline view, whose Try again loads it again -->
              <tm-route-error [view]="views.offline" (retry)="loadEntities()" />
            } @else {
              <tm-skeleton [lines]="2" />
            }
          </div>
        </ng-template>
      </tm-tab>
    </tm-tab-group>
  `,
})
export class TmAccessPageBody {
  readonly #state = inject(ɵTmAccessPageState);
  readonly #api = inject(TmApi);
  readonly #entities = inject(TmEntities);
  readonly #l10n = inject(TmLocalization);
  readonly #names = inject(TmDisplayNames);
  readonly #permissions = inject(TmPermissions);
  readonly #server = inject(TmServerText);
  readonly #telemetry = inject(TmTelemetry);
  readonly #urls = inject(TmUrls);
  readonly #now = inject(TM_NOW);

  /** The windows' words, for an access's end. */
  readonly #words = ɵinjectTmMembershipWindowWords();

  /** What the page shows, as its URL holds it. */
  protected readonly url = this.#state.url;

  /** The size the grid draws at: the app's control size, `lg` on a narrow screen. */
  protected readonly size = ɵtmControlSize(signal(undefined));

  /** Try again's label. */
  protected readonly retryText = this.#l10n.ɵtext('tm.errors.retry');

  /** The route's error views. */
  protected readonly views = ɵTM_ROUTE_ERROR_VIEWS;

  /** Whether the entities' metadata, which the user picker needs, is loaded. */
  protected readonly entitiesLoaded = this.#entities.loaded;

  /** Whether the entities' metadata failed to load. */
  protected readonly entitiesFailed = signal(false);

  /** The access page, which a holder's name opens on the By user tab. */
  protected readonly accessPage = computed(() => this.#urls.page('access'));

  /** The picked user's page, or `null` when none is picked or users have no details page. */
  protected readonly userPage = computed(() => {
    const user = this.url().user;
    return user === null ? null : this.#urls.target('core.User', user);
  });

  /** Bumped by Try again, which reads the holders again. */
  readonly #retry = signal(0);

  /** Where the holders' read stands. */
  protected readonly read = signal<TmHoldersRead>({ kind: 'idle' });

  // ---- the picker ----

  /** The pairs the picker offers, in the registry's order. */
  readonly #pairs: readonly TmAccessPair[] = tmAccessPairs(inject(ɵTmClientMetadataStore).peek()?.securables ?? []);

  /** The picker's choices, in the active language. */
  readonly #choices = computed<readonly TmAccessChoice[]>(() =>
    this.#pairs.map((pair) => {
      const label = this.#permissions.label(pair.resource, pair.action)();
      return { key: tmAccessKey(pair), pair, label, raw: `${pair.resource} · ${pair.action}`, search: tmAccessSearchText(label, pair) };
    }),
  );

  /** The picked pair's key, from the URL. */
  protected readonly pickedKey = computed(() => {
    const { resource, action } = this.url();
    return resource === null || action === null ? null : tmAccessKey({ resource, action });
  });

  /** The picker's search: the choices whose label or raw names hold the query. */
  protected readonly searchPairs = (query: string): readonly TmAccessChoice[] =>
    untracked(this.#choices).filter((choice) => tmAccessMatches(choice.search, query));

  /** A choice's id. */
  protected readonly choiceId = (choice: TmAccessChoice): string => choice.key;

  /** A choice's label. */
  protected readonly choiceLabel = (choice: TmAccessChoice): string => choice.label;

  /** A choice's description: its raw names. */
  protected readonly choiceRaw = (choice: TmAccessChoice): string => choice.raw;

  /** The picked pair's label in the picker's input, its raw names for a pair the metadata does not list. */
  protected readonly displayPair = (key: string | number): string | null => {
    const choice = this.#choices().find((candidate) => candidate.key === key);
    return choice?.label ?? (typeof key === 'string' ? key.replace('\n', ' · ') : null);
  };

  // ---- the answer ----

  /** The answer, once read. */
  readonly #answer = computed(() => {
    const read = this.read();
    return read.kind === 'ready' ? read.holders : null;
  });

  /** The Everyone banner: its heading and what grants the pair to every user; `null` when no one is granted it that way. */
  protected readonly everyone = computed(() => {
    const answer = this.#answer();
    if (answer === null || answer.everyone === 'Denied') {
      return null;
    }
    const reasons: TmEveryoneReason[] = [
      ...answer.grants
        .filter((grant) => grant.isPublic)
        .map((grant) => ({ text: grant.roleName, href: this.#urls.target('core.Role', grant.roleId), isPublic: true, filter: grant.filter })),
      ...answer.criteria.map((criterion) => ({ text: this.#server.message(`Access_Reason_${criterion.reason}`)(), href: null, isPublic: false, filter: criterion.filter })),
    ];
    return { heading: this.text(answer.everyone === 'Unrestricted' ? 'everyone' : 'everyoneFiltered'), reasons };
  });

  /** The holders the reader may see, as the grid lists them. */
  protected readonly holders = computed<readonly TmHolderRow[]>(() => {
    const answer = this.#answer();
    if (answer === null) {
      return [];
    }
    const users = new Map((answer.related['core.User'] ?? []).map((row) => [numberIn(row, 'id'), row]));
    const image = this.#entities.loaded() ? (this.#entities.get('core.User').property('Image')?.blob?.kind ?? null) : null;
    const grants = new Map(answer.grants.map((grant) => [grant.permissionId, grant]));
    const words = this.#words();
    const now = this.#now();
    return answer.holders.map((holder) => {
      const row = users.get(holder.userId);
      const behind = holder.permissionIds.flatMap((id) => grants.get(id) ?? []);
      const roles = [...new Map(behind.map((grant) => [grant.roleId, grant])).values()].map((grant) => ({
        id: grant.roleId,
        name: grant.roleName,
        href: this.#urls.target('core.Role', grant.roleId),
      }));
      const filters = [...new Set(behind.flatMap((grant) => (grant.filter === null ? [] : [grant.filter])))];
      const outcome = this.text(holder.outcome === 'Unrestricted' ? 'unrestricted' : 'filtered');
      const end = holder.endsAt === null ? null : tmAccessEndText(holder.endsAt, now, words);
      const imageId = numberIn(row, 'imageId');
      return {
        id: holder.userId,
        name: row === undefined ? String(holder.userId) : this.#names.of('core.User', row)(),
        imageSrc: image !== null && imageId !== null ? this.#urls.blob(image, imageId) : null,
        colorKey: `core.User:${holder.userId}`,
        access: end === null ? outcome : `${outcome} ${this.text('until', { time: end })}`,
        roles,
        roleNames: roles.map((role) => role.name).join(', '),
        filters,
        filterText: filters.join('\n'),
      };
    });
  });

  /** The body rows the frame shows. */
  protected readonly rows = computed(() => Math.min(MAX_ROWS, Math.max(MIN_ROWS, this.holders().length)));

  /** The line under the grid: a capped answer's, else the count of holders the reader may not see; `null` for neither. */
  protected readonly counts = computed(() => {
    const answer = this.#answer();
    if (answer === null) {
      return null;
    }
    if (answer.capped) {
      return this.text('capped', { n: answer.holders.length });
    }
    const hidden = answer.total - answer.holders.length;
    return hidden > 0 ? this.text('hidden', { n: hidden }) : null;
  });

  /** The permissions that would have matched but grant nothing. */
  protected readonly drift = computed<readonly TmDriftRow[]>(() => {
    const answer = this.#answer();
    return (answer?.problems ?? []).map((problem) => ({
      id: problem.permissionId,
      role: this.#names.label('core.Role', problem.roleId)() ?? String(problem.roleId),
      href: this.#urls.target('core.Role', problem.roleId),
      raw: `${problem.resource} · ${problem.action}`,
      text: tmProblemText(this.#server, problem),
    }));
  });

  /** Registers the strings, loads the entities' metadata, and reads the holders of each pair picked. */
  constructor() {
    tmRegisterAdminStrings(this.#l10n);
    tmRegisterAccessPageStrings(this.#l10n);
    this.loadEntities();

    // --- A pick, or Try again: abort the read in flight, and read the pair's holders ---
    let abort: AbortController | null = null;
    inject(DestroyRef).onDestroy(() => {
      abort?.abort();
      this.#state.status.set('ready');
      this.#state.errors.set([]);
    });
    effect(() => {
      const { tab, resource, action } = this.url();
      this.#retry();
      untracked(() => {
        abort?.abort();
        abort = null;
        if (tab !== 'permission' || resource === null || action === null) {
          this.read.set({ kind: 'idle' });
          this.#publish();
          return;
        }
        abort = new AbortController();
        void this.#read({ resource, action }, abort.signal);
      });
    });
  }

  /**
   * A string of the page's words.
   *
   * @param key - The key under `tm.admin.access`.
   * @param args - Its arguments.
   * @returns The text.
   */
  protected text(key: string, args?: Readonly<Record<string, string | number>>): string {
    return this.#l10n.ɵtext(`tm.admin.access.${key}`, args)();
  }

  /** Loads the entities' metadata, which a warm app holds already, or again after a failed load. */
  protected loadEntities(): void {
    this.entitiesFailed.set(false);
    this.#entities.load().catch(() => this.entitiesFailed.set(true));
  }

  /** Reads the picked pair's holders again. */
  protected reload(): void {
    this.#retry.update((count) => count + 1);
  }

  /**
   * Shows a tab, replacing the URL.
   *
   * @param tab - The tab's id.
   */
  protected showTab(tab: string | undefined): void {
    if (tab === 'permission' || tab === 'user') {
      this.#state.showTab(tab satisfies TmAccessPageTab);
    }
  }

  /**
   * Shows the holders of a picked pair, or none once the picker is cleared.
   *
   * @param key - The picked pair's key, or `null`.
   */
  protected pickPair(key: string | number | null): void {
    const choice = key === null ? undefined : this.#choices().find((candidate) => candidate.key === key);
    if (key === null || choice !== undefined) {
      this.#state.showPair(choice?.pair ?? null);
    }
  }

  /**
   * Shows what a picked user can do, or no one once the picker is cleared.
   *
   * @param user - The user's id, or `null`.
   */
  protected pickUser(user: TmId | null): void {
    const id = typeof user === 'string' ? Number(user) : user;
    this.#state.showUser(id !== null && Number.isSafeInteger(id) && id > 0 ? id : null);
  }

  /** A holder's row id. */
  protected readonly rowId = (row: TmHolderRow): number => row.id;

  /**
   * A grid row as the holder it lists.
   *
   * @param row - The row.
   * @returns The holder.
   */
  protected holderOf(row: unknown): TmHolderRow {
    return row as TmHolderRow;
  }

  /**
   * Reads a pair's holders under the signal, which a new pick aborts.
   *
   * @param pair - The pair.
   * @param signal - The read's signal.
   */
  async #read(pair: TmAccessPair, signal: AbortSignal): Promise<void> {
    this.read.set({ kind: 'loading' });
    this.#publish();
    const started = performance.now();
    try {
      const answer = tmAccessHolders(await this.#api.read<unknown>('access/holders', pair, { signal }), pair);
      if (signal.aborted) {
        return;
      }
      this.#names.rememberRelated(answer.related);
      const roles = answer.problems.map((problem) => problem.roleId);
      if (roles.length > 0) {
        this.#names.resolve('core.Role', [...new Set(roles)]);
      }
      this.read.set({ kind: 'ready', holders: answer });
      this.#telemetry.timing('tm.admin.access.holders', performance.now() - started, { outcome: 'ok', capped: answer.capped });
    } catch (error) {
      if (signal.aborted) {
        return;
      }
      this.read.set({ kind: 'error', error });
      this.#telemetry.timing('tm.admin.access.holders', performance.now() - started, { outcome: 'error', capped: false });
    }
    this.#publish();
  }

  /** Publishes the read's status and errors to the page context. */
  #publish(): void {
    const read = untracked(this.read);
    this.#state.status.set(read.kind === 'loading' ? 'loading' : read.kind === 'error' ? 'error' : 'ready');
    const errors: TmContextError[] =
      read.kind === 'error'
        ? [
            read.error instanceof TmApiError
              ? { source: 'request', code: read.error.code, message: this.text('failed'), traceId: read.error.traceId }
              : { source: 'request', code: 'unknown', message: this.text('failed') },
          ]
        : [];
    this.#state.errors.set(errors);
  }
}
