// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { NgComponentOutlet } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  EnvironmentInjector,
  inject,
  Injector,
  signal,
  type Type,
  untracked,
  type WritableSignal,
} from '@angular/core';
import {
  provideTmPageScope,
  TmApi,
  TmApiError,
  TmEntities,
  type TmJsonObject,
  TmLocalization,
  TmPermissions,
  tmPreferenceKey,
  TmPreferences,
  type TmPreferenceKey,
  type TmSearchContext,
  TmTelemetry,
  TmUrls,
  ɵTmLeaveChecks,
} from '@tellma/core';
import { TmOutcomeToasts } from '@tellma/core/attention';
import { ɵtmByteSize, ɵtmLoad } from '@tellma/core/entity';
import { ɵtmSaveMayHaveCommitted } from '@tellma/core/error-paths';
import { TmImportResultView } from '@tellma/core/import-result';
import { TmPageState } from '@tellma/core/memory';
import { TmAlert } from '@tellma/core-ui/alert';
import { TmButton } from '@tellma/core-ui/button';
import { TmDropzone, type TmFileSelection } from '@tellma/core-ui/files';
import { TM_MODAL_DATA, TmModal, TmModalFooter, TmModalRef } from '@tellma/core-ui/modal';
import { TmProgressBar } from '@tellma/core-ui/progress';

import type { ɵTmImportCheck, ɵTmImportCheckModel, ɵTmImportChoice, ɵTmImportMode } from './tm-import-check';
import { ɵTM_IMPORT_DIALOG_STRINGS_EN } from './tm-import-dialog-strings';
import { ɵtmImportCount, ɵtmImportItems, ɵtmImportText, ɵtmImportTexts } from './tm-import-json';

// The import dialog (spec 0030 §13.3, spec 0019 §2.1, §2.3, §11.3), the
// search page's one import surface, loaded in a chunk of its own the first
// time the page imports. It walks four steps:
//
// 1. File: a drop zone that takes one Excel workbook under the import
//    file's blob policy, with the template's download and, for a sensitive
//    import, the note that the user confirms it is them. A pick uploads at
//    once with its progress; closing the dialog aborts the upload.
// 2. Check: `inspect-import` reports the plan, which the check step shows
//    from a chunk of its own (tm-import-check.ts): the sheets, the columns
//    with a choice for each unmapped one (a choice inspects again), the mode
//    with its row key, the warnings and a large file's background options.
//    The chunk starts loading with the upload, so the first inspection
//    seldom waits for it.
// 3. Import: in the tab, `import`, a write that is never aborted, while the
//    dialog cannot be dismissed nor the page left; in the background,
//    `import/start`. The plan's row count comes from the sheets' declared
//    ranges, which a stale one undercounts, so the parse may find an
//    `import` too large to run while the user waits. It is then sent once
//    more, with the same mapping and options, to `import/start`, all or
//    nothing as the tab's import is; where the plan allows no such run, the
//    check says the background saves the file in parts, and the user starts
//    it. An import that needs the user's sign-in as it runs never starts in
//    the background: the check says to split the file. Leaving the page
//    between writes closes the dialog.
// 4. Result: the import result view over the outcome, after which the
//    entity's remembered pages turn stale and the page reads again; or over
//    a 422's errors, with Back, Choose another file and, when every error is
//    a warning the user may confirm, Import anyway, which sends the import
//    again with the codes of every refusal's warnings since the last plain
//    Import confirmed (spec 0019 §11.3 lists the first 100 of a refusal's
//    errors, so a later refusal can name warnings the first did not). A background start closes
//    the dialog and toasts with Track.

/** What the import dialog reads from the search page. Internal: the Export and Import controls build it over the search host. */
export interface ɵTmImportDialogHost {
  /** The search host's injector. */
  readonly injector: Injector;
  /** The page's context: the entity, and the refresh a completed import runs. */
  readonly context: TmSearchContext;
  /** The resource segment the page reads, such as `customers`. */
  readonly segment: string;
  /** Whether the page is narrower than `sm`, where the dialog fills the screen as an end drawer. */
  readonly compact: boolean;
  /** Downloads the entity's import template. */
  template(): void;
}

