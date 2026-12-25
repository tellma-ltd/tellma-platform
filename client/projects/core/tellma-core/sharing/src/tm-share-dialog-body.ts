// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, Injector, signal, type Signal } from '@angular/core';
import {
  TM_APP_DECLARATIONS,
  TmApi,
  TmApiError,
  TmDisplayNames,
  TmEntities,
  TmLaunchCache,
  TmLocalization,
  TmPermissions,
  TmTelemetry,
  TmUrls,
  type TmDashboardView,
  type TmEntityDescriptor,
  type TmId,
  type TmJson,
  type TmJsonObject,
} from '@tellma/core';
import { injectTmActionDialog, type TmEntityActionOutcome } from '@tellma/core/entity';
import { tmSearchNormalize } from '@tellma/core/search-normalize';
import { TM_UI_TRANSLATE, TmL10n } from '@tellma/core-ui';
import { TmAlert } from '@tellma/core-ui/alert';
import { TmAvatar } from '@tellma/core-ui/avatar';
import { TmBadge } from '@tellma/core-ui/badge';
import { TmButton } from '@tellma/core-ui/button';
import { TmConfirm } from '@tellma/core-ui/confirm';
import { TmIcon, TmIconRegistry } from '@tellma/core-ui/icon';
import { TmModalFooter } from '@tellma/core-ui/modal';
import { TmSearch } from '@tellma/core-ui/search-input';
import { TmOption, TmSelect } from '@tellma/core-ui/select';
import { TmSkeleton } from '@tellma/core-ui/skeleton';
import { TmSwitch } from '@tellma/core-ui/switch';
import { TmTab, TmTabContent, TmTabGroup } from '@tellma/core-ui/tabs';
import { TmTooltip } from '@tellma/core-ui/tooltip';
import CircleOff from 'lucide/dist/esm/icons/circle-off.mjs';
import X from 'lucide/dist/esm/icons/x.mjs';

import { TM_NO_GRANTS, tmPublishArguments, tmShareArguments, tmShareBucket, tmShareGrantsOf, tmShareListOf, type TmShareGrants } from './tm-share-model';
import { ɵTmSharingPicker, type ɵTmSharingPick } from './tm-sharing-picker';
import { ɵtmSharingStrings } from './tm-sharing-strings';
import type { TmAudienceGrant, TmAudienceMember, TmAudienceReason, TmShareAccess, TmShareAudience } from './tm-sharing-wire';

// The share dialog's body (spec 0034 §10.4), a chunk of its own under the
// thin dialog the `share` action declares. On open it reads the row with every extra its
// entity declares plus `shares`, and, while the user's grants allow Share,
// the row's audience, both at once. The Sharing tab stages user grants
// (People, while Share is open on the row), role grants and the Everyone
// switch (Roles, while Publish is open), and warns, from the audience's
// counts, which grantees can't read the data. The Who can see this tab
// shows the audience's total, and, when the server lists the members, a
// searchable list with each one's reasons. A dashboard's data securables
// are its report tiles' (spec 0035 §7.1): each warning and count names the
// tiles behind its securable, from the read's `view` extra and the app's
// coded reports, and says the grantees can't see them, since a tile whose
// data its viewer can't read shows locked. Save sends at most one `share`
// and at most one `publish`, each only when its grants changed, through the
// action dialog's run, then reads the audience again; the dialog stays open.
// Cancel with staged changes asks first. Closing reports the last run, and,
// when the user closes it after a save, announces "Sharing updated."
// politely.

/** The user picker's filter: active individual members; queries leave inactive rows out by default. */
const PEOPLE_FILTER = "Kind = 'Individual'";

/** The most data securables a dashboard's audience counts, as the server caps them. */
const MAX_DASHBOARD_DATA = 24;

/**
 * A data securable's key, as the dialog matches the server's to its own.
 *
 * @param resource - The securable's resource.
 * @param action - Its action.
 * @returns `resource:action`, lowercased.
 */
function dataKey(resource: string, action: string): string {
  return `${resource}:${action}`.toLowerCase();
}

/** A data securable the dialog knows, keyed as the server names it. */
interface TmShareData {
  /** The securable, `resource:action`, lowercased. */
  readonly key: string;
  /** Its label: a report's root, or the tiles behind it on a dashboard. */
  readonly label: string;
}

/** A user or role row of the dialog. */
interface TmShareRow {
  /** The grantee's id. */
  readonly id: number;
  /** Its name. */
  readonly name: string;
  /** Its avatar's image, for a user with one. */
  readonly src: string | null;
  /** Its avatar's colour key, the record key. */
  readonly colorKey: string;
  /** The staged access. */
  readonly access: TmShareAccess;
  /** Whether a user grantee was deactivated, so the grant reaches no one; never set for a role. */
  readonly inactive: boolean;
}

/** One warning of the Sharing tab. */
interface TmShareWarning {
  /** Its text. */
  readonly text: string;
  /** Whether "Show who" follows it. */
  readonly showWho: boolean;
}

/** One member of the Who can see this tab. */
interface TmAudienceRow {
  /** The user's id. */
  readonly id: number;
  /** The user's name. */
  readonly name: string;
  /** The name folded for search. */
  readonly folded: string;
  /** The avatar's image. */
  readonly src: string | null;
  /** The avatar's colour key. */
  readonly colorKey: string;
  /** Whether the user is a service account. */
  readonly service: boolean;
  /** The highest access. */
  readonly access: string;
  /** The reasons, joined. */
  readonly reasons: string;
  /** "Can't read {data}", for a member who lacks the data; empty otherwise. */
  readonly cannotRead: string;
}

