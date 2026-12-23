// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Location } from '@angular/common';
import {
  afterNextRender,
  computed,
  createEnvironmentInjector,
  DestroyRef,
  effect,
  EnvironmentInjector,
  inject,
  Injectable,
  Injector,
  reflectComponentType,
  resource,
  runInInjectionContext,
  type Signal,
  signal,
  type Type,
  untracked,
  type WritableSignal,
} from '@angular/core';
import { type Navigation, Router } from '@angular/router';
import {
  TmApiError,
  type TmDetailsDeclaration,
  type TmDetailsDraft,
  type TmDetailsLayoutAction,
  TmDisplayNames,
  type TmDisplayNameParts,
  type TmEntityDescriptor,
  type TmEntityRules,
  TmEntities,
  type TmId,
  type TmJsonObject,
  type TmLazyComponent,
  TmLaunchCache,
  TmLocalization,
  type TmPageAction,
  type TmPageContext,
  TmPageContexts,
  TmPermissions,
  type TmSecurableRef,
  TmServerText,
  TmTelemetry,
  TmUrls,
  ɵtmChunkFailure,
  ɵtmRetryInPlace,
} from '@tellma/core';
import { TmDrafts } from '@tellma/core/drafts';
import { ɵtmLoad } from '@tellma/core/entity';

import type { TmDetailsCrumb, TmDetailsEditOptions, TmDetailsMode, TmDetailsRefreshOptions, TmDetailsStatus, TmDetailsUpdateOptions } from './tm-details-context';
import { TmDetailsDialogs } from './tm-details-dialogs';
import type { TmDetailsDraftHost } from './tm-details-draft';
import { tmDetailsChildLink, tmDetailsCloneStrip, tmDetailsCreateModel, type TmDetailsDraftFate, tmDetailsDraftFate } from './tm-details-model';
import type { TmDetailsPaging } from './tm-details-paging';
import { tmPresentError } from './tm-details-present';
import { type TmDetailsHostView, TmDetailsRecordState, type TmDetailsScroll, type TmDetailsViewState } from './tm-details-record';
import type { TmDetailsLinkHost, TmDetailsRecall } from './tm-details-restore';
import type { TmDetailsSaveHost, TmDetailsSummaryView } from './tm-details-save';
import type { TmDetailsRecord, TmDetailsSource } from './tm-details-source';
import { TM_DETAILS_STRINGS_EN } from './tm-details-strings';
import { tmLeaveGuard } from './tm-leave-guard';

// The host's state and commands (spec 0031 §3, §4): the routed record's key,
// the one read keyed by that record and a refresh generation, the record on
// screen (held across a read for another one until it lands), the modes,
// the title and the abilities' reasons. It publishes the page context and
// follows the pager of a record opened from a search page, each through a
// chunk of its own. The frame renders it; the routed host, the source page
// and the picker's Create and Edit page only set it up.

/** What the routed host, a source page or the picker's page sets the host up with. */
export interface TmDetailsSetup<T> {
  /** The page's source. */
  readonly source: Signal<TmDetailsSource<T>>;
  /** The source of the record a create copies, or `null`. */
  readonly cloneSource: Signal<TmDetailsSource<T> | null>;
  /** The layout: a component, or its loader. */
  readonly layout: Signal<TmLazyComponent | Type<unknown>>;
  /** Whether the host is the routed details page, with a crumb and New; a source page elsewhere has neither. */
  readonly routed: boolean;
  /** The routed page's `child` query, `{Collection}:{id}`, naming the child row a link shows; absent elsewhere. */
  readonly child?: Signal<string | undefined>;
  /** Whether the layout is a `page` hatch, which shows a link's child row itself; a layout of the kit otherwise. */
  readonly hatch?: Signal<boolean>;
  /**
   * The routed page's hatch declaration, whose `edit`, `refresh` and
   * `header` it follows; absent on a source page and the picker's page, which
   * ignore them, and `null` for a layout of the kit.
   */
  readonly declaration?: Signal<TmDetailsDeclaration<string> | null>;
  /** The routed page's query, which reaches a hatch's inputs; absent elsewhere. */
  readonly query?: Signal<Readonly<Record<string, string>>>;
  /** A source page's header form, which the routed page takes from its declaration; absent for the standard one. */
  readonly header?: Signal<'standard' | 'compact'>;
  /** A source page's crumb, which the routed page draws from its entity's list; absent or `null` for none. */
  readonly crumb?: Signal<TmDetailsCrumb | null>;
  /**
   * Where a source page's Cancel of an edit leads once it has discarded the
   * changes, such as the record's own page that the edit opened from:
   * through Back when the page opened from there, else in place of the
   * page's history entry; absent or `null`, or refused, to stay, back in
   * view mode.
   */
  readonly cancelUrl?: Signal<string | null>;
  /** What a create's save says as it lands on a source page, in place of "Saved"; absent or `null` for that. */
  readonly saved?: Signal<string | null>;
  /** The entity picker's Create or Edit page the host runs in a modal; absent on a page. */
  readonly picker?: TmDetailsPickerSetup;
}

/**
 * What the picker's Create and Edit page sets the host up with: the host
 * keeps no draft, no page state and no pager there, and hands the page its
 * record's end. Internal.
 */
export interface TmDetailsPickerSetup {
  /** What the record's grid ids start with: `picker.` in the first picker modal, `picker.2.` in one opened from it. */
  readonly gridPrefix: string;
  /**
   * A new record's model with the picker's typed text in it.
   *
   * @param model - The model from the entity's defaults.
   * @returns The model to start from.
   */
  seed(model: TmJsonObject): TmJsonObject;
  /**
   * The record was saved: the page closes with it.
   *
   * @param entity - The saved record, as the server returned it.
   */
  saved(entity: TmJsonObject): void;
  /** The record is gone: the deletion dialog's Discard changes closes the page with no record. */
  gone(): void;
  /**
   * Cancel: leaves the page, asking first when there are changes.
   *
   * @returns `false` when the user kept editing.
   */
  cancel(): Promise<boolean>;
}

/** The routed record: its key, its id, the record a create copies, and the sources. */
interface TmRouted<T> {
  /** The record's key: entity, id or `new`, and the copied record's id. */
  readonly key: string;
  /** The record's id; `null` in create mode. */
  readonly id: TmId | null;
  /** The copied record's id, or `null`. */
  readonly clone: TmId | null;
  /** The page's source. */
  readonly source: TmDetailsSource<T>;
  /** The copied record's source, or `null`. */
  readonly cloneSource: TmDetailsSource<T> | null;
}

/** One read's request: the routed record and its generation, and whether it is quiet. */
interface TmReadParams<T> {
  /** The routed record. */
  readonly routed: TmRouted<T>;
  /** The refresh generation. */
  readonly generation: number;
  /** Whether the read shows no progress bar and no busy state. */
  readonly quiet: boolean;
  /** Whether the read is background work, which renews no session. */
  readonly background: boolean;
}

/** What a read returns: its request, so its record lands under the right key, and the record. */
interface TmReadResult<T> {
  /** The request. */
  readonly params: TmReadParams<T>;
  /** The record. */
  readonly record: TmDetailsRecord<T>;
}

/** The title the header shows: a display name's parts, plain text, or nothing yet (a skeleton). */
export interface TmDetailsTitle {
  /** The display name's parts, for `tm-display-name`; `null` for plain text or a skeleton. */
  readonly parts: TmDisplayNameParts | null;
  /** The plain text, which the document title takes; empty while unknown. */
  readonly text: string;
}

// Spec 0031 §13: the page state is held in memory per tab, and a snapshot is
// only ever remembered through the restore chunk, which the host loads
// beside its first read; so no snapshot exists before that chunk has
// loaded, and the page state's code stays off the route.
/** The restore chunk, once it has loaded; `null` before. */
let restoreModule: typeof import('./tm-details-restore') | null = null;

/**
 * Loads the restore chunk: the snapshots' remember, recall and forget, and the child-row link.
 *
 * @returns The chunk's exports.
 */
const loadRestore = (): Promise<typeof import('./tm-details-restore')> =>
  import('./tm-details-restore').then((chunk) => (restoreModule = chunk));

/** The loader of the chunk that resumes a draft, which a test may replace to fail the load. Internal. */
export const ɵtmDetailsResumeLoader: {
  /** Loads the chunk and resolves its exports. */
  load: () => Promise<typeof import('./tm-details-resume')>;
} = { load: () => import('./tm-details-resume') };

// Spec 0031 §16: the page context's members are built in a chunk of their
// own, loaded beside the first read; until it lands, the route host's
// default context stands for the page.
/** The page context's chunk, once it has loaded; `null` before. */
const contextModule = signal<typeof import('./tm-details-page-context') | null>(null);

/** The page context's chunk loader, which a test may replace to hold the load. Internal. */
export const ɵtmDetailsContextLoader: {
  /** Loads the page context's chunk and resolves its exports. */
  load: () => Promise<typeof import('./tm-details-page-context')>;
  /** Forgets the chunk once loaded, so the next page publishes its minimal context until `load` resolves again. */
  forget: () => void;
} = { load: () => import('./tm-details-page-context'), forget: () => contextModule.set(null) };

/** Loads the page context's chunk, which every page of this tab then builds its context with. */
const loadContext = (): Promise<void> => ɵtmDetailsContextLoader.load().then((chunk) => contextModule.set(chunk));

/**
 * The pager's chunk loader, which the search page calls as it opens a row,
 * so the pager loads beside the navigation; the details page calls it for a
 * record opened from a search page. A test may replace it to hold or fail
 * the load. Internal.
 */
export const ɵtmDetailsPagingLoader: {
  /** Loads the pager's chunk and resolves its exports. */
  load: () => Promise<typeof import('./tm-details-paging')>;
} = { load: () => import('./tm-details-paging') };

/** How long Refresh waits for the pager's code before it shows without it, in milliseconds. */
const PAGER_WAIT_MS = 3_000;

/**
 * The save flow's chunk loader, which a record calls ahead as it enters edit
 * or create mode. A test may replace it to fail the load. Internal.
 */