/** What the dialog is handed: the host, and whether it may not be dismissed, which the modal's guard reads. */
interface TmImportDialogData extends ɵTmImportDialogHost {
  /** Whether an import's write is in flight, so neither the dialog may be dismissed nor the page left. */
  readonly busy: WritableSignal<boolean>;
}

/** The dialog's steps. */
type TmImportStep = 'file' | 'check' | 'result';

/** How a stage of an import went, as `tm.search.import` records it. */
type TmImportStage = 'inspected' | 'imported' | 'started' | 'failed';

/** An Excel workbook's media type, the one file the importer reads. */
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** The blob policy of an import file when the entity model does not describe it. */
const IMPORT_FILE = { kind: 'import-file', maxSize: 104_857_600 } as const;

/** The most warning keys one request may confirm. */
const MAX_CONFIRMATIONS = 16;

/** The mode and the row key an entity's last import ran with; empty for adding rows. */
interface TmImportRemembered {
  /** The update mode. */
  readonly mode?: 'Update' | 'Upsert';
  /** The natural key the mode matched rows by. */
  readonly rowKey?: string;
}

/**
 * Whether a stored value is a remembered import: an update mode with its
 * optional row key, or nothing.
 *
 * @param value - The stored value.
 * @returns Whether it is one.
 */
function isRemembered(value: unknown): value is TmImportRemembered {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const { mode, rowKey } = value as { readonly mode?: unknown; readonly rowKey?: unknown };
  return (mode === undefined || mode === 'Update' || mode === 'Upsert') && (rowKey === undefined || (typeof rowKey === 'string' && rowKey !== ''));
}

/**
 * The preference of the mode and row key an entity's last import ran with,
 * which the next import of the entity starts from.
 *
 * @param entity - The entity's name, such as `gl.Center`.
 * @returns The key `search.<entity>.import`.
 */
function importKey(entity: string): TmPreferenceKey<TmImportRemembered> {
  return tmPreferenceKey<TmImportRemembered>(`search.${entity}.import`, 'write-behind', {}, isRemembered);
}

/** The code of an `import` the parse found too large to run in the tab. */
const TOO_LARGE_FOR_SYNCHRONOUS = 'Excel.Import.TooLargeForSynchronous';

/** The failures the error presenter acts on (a step-up's sign-in, a tenant that is gone or unavailable), which an inline message cannot. */
const PRESENTED: readonly TmApiError['kind'][] = ['step-up', 'tenant-not-found', 'tenant-unavailable'];

/** The check step's component, once this tab loaded its chunk. */
let checkType: Type<ɵTmImportCheck> | null = null;

/**
 * Loads the check step's chunk, once per tab; a failed load is tried again
 * by the next call.
 *
 * @returns The check step's component.
 * @throws TmApiError of kind `offline`, when the chunk cannot load.
 */
async function loadCheck(): Promise<Type<ɵTmImportCheck>> {
  return (checkType ??= (await ɵtmLoad(() => import('./tm-import-check'))).ɵTmImportCheck);
}

/**
 * The rows' bucket the telemetry reports.
 *
 * @param rows - The data rows.
 * @returns The bucket.
 */
function bucket(rows: number): string {
  return rows <= 100 ? '0-100' : rows <= 1000 ? '101-1000' : rows <= 10_000 ? '1001-10000' : '10001+';
}

/**
 * The arguments of an `import`'s refusal when it was refused only because
 * the file is too large to run in the tab: the parse counted more rows than
 * the plan, whose count the sheets' declared ranges gave.
 *
 * @param error - The failure.
 * @returns The arguments; `undefined` for any other failure.
 */
