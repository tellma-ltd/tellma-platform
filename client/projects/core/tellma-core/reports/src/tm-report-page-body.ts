// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  createEnvironmentInjector,
  DestroyRef,
  effect,
  EnvironmentInjector,
  inject,
  Injector,
  input,
  signal,
  untracked,
  viewChild,
  type InputSignal,
  type Signal,
} from '@angular/core';
import { Router, RouterLink, type UrlTree } from '@angular/router';
import {
  TM_APP_DECLARATIONS,
  TmApiError,
  type TmCodedReportMetadata,
  type TmCodedReportPatch,
  type TmContextError,
  type TmJson,
  type TmJsonObject,
  TmEntities,
  TmLaunchCache,
  TmLocalization,
  TmPageActions,
  type TmPageActionInput,
  TmPageContexts,
  TmPermissions,
  type TmReportDocument,
  type TmReportKind,
  type TmReportParameter,
  type TmReportRef,
  TmTitleStrategy,
  TmUrls,
  type TmVisibleData,
} from '@tellma/core';
import { TmDetailsHeaderBand, TmDetailsTitleExtra, TmPageActionBar, ɵTM_DETAILS_CONTEXT } from '@tellma/core/details';
import { TmEntityActions } from '@tellma/core/entity';
import { TmErrorPresenter, TmErrorState, type TmErrorView } from '@tellma/core/errors';
import { tmPageStateKey } from '@tellma/core/memory';
import { TmBadge } from '@tellma/core-ui/badge';
import { TmButton } from '@tellma/core-ui/button';
import { TmIcon, TmIconRegistry, type TmIconSource } from '@tellma/core-ui/icon';
import { TmPageHeader } from '@tellma/core-ui/page-header';
import { TmPopover, TmPopoverContent, TmPopoverTrigger } from '@tellma/core-ui/popover';
import CircleQuestionMark from 'lucide/dist/esm/icons/circle-question-mark.mjs';
import Download from 'lucide/dist/esm/icons/download.mjs';
import RefreshCw from 'lucide/dist/esm/icons/refresh-cw.mjs';
import Share2 from 'lucide/dist/esm/icons/share-2.mjs';
import Table2 from 'lucide/dist/esm/icons/table-2.mjs';

import { ɵTmReportFormat } from './tm-report-format';
import { TmReportHost } from './tm-report-host';
import { ɵTmReportParameterBar } from './tm-report-parameter-bar';
import { ɵtmReportPageStrings } from './tm-report-page-strings';

// The body of both report pages (spec 0034 §10, §13), a chunk of its own
// that the pages' thin shells defer. A stored report's page is the details
// host's `page` hatch: the host draws the compact header, its crumb, title,
// Inactive badge and record actions, and this body adds the About button
// after the title, the parameter bar in the header's band, the output, its
// own actions, and the `report` page context over the host's. A coded
// report's page draws the same header on its own page header, after
// checking the report's securable. Either runs the report at once, with the
// address's `p.*` arguments, while a stored report's record still loads.

// The page context's caps on the visible rows and columns (spec 0026 §9.3).
/** The most rows the page context lists. */
const VISIBLE_ROWS = 200;
/** The most columns the page context lists. */
const VISIBLE_COLUMNS = 50;

/** The glyphs the page's About button and action bar draw that the app may not have registered. */
const ICONS: Readonly<Record<string, TmIconSource>> = {
  // The question-mark circle, which lucide once named circle-help.
  'circle-help': CircleQuestionMark,
  download: Download,
  'refresh-cw': RefreshCw,
  'share-2': Share2,
  'table-2': Table2,
};

/** A coded report as the app's declarations hold it: the server's entry with the features' patches. */
type TmCodedEntry = TmCodedReportMetadata & TmCodedReportPatch;