export const ɵtmDetailsSaveLoader: {
  /** Loads the save flow's chunk and resolves its exports. */
  load: () => Promise<typeof import('./tm-details-save')>;
} = { load: () => import('./tm-details-save') };

/**
 * Registers the page's context, in the place of the one the page published
 * before when there is one, so it stays under a context that replaced that
 * one since, such as a page hatch's own. Internal: the host and the page
 * context's chunk call it.
 *
 * @param contexts - The page contexts, in the host's page scope.
 * @param previous - The context the page published before for the same entity, or `null`.
 * @param context - The context.
 * @param lifetime - The registration's lifetime.
 */
export function ɵtmPublishDetailsContext(contexts: TmPageContexts, previous: TmPageContext | null, context: TmPageContext, lifetime: EnvironmentInjector): void {
  const destroyRef = lifetime.get(DestroyRef);
  if (previous === null) {
    contexts.register(context, destroyRef);
  } else {
    contexts.ɵreplace(previous, context, destroyRef);
  }
}

/**
 * A read's failure as the API error the page describes: itself, or a server
 * error carrying its message when something other than the API threw.
 *
 * @param error - The failure.
 * @returns The API error.
 */
function apiErrorOf(error: Error | undefined): TmApiError {
  return error instanceof TmApiError ? error : new TmApiError({ kind: 'server', message: error?.message });
}

/**
 * Puts scroll offsets into a record's view state, each to apply once its element renders.
 *
 * @param view - The record's view state.
 * @param scroll - The offsets.
 */
function scrollTo(view: TmDetailsViewState, { body, aside, panels }: TmDetailsScroll): void {
  Object.assign(view.scroll, { body, aside });
  Object.assign(view.scroll.panels, panels);
  view.restore = { body, aside, panels: { ...panels } };
}

/**
 * The details page's state and commands. Internal: the routed host, a
 * source page or the picker's page provides it and sets it up; the frame
 * renders it.
 */
@Injectable()
export class TmDetailsController<T = TmJsonObject> implements TmDetailsHostView<T> {
  readonly #injector = inject(Injector);
  /** The app's injector, which outlives the page, for what runs after an await the page may not see the end of. */
  readonly #environment = inject(EnvironmentInjector);
  readonly #entities = inject(TmEntities);
  readonly #names = inject(TmDisplayNames);
  readonly #permissions = inject(TmPermissions);
  readonly #l10n = inject(TmLocalization);
  readonly #urls = inject(TmUrls);
  readonly #drafts = inject(TmDrafts);
  readonly #contexts = inject(TmPageContexts);

  /** The setup, which the routed host or the source page gives before anything reads. */
  #setup: TmDetailsSetup<T> | null = null;

  /** The page's source. */
  readonly source: Signal<TmDetailsSource<T>> = computed(() => this.#setupOf().source());

  /** The entity's descriptor. */
  readonly descriptor: Signal<TmEntityDescriptor> = computed(() => this.#entities.get(this.source().entity));

  /** Whether the host is the routed details page. */
  get routed(): boolean {
    return this.#setupOf().routed;
  }

  /** The picker page's setup, when the host is the entity picker's Create or Edit page; `null` on a page. */
  get picker(): TmDetailsPickerSetup | null {
    return this.#setupOf().picker ?? null;
  }

  // Spec 0031 §3.7, §5.4: only the routed page follows a hatch's flags; a
  // source page placed on another route, such as a studio's, ignores them.
  /**
   * The page hatch's shape: whether the layout is a hatch; whether it edits
   * on its own route (`edit: 'page'`), so the page has no in-place edit mode;
   * whether it owns Refresh (`refresh: 'page'`); whether the header is the
   * compact one; and the toolbar actions the create layout registers itself,
   * whose places the host holds. Internal: the frame and the record's
   * actions read it.
   */
  readonly ɵpage: Signal<{
    readonly hatch: boolean;
    readonly edit: boolean;
    readonly refresh: boolean;
    readonly compact: boolean;
    readonly createActions: readonly TmDetailsLayoutAction[];
  }> = computed(() => {
    const setup = this.#setupOf();
    const declared = setup.declaration?.() ?? null;
    return {
      hatch: setup.hatch?.() ?? false,
      edit: declared?.edit === 'page',
      refresh: declared?.refresh === 'page',
      compact: (declared?.header ?? setup.header?.()) === 'compact',
      createActions: declared?.createActions ?? [],
    };
  });

  /** A source page's own crumb, or `null` for none. Internal: the frame draws it. */
  readonly ɵcrumb: Signal<TmDetailsCrumb | null> = computed(() => this.#setupOf().crumb?.() ?? null);

  /** The routed page's query, which a hatch takes as its inputs; empty elsewhere. Internal. */
  readonly ɵquery: Signal<Readonly<Record<string, string>>> = computed(() => this.#setupOf().query?.() ?? {});

  /**
   * The id of the page action Refresh is a view of: the host's own, or under
   * `refresh: 'page'` the hatch's, such as `report.refresh`, once it has
   * registered; `null` until then. Internal: the frame and the record's
   * actions read it.
   */
  readonly ɵrefreshId: Signal<string | null> = computed(() =>
    this.ɵpage().refresh
      ? (this.actions().find((action) => action.group === 'primary' && /^[a-z][a-z0-9]*\.refresh$/.test(action.id))?.id ?? null)
      : `${this.source().kind}.refresh`,
  );

  /** The routed record. */
  readonly #routed = computed<TmRouted<T>>(
    () => {
      const source = this.source();
      const id = source.id();
      const cloneSource = id === null ? this.#setupOf().cloneSource() : null;
      const clone = cloneSource === null ? null : cloneSource.id();
      return { key: `${source.entity}|${id ?? 'new'}|${clone ?? ''}`, id, clone, source, cloneSource };
    },
    { equal: (a, b) => a.key === b.key && a.source === b.source && a.cloneSource === b.cloneSource },
  );

  /** The refresh generation, and whether the refresh that set it is quiet and background work, for the record it asked about. */
  readonly #generation = signal<{ readonly count: number; readonly quiet: boolean; readonly background: boolean; readonly key: string }>({
    count: 0,
    quiet: false,
    background: false,
    key: '',
  });

  // Spec 0031 §8.3, §13: the page of a record the tab remembers renders it
  // with no request; a stale one renders too, and a read refreshes it, as
  // every refresh does. The snapshot sits under the page's own route, so a
  // create that lands on another route, such as a studio's, finds its own;
  // a clone takes its source from the source's routed page (spec 0031 §3.6).
  /** The record's remembered snapshot, or a clone's source's, with the generation it stands for; `null` when there is none. */
  readonly #snapshot = computed<(TmDetailsRecall & { readonly key: string; readonly generation: number }) | null>(() => {
    const routed = this.#routed();
    const restore = restoreModule;
    // A picker page keeps no page state (spec 0031 §15): the route under its modal is another page's.
    if ((routed.id === null && routed.clone === null) || restore === null || this.#setupOf().picker !== undefined) {
      return null;
    }
    return untracked(() => {
      const url = routed.clone === null ? undefined : this.#urls.details(routed.source.entity, routed.clone);
      const recalled = restore.ɵtmRecallDetailsSnapshot(this.#environment, url);
      return recalled === undefined ? null : { ...recalled, key: routed.key, generation: this.#generation().count };
    });
  });

  // Spec 0031 §11.2: what an open does with the draft its key holds, decided
  // once per routed record, before its read: a create that resumes its draft
  // reads nothing, not even the record it copies. A page whose hatch edits on
  // its own route (spec 0031 §3.7) leaves a record's draft alone: it is that
  // route's, under the same key, and this page has no edit mode to resume.
  /** The routed record's draft, its key and its fate. */
  readonly #draft = computed<TmDetailsDraftFate & { readonly key: string | null; readonly routed: string }>(() => {
    const routed = this.#routed();
    return untracked(() => {
      const key = routed.source.draftKey();
      const mine = key !== null && (routed.id === null || !this.ɵpage().edit);
      const fate = mine ? tmDetailsDraftFate(this.#drafts.load(key), routed) : ({ fate: 'none' } as const);
      return { ...fate, key, routed: routed.key };
    });
  });

