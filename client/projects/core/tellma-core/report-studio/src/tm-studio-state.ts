// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { computed, inject, Injectable, Injector, linkedSignal, signal, type Signal, type TemplateRef, untracked } from '@angular/core';
import {
  type TmJsonObject,
  TmLaunchCache,
  TmEntities,
  TmPermissions,
  type TmReportColumn,
  type TmReportDimension,
  type TmReportDocument,
  type TmReportKind,
  type TmReportParameter,
  type TmReportRef,
  type TmReportResult,
  type TmReportTerm,
  TmTelemetry,
  ɵTmClientMetadataStore,
} from '@tellma/core';
import { injectTmDetails } from '@tellma/core/details';
import type { TmQueryexDraft, TmQueryexParameterInput, TmQxParameter } from '@tellma/core/expression-editor';
import type { TmPathNode } from '@tellma/core/path-picker';
import type { TmReportHost, TmReportOverlay } from '@tellma/core/reports';

import { ɵtmStudioStrings } from './tm-report-studio-strings';
import type { ɵTmStudioRails } from './tm-report-studio-handoff';
import {
  ɵtmStudioAccepts,
  ɵtmStudioColumn,
  ɵtmStudioEmptyBlock,
  ɵtmStudioParse,
  ɵtmStudioRerooted,
  ɵtmStudioTermOf,
  ɵtmStudioTerms,
  ɵtmStudioWithTerms,
  ɵtmStudioWritten,
  ɵTM_STUDIO_BLOCKS,
  ɵTM_STUDIO_KINDS,
  ɵTM_STUDIO_LISTS,
  ɵTM_STUDIO_MAX,
  ɵTM_STUDIO_SUMMARY_COLUMNS,
  type ɵTmStudioBlock,
  type ɵTmStudioList,
  type ɵTmStudioTarget,
} from './tm-studio-model';
import type { ɵTmStudioSource } from './tm-studio-rules';

// The studio's state (spec 0034 §12): the document the record's
// `definitionJson` holds, each report type's blocks for the session, the
// open item, the layout's sizes and the preview's report and result. Every
// change writes the details host's working copy through `update()`, so the
// host owns Save, Cancel, the draft and the leave guard; the studio keeps
// what the host's copy does not hold, such as the other types' terms.

/** A content slot of the tenant's languages, for the fields written per slot. Internal. */
export interface ɵTmStudioSlot {
  /** The slot, 1 to 3. */
  readonly slot: 1 | 2 | 3;
  /** The member suffix of its twins: `''`, `'2'` or `'3'`. */
  readonly suffix: '' | '2' | '3';
  /** The language's symbol, such as `EN`; empty when the tenant has one language. */
  readonly symbol: string;
  /** The language's direction. */
  readonly dir: 'ltr' | 'rtl';
}

/** An option of the Root select. Internal. */
export interface ɵTmStudioRoot {
  /** The entity's name, such as `acme.CustomerContact`. */
  readonly name: string;
  /** The option's label: the plural label, a child's with its owner's. */
  readonly label: string;
}

/** The item whose editor is open: its list and its key. Internal. */
export interface ɵTmStudioOpen {
  /** The list. */
  readonly list: ɵTmStudioList;
  /** The term's key in it. */
  readonly key: string;
}

/** A problem as the studio lists it: its message, and where it belongs. Internal. */
export interface ɵTmStudioShown {
  /** Its key in the list. */
  readonly id: string;
  /** Its pointer into the written document, which the page context names it by. */
  readonly pointer: string;
  /** What the pointer names in the studio. */
  readonly source: ɵTmStudioSource;
  /** Its code. */
  readonly code: string;
  /** Its message in the active language. */
  readonly message: string;
  /** The span's start in the text the pointer names, for an expression's problem. */
  readonly start?: number;
  /** The span's length. */
  readonly length?: number;
}