/** What the About popover says. */
interface TmAbout {
  /** The kind's name. */
  readonly kind: string | null;
  /** The description, in the active content slot. */
  readonly description: string;
  /** "Standard", for a stored report with no owner; "Built-in", for a coded one; else empty. */
  readonly badge: string;
  /** A coded report's access line and its securable's label; empty for a stored one. */
  readonly roles: string;
  /** The securable's label line; empty for a stored report. */
  readonly securable: string;
  /** "Who has this": the access page on the securable, for a caller who may read roles; else `null`. */
  readonly access: UrlTree | null;
}

/**
 * A wire value as a number, or `null`.
 *
 * @param value - The value.
 * @returns The number.
 */
function numberOf(value: unknown): number | null {
  return typeof value === 'number' ? value : typeof value === 'string' && value !== '' && !Number.isNaN(Number(value)) ? Number(value) : null;
}

/**
 * The body of the report page and the coded report page: the About
 * popover, the parameter bar, the output, the page actions and the page
 * context. Internal: `TmReportPage` and `TmCodedReportPage` defer it.
 */
@Component({
  selector: 'tm-report-page-body',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    TmBadge,
    TmButton,
    TmDetailsHeaderBand,
    TmDetailsTitleExtra,
    TmErrorState,
    TmIcon,
    TmPageActionBar,
    TmPageHeader,
    TmPopover,
    TmPopoverContent,
    TmPopoverTrigger,
    TmReportHost,
    ɵTmReportParameterBar,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-report-page-body' },
  styles: `
    .tm-report-page-body {
      display: flex;
      flex-direction: column;
      min-block-size: 0;
      flex: 1 1 auto;
    }

    .tm-report-page-body > tm-report-host {
      flex: 1 1 auto;
    }

    .tm-report-page-body__about {
      display: grid;
      gap: var(--space-2);
      margin: 0;
      max-inline-size: 22rem;
    }

    .tm-report-page-body__about p {
      margin: 0;
    }

    .tm-report-page-body__muted {
      color: var(--text-secondary);
    }
  `,
  template: `
    <!-- The About button and its popover, after the title -->
    <ng-template #aboutButton>
      @if (about(); as shown) {
        <button tmButton type="button" variant="ghost" size="sm" data-tm-about [attr.aria-label]="text('about')" [tmPopoverTriggerFor]="aboutPopover">
          <tm-icon name="circle-help" size="md" />
        </button>
        <tm-popover #aboutPopover size="md" [aria-label]="text('about')">
          <ng-template tmPopoverContent>
            <div class="tm-report-page-body__about" data-tm-about-panel>
              @if (shown.badge) {
                <p><tm-badge tone="neutral">{{ shown.badge }}</tm-badge></p>
              }
              @if (shown.kind) {
                <p class="tm-report-page-body__muted">{{ shown.kind }}</p>
              }
              @if (shown.description) {
                <p>{{ shown.description }}</p>
              }
              @if (shown.roles) {
                <p>{{ shown.roles }}</p>
                <p class="tm-report-page-body__muted">{{ shown.securable }}</p>
              }
              @if (shown.access; as access) {
                <p><a data-tm-who [routerLink]="access">{{ text('whoHasThis') }}</a></p>
              }
            </div>
          </ng-template>
        </tm-popover>
      }
    </ng-template>

    <!-- The parameter bar, for the host's parameters; its code loads with the first report that has any -->
    <ng-template #parameterBar>
      @if (barHost(); as host) {
        @defer (on immediate) {
          <tm-report-parameter-bar [host]="host" />
        }
      }
    </ng-template>

    @if (stored) {
      <!-- A stored report: the details host draws the header, which renders these two -->
      <ng-template tmDetailsTitleExtra><ng-container *ngTemplateOutlet="aboutButton" /></ng-template>
      <ng-template tmDetailsHeaderBand><ng-container *ngTemplateOutlet="parameterBar" /></ng-template>
    } @else {
      <!-- A coded report: its own header, with the same action bar and band -->
      <tm-page-header>
        <h1 tmPageTitle tabindex="-1">{{ title() }}</h1>
        <span tmPageTitleExtra><ng-container *ngTemplateOutlet="aboutButton" /></span>
        <tm-page-action-bar tmPageHeaderEnd />
        <div tmPageHeaderBand><ng-container *ngTemplateOutlet="parameterBar" /></div>
      </tm-page-header>
    }

    @if (forbidden(); as view) {
      <!-- A coded report whose securable the user lacks -->
      <tm-error-state size="panel" [view]="view" />
    } @else if (ref(); as shown) {
      <!-- The output, its states and its footer -->
      <tm-report-host
        #report
        mode="page"
        [report]="shown"
        [showParameters]="false"
        [declarations]="declarations()"
        [document]="document()"
        [modifiedAt]="modifiedAt()"
        [stateKey]="stateKey()"
        [(asTable)]="asTable"
      />
    }
  `,
})
export class ɵTmReportPageBody {
  /** A coded report's key; absent on a stored report's page, whose record the details host reads. */
  readonly key: InputSignal<string | undefined> = input<string | undefined>(undefined);