  /** The read's request: none for a new record that copies nothing or resumes its draft, or for a record its fresh snapshot shows. */
  readonly #params = computed<TmReadParams<T> | undefined>(() => {
    const routed = this.#routed();
    const generation = this.#generation();
    const snapshot = this.#snapshot();
    const resumes = this.#draft().fate === 'apply';
    if (routed.id === null && (routed.cloneSource === null || resumes)) {
      return undefined;
    }
    // A draft wins for the working copy, and the read still runs for the stamp check (spec 0031 §13).
    if (!resumes && snapshot?.key === routed.key && !snapshot.stale && snapshot.generation === generation.count) {
      return undefined;
    }
    // A refresh's manner applies to the record it asked about; another record's read is the user's own.
    const asked = generation.key === routed.key;
    return { routed, generation: generation.count, quiet: generation.quiet && asked, background: generation.background && asked };
  });

  // Spec 0031 §3.3: one read keyed by the routed record and a refresh
  // generation; a newer key aborts the read in flight, so of fast steps only
  // the last lands, and leaving aborts it with the host.
  /** The read. */
  readonly #read = resource<TmReadResult<T>, TmReadParams<T> | undefined>({
    params: () => this.#params(),
    loader: async ({ params, abortSignal }) => {
      const reader = params.routed.cloneSource ?? params.routed.source;
      return { params, record: await reader.read(abortSignal, params.background ? { background: true } : undefined) };
    },
  });

  /** The record on screen: the routed one, or the one held while the routed one loads. */
  readonly #record = signal<TmDetailsRecordState<T> | null>(null);

  /** The record on screen. */
  readonly record: Signal<TmDetailsRecordState<T> | null> = this.#record.asReadonly();

  /** The read result the record last took, so a result lands once. */
  #adopted: TmReadResult<T> | null = null;

  /** A read failure an edit already answered: the strip showed it, so it never replaces the record afterwards. */
  readonly #superseded = signal<unknown>(undefined);

  /** Whether the latest read failed and nothing has answered the failure yet. */
  readonly #readFailed = computed(() => this.#read.status() === 'error' && this.#read.error() !== this.#superseded());

  /** A refresh that failed under an edit, and the record it failed for. */
  readonly #refreshFailure = signal<{ readonly error: TmApiError; readonly record: TmDetailsRecordState<T> } | null>(null);

  /** Whether the page is gone, so the steps after an await stop there. */
  #destroyed = false;

  /** The layout's component, once loaded. */
  readonly #layout = signal<Type<unknown> | null>(null);

  /** The layout's component, once loaded. */
  readonly layout: Signal<Type<unknown> | null> = this.#layout.asReadonly();

  /** The layout's load failure, if any. */
  readonly #layoutFailure = signal<TmApiError | null>(null);

  /** Counts the layout's loads, so a superseded one is dropped. */
  #layoutRun = 0;

  /** The declaration's rules, once loaded with the layout; every record started after takes them. */
  #rules: TmEntityRules<T> | undefined = undefined;

  /** Whether a write is in flight. */
  readonly #busy = signal(false);

  /** Whether a write is in flight. */
  readonly busy: Signal<boolean> = this.#busy.asReadonly();

  /** Whether a write is in flight, which the record's actions set around theirs. Internal. */
  readonly ɵbusy: WritableSignal<boolean> = this.#busy;

  /** Whether the host itself is navigating, which its leave guard never asks about. */
  readonly #navigating = signal(false);

  /** The navigation that opened the page, which a Cancel's way back to the page it names reads. */
  readonly #opened = this.#navigation();

  /** The error summary of the last failed Save, which the status strip shows; `null` when there is none. */
  readonly summary = signal<TmDetailsSummaryView | null>(null);

  /** A restored draft's notice, until dismissed or the edit ends. */
  readonly #draftNotice = signal<Signal<string> | null>(null);

  /** A child-row link's notice, until dismissed or the record changes. */
  readonly #linkNotice = signal<Signal<string> | null>(null);

  /** The record whose step-up notice was dismissed. */
  readonly #stepUpDismissed = signal<TmDetailsRecordState<T> | null>(null);

  /** The step-up notice: in edit and create mode, while saving needs a recent sign-in. */
  readonly #stepUp = computed(() => {
    const record = this.#record();
    if (record === null || record.mode() === 'view' || this.#stepUpDismissed() === record) {
      return null;
    }
    const securable = record.source.saveSecurable?.() ?? null;
    return securable !== null && this.#permissions.sensitive(securable[0], securable[1]) ? this.#l10n.ɵtext('tm.details.stepUp') : null;
  });

  /**
   * The notice the status strip shows below the error summary, the first of
   * them: a restored draft's, a child-row link's, then the step-up notice;
   * `null` for none.
   */
  readonly notice: Signal<string | null> = computed(() => (this.#draftNotice() ?? this.#linkNotice() ?? this.#stepUp())?.() ?? null);

  /** The page's URL of each routed record, under whose key its snapshot is remembered. */
  readonly #pages = new WeakMap<TmDetailsRecordState<T>, string>();

  /** The server copy each record took from a snapshot, which a landing never remembers again. */
  readonly #recalled = new WeakMap<TmDetailsRecordState<T>, unknown>();

  /** The edit draft each record resumes once its read lands. */
  readonly #resuming = new WeakMap<TmDetailsRecordState<T>, TmDetailsDraft>();

  /** The records whose child-row link has run. */
  readonly #linked = new WeakSet<TmDetailsRecordState<T>>();

  /** The `child` query each record's link last took, so a later link to the same record runs again. */
  readonly #linkValues = new WeakMap<TmDetailsRecordState<T>, string | undefined>();

  /** The records a refresh refused, whose snapshot was forgotten: none is remembered again until a new server copy lands. */
  readonly #refusedRecords = new WeakSet<TmDetailsRecordState<T>>();

  /** The routed record's load being timed, and where its data comes from; `null` once recorded. */
  #loading: { readonly key: string; readonly at: number; readonly source: 'network' | 'stale' } | null = null;

  /** The record's mode; `view` while no record shows. */
  readonly mode: Signal<TmDetailsMode> = computed(() => this.#record()?.mode() ?? 'view');

  /** Whether the record on screen is the routed one, with its data. */
  readonly #shown = computed(() => {
    const record = this.#record();
    return record !== null && record.landed() && record.key === this.#routed().key;
  });

  /** The read's state: `loading`, `ready` or `error`. */
  readonly status: Signal<TmDetailsStatus> = computed(() => {
    const record = this.#record();
    if (this.#layoutFailure() !== null) {
      return 'error';
    }
    if (this.#readFailed()) {
      // A failed read under the edit of a landed record keeps the edit; any other shows the error state.
      return record !== null && record.landed() && record.mode() !== 'view' ? 'ready' : 'error';
    }
    // A failure the edit answered counts as no read: the record stays on screen.
    return !this.reading() && this.#shown() ? 'ready' : 'loading';
  });

  /**
   * Whether Save may run now: in edit or create mode, over a record that has
   * landed, with no write in flight, once the layout and the declaration's
   * rules are in, so never while a failure of theirs shows. Internal.
   */
  readonly ɵsavable: Signal<boolean> = computed(
    // The layout is set only with the rules beside it, and a failed load clears it: without it the form holds the
    // platform's rules alone. A failed read shows no error state here, since a landed record keeps its edit.
    () => this.mode() !== 'view' && this.#record()!.landed() && !this.#busy() && this.#layout() !== null,
  );

  /** The read's failure, while the error state shows. */
  readonly error: Signal<TmApiError | null> = computed(() =>
    this.status() === 'error' ? (this.#layoutFailure() ?? apiErrorOf(this.#read.error())) : null,
  );

  /** A refresh that failed while the record is edited, which the status strip shows; `null` otherwise. */
  readonly refreshFailure: Signal<TmApiError | null> = computed(() => {
    const failure = this.#refreshFailure();
    const record = this.#record();
    return failure !== null && failure.record === record && record.mode() !== 'view' && this.#read.status() === 'error' ? failure.error : null;
  });

  /** Whether a read runs. */
  readonly reading: Signal<boolean> = computed(() => this.#read.isLoading());

  /** Whether the running read shows its progress: not a quiet one. */
  readonly loud: Signal<boolean> = computed(() => this.reading() && this.#params()?.quiet !== true);

  /**
   * Whether a quiet read runs over the record on screen, which leaves every
   * control as it was, Edit included. Internal.
   */
  readonly ɵrereading: Signal<boolean> = computed(() => this.reading() && !this.loud() && this.#shown());

  /** The pager through the search results the page was opened from, once its chunk has loaded; `null` elsewhere. Internal. */
  readonly ɵpaging = signal<TmDetailsPaging | null>(null);

  /**
   * The list the record belongs to: the canonical URL of the search
   * results or list the page was opened from, with its query, else the
   * entity's search page (spec 0031 §12.2). The crumb, the error state's
   * way out and a delete's navigation lead to it. Internal.
   */
  readonly ɵlist: Signal<string> = computed(() => this.ɵpaging()?.list() ?? this.#urls.search(this.source().entity));

  /**
   * The timer of the pager's chunk while the page waits for it, which ends
   * when it lands, fails or takes too long; `false` otherwise. Internal: the
   * frame holds Refresh back meanwhile, so the trailing group appears whole.
   */
  readonly ɵpagerLoading = signal<ReturnType<typeof setTimeout> | false>(false);

  /**
   * Whether a record is held under a running read: a refresh, a step, a
   * stale return, or the pager's read of a page of results, whose progress
   * bar shows.
   */
  readonly holding: Signal<boolean> = computed(() => (this.loud() && this.#record()?.landed() === true) || this.ɵpaging()?.reading() === true);

  /** The entity the page's context is published for: another record of it keeps the context. */
  readonly #publishedEntity = computed(() => this.source().entity);

  /** The context the page published, once its chunk has loaded; `null` before. */
  readonly #context = signal<TmPageContext | null>(null);

  /**
   * The page's actions, as its own context lists them, merged with its page
   * scope's; until it is published, as the route host's context lists them.
   */
  readonly actions: Signal<readonly TmPageAction[]> = computed(() => {
    const own = this.#context();
    const current = this.#contexts.current();
    if (own === null) {
      return current?.actions() ?? [];
    }
    // The registry publishes a view of each context that shares its members, its actions merged.
    // A context another routed one replaced, such as a hatch's, leaves the current one's actions.
    const view = [current, ...this.#contexts.overlays()].find((candidate) => candidate?.state === own.state);
    return (view ?? current)?.actions() ?? [];
  });

  /**
   * The last write that failed for a reason other than its form's, until the
   * next write starts a Save or succeeds, the edit ends or another record
   * shows.
   */
  readonly #writeFailure = signal<TmApiError | null>(null);

  /** The last write that failed for a reason other than its form's, which the page context lists. Internal. */
  readonly ɵwriteFailure: Signal<TmApiError | null> = this.#writeFailure.asReadonly();

  /**
   * Records a write's end, a Save's or a record action's: its failure, as the
   * last write failure the page context lists, or `null` for a success, which
   * clears it. Internal.
   *
   * @param failure - The failure, or `null`.
   */
  ɵwrote(failure: TmApiError | null): void {
    this.#writeFailure.set(failure);
  }

  /** What the polite status region says. */
  readonly #announcement = signal('');

  /** What the polite status region says. */
  readonly announcement: Signal<string> = this.#announcement.asReadonly();

  /** Focuses the Edit button, once the frame renders it. */
  ɵfocusEdit: () => void = () => undefined;

  /** The server copy's display name, as signals of its parts and its text, for the title. */
  readonly #recordName = computed(() => {
    const record = this.#record();
    const entity = record?.entity() as TmJsonObject | undefined;
    return record === null || entity === undefined
      ? null
      : { parts: this.#names.parts(record.source.entity, entity), text: this.#names.of(record.source.entity, entity) };
  });

  /** The routed record's cached display name, for a fresh open and the error state. */
  readonly #cachedName = computed(() => {
    const { id, source } = this.#routed();
    return id === null ? null : { parts: this.#names.labelParts(source.entity, id), text: this.#names.label(source.entity, id) };
  });

  // Spec 0031 §3.3 step 4, §3.2: the title names the displayed record, the
  // held one until the new one lands; a fresh open shows the cached name, or
  // a skeleton; create mode the new-record label; the error state the cached
  // name, else the entity's label.
  /** The header's title. */
  readonly title: Signal<TmDetailsTitle> = computed(() => {
    const source = this.source();
    const record = this.#record();
    const fixed = source.title?.();
    if (fixed !== undefined) {
      return { parts: null, text: fixed };
    }
    if (source.titleKey !== undefined) {
      return { parts: null, text: this.#l10n.ɵtext(source.titleKey)() };
    }
    if (record?.mode() === 'create') {
      const summary = this.#entities.summary(source.entity);
      return { parts: null, text: summary ? this.#l10n.ɵtext(summary.newLabelKey, undefined, summary.labelFallback)() : source.entity };
    }
    const name = this.#recordName();
    if (name !== null && this.status() !== 'error') {
      return { parts: name.parts(), text: name.text() };
    }
    const cached = this.#cachedName();
    const parts = cached?.parts();
    if (parts) {
      return { parts, text: cached!.text() ?? '' };
    }
    return { parts: null, text: this.status() === 'error' ? this.#entities.label(source.entity)() : '' };
  });

  /** Why Edit is disabled for a fact the user can act on, or `null`. */
  readonly editReason: Signal<string | null> = computed(() => {
    const source = this.source();
    return source.can.edit() ? this.#refusal('save', source.editSecurable ?? source.saveSecurable?.() ?? [source.entity, 'Save']) : this.#reason(source);
  });

  /** Why New is disabled for a fact the user can act on, or `null`. */
  readonly createReason: Signal<string | null> = computed(() => {
    const source = this.source();
    return source.can.create() ? null : this.#reason(source);
  });

  /** Registers the page's strings and sets up the host's effects. */
  constructor() {
    this.#l10n.ɵregisterStrings('details', TM_DETAILS_STRINGS_EN);

    // --- The snapshots' and the child-row link's code, and the page context's, loaded beside the first read ---
    void loadRestore().catch(() => undefined);
    void loadContext().catch(() => undefined);

    // --- The page context (spec 0031 §16), registered again as edit mode brings its form and view mode ends it ---
    // Each registration takes the place of the one before, so a page hatch's own context, registered since,
    // stays current over it (spec 0031 §3.7); the one before ends once its successor is in place.
    let published: { readonly lifetime: EnvironmentInjector; readonly entity: string } | null = null;
    inject(DestroyRef).onDestroy(() => published?.lifetime.destroy());
    effect(() => {
      const chunk = contextModule();
      const editing = this.mode() !== 'view';
      // A reused page that shows another entity publishes anew, after the route host's own context;
      // another record of the same entity keeps the context, whose members follow the record.
      const entity = this.#publishedEntity();
      untracked(() => {
        const lifetime = createEnvironmentInjector([], this.#environment);
        const template = this.#template();
        const previous = published?.entity === entity ? this.#context() : null;
        // Until the chunk lands, a minimal context stands for the page from its first change detection, before the
        // route host paints (spec 0026 §9.2), so a visit's readiness waits for the record whether or not the chunk
        // was cached; the full context replaces it.
        if (chunk === null) {
          const eager = this.#eagerContext(template);
          ɵtmPublishDetailsContext(this.#contexts, previous, eager, lifetime);
          this.#context.set(eager);
        } else {
          this.#context.set(chunk.ɵtmDetailsPageContext(this, this.#contexts, lifetime, editing, template, previous));
        }
        published?.lifetime.destroy();
        published = { lifetime, entity };
      });
    });

    // --- The pager follows the routed record, from the state its navigation carries (spec 0031 §12.1) ---
    effect(() => {
      const id = this.#routed().id;
      untracked(() => this.#page(id));
    });

    // --- Each routed record's load is timed from its open (spec 0031 §18) ---
    effect(() => {
      const routed = this.#routed();
      untracked(() => this.#time(routed));
    });

    // --- The record on screen follows the routed one ---
    // A read over a landed record in view mode holds it until the new one
    // lands; with nothing to hold, the routed record starts at once, empty
    // until its read lands. A failed read leaves no record, unless it failed
    // under the edit of a landed one: the error state shows instead.
    effect(() => {
      const routed = this.#routed();
      const read = this.#read.status();
      const failed = this.#layoutFailure() !== null || this.#readFailed();
      untracked(() => {
        const current = this.#record();
        if (failed) {
          if (current !== null && (current.mode() === 'view' || !current.landed())) {
            // A record its own read refused is not remembered: the refusal forgets its snapshot instead.
            this.#replace(null, !(current.key === routed.key && this.#refused()));
          }
          return;
        }
        if (current?.key === routed.key) {
          return;
        }
        // A record the tab remembers shows at once, even while a read refreshes it; another is held meanwhile.
        const remembered = this.#snapshot()?.key === routed.key && this.#draft().fate !== 'apply';
        if (current !== null && current.landed() && current.mode() === 'view' && read === 'loading' && !remembered) {
          return;
        }
        this.#replace(this.#start(routed, routed.cloneSource === null && routed.id === null));
      });
    });

    // --- A read's record lands under its own key ---
    effect(() => {
      const snapshot = this.#read.snapshot();
      if (snapshot.status !== 'resolved' || snapshot.value === undefined || snapshot.value === this.#adopted) {
        return;
      }
      const result = snapshot.value;
      this.#adopted = result;
      untracked(() => this.#land(result));
    });

    // --- A move of the source's `changes` re-reads a landed record in view mode, and rebases an edit (spec 0031 §3.1) ---
    // The first value a source shows is the one its read already reflects;
    // the code that follows later ones loads beside that read, in a chunk of
    // its own, so only a source with `changes` downloads it.
    effect(() => {
      const source = this.source();
      const first = untracked(() => source.changes?.());
      if (source.changes !== undefined) {
        void import('./tm-details-follow').then(
          // A page left before the chunk lands has nothing to follow, and its injector can no longer create the effect.
          (chunk) => {
            if (!this.#destroyed) {
              chunk.ɵtmDetailsFollow(this, source, first, () => this.#routed().key, this.#injector);
            }
          },
          // A chunk that cannot load leaves the page as the read left it, as a source without `changes` is.
          () => undefined,
        );
      }
    });

    // --- A failed read is recorded; a refusal forgets the record's snapshot, so the next return reads it (spec 0031 §13) ---
    effect(() => {
      if (!this.#readFailed()) {
        return;
      }
      untracked(() => {
        const kind = apiErrorOf(this.#read.error()).kind;
        this.#loaded(this.#routed().key, kind === 'not-found' || kind === 'forbidden' ? kind : 'error');
        if (this.#refused() && this.routed) {
          // A record the refusal leaves on screen, under an edit, is not remembered as it leaves.
          const record = this.#record();
          if (record !== null && record.key === this.#routed().key) {
            this.#refusedRecords.add(record);
          }
          const url = this.#environment.get(Router).url;
          void loadRestore().then(
            (chunk) => {
              // The app can be torn down while the chunk loads; its page state is gone with it.
              if (!this.#environment.destroyed) {
                chunk.ɵtmForgetDetailsSnapshot(this.#environment, url);
              }
            },
            () => undefined,
          );
        }
      });
    });

    // --- A record whose entity's shape moved starts again under the new one, once it is in view mode ---
    // A record completes its server copy and builds its form against the descriptor it started under, so a member the
    // new shape adds, such as the name in a language the tenant just added, would have no field and stay locked. An
    // edit keeps its form until it ends; then, or at once in view mode, the landed record starts again.
    effect(() => {
      const descriptor = this.descriptor();
      const record = this.#record();
      if (record !== null && record.descriptor !== descriptor && record.mode() === 'view' && record.landed() && record.entity() !== undefined) {
        untracked(() => this.#reshape(record, descriptor));
      }
    });

    // --- A landing that brings the server's latest copy refreshes the snapshot the tab holds of it ---
    effect(() => {
      const record = this.#record();
      if (record?.entity() !== undefined) {
        untracked(() => {
          // A new server copy ends a refusal's hold: the record may be remembered again.
          this.#refusedRecords.delete(record);
          this.#keep(record, 'land');
        });
      }
    });

    // --- A refresh that fails under an edit keeps the edit and shows in the status strip ---
    effect(() => {
      const failed = this.#readFailed();
      untracked(() => {
        const record = this.#record();
        if (!failed || record === null || !record.landed() || record.mode() === 'view') {
          return;
        }
        const error = this.#read.error();
        this.#superseded.set(error);
        this.#refreshFailure.set({ error: apiErrorOf(error), record });
      });
    });

    // --- A tenant that is gone or unavailable leaves the page ---
    effect(() => {
      const error = this.error();
      if (error?.kind === 'tenant-not-found' || error?.kind === 'tenant-unavailable') {
        untracked(() => void this.#present(error, 'read'));
      }
    });

    // --- The layout, loaded beside the read ---
    effect(() => {
      const layout = this.#setupOf().layout();
      untracked(() => void this.#loadLayout(layout));
    });

    // --- The save flow and the draft writer load as a record enters edit or create mode, so Save starts in the click's frame ---
    effect(() => {
      const record = this.#record();
      if (record === null || record.mode() === 'view') {
        return;
      }
      untracked(() => {
        void ɵtmDetailsSaveLoader.load().catch(() => undefined);
        void import('./tm-details-draft').then(
          (chunk) => {
            if (!this.#gone(record)) {
              chunk.ɵtmDetailsDraftWriter(this.#draftHost(), record);
            }
          },
          () => undefined,
        );
      });
    });

    // --- A restored draft's notice and the last write's failure go with the edit ---
    effect(() => {
      if (this.mode() === 'view') {
        untracked(() => {
          this.#draftNotice.set(null);
          this.#writeFailure.set(null);
        });
      }
    });

    // --- A child-row link runs once its record is ready and its layout has loaded (spec 0031 §14.1) ---
    effect(() => {
      const record = this.#record();
      if (record === null || record.ɵlink() === null || this.status() !== 'ready' || this.#layout() === null || this.#linked.has(record)) {
        return;
      }
      this.#linked.add(record);
      untracked(() => void this.#showChild(record));
    });

    // --- A link to the record already on screen: the `child` query changes while the routed key stays ---
    effect(() => {
      const value = this.#setupOf().child?.();
      untracked(() => {
        const record = this.#record();
        const routed = this.#routed();
        if (record === null || routed.id === null || record.key !== routed.key) {
          return;
        }
        const previous = this.#linkValues.get(record);
        this.#linkValues.set(record, value);
        if (value === undefined || value === previous) {
          return;
        }
        // A malformed value is ignored, as at an open; the run effect takes a new link once the record is ready.
        const link = tmDetailsChildLink(value, record.descriptor, (entity) => this.#keyType(entity));
        if (link !== null) {
          this.#linked.delete(record);
          this.#linkNotice.set(null);
          record.ɵlink.set(link);
        }
      });
    });

    // --- Leaving with unsaved changes asks; a write in flight refuses; the host's own navigations pass (spec 0031 §11.3) ---
    tmLeaveGuard({
      dirty: computed(() => !this.#navigating() && (this.#record()?.dirty() ?? false)),
      busy: computed(() => !this.#navigating() && this.#busy()),
      discard: () => {
        const record = untracked(this.#record);
        if (record !== null) {
          this.#clearDraft(record);
        }
      },
    });

    inject(DestroyRef).onDestroy(() => {
      // --- Leaving remembers the record as it shows, for a return (spec 0031 §13) ---
      const record = this.#record();
      if (record !== null && untracked(this.status) === 'ready' && record.key === untracked(this.#routed).key) {
        this.#keep(record, 'leave');
      }
      this.#destroyed = true;
      this.#layoutRun++;
      record?.dispose();
    });
  }

  /**
   * Applies a restored snapshot's scroll once the layout has rendered,
   * through the restore chunk, which recalled the snapshot. Internal: the
   * frame calls it as the record lands and as each scroller registers.
   *
   * @param record - The record on screen.
   * @param band - The band.
   * @param scrollers - The record's scrollers, by id.
   */
  ɵrestoreScroll(record: TmDetailsRecordState<T>, band: HTMLElement, scrollers: ReadonlyMap<string, HTMLElement>): void {
    restoreModule?.ɵtmRestoreDetailsScroll(record, band, scrollers);
  }

  /**
   * Sets the host up. Internal: the routed host or the source page calls it in its constructor, before anything reads.
   *
   * @param setup - The source, the copied record's source, the layout, and whether the host is routed.
   */
  ɵsetup(setup: TmDetailsSetup<T>): void {
    this.#setup = setup;
  }

  /**
   * Enters edit mode: no copy and no request; focus goes to the first
   * editable field on screen, else to the title, and the mode is announced, unless the entry is quiet. A
   * routed page whose hatch edits on its own route has no edit mode, so it
   * does nothing there.
   *
   * @param options - `quiet` announces nothing and leaves focus where it is.
   */
  edit(options: TmDetailsEditOptions = {}): void {
    const record = this.#record();
    if (record === null || record.mode() !== 'view' || this.status() !== 'ready' || !record.can.edit() || this.ɵpage().edit) {
      return;
    }
    // Spec 0031 §3.4, §4.2: the base is the server copy itself; the first write copies the root.
    record.base.set(record.entity() ?? null);
    record.mode.set('edit');
    // A page that enters edit mode on its own, such as a studio, says nothing and moves no focus.
    if (options.quiet === true) {
      return;
    }
    this.#announce(this.#l10n.ɵtext('tm.details.editing', { name: this.title().text })());
    afterNextRender(
      () => {
        // Focusing a field opens its tab, so only a field on screen takes it: Edit leaves the user on the tab they
        // chose. With none there, such as on a tab the user may not edit, focus goes to the title, since the Edit
        // button that had it is gone.
        const field = [...record.fields().values()].find((candidate) => candidate.editable() && (candidate.shown?.() ?? true));
        if (field !== undefined) {
          field.focus();
        } else {
          this.ɵfocusEdit();
        }
      },
      { injector: this.#injector },
    );
  }

  /**
   * Enters edit mode at the user's press. While a quiet read runs, or its
   * record has yet to land, the edit starts once it has, so that it begins
   * from the fresh record and its stamp; a press whose read failed, whose
   * record or page has gone meanwhile, or that a write has overtaken, is
   * dropped. Internal: the Edit action calls it.
   *
   * @returns Whether the edit started, once it has or was dropped.
   */
  async ɵpressEdit(): Promise<boolean> {
    const record = this.#record();
    if (this.reading() || (this.#read.hasValue() && this.#read.value() !== this.#adopted)) {
      await new Promise<void>((resolve) => {
        // The record lands in the same pass of effects that sees the read end; the promise settles after that pass.
        const watch = effect(
          () => {
            if (!this.reading()) {
              watch.destroy();
              resolve();
            }
          },
          { injector: this.#injector },
        );
        this.#injector.get(DestroyRef).onDestroy(resolve);
      });
    }
    if (!this.#gone(record) && !this.#busy()) {
      this.edit();
    }
    return record?.mode() === 'edit';
  }

  /**
   * Leaves edit mode: asks first when there are changes, then aborts the
   * edit's uploads and drops their staged files, resets the working copy to
   * the base, clears the draft and focuses Edit; a source page with a
   * Cancel URL goes there instead. In create mode it leaves the page
   * instead: Back, else the search page. A picker page leaves its modal in
   * either mode. While Save runs, it refuses.
   *
   * @returns `false` when the user kept editing, or Save is running.
   */
  async cancel(): Promise<boolean> {
    const record = this.#record();
    if (record === null || record.mode() === 'view') {
      return true;
    }
    // Save owns the record while it waits for uploads and writes; a hatch's cancel() then changes nothing.
    if (this.#busy()) {
      return false;
    }
    // Spec 0031 §15: the picker's Cancel closes its modal, asking first while dirty.
    const picker = this.picker;
    if (picker !== null) {
      return picker.cancel();
    }
    if (record.dirty() && !(await this.#discard())) {
      return false;
    }
    // A page left, or a record replaced, while the question was open has nothing left to cancel.
    if (this.#gone(record)) {
      return true;
    }
    // --- The edit's uploads are discarded with it: none finishing later writes into the restored record ---
    record.uploads.cancelAll();
    this.#clearDraft(record);
    // Spec 0031 §3.4, §8.5: the server errors and the summary go with the edit.
    record.errors.set([]);
    this.summary.set(null);
    // The working copy returns to the base, so the page is clean whether it leaves or shows the server copy;
    // an edit's base may carry a resumed draft's older stamp, so view mode shows the server copy itself.
    record.model.set((record.mode() === 'edit' ? record.entity() : undefined) ?? record.base() ?? record.model());
    // The grids' rejected text goes too, or it would show over the restored values in the next edit and hold its Save.
    record.collections().forEach((collection) => collection.reset?.());
    record.form().reset();
    if (record.mode() === 'create') {
      await this.#leave(record);
      return true;
    }
    // A page that edits apart from its record's own page, as a studio does, goes back to that page; the record
    // is clean now, so nothing asks. When the user came from that page, Back returns there, so no second entry
    // of it is left behind; otherwise the page replaces this entry. Should the navigation not happen, the record
    // stays here in view mode.
    const leave = untracked(() => this.#setupOf().cancelUrl?.() ?? null);
    if (leave) {
      const { ɵtmDetailsBack } = await import('./tm-details-back');
      // A user who left while the code loaded is on another page by now, which Cancel leaves alone.
      if (!this.#gone(record) && (await (ɵtmDetailsBack(this.#environment, this.#opened, leave) ?? this.#navigate(leave, { replaceUrl: true })))) {
        return true;
      }
    }
    if (this.#gone(record)) {
      return true;
    }
    this.#leaveClean(record);
    return true;
  }

  /**
   * Saves the record: a clean edit with no upload in flight
   * returns to view mode and sends nothing; otherwise, once the record's
   * uploads have finished and the form passes its checks, one write runs
   * under the busy overlay, whose read-back becomes the server copy, and a
   * create lands on the new record's page. Client and server errors show on
   * their fields and in the summary; a newer version or a deleted record
   * asks what to do; any other failure keeps the edit and shows the error.
   * While a file's upload has failed, nothing is written: the edit stays,
   * and the summary points at the file. A second Save while one runs is
   * refused. A picker page closes with the saved record.
   *
   * @returns `true` once saved and back in view mode, or on the new record's page.
   */
  async save(): Promise<boolean> {
    const record = this.#record();
    if (record === null || !this.ɵsavable()) {
      return false;
    }
    this.#busy.set(true);
    this.#writeFailure.set(null);
    try {
      let chunk: typeof import('./tm-details-save');
      try {
        chunk = await ɵtmLoad(ɵtmDetailsSaveLoader.load);
      } catch (error) {
        // The save flow did not load, as when the network dropped: the edit stays, and the presenter says so.
        void this.#present(error as TmApiError, 'save');
        return false;
      }
      const saved = await chunk.ɵtmDetailsSave(this.#saveHost(), record);
      // --- Spec 0031 §15: the picker's page closes with the server copy ---
      const entity = untracked(record.entity);
      if (saved && !this.#destroyed && entity !== undefined) {
        this.picker?.saved(entity as TmJsonObject);
      }
      return saved;
    } finally {
      if (!this.#destroyed) {
        this.#busy.set(false);
      }
    }
  }

  /**
   * Reads the record again: in view mode the whole record, in edit mode its
   * related rows and extras only; a new record has nothing to read again.
   * After a failed layout load, loads the layout again too; after a module
   * of the layout's that failed to load, a refresh with no options, which is
   * the user's own, loads the document again instead, since the module
   * stays failed for the life of its document, and a refresh with options,
   * or one while the browser is offline, does nothing.
   *
   * @param options - `quiet` shows no progress bar and no busy state; `background` marks the read as background work, which renews no session.
   */
  refresh(options?: TmDetailsRefreshOptions): void {
    if (this.#layoutFailure() !== null) {
      if (!ɵtmRetryInPlace(this.#injector, this.#layoutFailure(), options && false)) {
        return;
      }
      this.#layoutFailure.set(null);
      void this.#loadLayout(untracked(this.#setupOf().layout));
    }
    const routed = untracked(this.#routed);
    if (routed.id === null && untracked(this.#read.status) !== 'error') {
      return;
    }
    this.#generation.update((generation) => ({
      count: generation.count + 1,
      quiet: options?.quiet === true,
      background: options?.background === true,
      key: routed.key,
    }));
  }

  /**
   * Writes the working copy in code, in edit and create mode; the record turns dirty.
   *
   * @param recipe - The next working copy from the current one.
   * @param options - `seed` for a new record's starting values: in create mode the base takes them too.
   * @throws Error in development, in view mode.
   */
  update(recipe: (model: T) => T, options?: TmDetailsUpdateOptions): void {
    const record = this.#record();
    if (record === null || record.mode() === 'view') {
      if (typeof ngDevMode !== 'undefined' && ngDevMode) {
        throw new Error('A details record takes update() in edit and create mode only: call edit() first.');
      }
      return;
    }
    record.model.update(recipe);
    if (options?.seed === true && record.mode() === 'create') {
      record.base.set(untracked(record.model));
    }
  }

  /** Dismisses the notice the status strip shows; the next one, if any, shows in its place. */
  dismissNotice(): void {
    if (untracked(this.#draftNotice) !== null) {
      this.#draftNotice.set(null);
    } else if (untracked(this.#linkNotice) !== null) {
      this.#linkNotice.set(null);
    } else {
      this.#stepUpDismissed.set(untracked(this.#record));
    }
  }

  /**
   * Starts the routed record: a new record's model, or `{}` until its read
   * lands or its draft resumes. A draft the open resumes sets the tabs
   * before the layout renders; a remembered snapshot lands at once.
   *
   * @param routed - The routed record.
   * @param landed - Whether its data is in hand: a new record that copies nothing.
   * @returns The record.
   */
  #start(routed: TmRouted<T>, landed: boolean): TmDetailsRecordState<T> {
    const descriptor = untracked(this.descriptor);
    // --- The draft its key holds: resumed, or deleted when it belongs to another create (spec 0031 §11.2) ---
    const fate = untracked(this.#draft);
    const draft = fate.routed === routed.key && fate.fate === 'apply' ? fate.draft : null;
    if (fate.routed === routed.key && fate.fate === 'discard' && fate.key !== null) {
      this.#drafts.clear(fate.key);
    }
    const fresh = landed && draft === null;
    const picker = this.picker;
    // Spec 0031 §15: a picker's new record starts from the defaults, then the text the user typed.
    const defaults = routed.id === null && fresh ? tmDetailsCreateModel(descriptor) : null;
    const model = (defaults === null ? {} : (picker?.seed(defaults) ?? defaults)) as T;
    const record = new TmDetailsRecordState<T>({
      key: routed.key,
      id: routed.id,
      mode: routed.id === null ? 'create' : 'view',
      model,
      landed: fresh,
      source: routed.source,
      descriptor,
      host: this,
      parent: this.#injector,
      entities: this.#entities,
      rules: this.#rules,
      gridPrefix: picker?.gridPrefix,
      hatch: untracked(this.ɵpage).hatch,
    });
    if (routed.id === null) {
      record.base.set(model);
    }
    if (routed.id !== null) {
      if (this.routed) {
        // The snapshot sits under the page's URL as it opened: the navigation's own while it runs.
        const router = this.#environment.get(Router);
        const opening = router.currentNavigation()?.finalUrl;
        this.#pages.set(record, opening === undefined ? router.url : router.serializeUrl(opening));
      }
      // --- The child row a link names (spec 0031 §14.1); a malformed value is ignored ---
      const value = untracked(() => this.#setupOf().child?.());
      this.#linkValues.set(record, value);
      record.ɵlink.set(tmDetailsChildLink(value, descriptor, (entity) => this.#keyType(entity)));
    }
    if (draft !== null) {
      // --- A resumed draft wins over a snapshot: an edit's lands with its read, a create's at once ---
      record.view.tabs.set(draft.tabs ?? {});
      if (routed.id === null) {
        void this.#resume(record, draft, null);
      } else {
        this.#resuming.set(record, draft);
        // Beside the read, so the draft is at hand as it lands; #resume says so if it cannot load.
        void ɵtmDetailsResumeLoader.load().catch(() => undefined);
      }
      return record;
    }
    // --- A clone's source the tab remembers is copied at once, with no read; a stale one is read again ---
    const restored = untracked(this.#snapshot);
    if (routed.id === null) {
      if (restored?.key === routed.key && !restored.stale) {
        const source = restored.snapshot.entity;
        this.#remember(routed.source.entity, { entity: source as T, related: restored.snapshot.related, extras: restored.snapshot.extras });
        record.start(tmDetailsCloneStrip(source, descriptor, (entity) => this.#entities.get(entity)) as T);
      }
      return record;
    }
    // --- A remembered snapshot lands at once, with no read; a create's saved copy says so and focuses Edit ---
    if (restored?.key === routed.key) {
      const { entity, related, extras, scroll } = restored.snapshot;
      const saved = { entity: entity as T, related, extras };
      this.#remember(routed.source.entity, saved);
      record.land(saved);
      this.#recalled.set(record, untracked(record.entity));
      record.view.tabs.set(restored.snapshot.tabs);
      record.view.cards.set(restored.snapshot.cards);
      // The scroll applies once each scroller renders, and is what a leave without scrolling remembers again.
      scrollTo(record.view, scroll);
      // The save's own navigation says so; a later Back or Forward to the entry, which restores its state, does not.
      const navigation = this.#navigation();
      if (navigation?.trigger === 'imperative' && navigation.extras.state?.['tmSaved'] === true) {
        // A source page may say it in its own words, such as the report studio's "Report saved." (spec 0034 §12.9).
        this.#announce(this.#setupOf().saved?.() ?? this.#l10n.ɵtext('tm.details.saved')());
        this.#afterRender(() => this.ɵfocusEdit());
      }
    }
    return record;
  }

  /**
   * Starts a landed record in view mode again under its entity's current
   * descriptor: its server copy, related rows and extras land on the new
   * record, which keeps the page's URL, tabs, cards and scroll.
   *
   * @param record - The record on screen.
   * @param descriptor - The entity's current descriptor.
   */
  #reshape(record: TmDetailsRecordState<T>, descriptor: TmEntityDescriptor): void {
    const next = new TmDetailsRecordState<T>({
      key: record.key,
      id: untracked(record.id),
      mode: 'view',
      model: {} as T,
      landed: false,
      source: record.source,
      descriptor,
      host: this,
      parent: this.#injector,
      entities: this.#entities,
      rules: this.#rules,
      gridPrefix: record.ɵgridPrefix,
      hatch: untracked(this.ɵpage).hatch,
    });
    // The page's URL and the child-row link the record already answered carry over, so neither is acted on again.
    const page = this.#pages.get(record);
    if (page !== undefined) {
      this.#pages.set(next, page);
    }
    this.#linkValues.set(next, this.#linkValues.get(record));
    next.land({ entity: untracked(record.entity) as T, related: record.ɵrelatedRows(), extras: untracked(record.extras) });
    next.view.tabs.set(untracked(record.view.tabs));
    next.view.cards.set(untracked(record.view.cards));
    scrollTo(next.view, record.view.scroll);
    this.#replace(next);
  }

  /**
   * Lands a read's record: on the record on screen when it is the same one,
   * otherwise on a new record that replaces the held one. A copied record
   * becomes the new record's stripped copy.
   *
   * @param result - The read's result.
   */
  #land(result: TmReadResult<T>): void {
    const { routed } = result.params;
    this.#remember(routed.cloneSource?.entity ?? routed.source.entity, result.record);
    let record = this.#record();
    if (record?.key !== routed.key) {
      record = this.#start(routed, false);
      this.#replace(record);
    }
    this.#loaded(routed.key, 'ok');
    if (routed.cloneSource !== null) {
      // The copy starts the new record once: a later read of the source never replaces its edits.
      if (record.landed()) {
        return;
      }
      const descriptor = untracked(this.descriptor);
      const copy = tmDetailsCloneStrip(result.record.entity as TmJsonObject, descriptor, (entity) => this.#entities.get(entity));
      record.start(copy as T);
      return;
    }
    // --- An edit draft resumes over the fresh read, which lands with it (spec 0031 §11.2) ---
    const draft = this.#resuming.get(record);
    if (draft !== undefined) {
      this.#resuming.delete(record);
      void this.#resume(record, draft, result.record);
      return;
    }
    record.land(result.record);
  }

  /**
   * Puts a record on screen and ends the one before, which is remembered
   * for a return as it leaves.
   *
   * @param record - The record, or `null` for none.
   * @param keep - Whether the record before is remembered; `false` when its own read refused it.
   */
  #replace(record: TmDetailsRecordState<T> | null, keep = true): void {
    const previous = this.#record();
    if (previous !== null && keep) {
      this.#keep(previous, 'leave');
    }
    this.#record.set(record);
    this.#linkNotice.set(null);
    this.#draftNotice.set(null);
    // The last write's failure was the record before's.
    this.#writeFailure.set(null);
    previous?.dispose();
  }

  /**
   * Resumes a draft once the chunk that does so has loaded. If it cannot load,
   * the record opens without it and the notice says so; the draft stays for a
   * later open, so nothing of this record is kept as a draft.
   *
   * @param record - The record.
   * @param draft - The draft.
   * @param fresh - The fresh read of an edited record; `null` for a create.
   */
  async #resume(record: TmDetailsRecordState<T>, draft: TmDetailsDraft, fresh: TmDetailsRecord<T> | null): Promise<void> {
    let chunk: typeof import('./tm-details-resume');
    try {
      chunk = await ɵtmDetailsResumeLoader.load();
    } catch {
      if (!this.#gone(record)) {
        record.ɵdraftUnopened = true;
        this.#draftNotice.set(this.#l10n.ɵtext('tm.details.draftFailed'));
        if (fresh === null) {
          record.start(tmDetailsCreateModel(record.descriptor) as T);
        } else {
          record.land(fresh);
        }
      }
      return;
    }
    if (!this.#gone(record)) {
      await chunk.ɵtmDetailsRestoreDraft(this.#draftHost(), record, draft, fresh);
    }
  }

  /**
   * Remembers a record's snapshot through the restore chunk: as it leaves,
   * or as a landing brings the server's latest copy of a record the tab
   * already remembers. Only a routed page's stored records are remembered,
   * once landed, and never one that is gone.
   *
   * @param record - The record.
   * @param on - Whether the page leaves it or a landing refreshed it.
   */
  #keep(record: TmDetailsRecordState<T>, on: 'leave' | 'land'): void {
    const url = this.#pages.get(record);
    const entity = untracked(record.entity);
    if (
      url === undefined ||
      entity === undefined ||
      record.ɵgone ||
      this.#refusedRecords.has(record) ||
      !untracked(record.landed) ||
      (on === 'land' && this.#recalled.get(record) === entity)
    ) {
      return;
    }
    const remember = (chunk: typeof import('./tm-details-restore')): void => {
      // A leave that waited on the chunk can outlive the app (a torn-down app or test); its page state is gone with it.
      if (!this.#environment.destroyed) {
        chunk.ɵtmRememberDetailsSnapshot(this.#environment, url, record, on);
      }
    };
    if (restoreModule !== null) {
      remember(restoreModule);
    } else if (on === 'leave') {
      void loadRestore().then(remember, () => undefined);
    }
  }

  /**
   * Starts timing the routed record's load: at once from a fresh snapshot,
   * else until its read lands or fails.
   *
   * @param routed - The routed record.
   */
  #time(routed: TmRouted<T>): void {
    this.#loading = null;
    if (routed.id === null && routed.cloneSource === null) {
      return;
    }
    const snapshot = this.#draft().fate === 'apply' ? null : this.#snapshot();
    if (snapshot?.key === routed.key && !snapshot.stale) {
      this.#injector.get(TmTelemetry).timing('tm.details.load', 0, { source: 'state', outcome: 'ok' });
      return;
    }
    this.#loading = { key: routed.key, at: performance.now(), source: snapshot?.key === routed.key ? 'stale' : 'network' };
  }

  /**
   * Records the routed record's load once its read has answered.
   *
   * @param key - The record's key.
   * @param outcome - How the read ended.
   */
  #loaded(key: string, outcome: 'ok' | 'not-found' | 'forbidden' | 'error'): void {
    const loading = this.#loading;
    if (loading?.key === key) {
      this.#loading = null;
      this.#injector.get(TmTelemetry).timing('tm.details.load', performance.now() - loading.at, { source: loading.source, outcome });
    }
  }

  /**
   * Whether the latest read failed with `forbidden` or `not-found`, which forgets the record's snapshot.
   *
   * @returns Whether it did.
   */
  #refused(): boolean {
    if (untracked(this.#read.status) !== 'error') {
      return false;
    }
    const kind = apiErrorOf(untracked(this.#read.error)).kind;
    return kind === 'not-found' || kind === 'forbidden';
  }

  /**
   * The key type of an entity, for a child row's id.
   *
   * @param entity - The entity's name.
   * @returns Its key type, or `undefined` for an entity the metadata lacks.
   */
  #keyType(entity: string): 'int' | 'long' | undefined {
    try {
      return untracked(() => this.#entities.get(entity)).key.type;
    } catch {
      return undefined;
    }
  }

  /**
   * Shows the child row a link names, through the restore chunk.
   *
   * @param record - The record.
   */
  async #showChild(record: TmDetailsRecordState<T>): Promise<void> {
    const chunk = await loadRestore().catch(() => null);
    if (chunk === null || this.#gone(record)) {
      return;
    }
    await chunk.ɵtmDetailsShowChild(this.#linkHost(record), record);
  }

  /**
   * What the draft's writer and restore read from the host and ask of it.
   *
   * @returns The draft host.
   */
  #draftHost(): TmDetailsDraftHost {
    return {
      injector: this.#environment,
      clonedFrom: untracked(this.#routed).clone,
      current: () => untracked(this.#record) as TmDetailsRecordState<unknown> | null,
      notice: (text) => this.#draftNotice.set(text),
    };
  }

  /**
   * What the child-row link reads from the host and asks of it.
   *
   * @param record - The record the link shows a row of.
   * @returns The link host.
   */
  #linkHost(record: TmDetailsRecordState<T>): TmDetailsLinkHost {
    return {
      injector: this.#environment,
      live: () => !this.#destroyed && untracked(this.#record) === record,
      hatch: untracked(() => this.#setupOf().hatch?.() ?? false),
      announce: (message) => this.#announce(message),
      notice: (text) => this.#linkNotice.set(text),
      clear: () => this.#clearChild(),
    };
  }

  /**
   * Removes `child` from the page's URL, replacing its history entry and
   * keeping its state, as the host's own navigation, which moves no focus.
   *
   * @returns Whether the navigation succeeded.
   */
  #clearChild(): Promise<boolean> {
    const router = this.#environment.get(Router);
    const tree = router.parseUrl(router.url);
    if (this.#destroyed || tree.queryParams['child'] === undefined) {
      return Promise.resolve(true);
    }
    tree.queryParams = Object.fromEntries(Object.entries(tree.queryParams).filter(([name]) => name !== 'child'));
    const state = router.lastSuccessfulNavigation()?.extras.state;
    return this.#navigate(router.serializeUrl(tree), { replaceUrl: true, state: { ...state, tmPageFocus: false } });
  }

  /**
   * Feeds the display names with a read's or a save's record and related rows.
   *
   * @param entity - The record's entity.
   * @param record - The record.
   */
  #remember(entity: string, record: TmDetailsRecord<T>): void {
    this.#names.rememberRelated(record.related ?? {});
    this.#names.remember(entity, [record.entity as TmJsonObject]);
  }

  /**
   * Loads the layout's component and, beside it, the declaration's rules:
   * the layout renders once both are in hand, after the record on screen
   * has taken the rules, and a failure of either is the layout's.
   *
   * @param layout - The component, or its loader.
   */
  async #loadLayout(layout: TmLazyComponent | Type<unknown>): Promise<void> {
    const run = ++this.#layoutRun;
    const rulesLoader = untracked(this.descriptor).declaration['validate'] as
      | (() => Promise<TmEntityRules<T> | { readonly default: TmEntityRules<T> }>)
      | undefined;
    const component = reflectComponentType(layout as Type<unknown>) && (layout as Type<unknown>);
    // With no rules to wait for, a component renders at once.
    if (component !== null && rulesLoader === undefined) {
      this.#layout.set(component);
      return;
    }
    try {
      const [loaded, rules] = await Promise.all([component ?? (layout as TmLazyComponent)(), rulesLoader?.()]);
      if (run === this.#layoutRun) {
        const own = typeof rules === 'function' ? rules : rules?.default;
        // A loader that answers without rules failed too: the form must not render as if they had passed.
        if (rulesLoader && typeof own !== 'function') {
          throw new Error('No rules loaded.');
        }
        this.#rules = own;
        if (own) {
          this.#record()?.ɵrules(own);
        }
        this.#layout.set(typeof loaded === 'function' ? loaded : loaded.default);
      }
    } catch (error: unknown) {
      if (run === this.#layoutRun) {
        // A failed layout load, as an error the page's error state describes; it
        // keeps what the load rejected with as its message, by which a refresh
        // tells a module that failed to load from any other failure. Only a lost
        // module is the connection's doing; anything else, such as a module with
        // no rules in it, is the app's own fault, and telemetry hears of it.
        const fault = ɵtmRetryInPlace(this.#injector, error, false);
        if (fault) {
          this.#injector.get(TmTelemetry).error(error, { where: 'tm-details-layout' });
        }
        // A layout from before the failure goes, so that Save waits for the next load too.
        this.#layout.set(null);
        this.#layoutFailure.set(new TmApiError({ kind: fault ? 'server' : 'offline', code: 'layout-not-loaded', message: String(error) }));
        // With no update to blame, the recovery reload, a workaround for a Chromium bug (@tellma/core's
        // boot/tm-script-recovery.ts); never under a picker, whose page beneath may hold a draft.
        void ɵtmChunkFailure(this.#injector, error, !this.picker && 'lazy');
      }
    }
  }

  /**
   * Why the record's own `permissions` extra refuses an ability:
   * `outside-filter` names the securable's permission; any other reason is
   * a server code, read as its resource, the code with `.` as `_`.
   *
   * @param ability - The ability, such as `save`.
   * @param securable - The securable an `outside-filter` refusal names.
   * @returns The reason, or `null` when the record refuses nothing of it.
   */
  #refusal(ability: string, [resource, action]: TmSecurableRef): string | null {
    const refusal = this.#record()?.refused()[ability];
    if (refusal === undefined) {
      return null;
    }
    // Any other reason is a server code, such as `Schedules.BuiltInImmutable`, whose resource is the code with `.` as `_` (spec 0024 §7.5).
    return refusal === 'outside-filter'
      ? this.#l10n.ɵtext('tm.details.outsideFilter', { permission: this.#permissions.label(resource, action)() })()
      : this.#injector.get(TmServerText).message(refusal.replaceAll('.', '_'))();
  }

  /**
   * Why an ability the source refuses is refused: an entity's from its
   * permissions; a settings source's from the tenant's state, else the
   * permission Edit names.
   *
   * @param source - The source.
   * @returns The reason, or `null` for a transient cause.
   */
  #reason(source: TmDetailsSource<T>): string | null {
    if (source.kind === 'details') {
      return this.#permissions.disabledReason(source.entity, 'save')();
    }
    // Spec 0031 §10.1: a source page fills the same strings itself.
    const launch = this.#injector.get(TmLaunchCache);
    const state = launch.docs.tenant()?.state;
    if (state === 'ReadOnly' || state === 'Frozen') {
      const names = launch.docs.settings()?.names;
      const tenant = names?.[this.#l10n.contentSlot() - 1] ?? names?.[0] ?? '';
      return this.#l10n.ɵtext(state === 'Frozen' ? 'tm.entity.tenantFrozen' : 'tm.entity.tenantReadOnly', { tenant })();
    }
    const securable = source.editSecurable ?? source.saveSecurable?.();
    return securable
      ? this.#l10n.ɵtext('tm.entity.permissionNeeded', { permission: this.#permissions.label(securable[0], securable[1])() })()
      : null;
  }

  /**
   * Asks whether to discard the changes.
   *
   * @returns Whether the user chose to discard them; `false` when the question could not load, which the presenter says.
   */
  #discard(): Promise<boolean> {
    return this.#injector
      .get(TmDetailsDialogs)
      .ɵdiscard()
      .catch((error: TmApiError) => {
        void this.#present(error, 'action');
        return false;
      });
  }

  /**
   * What the save flow reads from the host and asks of it.
   *
   * @returns The save host.
   */
  #saveHost(): TmDetailsSaveHost<T> {
    const picker = this.picker;
    return {
      injector: this.#environment,
      routed: this.routed,
      cloning: untracked(this.#routed).clone !== null,
      summary: this.summary,
      destroyed: () => this.#destroyed,
      current: () => untracked(this.#record),
      announce: (message) => this.#announce(message),
      focusEdit: () => this.#afterRender(() => this.ɵfocusEdit()),
      clearDraft: (record) => this.#clearDraft(record),
      remember: (entity, record) => this.#remember(entity, record),
      present: (error, more) => void this.#present(error, 'save', more),
      navigate: (url, extras) => this.#navigate(url, extras),
      leaveClean: (record) => this.#leaveClean(record),
      save: () => this.save(),
      ...(picker !== null && { gone: () => picker.gone() }),
    };
  }

  /**
   * The page context's route template, such as `/:t/customers/:id`: the
   * picker's `picker:details`, else the route the page opens on as the
   * route table names it, else the route host's.
   *
   * @returns The template.
   */
  #template(): string {
    if (this.picker !== null) {
      return 'picker:details';
    }
    const router = this.#environment.get(Router);
    // The page's URL as it opens: the navigation's own while it runs.
    const opening = router.currentNavigation()?.finalUrl;
    const url = opening === undefined ? router.url : router.serializeUrl(opening);
    return this.#urls.describe(url)?.template ?? untracked(this.#contexts.current)?.routeTemplate ?? '';
  }

  /**
   * The context that stands for the page until the context's chunk lands:
   * what the page is, its title, status and state, with no errors or
   * actions of its own.
   *
   * @param template - The route template.
   * @returns The context, not yet registered.
   */
  #eagerContext(template: string): TmPageContext {
    const source = untracked(this.source);
    const settings = source.kind === 'settings';
    return {
      kind: source.kind,
      ...(!settings && { entity: source.entity }),
      routeTemplate: template,
      ...(this.picker !== null && { overlay: true }),
      title: computed(() => this.title().text),
      status: this.status,
      state: computed(() => ({
        ...(settings ? { category: source.category?.() ?? '' } : { id: this.#record()?.id() ?? source.id() }),
        mode: this.mode(),
        dirty: this.#record()?.dirty() ?? false,
      })),
      errors: computed(() => []),
      actions: computed(() => []),
    };
  }

  /**
   * The navigation that opened the routed record: still current while the
   * route activates, the last one after.
   *
   * @returns The navigation, or `null` before the first.
   */
  #navigation(): Navigation | null {
    const router = this.#environment.get(Router);
    return router.currentNavigation() ?? router.lastSuccessfulNavigation();
  }

  /**
   * Follows the routed record into the pager, from the state its navigation
   * carries: a search page's open and the pager's own steps set `tmFrom`
   * and `tmPage`. The pager's chunk loads with the first
   * record that carries them; a picker page, a source page and a page under
   * the compact header page through nothing.
   *
   * @param id - The routed record's id; `null` in create mode.
   */
  #page(id: TmId | null): void {
    // Spec 0031 §5.4: the compact header has no pager, so the host builds no paging source.
    if (!this.routed || this.picker !== null || untracked(this.ɵpage).compact) {
      return;
    }
    const state = this.#navigation()?.extras.state;
    const from = typeof state?.['tmFrom'] === 'string' ? state['tmFrom'] : null;
    const page = typeof state?.['tmPage'] === 'number' ? state['tmPage'] : null;
    const paging = this.ɵpaging();
    if (paging !== null) {
      paging.sync(id, from, page);
      return;
    }
    if (from === null || this.ɵpagerLoading()) {
      return;
    }
    // A load that fails or hangs leaves the pager's slot empty and gives Refresh back; the next record that carries
    // a source tries again, and a load that lands late still brings the pager. Each load ends its own wait alone, once:
    // one that fails after its time must not end the next one's.
    const settle = (): void => {
      clearTimeout(timer);
      if (this.ɵpagerLoading() === timer) {
        this.ɵpagerLoading.set(false);
      }
    };
    const timer = setTimeout(settle, PAGER_WAIT_MS);
    this.ɵpagerLoading.set(timer);
    ɵtmDetailsPagingLoader.load().then((chunk) => {
      // Of two loads, a hung one and the next record's, the first to land makes the pager.
      if (!this.#destroyed && this.ɵpaging() === null) {
        this.ɵpaging.set(
          runInInjectionContext(
            this.#injector,
            () =>
              new chunk.TmDetailsPaging({
                descriptor: this.descriptor,
                mode: this.mode,
                status: this.status,
                title: computed(() => this.title().text),
                shown: computed(() => this.#record()?.id() ?? null),
                announce: (message) => this.#announce(message),
                navigate: (url, extras) => this.#navigate(url, extras),
              }),
          ),
        );
        // The pager is in, whichever load brought it: no other is waited for.
        this.ɵpagerLoading.set(false);
        // The record routed now, which a step may have moved while the chunk loaded.
        this.#page(untracked(this.#routed).id);
      }
      settle();
    }, settle);
  }

  /**
   * Navigates as the host's own navigation, which its leave guard never asks
   * about: after a create's save, and Discard changes on a deleted record.
   *
   * @param url - The app URL.
   * @param extras - Whether the URL replaces the current one, and the navigation's state.
   * @returns Whether the navigation succeeded.
   */
  async #navigate(url: string, extras: { readonly replaceUrl: boolean; readonly state?: Readonly<Record<string, unknown>> }): Promise<boolean> {
    this.#navigating.set(true);
    try {
      return await this.#environment.get(Router).navigateByUrl(url, extras);
    } finally {
      if (!this.#destroyed) {
        this.#navigating.set(false);
      }
    }
  }

  /**
   * Leaves a new record's page: Back when the app opened another page
   * before it, else the entity's search page.
   *
   * @param record - The new record.
   */
  async #leave(record: TmDetailsRecordState<T>): Promise<void> {
    const location = this.#environment.get(Location);
    // The router numbers its navigations in the history state; the app's first one is 1.
    const state = location.getState() as { readonly navigationId?: number } | null;
    if ((state?.navigationId ?? 1) > 1) {
      location.back();
      return;
    }
    await this.#environment.get(Router).navigateByUrl(this.#urls.search(record.source.entity));
  }

  /**
   * Whether the page is gone, or shows another record, so a step after an await stops there.
   *
   * @param record - The record the step began with.
   * @returns Whether it did.
   */
  #gone(record: TmDetailsRecordState<T> | null): boolean {
    return this.#destroyed || this.#record() !== record;
  }

  /**
   * Leaves an edit whose working copy holds no changes: back to view mode, sending nothing, with focus on Edit.
   *
   * @param record - The record.
   */
  #leaveClean(record: TmDetailsRecordState<T>): void {
    record.base.set(null);
    record.mode.set('view');
    this.#afterRender(() => this.ɵfocusEdit());
  }

  /**
   * Clears the record's draft, unless it is an earlier one that could not be opened.
   *
   * @param record - The record.
   */
  #clearDraft(record: TmDetailsRecordState<T>): void {
    const key = untracked(record.source.draftKey);
    if (key !== null && !record.ɵdraftUnopened) {
      this.#drafts.clear(key);
    }
    // A restored "write in flight" mark ends with the edit: the next edit's draft starts unmarked.
    record.ɵdraft?.reset();
  }

  /**
   * Shows an error through the error presenter, loaded on first use.
   *
   * @param error - The error.
   * @param kind - What failed.
   * @param more - Whether a create failed, and what Try again runs, when the dialog offers it.
   */
  async #present(error: TmApiError, kind: 'read' | 'save' | 'action', more?: { readonly create?: boolean; readonly retry?: () => void }): Promise<void> {
    if (kind === 'save') {
      // Spec 0031 §16: the page context lists the last write's failure, with its trace id.
      this.ɵwrote(error);
    }
    await tmPresentError(this.#environment, error, { kind, entity: untracked(this.source).entity, ...more });
  }

  /**
   * Says something in the polite status region.
   *
   * @param message - What to say.
   */
  #announce(message: string): void {
    // A repeated message is announced again: the region empties first.
    this.#announcement.set('');
    queueMicrotask(() => this.#announcement.set(message));
  }

  /**
   * Runs work once the next render has finished.
   *
   * @param work - The work.
   */
  #afterRender(work: () => void): void {
    afterNextRender(work, { injector: this.#injector });
  }

  /**
   * The setup.
   *
   * @returns The setup.
   * @throws Error before the host has given it.
   */
  #setupOf(): TmDetailsSetup<T> {
    if (this.#setup === null) {
      throw new Error('A details page read its setup before its host gave it.');
    }
    return this.#setup;
  }
}
