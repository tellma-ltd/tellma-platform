// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import {
  ChangeDetectionStrategy,
  Component,
  computed,
  createEnvironmentInjector,
  DestroyRef,
  effect,
  ElementRef,
  EnvironmentInjector,
  inject,
  Injector,
  linkedSignal,
  signal,
  type Signal,
  type TemplateRef,
  untracked,
  viewChild,
  type WritableSignal,
} from '@angular/core';
import {
  type TmContextError,
  TmEntities,
  type TmJson,
  type TmJsonObject,
  TmLaunchCache,
  TmLocalization,
  TmPageActions,
  type TmPageActionInput,
  TmPageContexts,
  TmPermissions,
  type TmProblemError,
  type TmReportKind,
  type TmReportParameter,
  TmServerText,
  TmTelemetry,
} from '@tellma/core';
import { TmEntityActions } from '@tellma/core/entity';
import { injectTmQueryexDraft, type TmQueryexDraft, type TmQxClause, type TmQxDiagnostic, type TmQxParameter } from '@tellma/core/expression-editor';
import { ɵinjectTmReportVisible, type TmReportOverlay } from '@tellma/core/reports';
import { TmBadge } from '@tellma/core-ui/badge';
import { TmIconRegistry } from '@tellma/core-ui/icon';
import { TmMenu, TmMenuTrigger, type TmMenuEntry } from '@tellma/core-ui/menu';
import RefreshCw from 'lucide/dist/esm/icons/refresh-cw.mjs';
import Share2 from 'lucide/dist/esm/icons/share-2.mjs';

import { ɵtmStudioWritten, ɵTM_STUDIO_BLOCKS } from './tm-studio-model';
import {
  ɵtmStudioJoin,
  ɵtmStudioLocate,
  ɵtmStudioNames,
  ɵtmStudioOverlay,
  ɵtmStudioQuery,
  ɵtmStudioRules,
  ɵtmStudioUnjoin,
  type ɵTmStudioJoinedClause,
  type ɵTmStudioProblem,
  type ɵTmStudioSchema,
} from './tm-studio-rules';
import { type ɵTmStudioCard, type ɵTmStudioChecks, type ɵTmStudioShown, ɵTmStudioState } from './tm-studio-state';

// The studio's checks (spec 0034 §12.4, §12.7, §12.8, §12.9, §13), in a
// chunk of their own: the structural rules and the lexer on every
// keystroke; one shared Queryex draft over every expression, each span
// mapped back to its term; a preview's and a save's 422 mapped by pointer;
// the parameter cards' inferred types; the preview run 600 ms after an edit
// leaves it stale while Auto-preview is on, and the overlay that re-renders
// a presentation edit with no request; the page context with the Preview
// and Share actions; and the registered fields a save's errors focus.

/** How long the preview waits after the last query edit before it runs, in milliseconds. */
const PREVIEW_DELAY_MS = 600;

/** How long a problem's source may take to show, such as an item editor's chunk, in milliseconds. */
const REVEAL_WAIT_MS = 2_000;

/** How often a problem's source is looked for while it shows. */
const REVEAL_STEP_MS = 50;

/** The operations the stored reports' Share stands for. */
type TmShareOperation = 'action:share' | 'action:publish';

/** The sections in the panel's order, which the problems list follows. */
const SECTIONS = [
  'general',
  'parameters',
  'filter',
  'chartType',
  'columns',
  'rows',
  'attributes',
  'pivotColumns',
  'dimensions',
  'measures',
  'measure',
  'options',
  'having',
  'orderBy',
  'top',
  'drillColumns',
] as const;

/** The item editor's field a term's member is edited in. */
const ITEM_FIELDS: Readonly<Record<string, string>> = {
  expr: 'expression',
  path: 'expression',
  display: 'display',
  format: 'display',
  order: 'order',
  expand: 'expand',
  tree: 'tree',
};

/** The parameter card's field a parameter's member is edited in. */
const CARD_FIELDS: Readonly<Record<string, string>> = {
  type: 'type',
  required: 'required',
  default: 'default',
  display: 'display',
  format: 'display',
  entity: 'entity',
};

/** The glyphs the studio's page actions draw that the app may not have registered. */
const ICONS = { 'refresh-cw': RefreshCw, 'share-2': Share2 };

/**
 * The message key of a problem's code: a Queryex code's under `Queryex_`,
 * any other with its dots as underscores.
 *
 * @param code - The code.
 * @returns The key.
 */
function messageKey(code: string): string {
  return code.startsWith('QX') ? `Queryex_${code}` : code.replaceAll('.', '_');
}

/**
 * A JSON value as an object, or `null`.
 *
 * @param value - The value.
 * @returns The object, or `null`.
 */
function objectOf(value: unknown): TmJsonObject | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as TmJsonObject) : null;
}

/**
 * The studio's checks. It draws nothing itself: the top row renders its
 * problems badge. Internal.
 */