  readonly #injector = inject(Injector);
  readonly #details = inject(ɵTM_DETAILS_CONTEXT, { optional: true });
  readonly #declarations = inject(TM_APP_DECLARATIONS, { optional: true });
  readonly #permissions = inject(TmPermissions);
  readonly #entities = inject(TmEntities);
  readonly #launch = inject(TmLaunchCache);
  readonly #urls = inject(TmUrls);
  readonly #router = inject(Router);
  readonly #actions = inject(TmPageActions);
  readonly #format = inject(ɵTmReportFormat);
  readonly #presenter = inject(TmErrorPresenter);
  readonly #localization: TmLocalization = ɵtmReportPageStrings(this.#injector);

  /** Whether the page is a stored report's, inside the details host. */
  protected readonly stored = this.#details !== null;

  /** The report host, as the view query finds it: possibly before its first inputs are bound. */
  protected readonly report = viewChild<TmReportHost>('report');

  /**
   * The report host once its inputs are bound, which every read of it goes
   * through: a coded page's header band renders before the host's first
   * input pass, and the host's members read its required inputs.
   */
  readonly #host = signal<TmReportHost | undefined>(undefined);

  /** The host whose parameters the bar edits, once it knows any; `null` before. */
  protected readonly barHost: Signal<TmReportHost | null> = computed(() => {
    const host = this.#host();
    return host !== undefined && host.ɵfields().length > 0 ? host : null;
  });

  /** Whether a chart shows as its table. */
  protected readonly asTable = signal(false);

  /** The routed page's title: the stored report's title, or the coded report's. */
  protected readonly title: Signal<string> = inject(TmTitleStrategy).pageTitle;

  /** The stored report's record, once it lands. */
  readonly #record: Signal<TmJsonObject | undefined> = computed(() => this.#details?.entity() as TmJsonObject | undefined);