/** What the open read holds: the row with its related rows and extras, once it lands. */
interface TmShareRecord {
  /** The row. */
  readonly entity: TmJsonObject;
  /** The related rows, by entity. */
  readonly related: Readonly<Record<string, readonly TmJsonObject[]>>;
  /** The extras. */
  readonly extras: Readonly<Record<string, TmJson>>;
}

/**
 * A number from a wire value.
 *
 * @param value - The value.
 * @returns The number, or `null`.
 */
function numberOf(value: unknown): number | null {
  return typeof value === 'number' ? value : typeof value === 'string' && value !== '' && !Number.isNaN(Number(value)) ? Number(value) : null;
}

/**
 * The share dialog's body: who has access and how, staged and saved as at
 * most one `share` and one `publish`, and who can see the row and why.
 * Internal: `TmShareDialog` defers it.
 */
@Component({
  selector: 'tm-share-dialog-body',
  imports: [
    NgTemplateOutlet,
    TmAlert,
    TmAvatar,
    TmBadge,
    TmButton,
    TmIcon,
    TmModalFooter,
    TmOption,
    TmSearch,
    TmSelect,
    TmSkeleton,
    TmSwitch,
    TmTab,
    TmTabContent,
    TmTabGroup,
    TmTooltip,
    ɵTmSharingPicker,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-share-dialog', '[attr.data-tm-state]': 'state()' },
  styles: `
    /* A column that fills the modal's body, so the footer holds to its bottom. */
    :host {
      display: flex;
      flex-direction: column;
      flex: 1 1 auto;
      gap: var(--space-4);
      min-block-size: 0;
    }

    .tm-share-dialog__tab {
      display: grid;
      gap: var(--space-4);
      padding-block-start: var(--space-3);
    }

    .tm-share-dialog__section {
      display: grid;
      gap: var(--space-2);
    }

    .tm-share-dialog__heading {
      margin: 0;
      color: var(--text-strong);
      font-size: var(--text-sm);
      font-weight: var(--weight-semibold);
    }

    .tm-share-dialog__list {
      display: grid;
      gap: var(--space-1);
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .tm-share-dialog__row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      min-block-size: var(--field-height);
    }

    .tm-share-dialog__name {
      flex: 1 1 10rem;
      min-inline-size: 0;
      overflow-wrap: anywhere;
    }

    .tm-share-dialog__access {
      inline-size: 9rem;
    }

    .tm-share-dialog__warnings p {
      margin: 0;
    }

    .tm-share-dialog__line {
      margin: 0;
      color: var(--text-secondary);
    }

    .tm-share-dialog__member {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: var(--space-1) var(--space-2);
      align-items: start;
      padding-block: var(--space-2);
      border-block-end: var(--border-width) solid var(--border-subtle);
    }

    .tm-share-dialog__member-text {
      display: grid;
      gap: var(--space-1);
      min-inline-size: 0;
    }

    .tm-share-dialog__members {
      max-block-size: 50vh;
      overflow: auto;
    }
  `,
  template: `
    @switch (state()) {
      @case ('loading') {
        <!-- The open reads: the row with its grants, and the audience -->
        <tm-skeleton [lines]="6" role="status" [attr.aria-label]="text('loading')" />
      }
      @case ('error') {
        <!-- A read failed: Try again reads both again -->
        <tm-alert kind="error" live="assertive">
          {{ text('failed') }}
          <button tmButton type="button" variant="ghost" size="sm" (click)="load()">{{ text('retry') }}</button>
        </tm-alert>
      }
      @default {
        <tm-tab-group [(selectedId)]="tab">
          <!-- Sharing: the grants, staged until Save -->
          <tm-tab id="sharing" [label]="text('tabs.sharing')">
            <ng-template tmTabContent>
              <div class="tm-share-dialog__tab">
                @if (shares()) {
                  <!-- People: the owner, the user grants, and Add people -->
                  <section class="tm-share-dialog__section" data-tm-people>
                    <h3 class="tm-share-dialog__heading">{{ text('people') }}</h3>
                    <ul class="tm-share-dialog__list">
                      @if (owner(); as person) {
                        <li class="tm-share-dialog__row" data-tm-owner>
                          <tm-avatar size="xs" decorative [name]="person.name" [src]="person.src" [colorKey]="person.colorKey" />
                          <span class="tm-share-dialog__name">{{ person.name }}</span>
                          <tm-badge tone="neutral">{{ text('owner') }}</tm-badge>
                        </li>
                      }
                      @for (person of people(); track person.id) {
                        <li class="tm-share-dialog__row" data-tm-grant [attr.data-id]="person.id">
                          <tm-avatar size="xs" decorative [name]="person.name" [src]="person.src" [colorKey]="person.colorKey" />
                          <span class="tm-share-dialog__name">{{ person.name }}</span>
                          @if (person.inactive) {
                            <tm-badge tone="neutral" icon="circle-off">{{ text('inactive') }}</tm-badge>
                          }
                          <ng-container *ngTemplateOutlet="accessSelect; context: { $implicit: person, kind: 'users' }" />
                        </li>
                      }
                    </ul>
                    @defer (on immediate) {
                      <tm-sharing-picker entity="core.User" multiple [filter]="peopleFilter" [label]="text('addPeople')" (picked)="add('users', $event)" />
                    } @placeholder {
                      <tm-skeleton />
                    }
                  </section>
                }
                @if (publishes()) {
                  <!-- Roles: the role grants, Add roles, and the Everyone switch -->
                  <section class="tm-share-dialog__section" data-tm-roles>
                    <h3 class="tm-share-dialog__heading">{{ text('roles') }}</h3>
                    <ul class="tm-share-dialog__list">
                      @for (role of roles(); track role.id) {
                        <li class="tm-share-dialog__row" data-tm-grant [attr.data-id]="role.id">
                          <span class="tm-share-dialog__name">{{ role.name }}</span>
                          <ng-container *ngTemplateOutlet="accessSelect; context: { $implicit: role, kind: 'roles' }" />
                        </li>
                      }
                    </ul>
                    @defer (on immediate) {
                      <tm-sharing-picker entity="core.Role" multiple [label]="text('addRoles')" (picked)="add('roles', $event)" />
                    } @placeholder {
                      <tm-skeleton />
                    }
                    <tm-switch data-tm-everyone [checked]="staged().everyone" (checkedChange)="setEveryone($event)">{{ everyoneText() }}</tm-switch>
                  </section>
                }
                @if (warnings().length > 0) {
                  <!-- Who among the grantees can't read the data; never blocking -->
                  <tm-alert class="tm-share-dialog__warnings" kind="warning">
                    @for (warning of warnings(); track $index) {
                      <p data-tm-warning>
                        {{ warning.text }}
                        @if (warning.showWho) {
                          <button tmButton type="button" variant="ghost" size="sm" data-tm-show-who (click)="showWho()">{{ text('warning.showWho') }}</button>
                        }
                      </p>
                    }
                  </tm-alert>
                }
              </div>
            </ng-template>
          </tm-tab>

          <!-- Who can see this: the audience's total and, when the server lists them, its members -->
          @if (audience(); as shown) {
            <tm-tab id="audience" [label]="text('tabs.audience')">
              <ng-template tmTabContent>
                <div class="tm-share-dialog__tab">
                  <p class="tm-share-dialog__line" data-tm-total>{{ total() }}</p>
                  @if (shown.members) {
                    <input tmSearch [placeholder]="text('audience.search')" [attr.aria-label]="text('audience.search')" [(value)]="query" />
                    @if (lacking() > 0) {
                      <button
                        tmButton
                        type="button"
                        variant="secondary"
                        size="sm"
                        data-tm-cannot-read-chip
                        [attr.aria-pressed]="onlyLacking()"
                        (click)="onlyLacking.set(!onlyLacking())"
                      >
                        @if (onlyLacking()) {
                          <tm-icon name="check" />
                        }
                        {{ text(dashboard ? 'audience.tileCannotSeeChip' : 'audience.cannotReadChip', { n: lacking() }) }}
                      </button>
                    }
                    <ul class="tm-share-dialog__list tm-share-dialog__members">
                      @for (member of members(); track member.id) {
                        <li class="tm-share-dialog__member" data-tm-member [attr.data-id]="member.id">
                          <tm-avatar size="sm" decorative [name]="member.name" [src]="member.src" [colorKey]="member.colorKey" />
                          <span class="tm-share-dialog__member-text">
                            <span class="tm-share-dialog__row">
                              <span class="tm-share-dialog__name">{{ member.name }}</span>
                              @if (member.service) {
                                <tm-badge tone="neutral" data-tm-service>{{ text('audience.service') }}</tm-badge>
                              }
                              @if (member.cannotRead) {
                                <tm-badge tone="warning" data-tm-cannot-read [tmTooltip]="text(dashboard ? 'audience.lockedTile' : 'audience.emptyReport')">{{ member.cannotRead }}</tm-badge>
                              }
                            </span>
                            <span class="tm-share-dialog__line">{{ member.access }} · {{ member.reasons }}</span>
                          </span>
                        </li>
                      } @empty {
                        <li class="tm-share-dialog__line">{{ text('audience.noMatch') }}</li>
                      }
                    </ul>
                    @if (shown.capped) {
                      <p class="tm-share-dialog__line" data-tm-capped>{{ capped() }}</p>
                    }
                  } @else {
                    <p class="tm-share-dialog__line" data-tm-hidden>{{ text('audience.hidden') }}</p>
                  }
                </div>
              </ng-template>
            </tm-tab>
          }
        </tm-tab-group>
      }
    }

    <!-- A grant's access, and its Remove -->
    <ng-template #accessSelect let-row let-kind="kind">
      <tm-select class="tm-share-dialog__access" [aria-label]="text('accessOf', { name: row.name })" [value]="row.access" (valueChange)="setAccess(kind, row.id, $event)">
        <tm-option value="View" [label]="text('canView')">{{ text('canView') }}</tm-option>
        <tm-option value="Edit" [label]="text('canEdit')">{{ text('canEdit') }}</tm-option>
      </tm-select>
      <button tmButton type="button" variant="ghost" size="sm" data-tm-remove [attr.aria-label]="text('remove', { name: row.name })" (click)="remove(kind, row.id)">
        <tm-icon name="x" />
      </button>
    </ng-template>

    <div tmModalFooter>
      <button tmButton type="button" variant="secondary" data-tm-cancel (click)="cancel()">{{ dirty() ? cancelText() : text('close') }}</button>
      <button tmButton type="button" variant="primary" data-tm-save [disabled]="!dirty()" [pending]="dialog.running()" (click)="save()">{{ text('save') }}</button>
    </div>
  `,
})
export class ɵTmShareDialogBody {
  /** The action dialog's context. */
  protected readonly dialog = injectTmActionDialog();

  readonly #injector = inject(Injector);
  readonly #api = inject(TmApi);
  readonly #entities = inject(TmEntities);
  readonly #names = inject(TmDisplayNames);
  readonly #permissions = inject(TmPermissions);
  readonly #telemetry = inject(TmTelemetry);
  readonly #urls = inject(TmUrls);
  readonly #l10n = inject(TmL10n);
  readonly #launch = inject(TmLaunchCache);
  readonly #declarations = inject(TM_APP_DECLARATIONS);
  readonly #confirm = inject(TmConfirm);
  readonly #localization: TmLocalization = ɵtmSharingStrings(this.#injector);

  /** The shareable entity. */
  readonly #descriptor: TmEntityDescriptor = this.#entities.get(this.dialog.entity);

  /** The row. */
  readonly #id: TmId = this.dialog.ids[0]!;

  /** Whether the row is a dashboard, whose data securables are its report tiles'. */
  protected readonly dashboard = this.dialog.entity === 'core.Dashboard';

  /** The extras every read of the row asks for: its entity's, and `shares`. */
  readonly #include: readonly string[] = [...new Set([...this.#descriptor.extras, 'shares'])];

  /** The reads in flight, aborted when the dialog closes or reads again. */
  #abort = new AbortController();

  /** Whether a save went through, which closing announces. */
  #saved = false;

  /** The live announcer, which says a save went through as the user closes the dialog. */
  readonly #announcer = inject(LiveAnnouncer);

  /** The open read; `null` while it runs. */
  readonly #record = signal<TmShareRecord | null>(null);

  /** The audience; `null` while unknown or out of reach. */
  protected readonly audience = signal<TmShareAudience | null>(null);

  /** The open reads' state. */
  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');

  /** The grants as the server holds them. */
  readonly #baseline = signal<TmShareGrants>(TM_NO_GRANTS);

  /** The grants as the dialog stages them. */
  protected readonly staged = signal<TmShareGrants>(TM_NO_GRANTS);

  /** The rows the dialog learnt beside the reads: the picked users and roles, by entity and id. */
  readonly #picked = signal<ReadonlyMap<string, TmJsonObject>>(new Map());

  /** The shown tab. */
  protected readonly tab = signal<string | undefined>('sharing');

  /** The audience search. */
  protected readonly query = signal('');

  /** Whether the audience list shows only those who can't read the data. */
  protected readonly onlyLacking = signal(false);

  /** The user picker's filter. */
  protected readonly peopleFilter = PEOPLE_FILTER;

  /** Cancel's label, the component library's. */
  protected readonly cancelText = inject(TM_UI_TRANSLATE)('confirm.cancel');

  /** The refusals of the row's `permissions` extra. */
  readonly #refused: Signal<Readonly<Record<string, string>>> = computed(() => {
    const rows = this.#record()?.extras['permissions'];
    const row = Array.isArray(rows) ? rows.find((candidate) => String((candidate as TmJsonObject | null)?.['id']) === String(this.#id)) : undefined;
    const refused = (row as TmJsonObject | undefined)?.['refused'];
    return refused !== null && typeof refused === 'object' && !Array.isArray(refused) ? (refused as Readonly<Record<string, string>>) : {};
  });

  /** Whether People shows: the user's grants allow Share, and the row does not refuse it. */
  protected readonly shares: Signal<boolean> = computed(
    () => this.#permissions.allows(this.dialog.entity, 'action:share')() && this.#refused()['action:share'] === undefined,
  );

  /** Whether Roles shows: the user's grants allow Publish, and the row does not refuse it. */
  protected readonly publishes: Signal<boolean> = computed(
    () => this.#permissions.allows(this.dialog.entity, 'action:publish')() && this.#refused()['action:publish'] === undefined,
  );

  /** Whether anything is staged. */
  protected readonly dirty: Signal<boolean> = computed(
    () => tmShareArguments(this.#baseline(), this.staged()) !== null || tmPublishArguments(this.#baseline(), this.staged()) !== null,
  );

  /** The data securables the dialog reads from the record, in the server's order: a report's root; each of a dashboard's, with the tiles behind it. */
  readonly #data: Signal<readonly TmShareData[]> = computed(() => {
    const record = this.#record();
    if (this.dashboard) {
      return record === null ? [] : this.#tiles(record);
    }
    const root = record?.entity['root'];
    return typeof root === 'string' && this.#entities.summary(root) !== undefined
      ? [{ key: dataKey(root, 'Read'), label: this.#entities.label(root, true)() }]
      : [];
  });

  /**
   * The label of each count the audience answers, by the server's index. A
   * count is named by its securable's key, as the server echoes the query's
   * securables; one the dialog does not know, because the record changed
   * between the two reads or the app's declarations are older than the
   * server's, is named generically rather than after other tiles or left
   * out. A server that echoes none is matched by position.
   */
  readonly #labels: Signal<readonly string[]> = computed(() => {
    const audience = this.audience();
    if (audience === null) {
      return [];
    }
    const data = this.#data();
    const byKey = new Map(data.map((item) => [item.key, item.label]));
    const unknown = this.text(this.dashboard ? 'warning.someTiles' : 'warning.someData');
    return audience.cannotRead.map((_, index) => {
      const securable = audience.data?.[index];
      const label = securable === undefined ? data[index]?.label : byKey.get(dataKey(securable.resource, securable.action));
      return label ?? unknown;
    });
  });

  /** The owner's row; `null` for a row with no owner. */
  protected readonly owner: Signal<TmShareRow | null> = computed(() => {
    const ownerId = numberOf(this.#record()?.entity['ownerId']);
    return ownerId === null ? null : this.#row('core.User', ownerId, 'Edit');
  });

  /** The staged user grants' rows. */
  protected readonly people: Signal<readonly TmShareRow[]> = computed(() =>
    [...this.staged().users].map(([id, access]) => this.#row('core.User', id, access)),
  );

  /** The staged role grants' rows. */
  protected readonly roles: Signal<readonly TmShareRow[]> = computed(() =>
    [...this.staged().roles].map(([id, access]) => this.#row('core.Role', id, access)),
  );

  /** "Everyone in {tenant}". */
  protected readonly everyoneText: Signal<string> = computed(() => {
    const names = this.#launch.docs.settings()?.names ?? [];
    const tenant = names[this.#localization.contentSlot() - 1] ?? names[0] ?? '';
    return this.text('everyone', { tenant });
  });

  /** The Sharing tab's warnings: each saved grant whose grantees lack a data securable. */
  protected readonly warnings: Signal<readonly TmShareWarning[]> = computed(() => {
    const audience = this.audience();
    const data = this.#labels();
    const staged = this.staged();
    if (audience === null) {
      return [];
    }
    const showWho = audience.members !== null && audience.members !== undefined;
    return audience.grants.flatMap((grant) =>
      grant.cannotRead.flatMap((n, index) => {
        const label = data[index];
        if (n <= 0 || label === undefined || !this.#stillStaged(grant, staged)) {
          return [];
        }
        const text = this.#warning(grant, n, label);
        return text === null ? [] : [{ text, showWho }];
      }),
    );
  });

  /**
   * "431 people, 12 of them can't read Sales invoice lines"; on a dashboard,
   * who can't see each securable's tiles, one securable after another. When
   * a grant's filter reads the current user, the server counts only those
   * another grant reaches: they are confirmed viewers, and others may have
   * access.
   */
  protected readonly total: Signal<string> = computed(() => {
    const audience = this.audience();
    if (audience === null) {
      return '';
    }
    const data = this.#labels();
    const key = this.dashboard ? 'audience.tileCannotSeeOf' : 'audience.cannotReadOf';
    const parts = audience.cannotRead.flatMap((n, index) =>
      n > 0 && data[index] !== undefined ? [this.text(key, { n: this.#l10n.formatNumber(n), data: data[index] })] : [],
    );
    return this.text(audience.grants.some((grant) => grant.dependsOnViewer) ? 'audience.confirmed' : 'audience.people', {
      total: audience.total,
      lacking: parts.length === 0 ? '' : `, ${parts.join(this.text('audience.dataSeparator'))}`,
    });
  });

  /** Every listed member's row. */
  readonly #members: Signal<readonly TmAudienceRow[]> = computed(() => {
    const audience = this.audience();
    const data = this.#labels();
    return (audience?.members ?? []).map((member) => this.#member(member, audience!, data));
  });

  /** How many listed members can't read the data. */
  protected readonly lacking: Signal<number> = computed(() => this.#members().filter((member) => member.cannotRead !== '').length);

  /** The members shown: those matching the search, and only those who can't read the data while the chip is on. */
  protected readonly members: Signal<readonly TmAudienceRow[]> = computed(() => {
    const folded = tmSearchNormalize(this.query().trim());
    const lacking = this.onlyLacking();
    return this.#members().filter((member) => (!lacking || member.cannotRead !== '') && (folded === '' || member.folded.includes(folded)));
  });

  /** "Showing 2,000 of 2,431 people". */
  protected readonly capped: Signal<string> = computed(() => {
    const audience = this.audience();
    return audience === null
      ? ''
      : this.text('audience.capped', { shown: this.#l10n.formatNumber(audience.members?.length ?? 0), total: this.#l10n.formatNumber(audience.total) });
  });

  /** Registers its glyphs, reads the row and its audience, guards the dialog's closing, and announces a save when it closes. */
  constructor() {
    // --- The glyphs the dialog draws that the app has not registered ---
    const registry = inject(TmIconRegistry);
    const icons = Object.entries({ 'circle-off': CircleOff, x: X }).filter(([name]) => registry.get(name) === undefined);
    if (icons.length > 0) {
      registry.register(Object.fromEntries(icons));
    }
    // --- Escape, the close button and the backdrop ask before staged changes are lost, and announce a save ---
    this.dialog.guard(() => (this.dirty() ? this.#discard().then((closing) => this.#closing(closing)) : this.#closing(true)), this.dirty);
    // --- The reads in flight stop with the dialog ---
    inject(DestroyRef).onDestroy(() => this.#abort.abort());
    void this.load();
  }

  /**
   * A string under `tm.sharing`.
   *
   * @param key - Its key.
   * @param params - Its arguments.
   * @returns The text.
   */
  protected text(key: string, params?: Readonly<Record<string, unknown>>): string {
    return this.#localization.ɵtext(`tm.sharing.${key}`, params)();
  }

  /** Reads the row with its grants and, while the user may share, its audience, both at once. */
  async load(): Promise<void> {
    this.#abort.abort();
    const abort = (this.#abort = new AbortController());
    this.state.set('loading');
    const segment = this.#descriptor.segment;
    try {
      const [record, audience] = await Promise.all([
        this.#api.read<TmShareRecord & { readonly entities: readonly TmJsonObject[] }>(`${segment}/get`, { id: this.#id, include: this.#include }, { signal: abort.signal }),
        this.#readAudience(abort.signal),
      ]);
      const entity = record.entities[0];
      if (entity === undefined) {
        throw new TmApiError({ kind: 'not-found', status: 404, code: 'not-found' });
      }
      this.#adopt({ entity, related: record.related ?? {}, extras: record.extras ?? {} });
      this.audience.set(audience);
      this.state.set('ready');
    } catch (error) {
      if (!abort.signal.aborted) {
        this.#telemetry.error(error, { area: 'tm.sharing' });
        this.state.set('error');
      }
    }
  }

  /**
   * Stages a grantee the picker added, at view access. The owner, who
   * already has full access and whom the server refuses as a grantee, is
   * not staged.
   *
   * @param kind - Users or roles.
   * @param pick - The pick.
   */
  protected add(kind: 'users' | 'roles', pick: ɵTmSharingPick): void {
    const id = numberOf(pick.id);
    if (id === null || (kind === 'users' && id === this.owner()?.id)) {
      return;
    }
    if (pick.row !== undefined && pick.row !== null && typeof pick.row === 'object' && !Array.isArray(pick.row)) {
      const entity = kind === 'users' ? 'core.User' : 'core.Role';
      this.#picked.update((rows) => new Map(rows).set(`${entity}:${id}`, pick.row as TmJsonObject));
    }
    this.staged.update((grants) => (grants[kind].has(id) ? grants : { ...grants, [kind]: new Map(grants[kind]).set(id, 'View') }));
  }

  /**
   * Stages a grant's access.
   *
   * @param kind - Users or roles.
   * @param id - The grantee.
   * @param access - The access.
   */
  protected setAccess(kind: 'users' | 'roles', id: number, access: TmShareAccess | undefined): void {
    if (access !== undefined) {
      this.staged.update((grants) => ({ ...grants, [kind]: new Map(grants[kind]).set(id, access) }));
    }
  }

  /**
   * Stages a grant's removal.
   *
   * @param kind - Users or roles.
   * @param id - The grantee.
   */
  protected remove(kind: 'users' | 'roles', id: number): void {
    this.staged.update((grants) => {
      const next = new Map(grants[kind]);
      next.delete(id);
      return { ...grants, [kind]: next };
    });
  }

  /**
   * Stages the Everyone grant.
   *
   * @param on - Whether it is on.
   */
  protected setEveryone(on: boolean): void {
    this.staged.update((grants) => ({ ...grants, everyone: on }));
  }

  /** Shows the Who can see this tab with only those who can't read the data. */
  protected showWho(): void {
    this.onlyLacking.set(true);
    this.tab.set('audience');
  }

  /**
   * Saves the staged grants: one `share` when the user grants changed,
   * then one `publish` when the role grants or the Everyone grant changed,
   * each through the dialog's run, which shows a failure in its alert and
   * keeps the dialog open with what went through. Once any call went
   * through, even when a later one failed, it reads the audience again.
   */
  protected async save(): Promise<void> {
    const share = tmShareArguments(this.#baseline(), this.staged());
    const shared = share === null || (await this.#send(share as TmJsonObject, 'share'));
    let landed = share !== null && shared;
    const publish = shared ? tmPublishArguments(this.#baseline(), this.staged()) : null;
    if (publish !== null && (await this.#send(publish as TmJsonObject, 'publish'))) {
      landed = true;
    }
    if (!landed) {
      return;
    }
    // The grants the server now holds.
    const grants = this.#baseline();
    if (this.dialog.entity === 'core.Report') {
      this.#telemetry.event('tm.report.share-saved', {
        users: tmShareBucket(grants.users.size),
        roles: tmShareBucket(grants.roles.size),
        everyone: String(grants.everyone),
      });
    }
    // The audience the saved grants reach.
    const abort = this.#abort;
    const audience = await this.#readAudience(abort.signal);
    if (!abort.signal.aborted) {
      this.audience.set(audience);
    }
  }

  /** Cancel: closes the dialog, asking first when changes are staged; Close: closes it, reporting the last run. */
  protected async cancel(): Promise<void> {
    if (this.#closing(!this.dirty() || (await this.#discard()))) {
      this.dialog.close();
    }
  }

  /**
   * Passes on whether the user's close goes ahead, and, when it does after
   * a save, says politely that sharing was updated: once, and only for a
   * close the user made, never for the app's own teardown.
   *
   * @param closing - Whether the close goes ahead.
   * @returns `closing`.
   */
  #closing(closing: boolean): boolean {
    if (closing && this.#saved) {
      this.#saved = false;
      void this.#announcer.announce(this.text('saved'), 'polite');
    }
    return closing;
  }

  /**
   * Sends one of the two calls and adopts its read-back.
   *
   * @param args - The arguments.
   * @param action - `share` or `publish`.
   * @returns Whether it went through.
   */
  async #send(args: TmJsonObject, action: 'share' | 'publish'): Promise<boolean> {
    const outcome = await this.dialog.run(args, { keepOpen: true, include: this.#include, ...(action !== this.dialog.action.name && { action }) });
    if (outcome === null || outcome.kind === 'declined') {
      return false;
    }
    this.#land(outcome, action);
    // The close that follows says sharing was updated.
    this.#saved = true;
    return true;
  }

  /**
   * Takes a call's read-back as the server's grants: what the call changed
   * becomes the baseline, and what the other call stages stays staged.
   *
   * @param outcome - The call's outcome.
   * @param action - Which call it was.
   */
  #land(outcome: TmEntityActionOutcome, action: 'share' | 'publish'): void {
    const staged = this.staged();
    const result = outcome.kind === 'entities' ? outcome.result : undefined;
    const entity = result?.entities[0];
    if (result !== undefined && entity !== undefined) {
      this.#record.set({ entity, related: { ...this.#record()?.related, ...result.related }, extras: { ...this.#record()?.extras, ...result.extras } });
      this.#names.rememberRelated(result.related ?? {});
    }
    // The read-back's grants when it carries the shares extra; with none, what was sent is what the server holds.
    const fresh = entity !== undefined && Array.isArray(result?.extras?.['shares']) ? tmShareGrantsOf(tmShareListOf(result.extras, this.#id)) : staged;
    const baseline = this.#baseline();
    this.#baseline.set(action === 'share' ? { ...baseline, users: fresh.users } : { ...baseline, roles: fresh.roles, everyone: fresh.everyone });
    this.staged.set(action === 'share' ? { ...staged, users: fresh.users } : { ...staged, roles: fresh.roles, everyone: fresh.everyone });
  }

  /**
   * Takes the open read's row as the dialog's: its grants become both the
   * baseline and the staged grants.
   *
   * @param record - The row with its related rows and extras.
   */
  #adopt(record: TmShareRecord): void {
    this.#names.rememberRelated(record.related);
    this.#record.set(record);
    const grants = tmShareGrantsOf(tmShareListOf(record.extras, this.#id));
    this.#baseline.set(grants);
    this.staged.set(grants);
  }

  /**
   * Reads the audience, while the user's grants allow Share; a refusal or
   * a failure reads as none, since the dialog works without it.
   *
   * @param signal - The read's abort signal.
   * @returns The audience, or `null`.
   */
  async #readAudience(signal: AbortSignal): Promise<TmShareAudience | null> {
    if (!this.#permissions.allows(this.dialog.entity, 'action:share')()) {
      return null;
    }
    try {
      const audience = await this.#api.read<TmShareAudience>(`${this.#descriptor.segment}/audience`, { id: this.#id }, { signal });
      this.#names.rememberRelated(audience.related ?? {});
      return audience;
    } catch (error) {
      if (!signal.aborted && !(error instanceof TmApiError && (error.kind === 'not-found' || error.kind === 'forbidden'))) {
        this.#telemetry.error(error, { area: 'tm.sharing' });
      }
      return null;
    }
  }

  /**
   * A grantee's row: its name and avatar from the rows the dialog read or
   * picked, and, for a user, whether the user was deactivated: the
   * audience counts a deactivated user's grant as reaching no member, and
   * a row that carries `isActive` says so itself.
   *
   * @param entity - `core.User` or `core.Role`.
   * @param id - The grantee.
   * @param access - The staged access.
   * @returns The row.
   */
  #row(entity: 'core.User' | 'core.Role', id: number, access: TmShareAccess): TmShareRow {
    const row = this.#related(entity, id);
    const name = row === undefined ? (this.#names.label(entity, id)() ?? `#${id}`) : this.#names.of(entity, row)();
    // A user grant reaches no member only when the user was deactivated (spec 0033 §6.2); a role's
    // reaches none while the role has no members, so a role is never marked.
    const user = entity === 'core.User';
    const unreached = this.audience()?.grants.some((grant) => grant.kind === 'UserShare' && grant.userId === id && grant.members === 0) ?? false;
    return { id, name, src: user ? this.#image(row) : null, colorKey: `${entity}:${id}`, access, inactive: user && (unreached || row?.['isActive'] === false) };
  }

  /**
   * A related row by entity and id: the audience's, the open read's, or a picked one.
   *
   * @param entity - The entity.
   * @param id - The id.
   * @returns The row, or `undefined`.
   */
  #related(entity: string, id: number): TmJsonObject | undefined {
    const find = (rows: readonly TmJsonObject[] | undefined): TmJsonObject | undefined => rows?.find((row) => numberOf(row['id']) === id);
    return find(this.audience()?.related[entity]) ?? find(this.#record()?.related[entity]) ?? this.#picked().get(`${entity}:${id}`);
  }

  /**
   * A user's avatar image.
   *
   * @param row - The user's row.
   * @returns Its URL, or `null`.
   */
  #image(row: TmJsonObject | undefined): string | null {
    const imageId = numberOf(row?.['imageId']);
    const kind = this.#entities.loaded() ? (this.#entities.get('core.User').property('Image')?.blob?.kind ?? null) : null;
    return imageId === null || kind === null ? null : this.#urls.blob(kind, imageId);
  }

  /**
   * Whether a saved grant is still staged, so its warning still applies.
   *
   * @param grant - The audience's grant.
   * @param staged - The staged grants.
   * @returns Whether it is.
   */
  #stillStaged(grant: TmAudienceGrant, staged: TmShareGrants): boolean {
    switch (grant.kind) {
      case 'UserShare':
        return grant.userId !== null && grant.userId !== undefined && staged.users.has(grant.userId);
      case 'RoleShare':
        return grant.roleId !== null && grant.roleId !== undefined && staged.roles.has(grant.roleId);
      case 'Everyone':
        return staged.everyone;
      default:
        return false;
    }
  }

  /**
   * A dashboard's data securables' labels, in the server's order: one per
   * distinct securable its report tiles read, ordered by each securable's
   * first tile by widget id, at most 24. A stored report's tile reads its
   * report's root, as the `view` extra summarizes it; a coded report's tile
   * reads the coded report's own securable, marked built-in, since only
   * roles grant it; a tile whose report no longer exists, like a tile of any
   * other type, reads none. Each label lists the tiles behind its securable.
   *
   * @param record - The dashboard's read, with its widgets and its `view` extra.
   * @returns The securables, each with its label, by index.
   */
  #tiles(record: TmShareRecord): readonly TmShareData[] {
    const view = (record.extras['view'] as unknown as TmDashboardView | undefined)?.widgets ?? [];
    const rows = Array.isArray(record.entity['widgets']) ? (record.entity['widgets'] as readonly TmJsonObject[]) : [];
    const slot = this.#localization.contentSlot();
    // A text in its content slots: the active slot's, else slot 1's; `undefined` when both are blank.
    const slotted = (slots: readonly unknown[]): string | undefined =>
      [slots[slot - 1], slots[0]].map((text) => (typeof text === 'string' ? text.trim() : '')).find((text) => text !== '');
    const tiles = new Map<string, string[]>();
    for (const row of [...rows].sort((a, b) => (numberOf(a['id']) ?? 0) - (numberOf(b['id']) ?? 0))) {
      // --- The tile's securable and name: its own title, else its report's ---
      const own = slotted([row['title1'], row['title2'], row['title3']]);
      const reportId = numberOf(row['reportId']);
      const reportKey = row['reportKey'];
      let securable: string;
      let name: string;
      if (reportId !== null) {
        const summary = view.find((widget) => widget.widgetId === numberOf(row['id']))?.report;
        if (summary === null || summary === undefined) {
          continue;
        }
        securable = dataKey(summary.root, 'Read');
        name = own ?? slotted([summary.title1, summary.title2, summary.title3]) ?? '';
      } else {
        const coded = typeof reportKey === 'string' ? this.#declarations.reports.find((candidate) => candidate.key === reportKey) : undefined;
        if (coded?.securable === undefined) {
          continue;
        }
        securable = dataKey(coded.securable[0], coded.securable[1]);
        name = this.text('warning.builtIn', { title: own ?? this.#localization.ɵtext(coded.titleKey)() });
      }
      tiles.set(securable, [...(tiles.get(securable) ?? []), name]);
    }
    const list = new Intl.ListFormat(this.#l10n.locale(), { type: 'conjunction' });
    return [...tiles].slice(0, MAX_DASHBOARD_DATA).map(([key, names]) => ({ key, label: list.format(names) }));
  }

  /**
   * A grant's warning: who among its grantees can't read a data securable,
   * or, on a dashboard, can't see the tiles behind it.
   *
   * @param grant - The grant.
   * @param n - How many of its grantees lack it.
   * @param data - The securable's label.
   * @returns The text; `null` for a grant that warns nothing.
   */
  #warning(grant: TmAudienceGrant, n: number, data: string): string | null {
    const count = this.#l10n.formatNumber(n);
    const total = this.#l10n.formatNumber(grant.members);
    const tile = this.dashboard;
    switch (grant.kind) {
      case 'UserShare':
        return this.text(tile ? 'warning.tileUser' : 'warning.user', { name: this.#row('core.User', grant.userId!, 'View').name, data });
      case 'RoleShare':
        return this.text(tile ? 'warning.tileRole' : 'warning.role', { n: count, total, role: this.#row('core.Role', grant.roleId!, 'View').name, data });
      case 'Everyone':
        return this.text(tile ? 'warning.tileEveryone' : 'warning.everyone', { n: count, total, data });
      default:
        return null;
    }
  }

  /**
   * A member of the Who can see this tab.
   *
   * @param member - The member.
   * @param audience - The audience.
   * @param data - The data securables' labels.
   * @returns The row.
   */
  #member(member: TmAudienceMember, audience: TmShareAudience, data: readonly string[]): TmAudienceRow {
    const row = this.#related('core.User', member.userId);
    const name = row === undefined ? `#${member.userId}` : this.#names.of('core.User', row)();
    const lacks = member.cannotRead.flatMap((index) => data[index] ?? []);
    const lacking = this.dashboard ? 'audience.tileCannotSee' : 'audience.cannotRead';
    return {
      id: member.userId,
      name,
      folded: tmSearchNormalize(name),
      src: this.#image(row),
      colorKey: `core.User:${member.userId}`,
      service: row?.['kind'] === 'Service',
      access: this.text(`audience.${member.access === 'Owner' ? 'owner' : member.access === 'Edit' ? 'edit' : 'view'}`),
      reasons: member.reasons.map((reason) => this.#reason(reason, audience)).join(' · '),
      cannotRead: lacks.length === 0 ? '' : this.text(lacking, { data: lacks.join(this.text('audience.dataSeparator')) }),
    };
  }

  /**
   * A reason's words.
   *
   * @param reason - The reason.
   * @param audience - The audience, whose related rows name its users, roles and rows seen through.
   * @returns The text.
   */
  #reason(reason: TmAudienceReason, audience: TmShareAudience): string {
    const role = (): string => (reason.roleId === null || reason.roleId === undefined ? '' : this.#row('core.Role', reason.roleId, 'View').name);
    switch (reason.kind) {
      case 'Owner':
        return this.text('reason.owner');
      case 'UserShare': {
        const by = reason.sharedById === null || reason.sharedById === undefined ? '' : this.#row('core.User', reason.sharedById, 'View').name;
        const date = this.#l10n.formatDateTime(reason.sharedAt ?? null, { dateStyle: 'medium', timeStyle: 'none', zoneLabel: 'none' });
        return this.text('reason.user', { name: by, date });
      }
      case 'RoleShare':
        return this.text(reason.access === 'Edit' ? 'reason.roleEdit' : 'reason.role', { role: role() });
      case 'Everyone':
        return this.text('reason.everyone');
      case 'Permission':
        return this.text('reason.permission', { role: role() });
      case 'Through': {
        // The rows seen through are the related rows of the entity that is neither a user nor a role.
        const [entity, rows] = Object.entries(audience.related).find(([name]) => name !== 'core.User' && name !== 'core.Role') ?? [];
        const row = rows?.find((candidate) => numberOf(candidate['id']) === reason.throughId);
        const title = entity === undefined || row === undefined ? `#${reason.throughId ?? ''}` : this.#names.of(entity, row)();
        const label = entity === undefined || this.#entities.summary(entity) === undefined ? '' : this.#entities.label(entity)();
        return this.text('reason.through', { entity: label, title });
      }
    }
  }

  /**
   * Asks whether to drop the staged changes.
   *
   * @returns Whether the user agreed.
   */
  #discard(): Promise<boolean> {
    return this.#confirm.confirm({
      title: this.text('discard.title'),
      message: this.text('discard.message'),
      confirmLabel: this.text('discard.confirm'),
      destructive: true,
    });
  }
}