@Component({
  selector: 'tm-studio-checks',
  imports: [TmBadge, TmMenu, TmMenuTrigger],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-studio-checks' },
  template: `
    <!-- The problems badge: an error badge whose menu lists each problem by section; an item focuses its source. -->
    <ng-template #badge>
      <button type="button" class="tm-studio-checks__badge" [tmMenuTriggerFor]="list" [attr.aria-label]="label()">
        <tm-badge tone="error" dot>{{ label() }}</tm-badge>
      </button>
      <tm-menu #list [items]="entries()" [aria-label]="label()" />
    </ng-template>
  `,
  styles: `
    :host {
      display: none;
    }

    .tm-studio-checks__badge {
      display: inline-flex;
      margin-inline-start: auto;
      padding: 0;
      border: 0;
      border-radius: var(--radius-full);
      background: none;
      cursor: pointer;
    }

    .tm-studio-checks__badge:focus-visible {
      outline: 2px solid var(--focus-ring);
      outline-offset: 2px;
    }
  `,
})
export class TmStudioChecks implements ɵTmStudioChecks {
  readonly #state = inject(ɵTmStudioState);
  readonly #injector = inject(Injector);
  readonly #entities = inject(TmEntities);
  readonly #server = inject(TmServerText);
  readonly #l10n = inject(TmLocalization);
  readonly #telemetry = inject(TmTelemetry);
  readonly #permissions = inject(TmPermissions);
  readonly #launch = inject(TmLaunchCache);
  readonly #actions = inject(TmPageActions);
  readonly #element: HTMLElement = inject(ElementRef).nativeElement;
  readonly #visible = ɵinjectTmReportVisible();

  /** The badge's template. */
  private readonly badgeRef = viewChild<TemplateRef<unknown>>('badge');

  /** The problems badge, which the top row renders. */
  readonly badge: Signal<TemplateRef<unknown> | undefined> = computed(() => this.badgeRef());

  // ---------------------------------------------------------------------------
  // The document and what the rules read
  // ---------------------------------------------------------------------------

  /** The document the save writes. */
  readonly #written = computed(() => ɵtmStudioWritten(this.#state.document(), this.#state.kind()));