/** A parameter card: a name the expressions hold, with its settings and what the last check found. Internal. */
export interface ɵTmStudioCard {
  /** The name, as first spelled. */
  readonly name: string;
  /** Its settings: the document's entry, or the key alone. */
  readonly parameter: TmReportParameter;
  /** What the last check found of it. */
  readonly inferred: TmQxParameter | undefined;
  /** Whether the author picks its type: its uses leave it unconstrained or conflicting. */
  readonly picked: boolean;
}

// Spec 0034 §12.4, §12.7 and §12.8.
/**
 * The validation's seam, which the studio's checks publish once their
 * chunk loads: the shared draft and the parameter cards, the problems and
 * their counts, the preview's overlay and staleness, and the problems
 * badge. Internal.
 */
export interface ɵTmStudioChecks {
  /** The draft the filter and the having share, which checks every expression of the report. */
  readonly draft: TmQueryexDraft;
  /** The parameter types the author picked, which every draft of the studio sends. */
  readonly confirmed: Signal<readonly TmQueryexParameterInput[]>;
  /** The parameter cards, in order of appearance. */
  readonly cards: Signal<readonly ɵTmStudioCard[]>;
  /**
   * Changes a parameter's settings; an `undefined` member is removed, and an entry left with its key alone goes.
   *
   * @param name - The parameter's name.
   * @param patch - The members.
   */
  setParameter(name: string, patch: Readonly<Partial<Record<keyof TmReportParameter, unknown>>>): void;
  /** Every problem, in the panel's order. */
  readonly problems: Signal<readonly ɵTmStudioShown[]>;
  /**
   * How many problems a section holds.
   *
   * @param section - The section, such as `filter` or `rows`.
   * @returns The count.
   */
  count(section: string): number;
  /**
   * The draft an expression's own editor shows: its problems from the shared check.
   *
   * @param pointer - The expression's pointer, such as `/list/orderBy/0/expr`.
   * @returns The draft.
   */
  draftOf(pointer: string): TmQueryexDraft;
  /**
   * Shows a problem's source: opens its section or item and focuses it, selecting its span.
   *
   * @param problem - The problem.
   */
  reveal(problem: ɵTmStudioShown): void;
  /** The presentation edits laid over the preview's result, which re-render it with no request. */
  readonly overlay: Signal<TmReportOverlay | undefined>;
  /** Whether the definition runs differently from what the preview shows. */
  readonly stale: Signal<boolean>;
  /** Runs the preview over the document as it stands, timing the run: Preview's run once the checks load. */
  run(): void;
  /** Whether the out-of-date strip shows: the preview is stale and no run of the definition is pending. */
  readonly outdated: Signal<boolean>;
  /** The problems badge, which the top row renders. */
  readonly badge: Signal<TemplateRef<unknown> | undefined>;
}

/** The text a model member holds, or `''`. */
function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * The studio's state, provided by each studio. Internal.
 */
@Injectable()
export class ɵTmStudioState {
  /** The details host's record. */
  readonly details = injectTmDetails<TmJsonObject>();

  readonly #injector = inject(Injector);
  readonly #entities = inject(TmEntities);
  readonly #permissions = inject(TmPermissions);
  readonly #metadata = inject(ɵTmClientMetadataStore);
  readonly #launch = inject(TmLaunchCache);
  readonly #telemetry = inject(TmTelemetry);
  readonly #announcer = inject(LiveAnnouncer);
  readonly #l10n = ɵtmStudioStrings(this.#injector);

  // ---------------------------------------------------------------------------
  // The record
  // ---------------------------------------------------------------------------

  /** Whether the studio builds a new report. */
  readonly creating: Signal<boolean> = computed(() => this.details.mode() === 'create');

  /** Whether the definition can change: the record is in edit or create mode and no write is in flight. */
  readonly editable: Signal<boolean> = computed(() => this.details.mode() !== 'view' && !this.details.busy());