function tooLargeForSynchronous(error: unknown): TmJsonObject | undefined {
  const [first, second] = ɵtmImportItems(error instanceof TmApiError ? error.problem?.['errors'] : undefined);
  return !second && first?.['code'] === TOO_LARGE_FOR_SYNCHRONOUS ? (first['arguments'] as TmJsonObject) : undefined;
}

/**
 * The codes of a refused import's errors when every listed one is a
 * warning the user may confirm, so the import may run again with them
 * confirmed; none otherwise. A refusal over unconfirmed warnings carries
 * nothing else, so the errors past the listed ones are warnings too, whose
 * codes a later refusal names.
 *
 * @param problem - The refusal's problem body.
 * @returns The codes.
 */
function confirmableOf(problem: TmJsonObject): readonly string[] {
  const errors = ɵtmImportItems(problem['errors']);
  const codes = errors.map((error) => ((error['arguments'] as TmJsonObject | null | undefined)?.['confirmable'] === true ? ɵtmImportText(error['code']) : null));
  return codes.every((code) => code) ? (codes as string[]) : [];
}

/**
 * The import file's blob policy, from the import entity's file property;
 * the platform's own when the entity model does not describe it.
 *
 * @param entities - The entities.
 * @returns The policy's kind and largest file.
 */
function policyOf(entities: TmEntities): { readonly kind: string; readonly maxSize: number } {
  return (entities.summary('core.Import') && entities.get('core.Import').property('FileId')?.blob) || IMPORT_FILE;
}

/**
 * Opens the import dialog over the search page; it settles as the dialog
 * closes. Internal: the `search.import` page action calls it.
 *
 * @param host - What the dialog reads from the page.
 * @returns A promise that settles as the dialog closes.
 */
export async function ɵtmOpenImportDialog(host: ɵTmImportDialogHost): Promise<void> {
  const { injector, context } = host;
  const l10n = injector.get(TmLocalization);
  l10n.ɵregisterStrings('searchImport', ɵTM_IMPORT_DIALOG_STRINGS_EN);
  const busy = signal(false);
  const ref = injector.get(TmModal).open(ɵTmImportDialog, {
    size: 'lg',
    // Below sm, every popup is a full-width end drawer.
    placement: host.compact ? 'end' : 'center',
    title: l10n.ɵtext('tm.searchImport.title', { plural: untracked(context.descriptor.pluralLabel) })(),
    data: { ...host, busy } satisfies TmImportDialogData,
    // A stray click outside never throws an upload or a plan away; a running write may not be dismissed at all.
    backdropDismiss: false,
    canDismiss: () => !untracked(busy),
    // Leaving the page closes it through the page's leave check, which a running write refuses.
    closeOnNavigation: false,
  });
  await ref.closed;
}

/**
 * The import dialog's body: the file, the check, and the result. Internal:
 * the search page's `search.import` opens it.
 */