  /** The tenant's schema, read against the report's root. */
  readonly #schema: ɵTmStudioSchema = {
    resolve: (path) => this.#entities.resolve(this.#state.root(), path),
    tree: (entity) => this.#entities.get(entity).capabilities.has('tree'),
  };

  /** The joined clauses of every term and order expression, and each one's place in them. */
  readonly #joined = computed(() => ɵtmStudioJoin(this.#written(), this.#state.kind(), this.#schema));

  // ---------------------------------------------------------------------------
  // Parameters
  // ---------------------------------------------------------------------------

  /** The names whose uses leave the type to the author, ignoring case; a name stays until its picked type is cleared and its uses give one. */
  readonly #picked = signal<ReadonlySet<string>>(new Set());

  /** The parameter types the author picked, which every draft of the studio sends. */
  readonly confirmed = computed(
    () => {
      const picked = this.#picked();
      return (this.#state.document().parameters ?? [])
        .filter((parameter) => parameter.type !== undefined && picked.has(parameter.key.toLowerCase()))
        .map((parameter) => ({ name: parameter.key, type: parameter.type! }));
    },
    // The same types are the same: an edit elsewhere in the document sends no new check.
    { equal: (a, b) => a.length === b.length && a.every((parameter, index) => parameter.name === b[index]!.name && parameter.type === b[index]!.type) },
  );

  /** The draft every expression shares: the root's, aggregating for every type but a list, with the picked types. */
  readonly draft: TmQueryexDraft = injectTmQueryexDraft({
    root: this.#state.root,
    aggregate: computed(() => this.#state.kind() !== 'List'),
    parameters: this.confirmed,
  });

  /** What the last check found of each parameter, by name ignoring case. */
  readonly #inferred = computed(() => new Map(this.draft.parameters().map((parameter) => [parameter.name.toLowerCase(), parameter])));

  /** The names the expressions hold, in order of appearance. */
  readonly #names = computed(() => ɵtmStudioNames(this.#state.document(), this.#state.kind()));

  /** The parameter cards, in order of appearance. */
  readonly cards: Signal<readonly ɵTmStudioCard[]> = computed(() => {
    const parameters = this.#state.document().parameters ?? [];
    const inferred = this.#inferred();
    const picked = this.#picked();
    return this.#names().map((name) => {
      const folded = name.toLowerCase();
      return {
        name,
        parameter: parameters.find((parameter) => parameter.key.toLowerCase() === folded) ?? { key: name },
        inferred: inferred.get(folded),
        picked: picked.has(folded),
      };
    });
  });

  // ---------------------------------------------------------------------------
  // Problems
  // ---------------------------------------------------------------------------

  /** The query of the report the preview runs or shows, by root, kind and document; `null` before one. */
  readonly #ran = computed(() => {
    const preview = this.#state.preview();
    return preview !== null && 'inline' in preview ? preview.inline : null;
  });

  /** The query as it stands, comparable with the one the preview ran. */
  readonly #query = computed(() => JSON.stringify([this.#state.root(), this.#state.kind(), ɵtmStudioQuery(this.#written(), this.#state.kind())]));

  /** The query the preview ran, comparable with the one as it stands. */
  readonly #ranQuery = computed(() => {
    const ran = this.#ran();
    return ran === null ? null : JSON.stringify([ran.root, ran.kind, ɵtmStudioQuery(ran.document, ran.kind)]);
  });

  /** Every problem, in the panel's order. */
  readonly problems: Signal<readonly ɵTmStudioShown[]> = computed(() => {
    const state = this.#state;
    const kind = state.kind();
    const found: { readonly problem: ɵTmStudioProblem; readonly message: string }[] = [];
    const add = (problem: ɵTmStudioProblem, message?: string): void => {
      const key = messageKey(problem.code);
      found.push({ problem, message: message ?? (this.#server.has(key) ? this.#server.message(key, problem.args)() : problem.code) });
    };

    // --- Step 1: the structural rules and the lexer, on every keystroke ---
    if (state.root() !== '') {
      for (const problem of ɵtmStudioRules(this.#written(), kind, this.#schema)) {
        add(problem);
      }
      for (const problem of this.#joined().problems) {
        add(problem);
      }
    }

    // --- Step 2: the shared draft's, each joined clause's span mapped back to its term ---
    const spanned = (pointer: string, diagnostic: TmQxDiagnostic, start = diagnostic.start, length = diagnostic.length): void =>
      add({ code: diagnostic.code, pointer, args: { pointer }, start, length }, diagnostic.message());
    for (const diagnostic of this.draft.diagnostics('filter')()) {
      spanned('/filter', diagnostic);
    }
    if (kind !== 'List') {
      for (const diagnostic of this.draft.diagnostics('having')()) {
        spanned(`/${ɵTM_STUDIO_BLOCKS[kind]}/having`, diagnostic);
      }
    }
    const joined = this.#joined();
    for (const clause of ['select', 'measures', 'orderBy'] as const satisfies readonly ɵTmStudioJoinedClause[]) {
      for (const diagnostic of this.draft.diagnostics(clause)()) {
        const at = ɵtmStudioUnjoin(joined, clause, diagnostic.start, diagnostic.length);
        if (at !== null) {
          spanned(at.pointer, diagnostic, at.start, at.length);
        }
      }
    }

    // --- Step 3: the preview's 422, while the query is the one it ran ---
    const error = state.host()?.error();
    if (error?.kind === 'validation' && this.#query() === this.#ranQuery()) {
      for (const item of this.#items(error.problem?.['errors'])) {
        this.#addServer(add, item, this.#server.error(item)());
      }
    }

    // --- A save's 422 on the definition, while it holds what was saved ---
    const definition = (state.details.form as unknown as Readonly<Record<string, () => { errors(): readonly Readonly<Record<string, unknown>>[] }>>)[
      'definitionJson'
    ];
    for (const shown of definition?.().errors() ?? []) {
      if (shown['kind'] === 'tm.server') {
        const item = { code: String(shown['code'] ?? 'tm.server'), message: String(shown['message'] ?? ''), arguments: shown['arguments'] } as TmProblemError;
        this.#addServer(add, item, item.message);
      }
    }

    // --- In the panel's order, each problem once ---
    const seen = new Set<string>();
    const shown: ɵTmStudioShown[] = [];
    for (const { problem, message } of found) {
      const id = `${problem.pointer}\n${problem.code}\n${problem.start ?? ''}\n${problem.length ?? ''}`;
      if (!seen.has(id)) {
        seen.add(id);
        shown.push({
          id,
          pointer: problem.pointer,
          source: ɵtmStudioLocate(problem.pointer, kind),
          code: problem.code,
          message,
          ...(problem.start !== undefined && { start: problem.start, length: problem.length ?? 0 }),
        });
      }
    }
    const rank = (section: string): number => (SECTIONS as readonly string[]).indexOf(section);
    return shown.sort((a, b) => rank(a.source.section) - rank(b.source.section) || (a.source.index ?? 0) - (b.source.index ?? 0));
  });

  /** The problems' counts, by section. */
  readonly #counts = computed(() => {
    const counts = new Map<string, number>();
    for (const { source } of this.problems()) {
      counts.set(source.section, (counts.get(source.section) ?? 0) + 1);
    }
    return counts;
  });

  /** The badge's text, such as "2 problems". */
  protected readonly label = computed(() => this.#l10n.ɵtext('tm.queryex.problems', { count: this.problems().length })());

  /** The problems list: a group per section, each item focusing its source. */
  protected readonly entries = computed<readonly TmMenuEntry[]>(() => {
    const groups = new Map<string, ɵTmStudioShown[]>();
    for (const problem of this.problems()) {
      groups.set(problem.source.section, [...(groups.get(problem.source.section) ?? []), problem]);
    }
    return [...groups].map(([section, problems]) => ({
      group: true,
      label: this.#state.text(`section.${section}`),
      items: problems.map((problem) => ({ id: problem.id, label: problem.message, action: () => this.reveal(problem) })),
    }));
  });

  /** Each expression's draft view, by pointer. */
  readonly #drafts = new Map<string, TmQueryexDraft>();

  // ---------------------------------------------------------------------------
  // The preview
  // ---------------------------------------------------------------------------

  /** The overlay the document lays over the preview's result, or `null` when it runs differently. */
  readonly #fit = computed<TmReportOverlay | null>(() => {
    const ran = this.#ran();
    const kind = this.#state.kind();
    if (ran === null || ran.kind !== kind || ran.root !== this.#state.root()) {
      return null;
    }
    return ɵtmStudioOverlay(this.#written(), ran.document, kind, this.#state.result());
  });

  // Spec 0034 §12.8: a query edit freezes the last overlay until the preview runs again. While a run loads, the
  // host still holds the last result, whose columns the new document's terms need not match by position, so the
  // overlay laid over it stays until the new result lands.
  /** The presentation edits laid over the preview's result, which re-render it with no request. */
  readonly overlay: Signal<TmReportOverlay | undefined> = linkedSignal<{ readonly fit: TmReportOverlay | null; readonly landed: boolean }, TmReportOverlay | undefined>({
    source: () => ({ fit: this.#fit(), landed: this.#state.shown() === this.#state.preview() }),
    computation: ({ fit, landed }, previous) => (landed ? (fit ?? previous?.value) : previous?.value),
  });

  /** Whether the definition runs differently from what the preview shows. */
  readonly stale = computed(() => this.#ran() !== null && this.#fit() === null);

  /** Whether the preview waits out its 600 ms before it runs. */
  readonly #armed = signal(false);

  /** Whether the last edit that left the preview stale has waited its 600 ms. */
  readonly #due = signal(false);

  /** Whether a run of the definition is loading, or due to start once the wait or the check ends. */
  readonly #pending = computed(
    () =>
      this.#state.host()?.status() === 'loading' ||
      (this.#state.autoPreview() && (this.#armed() || (this.#due() && this.problems().length === 0))),
  );

  /** Whether the out-of-date strip shows: the preview is stale and no run of the definition is pending. */
  readonly outdated: Signal<boolean> = computed(() => this.stale() && !this.#pending());

  /** The preview run being timed: when it was asked for, its kind, and whether it has started loading. */
  #timing: { readonly started: number; readonly kind: TmReportKind; loading: boolean } | null = null;

  /** Starts the checks and publishes them to the studio. */
  constructor() {
    const state = this.#state;
    const destroyRef = inject(DestroyRef);

    // --- Every clause of the shared draft follows the document; a clause an editor cleared on leaving is set again ---
    effect(() => {
      const document = state.document();
      const kind = state.kind();
      const { texts } = this.#joined();
      const having = kind === 'List' ? '' : ((document[ɵTM_STUDIO_BLOCKS[kind]] as { readonly having?: string } | undefined)?.having ?? '');
      const clauses: readonly (readonly [TmQxClause, string])[] = [...(Object.entries(texts) as [TmQxClause, string][]), ['filter', document.filter ?? ''], ['having', having]];
      for (const [clause, text] of clauses) {
        const current = this.draft.text(clause);
        if (current() !== text) {
          untracked(() => current.set(text));
        }
      }
    });

    this.#trackParameters();
    this.#schedulePreview();
    this.#registerPage();

    // --- Published once its template exists ---
    state.checks.set(this);
    destroyRef.onDestroy(() => {
      if (untracked(state.checks) === this) {
        state.checks.set(undefined);
      }
    });
  }

  /**
   * How many problems a section holds.
   *
   * @param section - The section, such as `filter` or `rows`.
   * @returns The count.
   */
  count(section: string): number {
    return this.#counts().get(section) ?? 0;
  }

  /**
   * The draft an expression's own editor shows: the shared draft's state,
   * with the expression's problems mapped from the shared check.
   *
   * @param pointer - The expression's pointer, such as `/list/orderBy/0/expr`.
   * @returns The draft.
   */
  draftOf(pointer: string): TmQueryexDraft {
    let draft = this.#drafts.get(pointer);
    if (draft === undefined) {
      const shared = this.draft;
      const texts = new Map<TmQxClause, WritableSignal<string>>();
      const diagnostics = new Map<TmQxClause, Signal<readonly TmQxDiagnostic[]>>();
      const text = (clause: TmQxClause): WritableSignal<string> => {
        let own = texts.get(clause);
        if (own === undefined) {
          own = signal('');
          texts.set(clause, own);
        }
        return own;
      };
      draft = {
        root: shared.root,
        status: shared.status,
        parameters: shared.parameters,
        paths: shared.paths,
        retry: () => shared.retry(),
        text,
        diagnostics: (clause) => {
          let found = diagnostics.get(clause);
          if (found === undefined) {
            found = computed(() =>
              this.problems()
                .filter((problem) => problem.pointer === pointer && problem.start !== undefined)
                .map((problem) => ({ code: problem.code, start: problem.start!, length: problem.length ?? 0, message: computed(() => problem.message) })),
            );
            diagnostics.set(clause, found);
          }
          return found;
        },
      };
      this.#drafts.set(pointer, draft);
    }
    return draft;
  }

  /**
   * Changes a parameter's settings; an `undefined` member is removed, and an entry left with its key alone goes.
   *
   * @param name - The parameter's name.
   * @param patch - The members.
   */
  setParameter(name: string, patch: Readonly<Partial<Record<keyof TmReportParameter, unknown>>>): void {
    const folded = name.toLowerCase();
    this.#state.edit((document) => {
      const parameters = document.parameters ?? [];
      const at = parameters.findIndex((parameter) => parameter.key.toLowerCase() === folded);
      const next = { ...(parameters[at] ?? { key: name }), ...patch } as Record<string, unknown>;
      for (const member of Object.keys(patch)) {
        if (next[member] === undefined) {
          delete next[member];
        }
      }
      const kept = Object.keys(next).length > 1 ? [next as unknown as TmReportParameter] : [];
      const written = at === -1 ? [...parameters, ...kept] : [...parameters.slice(0, at), ...kept, ...parameters.slice(at + 1)];
      return { ...document, parameters: written.length === 0 ? undefined : written };
    });
  }

  /**
   * Shows a problem's source: the definition, its section or item opened,
   * then its control focused with its span selected.
   *
   * @param problem - The problem.
   */
  reveal(problem: ɵTmStudioShown): void {
    const state = this.#state;
    const { source } = problem;
    state.view.set('definition');
    state.rails.update((rails) => (rails.definition ? { ...rails, definition: false } : rails));
    if (source.list !== undefined && source.index !== undefined) {
      const term = untracked(() => state.terms(source.list!))[source.index];
      if (term !== undefined) {
        state.open.set({ list: source.list, key: state.keyOf(term) });
      } else {
        // The term is still to be added, from the fields.
        state.rails.update((rails) => (rails.fields ? { ...rails, fields: false } : rails));
      }
    }
    // The source may show only once its chunk loads, such as the item editor's.
    const until = Date.now() + REVEAL_WAIT_MS;
    const attempt = (): void => {
      const target = this.#target(problem);
      if (target === null) {
        if (Date.now() < until) {
          setTimeout(attempt, REVEAL_STEP_MS);
        }
        return;
      }
      target.focus();
      if (problem.start !== undefined && target instanceof HTMLTextAreaElement) {
        target.setSelectionRange(problem.start, problem.start + (problem.length ?? 0));
      }
    };
    setTimeout(attempt);
  }

  /**
   * The control a problem's source is edited in, once it shows.
   *
   * @param problem - The problem.
   * @returns The control, or `null` while it does not show.
   */
  #target(problem: ɵTmStudioShown): HTMLElement | null {
    const studio = this.#element.closest('.tm-report-studio') ?? this.#element.ownerDocument;
    const { source } = problem;
    const pick = (scope: Element | null | undefined, field?: string): HTMLElement | null => {
      const within = field === undefined ? scope : scope?.querySelector(`[data-field="${field}"]`);
      return (within?.querySelector('.tm-expression-editor__input, input, textarea, select, button, [tabindex]:not([tabindex="-1"])') ??
        null) as HTMLElement | null;
    };
    switch (source.section) {
      case 'general': {
        // A member's control carries its name itself; any other problem focuses the section's first control.
        const member = /^\/?(title|description|code)\d?$/i.test(problem.pointer) ? problem.pointer.replace('/', '').toLowerCase() : null;
        return member === null ? pick(studio.querySelector('[data-section="general"]')) : studio.querySelector<HTMLElement>(`[data-member="${member}"]`);
      }
      case 'parameters': {
        const key = (untracked(this.#written).parameters ?? [])[source.index ?? -1]?.key ?? '';
        const card = studio.querySelector(`[data-parameter="${CSS.escape(key.toLowerCase())}"]`);
        return card === null ? pick(studio.querySelector('[data-section="parameters"]')) : (pick(card, CARD_FIELDS[source.member ?? '']) ?? pick(card));
      }
      case 'orderBy': {
        const item = source.index === undefined ? null : studio.querySelector(`[data-section="orderBy"] [data-order="${source.index}"]`);
        return pick(item ?? studio.querySelector('[data-section="orderBy"]'), source.member === 'expr' ? 'expression' : undefined) ?? pick(item);
      }
      default: {
        const section = studio.querySelector(`[data-section="${source.section}"]`);
        if (source.list !== undefined && source.index !== undefined && untracked(() => this.#state.terms(source.list!))[source.index] !== undefined) {
          const editor = section?.querySelector('.tm-studio-terms__editor');
          return editor === null || editor === undefined ? null : (pick(editor, ITEM_FIELDS[source.member ?? 'expr']) ?? pick(editor));
        }
        // A term the list lacks, such as a chart's measure before one is added: the section's first control, else
        // the fields a term is added from.
        return pick(section) ?? pick(studio.querySelector('.tm-report-studio__picker'));
      }
    }
  }

  /**
   * Lists a server's problem by its pointer: a definition's `422` item, the
   * pointer and the span among its arguments.
   *
   * @param add - Lists a problem.
   * @param item - The item.
   * @param message - Its message.
   */
  #addServer(add: (problem: ɵTmStudioProblem, message?: string) => void, item: TmProblemError, message: string): void {
    const args = objectOf(item['arguments']) ?? {};
    const pointer = typeof args['pointer'] === 'string' ? args['pointer'] : '';
    const start = args['start'];
    const length = args['length'];
    add(
      { code: item.code, pointer, args, ...(typeof start === 'number' && { start, length: typeof length === 'number' ? length : 0 }) },
      message,
    );
  }

  /**
   * A problem's items that carry a pointer into the document.
   *
   * @param errors - The problem's `errors`.
   * @returns The items.
   */
  #items(errors: TmJson | undefined): readonly TmProblemError[] {
    return (Array.isArray(errors) ? errors : [])
      .map(objectOf)
      .filter((item): item is TmProblemError => item !== null && typeof objectOf(item['arguments'])?.['pointer'] === 'string');
  }

  // Spec 0034 §12.4: the cards' types, the settings of a vanished name, and the pre-filled labels.
  /** Keeps the picked names, the vanished names' settings and the pre-filled displays as the checks answer. */
  #trackParameters(): void {
    const state = this.#state;

    // --- A name whose uses give no type is the author's to type, until its type is cleared and its uses give one ---
    effect(() => {
      if (this.draft.status() !== 'checked') {
        return;
      }
      const sent = new Set(this.confirmed().map(({ name }) => name.toLowerCase()));
      const picked = new Set(untracked(this.#picked));
      for (const parameter of this.draft.parameters()) {
        const folded = parameter.name.toLowerCase();
        if (!sent.has(folded)) {
          if (parameter.type === null) {
            picked.add(folded);
          } else {
            picked.delete(folded);
          }
        }
      }
      // A new set only when it changed: the picks feed the types sent, which this effect reads.
      const current = untracked(this.#picked);
      if (picked.size !== current.size || [...picked].some((name) => !current.has(name))) {
        untracked(() => this.#picked.set(picked));
      }
    });

    // --- A stored type or entity the uses now contradict goes, and an enum comparison proposes its labels once per name ---
    const proposed = new Map<string, string>();
    const loaded = new Set<string>();
    effect(() => {
      if (this.draft.status() !== 'checked' || !state.editable()) {
        return;
      }
      const picked = this.#picked();
      const parameters = state.document().parameters ?? [];
      untracked(() => {
        for (const parameter of this.draft.parameters()) {
          const folded = parameter.name.toLowerCase();
          const stored = parameters.find((candidate) => candidate.key.toLowerCase() === folded);
          const patch: Partial<Record<keyof TmReportParameter, unknown>> = {};
          if (!picked.has(folded) && parameter.type !== null && stored?.type !== undefined && stored.type !== parameter.type) {
            patch.type = undefined;
          }
          if (parameter.entity !== undefined && stored?.entity !== undefined && stored.entity !== parameter.entity) {
            patch.entity = undefined;
          }
          Object.assign(patch, this.#proposal(parameter, stored, proposed, loaded));
          if (Object.keys(patch).length > 0) {
            this.setParameter(parameter.name, patch);
          }
        }
      });
    });

    // --- A name no expression holds keeps its settings for the session, unsaved; a name that returns takes them back ---
    effect(() => {
      if (!state.editable()) {
        return;
      }
      const names = new Set(this.#names().map((name) => name.toLowerCase()));
      const parameters = state.document().parameters ?? [];
      const gone = parameters.filter((parameter) => !names.has(parameter.key.toLowerCase()));
      const back = [...names].filter((name) => state.vanished.has(name) && !parameters.some((parameter) => parameter.key.toLowerCase() === name));
      if (gone.length === 0 && back.length === 0) {
        return;
      }
      untracked(() => {
        for (const parameter of gone) {
          state.vanished.set(parameter.key.toLowerCase(), parameter);
        }
        const returned = back.map((name) => state.vanished.get(name)!);
        for (const name of back) {
          state.vanished.delete(name);
        }
        state.edit((document) => {
          const kept = [...(document.parameters ?? []).filter((parameter) => !gone.includes(parameter)), ...returned];
          return { ...document, parameters: kept.length === 0 ? undefined : kept };
        });
      });
    });
  }

  /**
   * The labels a parameter compared with an enum property proposes, as
   * stored values: once per name and comparison, and never over a display
   * the author set or a name the report held when the studio opened.
   *
   * @param parameter - What the check found of the parameter.
   * @param stored - Its settings.
   * @param proposed - The comparison each name last proposed for.
   * @param loaded - The names the report held when first checked.
   * @returns The members to write.
   */
  #proposal(
    parameter: TmQxParameter,
    stored: TmReportParameter | undefined,
    proposed: Map<string, string>,
    loaded: Set<string>,
  ): Partial<Record<keyof TmReportParameter, unknown>> {
    const folded = parameter.name.toLowerCase();
    const compared = parameter.comparedWith?.join('.') ?? '';
    const first = !proposed.has(folded);
    if (first && stored !== undefined) {
      loaded.add(folded);
    }
    if (proposed.get(folded) === compared || compared === '') {
      proposed.set(folded, compared);
      return {};
    }
    proposed.set(folded, compared);
    if ((first && loaded.has(folded)) || stored?.display !== undefined) {
      return {};
    }
    const end = this.#entities.resolve(this.#state.root(), compared)?.end;
    const named = end?.kind === 'value' ? end.property.enum : undefined;
    return named === undefined ? {} : { display: 'enum', format: { ...stored?.format, enum: named } };
  }

  // Spec 0034 §12.7 step 3 and §12.8: the preview runs 600 ms after the last edit that leaves it stale, a query edit
  // aborting the run in flight. A stale preview is one the overlay cannot fix: a query edit, or a presentation
  // member cleared since the run, which the result's own would show through.
  /** Runs the preview as the definition leaves it stale while Auto-preview is on, and times each run. */
  #schedulePreview(): void {
    const state = this.#state;
    let timer: ReturnType<typeof setTimeout> | undefined;

    // --- Each query edit, and each change of staleness, restarts the wait; a query edit stops a run of another query ---
    effect(() => {
      const query = this.#query();
      const stale = this.stale();
      untracked(() => {
        clearTimeout(timer);
        this.#due.set(false);
        const host = state.host();
        if (host?.status() === 'loading' && query !== this.#ranQuery()) {
          // Over a held result the host shows it again, so the run's outcome is said here.
          this.#timed('cancelled');
          host.cancel();
        }
        // Nothing to run while the preview shows the definition, overlay included.
        const waits = stale || this.#ranQuery() === null;
        this.#armed.set(waits);
        if (waits) {
          timer = setTimeout(() => {
            this.#armed.set(false);
            this.#due.set(true);
          }, PREVIEW_DELAY_MS);
        }
      });
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(timer));

    // --- Once due, it runs while Auto-preview is on, the root is set, the check is done and no problem is left ---
    effect(() => {
      if (
        this.#due() &&
        state.autoPreview() &&
        state.root() !== '' &&
        state.details.status() === 'ready' &&
        this.draft.status() !== 'checking' &&
        this.problems().length === 0 &&
        (this.stale() || this.#ranQuery() === null)
      ) {
        untracked(() => {
          this.#due.set(false);
          this.#run();
        });
      }
    });

    // --- Each run's time and outcome ---
    effect(() => {
      const host = state.host();
      const status = host?.status();
      const timing = this.#timing;
      if (timing === null || host === undefined) {
        return;
      }
      if (status === 'loading') {
        timing.loading = true;
        return;
      }
      if (timing.loading) {
        const error = untracked(host.error);
        this.#timed(
          status === 'ready' ? 'ok' : error?.kind === 'cancelled' ? 'cancelled' : error?.kind === 'validation' || status === 'waiting' ? 'invalid' : 'error',
        );
      }
    });
  }

  /**
   * Records the timed run's outcome, once.
   *
   * @param outcome - How it ended.
   */
  #timed(outcome: 'ok' | 'invalid' | 'error' | 'cancelled'): void {
    const timing = this.#timing;
    if (timing?.loading === true) {
      this.#timing = null;
      // The kind in lower case, as every report event reports it.
      this.#telemetry.timing('tm.studio.preview', performance.now() - timing.started, { kind: timing.kind.toLowerCase(), outcome });
    }
  }

  /** Runs the preview over the document as it stands, timing the run. */
  #run(): void {
    const state = this.#state;
    if (untracked(state.root) === '') {
      return;
    }
    this.#timing = { started: performance.now(), kind: untracked(state.kind), loading: false };
    state.refresh();
  }

  // Spec 0034 §12.9 and §13: the page context, the Preview and Share actions, and the registered fields.
  /** Registers the studio's page context, its actions and its fields. */
  #registerPage(): void {
    const state = this.#state;
    const details = state.details;
    const done = { outcome: 'done' } as const;

    // --- The glyphs the actions draw that the app has not registered ---
    const registry = inject(TmIconRegistry);
    const missing = Object.entries(ICONS).filter(([name]) => registry.get(name) === undefined);
    if (missing.length > 0) {
      registry.register(Object.fromEntries(missing));
    }

    // --- Preview, in both modes ---
    this.#actions.register({
      id: 'studio.preview',
      labelKey: 'tm.studio.preview',
      icon: 'refresh-cw',
      group: 'primary',
      order: 30,
      enabled: computed(() => state.root() !== ''),
      invoke: () => {
        this.#run();
        return Promise.resolve(done);
      },
    });

    // --- Share, on the edit page of a ready report whose grants and record leave share or publish open ---
    const operation = (): TmShareOperation => (this.#granted('action:share') ? 'action:share' : 'action:publish');
    const reason = computed(() => this.#permissions.disabledReason('core.Report', operation())());
    this.#registerWhile(
      computed(() => !state.creating() && details.status() === 'ready' && (this.#granted('action:share') || this.#granted('action:publish'))),
      {
        id: 'studio.share',
        labelKey: 'tm.studio.share',
        icon: 'share-2',
        group: 'primary',
        order: 40,
        enabled: computed(() => reason() === null),
        disabledReason: reason,
        invoke: async () => {
          const id = details.id();
          if (id === null) {
            return done;
          }
          const outcome = await this.#injector.get(TmEntityActions).dialog('core.Report', 'share', [id]);
          // The dialog's last run changed the grants: the record's extras are read again.
          if (outcome !== null && outcome.kind === 'entities') {
            details.refresh({ quiet: true });
          }
          return done;
        },
      },
    );

    // --- The page context, which stands over the details host's ---
    inject(TmPageContexts).register({
      kind: 'studio',
      entity: 'core.Report',
      routeTemplate: untracked(state.creating) ? '/:t/reports/new' : '/:t/reports/:id/studio',
      title: state.previewTitle,
      status: computed(() => {
        const status = details.status();
        return status === 'ready' ? 'ready' : status === 'error' ? 'error' : 'loading';
      }),
      state: computed(() => ({
        report: state.creating() ? null : (details.id() ?? null),
        root: state.root() === '' ? null : state.root(),
        reportKind: state.kind(),
        dirty: details.dirty(),
        problems: this.problems().length,
      })),
      visible: computed(() => this.#visible(state.host())),
      errors: computed(() =>
        this.problems().map((problem): TmContextError => ({ source: 'validation', code: problem.code, message: problem.message, path: problem.pointer })),
      ),
      actions: signal([]).asReadonly(),
    });

    // --- General's controls by column, and the definition, whose focus shows its first problem ---
    for (const slot of [1, 2, 3] as const) {
      const suffix = slot === 1 ? '' : String(slot);
      for (const [member, labelKey] of [
        ['Title', 'general.title'],
        ['Description', 'general.description'],
      ] as const) {
        this.#registerWhile(
          computed(() => state.slots().some((candidate) => candidate.slot === slot)),
          null,
          { path: `${member}${suffix}`, labelKey: `tm.studio.${labelKey}`, member: `${member.toLowerCase()}${suffix}` },
        );
      }
    }
    this.#registerWhile(signal(true), null, { path: 'Code', labelKey: 'tm.studio.general.code', member: 'code' });
    details.registerField('DefinitionJson', {
      labelKey: 'tm.studio.definition',
      label: computed(() => state.text('definition')),
      editable: state.editable,
      focus: () => {
        const problems = untracked(this.problems);
        const first = problems.find((problem) => problem.code !== '' && problem.pointer !== '') ?? problems[0];
        if (first !== undefined) {
          this.reveal(first);
        } else {
          state.view.set('definition');
        }
      },
    });
  }

  /**
   * Registers a page action, or a General field, while a condition holds,
   * and removes it when it stops holding.
   *
   * @param shown - Whether it belongs on the page now.
   * @param action - The action, or `null` for a field.
   * @param field - The field's path, label key and the member its control edits, for a field.
   */
  #registerWhile(
    shown: Signal<boolean>,
    action: TmPageActionInput | null,
    field?: { readonly path: string; readonly labelKey: string; readonly member: string },
  ): void {
    const parent = inject(EnvironmentInjector);
    let scope: EnvironmentInjector | null = null;
    effect(() => {
      const on = shown();
      untracked(() => {
        if (on && scope === null) {
          // A scope of its own, whose end removes the registration.
          scope = createEnvironmentInjector([], parent);
          const destroyRef = scope.get(DestroyRef);
          if (action !== null) {
            this.#actions.register(action, destroyRef);
          } else if (field !== undefined) {
            this.#state.details.registerField(field.path, this.#field(field), destroyRef);
          }
        } else if (!on && scope !== null) {
          scope.destroy();
          scope = null;
        }
      });
    });
    inject(DestroyRef).onDestroy(() => scope?.destroy());
  }

  /**
   * A General field as the details host registers it: its focus shows the definition and focuses its control.
   *
   * @param field - The field's label key and the member its control edits.
   * @returns The field.
   */
  #field(field: { readonly labelKey: string; readonly member: string }): Parameters<ɵTmStudioState['details']['registerField']>[1] {
    const state = this.#state;
    return {
      labelKey: field.labelKey,
      label: this.#l10n.ɵtext(field.labelKey),
      editable: state.editable,
      focus: () =>
        this.reveal({ id: field.member, pointer: `/${field.member}`, source: { section: 'general' }, code: '', message: '' }),
    };
  }

  /**
   * Whether the user holds what an operation of the stored reports needs,
   * on this record: the record has not refused it, and the user's grants
   * allow it, or would but for a read-only or frozen tenant, whose refusal
   * Share shows as its reason.
   *
   * @param operation - The operation.
   * @returns Whether the user holds it.
   */
  #granted(operation: TmShareOperation): boolean {
    if (this.#state.details.refused()[operation] !== undefined) {
      return false;
    }
    if (this.#permissions.allows('core.Report', operation)()) {
      return true;
    }
    // Refused: by the tenant's state alone when the user holds the grant itself.
    const tenant = this.#launch.docs.tenant()?.state;
    if (tenant !== 'ReadOnly' && tenant !== 'Frozen') {
      return false;
    }
    const permission = this.#entities.get('core.Report').actions.find((action) => `action:${action.name}` === operation)?.action;
    return permission !== undefined && (permission === null || this.#permissions.can('core.Report', permission)());
  }
}