  /** Whether the report is the user's to view only, such as a standard report. */
  readonly readOnly: Signal<boolean> = computed(
    () => this.details.mode() === 'view' && this.details.status() === 'ready' && !this.details.can.edit(),
  );

  /** The root entity, or `''` before one is chosen. */
  readonly root: Signal<string> = computed(() => textOf(this.details.model()['root']));

  /** The report type; a new report starts as a list. */
  readonly kind: Signal<TmReportKind> = computed(() => {
    const kind = this.details.model()['kind'];
    return ɵTM_STUDIO_KINDS.includes(kind as TmReportKind) ? (kind as TmReportKind) : 'List';
  });

  /** The text the studio last wrote to `definitionJson`, which it does not read back. */
  #written: string | null = null;

  /**
   * The record's definition and kind, which change only when one of them
   * does: an edit of another member, such as the title, leaves them equal.
   */
  readonly #definition = computed(() => ({ definition: this.details.model()['definitionJson'], kind: this.kind() }), {
    equal: (a, b) => a.definition === b.definition && a.kind === b.kind,
  });

  // Spec 0034 §12.6: each type keeps its own terms for the session. The
  // document holds every type's block opened this session; the record holds
  // the active one's alone. A text the studio did not write (the read, a
  // save's read-back, Cancel, a restored draft) is read again, keeping the
  // other types' blocks; an edit of another member reads nothing again, so
  // the terms keep their keys and an open editor stays open.
  /** The document, with every report type's block opened this session. */
  readonly #document = linkedSignal<{ readonly definition: unknown; readonly kind: TmReportKind }, TmReportDocument>({
    source: this.#definition,
    computation: (source, previous) => {
      if (previous !== undefined && source.definition === this.#written) {
        return previous.value;
      }
      const parsed = ɵtmStudioParse(source.definition as string | undefined, source.kind);
      if (previous === undefined) {
        return parsed;
      }
      // The other types' blocks stay as the session left them.
      const kept: Partial<Record<ɵTmStudioBlock, unknown>> = {};
      for (const block of Object.values(ɵTM_STUDIO_BLOCKS)) {
        if (parsed[block] === undefined && previous.value[block] !== undefined) {
          kept[block] = previous.value[block];
        }
      }
      this.#carryKeys(previous.value, parsed);
      return { ...parsed, ...kept } as TmReportDocument;
    },
  });

  /** The document, with every report type's block opened this session. */
  readonly document: Signal<TmReportDocument> = this.#document.asReadonly();

  /** The tenant's content slots. */
  readonly slots: Signal<readonly ɵTmStudioSlot[]> = computed(() => {
    const languages = this.#launch.docs.settings()?.languages ?? [];
    const shape = Math.min(3, Math.max(1, languages.length)) as 1 | 2 | 3;
    return ([1, 2, 3] as const)
      .filter((slot) => slot <= shape)
      .map((slot) => ({
        slot,
        suffix: slot === 1 ? '' : (String(slot) as '2' | '3'),
        symbol: shape === 1 ? '' : (languages[slot - 1]?.symbol ?? String(slot)),
        dir: languages[slot - 1]?.isRightToLeft === true ? 'rtl' : 'ltr',
      }));
  });

  /** The default title, which an empty Title field shows and Save may leave: "Sales invoice lines – chart". */
  readonly defaultTitle: Signal<string> = computed(() => {
    const root = this.root();
    if (root === '' || this.#entities.summary(root) === undefined) {
      return '';
    }
    return this.#l10n.ɵtext('Core_Report_DefaultTitle', { entity: this.#entities.label(root, true)(), kind: this.kind() })();
  });

  // Spec 0034 §12.2: readable stacks and child query surfaces, by plural label.
  /** The Root select's options: the readable stacks and child surfaces, by label. */
  readonly roots: Signal<readonly ɵTmStudioRoot[]> = computed(() => {
    const options: ɵTmStudioRoot[] = [];
    for (const summary of this.#metadata.get().entities) {
      const surface = summary.kind === 'stack' || summary.kind === 'child';
      if (!surface || !summary.operations.includes('query') || !this.#permissions.allows(summary.name, 'query')()) {
        continue;
      }
      const plural = this.#entities.label(summary.name, true)();
      const owner = summary.kind === 'child' ? this.#entities.get(summary.name).navigations.find((navigation) => navigation.kind === 'owner')?.target : undefined;
      options.push({
        name: summary.name,
        label: owner === undefined ? plural : this.text('rootOption', { child: plural, owner: this.#entities.label(owner, true)() }),
      });
    }
    return options.sort((a, b) => a.label.localeCompare(b.label));
  });

  // ---------------------------------------------------------------------------
  // The session's layout
  // ---------------------------------------------------------------------------

  /** The panel's width as the splitter holds it; `null` for the default. */
  readonly splitter = signal<number | null>(null);

  /** The collapsed columns. */
  readonly rails = signal<ɵTmStudioRails>({ fields: false, definition: false });

  // Spec 0034 §12.7 step 3 and §12.8: running after each valid query edit is the studio's behaviour, and Refresh
  // alone the exception.
  /** Whether the preview runs as the definition changes: on unless the author turns it off. */
  readonly autoPreview = signal(true);

  /** The validation's seam, once its chunk loads. */
  readonly checks = signal<ɵTmStudioChecks | undefined>(undefined);

  /** The settings of the parameters no expression names any more, kept for the session and never saved, by name ignoring case. */
  readonly vanished = new Map<string, TmReportParameter>();

  /** Below `md`, which of the definition and the preview shows. */
  readonly view = signal<'definition' | 'preview'>('definition');

  /** The item whose editor is open, or `null`. */
  readonly open = signal<ɵTmStudioOpen | null>(null);

  // ---------------------------------------------------------------------------
  // The preview
  // ---------------------------------------------------------------------------

  /** The report the preview runs: set by Refresh, a new object each time; `null` before the first. */
  readonly preview = signal<TmReportRef | null>(null);

  /** A result the preview shows first, with no run: a create's, handed over on its first save. */
  readonly held = signal<TmReportResult | undefined>(undefined);

  /** The preview's last result, or the held one. */
  readonly result = signal<TmReportResult | undefined>(undefined);

  /** The report whose result the preview holds; while it is not `preview`'s, a run of that is loading. */
  readonly shown = signal<TmReportRef | null>(null);

  /** The preview's report host, while it shows one. */
  readonly host = signal<TmReportHost | undefined>(undefined);

  /** The preview's title: the Title field in the active slot, else slot 1, else the default title. */
  readonly previewTitle: Signal<string> = computed(() => {
    const model = this.details.model();
    const slot = this.#l10n.contentSlot();
    return textOf(model[slot === 1 ? 'title' : `title${slot}`]) || textOf(model['title']) || this.defaultTitle();
  });

  /** Runs the preview over the document as it stands. */
  refresh(): void {
    if (untracked(this.root) !== '') {
      this.held.set(undefined);
      this.preview.set(this.#inline());
    }
  }

  /**
   * Shows a result in the preview with no run: a create's last preview, which its first save handed over.
   *
   * @param result - The result.
   */
  hold(result: TmReportResult): void {
    const report = this.#inline();
    this.held.set(result);
    this.result.set(result);
    this.preview.set(report);
    this.shown.set(report);
  }

  /**
   * Keeps a run's result, as the preview's host settles it.
   *
   * @param report - The report that ran.
   * @param result - Its result.
   */
  landed(report: TmReportRef, result: TmReportResult): void {
    this.result.set(result);
    this.shown.set(report);
  }

  /** The preview's report: an unnamed inline one over the document as it stands, a new object each time. */
  #inline(): TmReportRef {
    return untracked(() => {
      const kind = this.kind();
      return { inline: { root: this.root(), kind, document: ɵtmStudioWritten(this.document(), kind), title: this.previewTitle() } };
    });
  }

  /**
   * The preview's column of a term, when the preview holds a result of the
   * active type with a column for the term as it stands.
   *
   * @param list - The term's list.
   * @param index - Its position in the list.
   * @param term - The term, when not the one the list holds there, such as a change about to be written.
   * @returns The column, or `undefined`.
   */
  column(list: ɵTmStudioList, index: number, term: TmReportTerm | undefined = this.terms(list)[index]): TmReportColumn | undefined {
    const result = this.result();
    return result?.kind === this.kind() ? ɵtmStudioColumn(result, list, index, term) : undefined;
  }

  /**
   * A term's label: its own in the active content slot, else slot 1's, else
   * its field's labels joined, else its expression.
   *
   * @param term - The term.
   * @returns The label.
   */
  labelOf(term: TmReportTerm): string {
    const slot = this.#l10n.contentSlot();
    const own = (slot === 2 ? term.label2 : slot === 3 ? term.label3 : term.label) || term.label;
    if (own !== undefined && own !== '') {
      return own;
    }
    if (term.path !== undefined) {
      return this.#entities.resolve(this.root(), term.path)?.label() ?? term.path;
    }
    return term.expr ?? '';
  }

  // ---------------------------------------------------------------------------
  // Term identity
  // ---------------------------------------------------------------------------

  /** Each term's key, for the reorder lists and the open item; an edited term takes its original's. */
  readonly #keys = new WeakMap<object, string>();

  /** The next key. */
  #next = 0;

  /**
   * Gives each term of a document read again the key of the term at the same
   * list and position before it, so the open editor and the reorder lists
   * survive a text the studio did not write: a save's read-back that the
   * server normalized (a parameter the expressions name added to the list),
   * Cancel, or a restored draft.
   *
   * @param before - The document as the session held it.
   * @param after - The document read again.
   */
  #carryKeys(before: TmReportDocument, after: TmReportDocument): void {
    for (const kind of ɵTM_STUDIO_KINDS) {
      if (after[ɵTM_STUDIO_BLOCKS[kind]] === undefined) {
        continue;
      }
      const lists: readonly ɵTmStudioList[] = kind === 'Pivot' ? [...ɵTM_STUDIO_LISTS[kind], 'attributes'] : ɵTM_STUDIO_LISTS[kind];
      for (const list of lists) {
        const old = ɵtmStudioTerms(before, kind, list);
        ɵtmStudioTerms(after, kind, list).forEach((term, index) => {
          const was = old[index];
          if (was !== undefined && !this.#keys.has(term)) {
            this.#keys.set(term, this.keyOf(was));
          }
        });
      }
    }
  }

  /**
   * A term's stable key.
   *
   * @param term - The term.
   * @returns The key.
   */
  keyOf = (term: object): string => {
    let key = this.#keys.get(term);
    if (key === undefined) {
      key = `t${this.#next++}`;
      this.#keys.set(term, key);
    }
    return key;
  };

  // ---------------------------------------------------------------------------
  // Strings
  // ---------------------------------------------------------------------------

  /**
   * A studio string.
   *
   * @param key - The key under `tm.studio`.
   * @param params - Its parameters.
   * @returns The text.
   */
  text(key: string, params?: Readonly<Record<string, unknown>>): string {
    return this.#l10n.ɵtext(`tm.studio.${key}`, params)();
  }

  /**
   * Announces a message politely.
   *
   * @param message - The message.
   */
  announce(message: string): void {
    void this.#announcer.announce(message, 'polite');
  }

  // ---------------------------------------------------------------------------
  // Writes
  // ---------------------------------------------------------------------------

  /**
   * Writes the record's members and the document, as one change of the working copy.
   *
   * @param document - The document, every type's blocks included.
   * @param members - Other members to write, such as `root` or `kind`.
   * @param seed - Whether the change is where a new report starts rather than an edit, which leaves the record clean.
   */
  #write(document: TmReportDocument, members: TmJsonObject = {}, seed = false): void {
    const kind = (members['kind'] as TmReportKind | undefined) ?? untracked(this.kind);
    const text = JSON.stringify(ɵtmStudioWritten(document, kind));
    this.#document.set(document);
    this.#written = text;
    this.details.update((model) => ({ ...model, kind, ...members, definitionJson: text }), { seed });
  }

  /**
   * Changes the document.
   *
   * @param recipe - Takes the document and returns the next one.
   */
  edit(recipe: (document: TmReportDocument) => TmReportDocument): void {
    if (!untracked(this.editable)) {
      return;
    }
    this.#write(recipe(untracked(this.document)));
  }

  /**
   * Writes a member of the record, such as a title slot or the code.
   *
   * @param member - The member, in the wire's camel case.
   * @param value - The value; empty text is stored as `null`.
   */
  setMember(member: string, value: string): void {
    if (!untracked(this.editable)) {
      return;
    }
    this.details.update((model) => ({ ...model, [member]: value === '' ? null : value }));
  }

  /**
   * A list's terms.
   *
   * @param list - The list.
   * @returns The terms of the active type's list.
   */
  terms(list: ɵTmStudioList): readonly TmReportDimension[] {
    return ɵtmStudioTerms(this.document(), this.kind(), list);
  }

  /**
   * Replaces a list's terms.
   *
   * @param list - The list.
   * @param terms - Its new terms.
   */
  setTerms(list: ɵTmStudioList, terms: readonly TmReportDimension[]): void {
    const kind = untracked(this.kind);
    this.edit((document) => ɵtmStudioWithTerms(document, kind, list, terms));
  }

  /**
   * Changes one term in place; the new term keeps its key, so its editor stays open.
   *
   * @param list - The list.
   * @param term - The term as it stands.
   * @param next - What it becomes.
   */
  replaceTerm(list: ɵTmStudioList, term: TmReportTerm, next: TmReportDimension): void {
    this.#keys.set(next, this.keyOf(term));
    const terms = untracked(() => this.terms(list));
    this.setTerms(
      list,
      terms.map((candidate) => (candidate === term ? next : candidate)),
    );
  }

  /**
   * Removes a term, closing its editor.
   *
   * @param list - The list.
   * @param term - The term.
   */
  removeTerm(list: ɵTmStudioList, term: TmReportTerm): void {
    const key = this.keyOf(term);
    if (untracked(this.open)?.key === key) {
      this.open.set(null);
    }
    this.setTerms(
      list,
      untracked(() => this.terms(list)).filter((candidate) => candidate !== term),
    );
  }

  /**
   * The most terms a list holds now: a summary's columns are fewer than a
   * list's, and a chart's dimensions follow its type.
   *
   * @param list - The list.
   * @returns The limit.
   */
  max(list: ɵTmStudioList): number {
    if (list === 'columns' && this.kind() === 'Summary') {
      return ɵTM_STUDIO_SUMMARY_COLUMNS;
    }
    if (list === 'dimensions') {
      const type = this.document().chart?.type ?? 'column';
      return type === 'card' ? 0 : type === 'pie' || type === 'doughnut' ? 1 : ɵTM_STUDIO_MAX.dimensions;
    }
    return ɵTM_STUDIO_MAX[list];
  }

  // ---------------------------------------------------------------------------
  // Fields added by drop or by "Add to"
  // ---------------------------------------------------------------------------

  /**
   * Inserts a field's text in the filter or having expression at its caret,
   * set by the definition column while it shows; `false` when the editor
   * does not show.
   */
  readonly inserters = new Map<'filter' | 'having', (text: string) => boolean>();

  /**
   * The targets a field can be added to in the active type, in the "Add to"
   * menu's order: each list that takes it and is not full, then the
   * expressions.
   *
   * @param node - The field.
   * @returns The targets.
   */
  targets(node: TmPathNode): readonly ɵTmStudioTarget[] {
    const kind = this.kind();
    const document = this.document();
    const lists: Record<TmReportKind, readonly ɵTmStudioTarget[]> = {
      List: ['columns', 'filter'],
      Summary: ['columns', 'sum', 'filter', 'having'],
      Pivot: ['rows', 'pivotColumns', 'measures', 'attributes', 'filter', 'having'],
      Chart: ['dimensions', 'measure', 'filter', 'having'],
    };
    return lists[kind].filter((target) => {
      if (target === 'filter' || target === 'having') {
        return true;
      }
      const list: ɵTmStudioList = target === 'sum' ? 'columns' : target;
      if (target === 'attributes' && (document.pivot?.rows.length ?? 0) !== 1) {
        return false;
      }
      return ɵtmStudioAccepts(target, node, document.pivot?.rows[0]) && this.terms(list).length < this.max(list);
    });
  }

  // Spec 0034 §12.5: drops and "Add to".
  /**
   * Adds a field to a target: a term at the index, or at the list's end;
   * the field's text at the expression's caret.
   *
   * @param target - Where it goes.
   * @param node - The field.
   * @param text - The field's Queryex text.
   * @param via - How it came: a drag or the "Add to" menu.
   * @param index - Where in the list it goes; the end when omitted.
   * @returns Whether the field went into a shown expression editor at its
   * caret, which then has the focus.
   */
  add(target: ɵTmStudioTarget, node: TmPathNode, text: string, via: 'drag' | 'menu', index?: number): boolean {
    if (!untracked(this.editable)) {
      return false;
    }
    const name = this.text(`addTo.${target}`);
    let inserted = false;
    if (target === 'filter' || target === 'having') {
      inserted = this.inserters.get(target)?.(text) ?? false;
      if (!inserted) {
        // The definition column is collapsed: the text goes at the expression's end.
        const block = ɵTM_STUDIO_BLOCKS[untracked(this.kind)];
        this.edit((document) => {
          if (target === 'filter') {
            return { ...document, filter: [document.filter ?? '', text].filter((part) => part.trim() !== '').join(' ') };
          }
          const current = document[block] as { readonly having?: string } | undefined;
          return { ...document, [block]: { ...current, having: [current?.having ?? '', text].filter((part) => part.trim() !== '').join(' ') } };
        });
      }
    } else {
      const list: ɵTmStudioList = target === 'sum' ? 'columns' : target;
      const terms = untracked(() => this.terms(list));
      if (terms.length >= untracked(() => this.max(list))) {
        this.announce(this.text('addTo.full', { target: name }));
        return false;
      }
      const term = ɵtmStudioTermOf(target, node, text);
      const at = index === undefined ? terms.length : Math.max(0, Math.min(index, terms.length));
      this.setTerms(list, [...terms.slice(0, at), term, ...terms.slice(at)]);
    }
    this.announce(this.text('addTo.added', { field: untracked(node.pathLabel), target: name }));
    this.#telemetry.event('tm.studio.field-added', { via, target });
    return inserted;
  }

  // ---------------------------------------------------------------------------
  // The root and the report type
  // ---------------------------------------------------------------------------

  /** Whether the document holds anything a root change clears: a term, an expression, an order or a drill-through column. */
  readonly hasTerms: Signal<boolean> = computed(() => {
    const document = this.document();
    const blank = (text: string | undefined): boolean => text === undefined || text.trim() === '';
    const blocks = [document.list, document.summary, document.pivot, document.chart] as readonly (Record<string, unknown> | undefined)[];
    return (
      !blank(document.filter) ||
      (document.drillColumns?.length ?? 0) > 0 ||
      blocks.some(
        (block) =>
          block !== undefined &&
          Object.entries(block).some(([name, value]) => (Array.isArray(value) ? value.length > 0 : name === 'having' ? !blank(value as string) : name === 'measure' && value !== undefined)),
      )
    );
  });

  /**
   * Sets the root. The terms, the expressions, the orders, the conditions and
   * the drill-through columns of every type go with the old root; the
   * parameters and each type's other settings (Top, a pivot's totals, a
   * chart's type, order and options) stay.
   *
   * @param root - The new root.
   * @param seed - Whether it is where a new report starts, such as the create page's query, rather than an edit.
   */
  setRoot(root: string, seed = false): void {
    if (!untracked(this.editable) || root === untracked(this.root)) {
      return;
    }
    const kind = untracked(this.kind);
    this.open.set(null);
    this.#write(ɵtmStudioRerooted(untracked(this.document), kind), { root }, seed);
  }

  /**
   * Switches the report type: General, the parameters, the filter and the
   * drill-through columns stay, each type keeps its own terms for the
   * session, and a type opened for the first time starts empty.
   *
   * @param to - The new type.
   */
  switchKind(to: TmReportKind): void {
    const from = untracked(this.kind);
    if (!untracked(this.editable) || to === from) {
      return;
    }
    const document = untracked(this.document);
    const block = ɵTM_STUDIO_BLOCKS[to];
    this.open.set(null);
    this.#write(document[block] === undefined ? ({ ...document, [block]: ɵtmStudioEmptyBlock(to) } as TmReportDocument) : document, { kind: to });
    // The kinds in lower case, as every report event reports them.
    this.#telemetry.event('tm.studio.kind-switched', { from: from.toLowerCase(), to: to.toLowerCase() });
  }

  /**
   * Each type's blocks the session holds, for the handoff.
   *
   * @returns The blocks, as one document per type.
   */
  kindTerms(): Partial<Record<TmReportKind, TmReportDocument>> {
    const document = untracked(this.document);
    const terms: Partial<Record<TmReportKind, TmReportDocument>> = {};
    for (const kind of ɵTM_STUDIO_KINDS) {
      const block = document[ɵTM_STUDIO_BLOCKS[kind]];
      if (block !== undefined) {
        terms[kind] = { formatVersion: 1, [ɵTM_STUDIO_BLOCKS[kind]]: block } as TmReportDocument;
      }
    }
    return terms;
  }

  /**
   * The open item as its list and its position, for the handoff.
   *
   * @returns The item, or `null` when no editor is open.
   */
  openItem(): { readonly list: ɵTmStudioList; readonly index: number } | null {
    const open = untracked(this.open);
    if (open === null) {
      return null;
    }
    const index = untracked(() => this.terms(open.list)).findIndex((term) => this.keyOf(term) === open.key);
    return index === -1 ? null : { list: open.list, index };
  }

  /**
   * Opens the item at a list's position again, as a create studio left it.
   *
   * @param item - The item as its list and its position, or `null` for none.
   */
  reopen(item: { readonly list: ɵTmStudioList; readonly index: number } | null): void {
    const term = item === null ? undefined : untracked(() => this.terms(item.list))[item.index];
    this.open.set(item === null || term === undefined ? null : { list: item.list, key: this.keyOf(term) });
  }

  /**
   * Takes back the types' blocks a create studio held, beside the saved one.
   *
   * @param terms - The blocks, as one document per type.
   */
  adoptKindTerms(terms: Readonly<Partial<Record<TmReportKind, TmReportDocument>>>): void {
    const active = ɵTM_STUDIO_BLOCKS[untracked(this.kind)];
    let document = untracked(this.document);
    for (const kind of ɵTM_STUDIO_KINDS) {
      const block = ɵTM_STUDIO_BLOCKS[kind];
      const held = terms[kind]?.[block];
      if (block !== active && held !== undefined) {
        document = { ...document, [block]: held };
      }
    }
    // The session's blocks are not the record's: the working copy is unchanged.
    this.#document.set(document);
  }
}