@Component({
  selector: 'tm-import-dialog',
  imports: [NgComponentOutlet, TmAlert, TmButton, TmDropzone, TmImportResultView, TmModalFooter, TmProgressBar],
  providers: [provideTmPageScope()],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-import-dialog', '[attr.data-step]': 'step()' },
  styles: `
    :host {
      display: grid;
      gap: var(--space-4);
      min-inline-size: 0;
    }

    p {
      margin: 0;
    }

    .tm-import-dialog__lead {
      color: var(--text-strong);
      font-weight: var(--weight-semibold);
    }

    .tm-import-dialog__lead:focus {
      outline: none;
    }

    .tm-import-dialog__template {
      justify-self: start;
    }
  `,
  template: `
    @switch (step()) {
      @case ('file') {
        <!-- Step 1: the file. The drop zone, or the upload's progress, and the template's download. -->
        <p class="tm-import-dialog__lead" tabindex="-1" data-tm-import-lead>{{ text('choose') }}</p>
        @if (sensitive) {
          <p data-tm-import-sensitive>{{ text('sensitive') }}</p>
        }
        @if (uploading(); as upload) {
          <p>{{ text('uploading', { name: upload.name }) }}</p>
          <tm-progress-bar [value]="upload.percent" [label]="text('uploading', { name: upload.name })" />
        } @else if (inspecting()) {
          <p role="status">{{ text('checking') }}</p>
          <tm-progress-bar [value]="null" [label]="text('checking')" />
        } @else {
          <tm-dropzone [accept]="accept" [maxFileSize]="policy.maxSize" (filesSelected)="pick($event)" />
        }
        @if (problem(); as message) {
          <tm-alert kind="error" data-tm-import-problem>{{ message }}</tm-alert>
        }
        <button tmButton type="button" variant="ghost" class="tm-import-dialog__template" data-tm-import-template (click)="data.template()">
          {{ text('template') }}
        </button>
        <div tmModalFooter>
          <button tmButton type="button" variant="secondary" data-tm-import-cancel (click)="ref.close()">{{ text('cancel') }}</button>
        </div>
      }

      @case ('check') {
        <!-- Step 2: the check, whose component loaded before the step showed. -->
        @if (check(); as type) {
          <ng-container *ngComponentOutlet="type; inputs: checkInputs" />
        }
      }

      @case ('result') {
        <!-- Step 4: the result, over the running import first. -->
        <tm-import-result-view tabindex="-1" data-tm-import-lead [result]="result()" [running]="running()" />
        @if (!running()) {
          <div tmModalFooter>
            @if (failed()) {
              @if (answer() !== null) {
                <button tmButton type="button" variant="ghost" data-tm-import-back (click)="back()">{{ text('back') }}</button>
              }
              <button tmButton type="button" variant="secondary" data-tm-import-another (click)="another()">{{ text('another') }}</button>
              @if (confirmable().length > 0) {
                <button tmButton type="button" variant="primary" data-tm-import-anyway (click)="run(confirmable())">{{ text('importAnyway') }}</button>
              }
            } @else {
              <button tmButton type="button" variant="primary" data-tm-import-done (click)="ref.close()">{{ text('done') }}</button>
            }
          </div>
        }
      }
    }
  `,
})
export class ɵTmImportDialog {
  readonly #l10n = inject(TmLocalization);
  readonly #telemetry = inject(TmTelemetry);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #injector = inject(Injector);

  /** What the page hands the dialog. */
  protected readonly data = inject(TM_MODAL_DATA) as TmImportDialogData;

  /** The dialog's modal. */
  protected readonly ref = inject(TmModalRef);

  /** The entity's name. */
  readonly #entity = this.data.context.descriptor.name;

  /** The API, which the page's tenant answers. */
  readonly #api = this.data.injector.get(TmApi);

  /** The user's preferences, where the entity's last import mode and key are kept. */
  readonly #preferences = this.data.injector.get(TmPreferences);

  /** The import file's blob policy: its kind and its largest file. */
  protected readonly policy = policyOf(inject(TmEntities));

  /** The drop zone's accepted files: Excel workbooks only, which is all the importer reads. */
  protected readonly accept = `.xlsx,${XLSX}`;

  /** What the user may do, and which of it asks for their sign-in. */
  readonly #permissions = inject(TmPermissions);

  /** Whether importing asks the user to confirm it is them. */
  protected readonly sensitive = this.#permissions.sensitive(this.#entity, 'Save');

  /** The step on screen. */
  protected readonly step = signal<TmImportStep>('file');

  /** The upload in flight: the file's name and how much of it has gone; `null` for none. */
  protected readonly uploading = signal<{ readonly name: string; readonly percent: number } | null>(null);

  /** Whether an inspection runs. */
  protected readonly inspecting = signal(false);

  /** What went wrong with the last pick, upload or inspection, shown under the drop zone; `null` for nothing. */
  protected readonly problem = signal<string | null>(null);