  /** The coded report the key names. */
  readonly #coded: Signal<TmCodedEntry | undefined> = computed(() => {
    const key = this.key();
    return key === undefined ? undefined : this.#declarations?.reports.find((report) => report.key === key);
  });

  /** The report the host runs: the stored one by id, or the coded one by key; `null` until known. */
  protected readonly ref: Signal<TmReportRef | null> = computed(() => {
    const key = this.key();
    if (key !== undefined) {
      return { key };
    }
    const id = numberOf(this.#details?.id());
    return id === null ? null : { id };
  });

  /** The stored report's document, parsed from its definition. */
  protected readonly document: Signal<TmReportDocument | undefined> = computed(() => {
    const definition = this.#record()?.['definitionJson'];
    if (typeof definition === 'string') {
      try {
        return JSON.parse(definition) as TmReportDocument;
      } catch {
        return undefined;
      }
    }
    return definition !== null && typeof definition === 'object' ? (definition as unknown as TmReportDocument) : undefined;
  });

  /** The bar's fields: the stored document's parameters, once the record lands; a coded report's come from its metadata. */
  protected readonly declarations: Signal<readonly TmReportParameter[] | undefined> = computed(() =>
    this.#record() === undefined ? undefined : (this.document()?.parameters ?? []),
  );

  /** The stored report's last change, which discards a remembered page whose report changed. */
  protected readonly modifiedAt: Signal<string | undefined> = computed(() => {
    const modifiedAt = this.#record()?.['modifiedAt'];
    return typeof modifiedAt === 'string' ? modifiedAt : undefined;
  });

  /** Where the page remembers its output: apart from the details host's own snapshot on a stored report. */
  protected readonly stateKey = computed(() => {
    const ref = this.ref();
    if (ref === null) {
      return undefined;
    }
    return tmPageStateKey(this.#urls.page('id' in ref ? `reports/${ref.id}/run` : `reports/${'key' in ref ? ref.key : ''}`));
  });

  /** The report's kind: the record's, or the coded report's; `undefined` until known. */
  readonly #kind: Signal<TmReportKind | undefined> = computed(() => {
    const kind = this.#coded()?.kind ?? this.#record()?.['kind'] ?? this.#host()?.result()?.kind;
    return typeof kind === 'string' ? (kind as TmReportKind) : undefined;
  });

  /** The refusals of the stored report's `permissions` extra. */
  readonly #refused: Signal<Readonly<Record<string, string>>> = computed(() => this.#details?.refused() ?? {});

  /** The forbidden view, for a coded report whose securable the user lacks; `null` otherwise. */
  protected readonly forbidden: Signal<TmErrorView | null> = computed(() => {
    const coded = this.#coded();
    if (coded === undefined) {
      return null;
    }
    const [resource, action] = coded.securable;
    if (this.#permissions.can(resource, action)()) {
      return null;
    }
    const error = new TmApiError({
      kind: 'forbidden',
      status: 403,
      code: 'forbidden',
      problem: { type: 'about:blank', title: 'Forbidden', status: 403, code: 'forbidden', instance: '', arguments: { resource, action } },
    });
    return this.#presenter.describe(error, { kind: 'read' });
  });

  /** What the About popover says; `null` when it has nothing to say. */
  protected readonly about: Signal<TmAbout | null> = computed(() => {
    const kind = this.#kind();
    const kindText = kind === undefined ? null : this.text(`kind.${kind}`);
    const coded = this.#coded();
    if (coded !== undefined) {
      const [resource, action] = coded.securable;
      const access = this.#permissions.allows('core.Role', 'query')()
        ? this.#router.parseUrl(this.#urls.page(`access?${new URLSearchParams({ resource, action }).toString()}`))
        : null;
      return {
        kind: kindText,
        description: coded.descriptionKey === undefined ? '' : this.#localization.ɵtext(coded.descriptionKey)(),
        badge: this.text('builtIn'),
        roles: this.text('roles'),
        securable: this.text('securable', { name: this.#permissions.label(resource, action)() }),
        access,
      };
    }
    const record = this.#record();
    if (record === undefined) {
      return null;
    }
    const slot = this.#localization.contentSlot();
    const description = record[slot === 1 ? 'description' : `description${slot}`] ?? record['description'];
    const standard = record['ownerId'] === null || record['ownerId'] === undefined;
    const about: TmAbout = {
      kind: kindText,
      description: typeof description === 'string' ? description : '',
      badge: standard ? this.text('standard') : '',
      roles: '',
      securable: '',
      access: null,
    };
    return about.kind === null && about.description === '' && about.badge === '' ? null : about;
  });

  /** Registers its glyphs, its actions and its page context, and offers Edit in the output's problem states. */
  constructor() {
    // --- The glyphs the page draws that the app has not registered ---
    const registry = inject(TmIconRegistry);
    const missing = Object.entries(ICONS).filter(([name]) => registry.get(name) === undefined);
    if (missing.length > 0) {
      registry.register(Object.fromEntries(missing));
    }
    this.#registerActions();
    this.#registerContext();
    // --- The host, once bound: a view effect runs after the pass that created it and bound its inputs ---
    effect(() => {
      const host = this.report();
      untracked(() => this.#host.set(host));
    });
    // --- Edit in the too-much-data, needs-fixing and calculation-error states, while save is not refused ---
    effect(() => {
      const host = this.#host();
      const editable = this.#editable();
      untracked(() => host?.ɵedit.set(editable ? () => void this.#openStudio() : null));
    });
  }

  /**
   * A string under `tm.reportPage`.
   *
   * @param key - Its key.
   * @param params - Its arguments.
   * @returns The text.
   */
  protected text(key: string, params?: Readonly<Record<string, unknown>>): string {
    return this.#localization.ɵtext(`tm.reportPage.${key}`, params)();
  }

  /**
   * Whether the user holds what an operation of the stored reports needs,
   * whatever the tenant's state, and the record does not refuse it: a
   * read-only or frozen tenant disables a write action with its reason
   * rather than hiding it.
   *
   * @param operation - The operation.
   * @returns Whether the action belongs on the page.
   */
  #granted(operation: 'save' | 'action:share' | 'action:publish'): boolean {
    if (this.#record() === undefined || this.#refused()[operation] !== undefined) {
      return false;
    }
    if (this.#permissions.allows('core.Report', operation)()) {
      return true;
    }
    // Refused: by the tenant's state alone when the user holds the grant itself.
    const state = this.#launch.docs.tenant()?.state;
    if (state !== 'ReadOnly' && state !== 'Frozen') {
      return false;
    }
    const permission = operation === 'save' ? 'Save' : this.#entities.get('core.Report').actions.find((action) => `action:${action.name}` === operation)?.action;
    return permission !== undefined && (permission === null || this.#permissions.can('core.Report', permission)());
  }

  /** Whether the stored report may be edited now: Edit shows, and neither the tenant's state nor a grant refuses `save`. */
  readonly #editable: Signal<boolean> = computed(
    () => this.stored && this.#granted('save') && this.#permissions.allows('core.Report', 'save')(),
  );

  /** Opens the studio on the stored report. */
  async #openStudio(): Promise<void> {
    const id = this.ref();
    if (id !== null && 'id' in id) {
      await this.#router.navigateByUrl(this.#urls.page(`reports/${id.id}/studio`));
    }
  }

  /**
   * Registers a page action while a condition holds, and removes it when
   * it stops holding.
   *
   * @param shown - Whether the action belongs on the page now.
   * @param action - The action.
   */
  #registerWhile(shown: Signal<boolean>, action: TmPageActionInput): void {
    const parent = inject(EnvironmentInjector);
    let scope: EnvironmentInjector | null = null;
    effect(() => {
      const on = shown();
      untracked(() => {
        if (on && scope === null) {
          // A scope of its own, whose end removes the registration.
          scope = createEnvironmentInjector([], parent);
          this.#actions.register(action, scope.get(DestroyRef));
        } else if (!on && scope !== null) {
          scope.destroy();
          scope = null;
        }
      });
    });
    inject(DestroyRef).onDestroy(() => scope?.destroy());
  }

  // The report page's own actions (spec 0034 §10.2).
  /** Registers the page's own actions; a stored report's host adds the record's after them. */
  #registerActions(): void {
    const done = { outcome: 'done' } as const;
    const host = (): TmReportHost | undefined => this.#host();
    const viewing = computed(() => this.#details === null || this.#details.mode() === 'view');

    // --- Share: a stored report whose grants and record leave share or publish open; a read-only or frozen tenant disables it ---
    if (this.stored) {
      // The operation Share stands for: share when granted, else publish.
      const operation = (): 'action:share' | 'action:publish' => (this.#granted('action:share') ? 'action:share' : 'action:publish');
      const reason = computed(() => this.#permissions.disabledReason('core.Report', operation())());
      this.#registerWhile(
        computed(() => this.#granted('action:share') || this.#granted('action:publish')),
        {
          id: 'report.share',
          labelKey: 'tm.reportPage.share',
          icon: 'share-2',
          group: 'primary',
          order: 10,
          enabled: computed(() => viewing() && reason() === null),
          disabledReason: reason,
          invoke: async () => {
            const id = this.ref();
            if (id === null || !('id' in id)) {
              return done;
            }
            const outcome = await this.#injector.get(TmEntityActions).dialog('core.Report', 'share', [id.id]);
            // The dialog's last run changed the grants: the record and its extras are read again.
            if (outcome !== null && outcome.kind === 'entities') {
              this.#details?.refresh({ quiet: true });
            }
            return done;
          },
        },
      );
    }

    // --- Refresh: a stored report's record read again, then a new run ---
    this.#actions.register({
      id: 'report.refresh',
      labelKey: 'tm.reportPage.refresh',
      icon: 'refresh-cw',
      group: 'primary',
      order: this.stored ? 25 : 20,
      enabled: viewing,
      invoke: () => {
        this.#details?.refresh();
        host()?.run();
        return Promise.resolve(done);
      },
    });

    // --- Export: unless a coded report declares none ---
    this.#registerWhile(
      computed(() => this.#coded()?.export !== 'None'),
      {
        id: 'report.export',
        labelKey: 'tm.reportPage.export',
        icon: 'download',
        group: 'primary',
        order: 30,
        enabled: computed(() => host()?.ɵexportable() ?? false),
        invoke: async () => {
          await host()?.export();
          return done;
        },
      },
    );

    // --- Show as table: a chart, pressed while the table shows ---
    this.#registerWhile(
      computed(() => this.#kind() === 'Chart'),
      {
        id: 'report.toggle-table',
        labelKey: 'tm.reportPage.showAsTable',
        icon: 'table-2',
        group: 'primary',
        order: 40,
        // A chart that cannot plot shows its table whatever the toggle says.
        enabled: computed(() => !(host()?.ɵchartFallback() ?? false)),
        pressed: computed(() => this.asTable() || (host()?.ɵchartFallback() ?? false)),
        invoke: () => {
          this.asTable.update((table) => !table);
          return Promise.resolve(done);
        },
      },
    );

    // --- Edit: a stored report whose save is granted opens the studio; a read-only or frozen tenant disables it ---
    const saveReason = this.#permissions.disabledReason('core.Report', 'save');
    this.#registerWhile(computed(() => this.stored && this.#granted('save')), {
      id: 'report.edit',
      labelKey: 'tm.reportPage.edit',
      group: 'menu',
      order: 1,
      enabled: computed(() => viewing() && saveReason() === null),
      disabledReason: saveReason,
      invoke: async () => {
        await this.#openStudio();
        return done;
      },
    });

    // --- Expand all and Collapse all: a pivot ---
    const pivot = computed(() => this.#kind() === 'Pivot');
    this.#registerWhile(pivot, {
      id: 'report.expand-all',
      labelKey: 'tm.reportPage.expandAll',
      group: 'menu',
      order: 2,
      enabled: computed(() => host()?.result()?.kind === 'Pivot'),
      invoke: () => {
        host()?.expandAll();
        return Promise.resolve(done);
      },
    });
    this.#registerWhile(pivot, {
      id: 'report.collapse-all',
      labelKey: 'tm.reportPage.collapseAll',
      group: 'menu',
      order: 3,
      enabled: computed(() => host()?.result()?.kind === 'Pivot'),
      invoke: () => {
        host()?.collapseAll();
        return Promise.resolve(done);
      },
    });

    // --- Copy link: the address with its p.* arguments, announced ---
    this.#actions.register({
      id: 'report.copy-link',
      labelKey: 'tm.reportPage.copyLink',
      group: 'menu',
      order: 4,
      invoke: () => {
        this.#copyLink();
        return Promise.resolve(done);
      },
    });
  }

  /**
   * Copies the page's address to the clipboard and says whether it was
   * copied. The write starts synchronously, inside the gesture that asked
   * for it, as the clipboard requires.
   */
  #copyLink(): void {
    const view = this.#injector.get(DOCUMENT).defaultView;
    let written: Promise<void>;
    try {
      written = view!.navigator.clipboard.writeText(view!.location.href);
    } catch (error) {
      // No clipboard here, such as on an insecure origin.
      written = Promise.reject(error);
    }
    const say = (key: 'linkCopied' | 'linkCopyFailed'): void => void this.#injector.get(LiveAnnouncer).announce(this.text(key), 'polite');
    written.then(
      () => say('linkCopied'),
      () => say('linkCopyFailed'),
    );
  }

  /** Registers the `report` page context, which stands over a stored report's `details` one. */
  #registerContext(): void {
    const host = (): TmReportHost | undefined => this.#host();
    inject(TmPageContexts).register({
      kind: 'report',
      ...(this.stored && { entity: 'core.Report' }),
      routeTemplate: this.stored ? '/:t/reports/:id' : '/:t/reports/:key',
      title: this.title,
      status: computed(() => {
        if (this.#details?.status() === 'loading') {
          return 'loading';
        }
        const status = host()?.status() ?? 'loading';
        return status === 'waiting' ? 'ready' : status;
      }),
      state: computed(() => {
        const ref = this.ref();
        return {
          report: ref === null ? null : 'id' in ref ? ref.id : 'key' in ref ? ref.key : null,
          parameters: (host()?.ɵeffective() ?? {}) as TmJsonObject,
          reportKind: this.#kind() ?? null,
          asTable: this.asTable(),
        };
      }),
      visible: computed(() => this.#visible()),
      errors: computed(() => this.#errors()),
      actions: signal([]).asReadonly(),
    });
  }

  /** What the output displays: a pivot's shown rows by its shown columns, or a list's, a summary's or a chart table's columns and at most 200 rows. */
  #visible(): TmVisibleData | undefined {
    const result = this.#host()?.result();
    if (result?.kind === 'Pivot') {
      // The pivot's renderer lays out what it shows; read only while it renders.
      return this.#host()?.ɵvisible()?.();
    }
    const table = result?.table;
    if (result === undefined || table === undefined) {
      return undefined;
    }
    const ordinals = table.columnOrdinals;
    const columns = result.columns.slice(0, VISIBLE_COLUMNS).map((column, index) => ({
      column,
      ordinals: ordinals[index] ?? [],
      path: column.path ?? column.expression ?? String(index),
    }));
    const rows = table.rows.rows.slice(0, VISIBLE_ROWS).map((row) => {
      const cells: Record<string, TmJson> = {};
      for (const { column, ordinals: at, path } of columns) {
        const values = at.map((ordinal) => row[ordinal] ?? null);
        cells[path] = this.#format.text(column, values);
        // A navigation's id beside its display name.
        if (column.kind === 'Navigation') {
          cells[`${path}.Id`] = values[0] ?? null;
        }
      }
      return { id: null, cells };
    });
    return {
      columns: columns.map(({ column, path }) => ({ path, label: this.#format.label(column, result.root) })),
      rows,
      total: table.count ?? table.rows.rows.length,
      truncated: table.rows.rows.length > VISIBLE_ROWS,
    };
  }

  /** What is wrong with the arguments and the output: each invalid argument, and a failed run with its trace id. */
  #errors(): readonly TmContextError[] {
    const host = this.#host();
    if (host === undefined) {
      return [];
    }
    const invalid = new Set(host.ɵinvalid());
    const errors: TmContextError[] = host
      .ɵfields()
      .filter((parameter) => invalid.has(parameter.key.toLowerCase()))
      .map((parameter) => ({
        source: 'validation',
        code: 'Report.ArgumentInvalid',
        message: this.#localization.ɵtext('tm.report.parameters.invalid')(),
        path: parameter.key,
      }));
    // A failed run; a refusal of the arguments alone is listed above, by argument.
    const error = host.error();
    if (error !== null && host.status() === 'error') {
      errors.push({
        source: 'request',
        code: error.code || error.kind,
        message: this.#presenter.describe(error, { kind: 'read' }).title(),
        ...(error.traceId && { traceId: error.traceId }),
      });
    }
    return errors;
  }
}