  /** What `inspect-import` answered of the uploaded file; `null` before the first inspection. */
  protected readonly answer = signal<TmJsonObject | null>(null);

  /** The choices made for the columns that came unmapped, by column. */
  readonly #choices = signal<ReadonlyMap<string, ɵTmImportChoice>>(new Map());

  /** Whether the import ignores every column that maps to nothing. */
  readonly #ignoreUnmapped = signal(false);

  /** The mode and row key the entity's last import ran with, which a new file starts from. */
  readonly #remembered = this.#preferences.get(importKey(this.#entity));

  /** How the import adds and updates rows. */
  readonly #mode = signal<ɵTmImportMode>(untracked(this.#remembered).mode ?? 'Insert');

  /** The natural key the update modes match rows by. */
  readonly #rowKey = signal<string | null>(untracked(this.#remembered).rowKey ?? null);

  /** Whether a background import runs all or nothing. */
  readonly #atomic = signal(false);

  /**
   * Whether the file must be split: it is above what the tab imports, and
   * its import never runs in the background, since its save needs the
   * user's sign-in, or the read an update mode does.
   */
  readonly #split = computed(
    () => this.answer()?.['requiresBackground'] === true && (this.sensitive || (this.#mode() !== 'Insert' && this.#permissions.sensitive(this.#entity, 'Read'))),
  );

  /** Whether an import runs in the tab. */
  protected readonly running = signal(false);

  /** The import's outcome, or its refusal's problem body; `null` while it runs. */
  protected readonly result = signal<TmJsonObject | null>(null);

  /** Whether the result is a refusal. */
  protected readonly failed = signal(false);

  /** The codes Import anyway confirms: every refusal's since the last plain Import, while each error is a warning; none otherwise. */
  protected readonly confirmable = signal<readonly string[]>([]);

  /** The warnings' codes the refusals since the last plain Import named, which Import anyway confirms together. */
  #warned: readonly string[] = [];

  /** The check step's component, once its chunk has loaded. */
  protected readonly check = signal<Type<ɵTmImportCheck> | null>(checkType);

  /** The check step's inputs: the state it reads and writes, and what its buttons do. */
  protected readonly checkInputs: { readonly model: ɵTmImportCheckModel } = {
    model: {
      entity: this.#entity,
      answer: this.answer.asReadonly(),
      choices: this.#choices,
      ignoreUnmapped: this.#ignoreUnmapped,
      mode: this.#mode,
      rowKey: this.#rowKey,
      atomic: this.#atomic,
      split: this.#split,
      inspecting: this.inspecting.asReadonly(),
      busy: this.data.busy.asReadonly(),
      inspect: () => void this.#inspect(),
      run: () => void this.run([]),
      another: () => this.another(),
    },
  };

  /** The uploaded file's staged blob; `null` before an upload ends. */
  #fileId: number | null = null;

  /** The upload or the inspection in flight, which a new one and the dialog's end abort. */
  #controller: AbortController | null = null;

  /**
   * Aborts what is in flight as the dialog ends, closes it as the page is
   * left between writes, and moves focus to each later step's lead as it
   * shows.
   */
  constructor() {
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => this.#controller?.abort());
    // Leaving the page closes the dialog, but not while an import writes: its outcome would show nowhere.
    this.data.injector.get(ɵTmLeaveChecks, null)?.add(() => {
      const writing = untracked(this.data.busy);
      if (!writing) {
        this.ref.close();
      }
      return !writing;
    }, destroyRef);
    // The modal places focus as it opens; each step after the first takes it to its lead, so the pressed button's removal never drops it.
    let opened = false;
    effect(() => {
      this.step();
      if (opened) {
        afterNextRender(() => this.#element.querySelector<HTMLElement>('[data-tm-import-lead]')?.focus(), { injector: this.#injector });
      }
      opened = true;
    });
  }

  /**
   * A string of the dialog's own, in the active language.
   *
   * @param key - Its key under `tm.searchImport`.
   * @param args - Its arguments.
   * @returns The string.
   */
  protected text(key: string, args?: Readonly<Record<string, string | number>>): string {
    return this.#l10n.ɵtext(`tm.searchImport.${key}`, args)();
  }

  /**
   * Takes a pick: the first workbook starts over from nothing of the last
   * file's and uploads at once while the check step's chunk loads, then
   * the file is inspected; a file the drop zone refused says why.
   *
   * @param selection - The files picked.
   */
  protected async pick(selection: TmFileSelection): Promise<void> {
    const file = selection.accepted[0];
    if (file === undefined) {
      const rejected = selection.rejected[0];
      this.problem.set(
        rejected?.reason === 'size'
          ? this.#l10n.ɵtext('tm.value.fileTooLarge', { max: ɵtmByteSize(this.policy.maxSize, untracked(this.#l10n.locale)) })()
          : this.text('choose'),
      );
      return;
    }
    // A new file starts with nothing of the last one's: its plan, its choices, its mode and its key.
    this.another();
    // A failed load says so as the inspection needs it.
    loadCheck().catch(() => undefined);
    const controller = this.#restart();
    this.uploading.set({ name: file.name, percent: 0 });
    try {
      const blob = await this.#api.upload(this.policy.kind, file, {
        fileName: file.name,
        signal: controller.signal,
        onProgress: (fraction) => this.uploading.update((upload) => upload && { ...upload, percent: Math.round(fraction * 100) }),
      });
      this.#fileId = blob.id;
    } catch (error) {
      await this.#failed(error, false);
      return;
    } finally {
      this.uploading.set(null);
    }
    await this.#inspect();
  }

  /**
   * Imports the file: in the tab, a write that is never aborted while the
   * dialog may not be dismissed, its outcome or its refusal shown as the
   * result; a large file in the background, which closes the dialog. A file
   * the tab's import finds too large after all goes to the background once,
   * all or nothing, or back to the check when it may not. A plain Import,
   * with nothing confirmed, forgets the warnings the earlier refusals named.
   *
   * @param confirmations - The warnings' codes the user confirmed.
   */
  protected async run(confirmations: readonly string[]): Promise<void> {
    const answer = untracked(this.answer);
    // A file to split imports nowhere; the check says so, with Import disabled.
    if (answer === null || this.#fileId === null || untracked(this.data.busy) || untracked(this.#split)) {
      return;
    }
    // A plain Import starts the warnings to confirm afresh.
    if (confirmations.length === 0) {
      this.#warned = [];
    }
    const mode = untracked(this.#mode);
    const rowKey = mode === 'Insert' ? null : (untracked(this.#rowKey) ?? ɵtmImportText(answer['defaultRowKey']));
    // The entity's next import starts from this one's mode and key.
    this.#preferences.set(importKey(this.#entity), mode === 'Insert' ? {} : { mode, ...(rowKey !== null && { rowKey }) });
    const body: TmJsonObject = {
      fileId: this.#fileId,
      mode,
      ...(rowKey !== null && { rowKey }),
      sheetMappings: [],
      columnMappings: this.#mappings(),
      ignoreUnmappedColumns: untracked(this.#ignoreUnmapped),
      ignoreSheetStamps: false,
    };
    const segment = this.data.segment;
    this.data.busy.set(true);
    try {
      if (answer['requiresBackground'] === true) {
        // --- In the background: the job's toast tracks it, and the dialog closes ---
        const start = { ...body, atomic: answer['atomicAllowed'] === true && untracked(this.#atomic) };
        const accepted = await this.#api.write<{ readonly jobId: number }>(`${segment}/import/start`, start, { confirmations });
        this.data.injector.get(TmOutcomeToasts).jobStarted(accepted.jobId);
        this.#report('started');
        this.data.busy.set(false);
        this.ref.close();
        return;
      }
      // --- In the tab: the result step shows it running, and then its outcome ---
      this.#clear();
      this.running.set(true);
      this.step.set('result');
      let outcome: TmJsonObject;
      try {
        outcome = await this.#api.write<TmJsonObject>(`${segment}/import`, body, { confirmations });
      } catch (error) {
        const refused = tooLargeForSynchronous(error);
        if (!refused) {
          throw error;
        }
        // --- A plan that undercounted the rows: the check now shows the file as the large one it is,
        // to import all or nothing, as this import was, where the server allows it. The refusal says so
        // of the rows it counted, which the plan's answer may not hold for ---
        const atomicAllowed = (refused['atomicAllowed'] ?? answer['atomicAllowed']) === true;
        this.answer.set({ ...answer, requiresBackground: true, atomicAllowed });
        this.#atomic.set(atomicAllowed);
        this.back();
        if (atomicAllowed && !untracked(this.#split)) {
          this.data.busy.set(false);
          await this.run(confirmations);
        } else {
          // Nothing starts: the check says to split the file, or that the background saves it in parts.
          this.#report('failed');
        }
        return;
      }
      this.result.set(outcome);
      this.#imported();
      this.#report('imported');
    } catch (error) {
      await this.#failed(error, true);
    } finally {
      this.running.set(false);
      this.data.busy.set(false);
    }
  }

  /** Goes back from a refusal to the check, with the same file and choices. */
  protected back(): void {
    this.#clear();
    this.step.set('check');
  }

  /** Forgets the last import's result. */
  #clear(): void {
    this.result.set(null);
    this.failed.set(false);
  }

  /** Starts over with another file. */
  protected another(): void {
    this.#controller?.abort();
    this.#fileId = null;
    this.#choices.set(new Map());
    this.answer.set(null);
    this.#clear();
    this.problem.set(null);
    this.#ignoreUnmapped.set(false);
    // The mode and key start as the entity's last import ran; the inspection keeps the key only if the file offers it.
    const remembered = untracked(this.#remembered);
    this.#mode.set(remembered.mode ?? 'Insert');
    this.#rowKey.set(remembered.rowKey ?? null);
    this.#atomic.set(false);
    this.step.set('file');
  }

  /**
   * Inspects the uploaded file with the choices made so far, beside the
   * check step's chunk; the answer replaces the last one. The row key
   * stays while the answer still offers it, and otherwise takes the
   * answer's default; with none offered, the mode is Insert again. An
   * inspection aborts the one before it.
   */
  async #inspect(): Promise<void> {
    const controller = this.#restart();
    this.inspecting.set(true);
    try {
      const [answer, check] = await Promise.all([
        this.#api.read<TmJsonObject>(
          `${this.data.segment}/inspect-import`,
          { fileId: this.#fileId, sheetMappings: [], columnMappings: this.#mappings() },
          { signal: controller.signal },
        ),
        loadCheck(),
      ]);
      // A key the new answer no longer offers (its column now ignored, say) gives way to the answer's default.
      const candidates = ɵtmImportTexts(answer['rowKeyCandidates']);
      if (!candidates.includes(untracked(this.#rowKey) as string)) {
        this.#rowKey.set(ɵtmImportText(answer['defaultRowKey']) ?? candidates[0] ?? null);
      }
      // With no key left, the update modes are disabled, so the mode falls back to adding rows.
      if (candidates.length === 0) {
        this.#mode.set('Insert');
      }
      this.check.set(check);
      this.answer.set(answer);
      this.step.set('check');
      this.#report('inspected');
    } catch (error) {
      await this.#failed(error, false);
    } finally {
      if (this.#controller === controller) {
        this.inspecting.set(false);
      }
    }
  }

  /** The column mappings of the choices made so far. */
  #mappings(): TmJsonObject[] {
    return [...untracked(this.#choices).values()].map((choice) => ({ sheet: choice.sheet, column: choice.column, path: choice.path }));
  }

  /**
   * Aborts the upload or the inspection in flight, and starts the next.
   *
   * @returns The next one's controller.
   */
  #restart(): AbortController {
    this.#controller?.abort();
    return (this.#controller = new AbortController());
  }

  /**
   * Answers a failure. A cancelled call says nothing. A refusal with errors
   * (an `ImportException`) shows them as the result, with Import anyway
   * when each is a warning the user may confirm. Any other API failure
   * shows under the drop zone before the first plan, and in the error
   * presenter's dialog once there is one, back on the check. A step-up, or
   * a tenant that is gone or unavailable, goes to the presenter even before
   * the first plan, since only its dialog signs in again or leaves the
   * tenant: the first inspection of a stack whose save is sensitive asks
   * for the step-up. An import that may have gone through closes the dialog,
   * whose Import would add the file's rows again, and the presenter says over
   * the page to check the list first; one that provably saved nothing keeps
   * the check, ready to try again.
   *
   * @param error - The failure.
   * @param imported - Whether an import's write failed, rather than an upload or an inspection.
   * @throws The failure, when it is not an API error.
   */
  async #failed(error: unknown, imported: boolean): Promise<void> {
    if (!(error instanceof TmApiError)) {
      throw error;
    }
    if (error.kind === 'cancelled') {
      return;
    }
    this.#report('failed');
    const problem = error.problem;
    // A refusal at the file's cells shows as the result; an upload the blob store refused says why under the drop zone.
    if (error.kind === 'validation' && problem !== null && problem.code !== 'blob-rejected' && Array.isArray(problem['errors'])) {
      this.result.set(problem);
      this.failed.set(true);
      // Each refusal's warnings join the earlier ones', so a resend confirms them all, up to the most one request may.
      const codes = imported ? confirmableOf(problem) : [];
      this.#warned = codes.length > 0 ? [...new Set([...this.#warned, ...codes])] : [];
      this.confirmable.set(this.#warned.length <= MAX_CONFIRMATIONS ? this.#warned : []);
      this.step.set('result');
      return;
    }
    // --- An import that committed, or may have: nothing here may send the file again, and the page shows what it saved ---
    const unproven = imported && ɵtmSaveMayHaveCommitted(error);
    if (unproven) {
      this.data.busy.set(false);
      this.#imported();
      this.ref.close();
    }
    const { TmErrorPresenter } = await import('@tellma/core/errors');
    const presenter = this.data.injector.get(EnvironmentInjector).get(TmErrorPresenter);
    // An unproven import is worded as an unproven create, which points to the entity's list.
    const context = { kind: unproven ? 'save' : 'action', create: unproven, entity: this.#entity } as const;
    // With a plan in hand (an import's write, or a choice's inspection), the check stays, so the step can be tried again.
    if (unproven || untracked(this.answer) !== null) {
      if (!unproven) {
        this.step.set('check');
      }
      await presenter.present(error, context);
      return;
    }
    // Before the first plan the message shows under the drop zone, which stays should the user decline the presenter's dialog.
    this.problem.set(untracked(presenter.describe(error, context).message));
    this.step.set('file');
    if (PRESENTED.includes(error.kind)) {
      await presenter.present(error, context);
    }
  }

  /** After an import committed: the entity's remembered pages turn stale, and the page reads again. */
  #imported(): void {
    const { injector, context } = this.data;
    const tenantId = injector.get(TmUrls).tenantId();
    if (tenantId !== null) {
      injector.get(TmPageState).markStale({ tenantId, entity: this.#entity });
    }
    context.refresh();
  }

  /**
   * Reports a stage of the import to the telemetry.
   *
   * @param stage - How it went.
   */
  #report(stage: TmImportStage): void {
    const answer = untracked(this.answer);
    this.#telemetry.event('tm.search.import', { stage, mode: untracked(this.#mode).toLowerCase(), rows: bucket(ɵtmImportCount(answer?.['totalRows'])) });
  }
}
