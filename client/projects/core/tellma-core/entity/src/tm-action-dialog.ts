// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { NgComponentOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ErrorHandler,
  inject,
  InjectionToken,
  Injector,
  signal,
  type Signal,
  type Type,
} from '@angular/core';
import {
  form,
  required,
  requiredError,
  submit,
  validate,
  type FieldTree,
  type SchemaPathTree,
  type ValidationError,
} from '@angular/forms/signals';
import { NavigationEnd, Router } from '@angular/router';
import {
  TmApiError,
  TmDisplayNames,
  TmEntities,
  TmLocalization,
  TmServerText,
  type TmActionFieldDescriptor,
  type TmEntityActionDescriptor,
  type TmId,
  type TmJson,
  type TmJsonObject,
  type TmLazyComponent,
  TmPageContexts,
  provideTmPageScope,
  type TmProblemError,
  type TmStringTree,
  type TmValueDescriptor,
} from '@tellma/core';
import { tmSplitErrorPath, tmWalkErrorPath, ɵtmSaveMayHaveCommitted } from '@tellma/core/error-paths';
import { TM_UI_TRANSLATE } from '@tellma/core-ui';
import { TmAlert } from '@tellma/core-ui/alert';
import { TmBusyOverlay } from '@tellma/core-ui/busy-overlay';
import { TmButton } from '@tellma/core-ui/button';
import { TmReference } from '@tellma/core-ui/copy';
import { TM_MODAL_DATA, TmModal, TmModalFooter, TmModalRef, type TmModalSize } from '@tellma/core-ui/modal';

import { ɵtmRunAction } from './tm-action-run';
import {
  ɵTM_ACTION_DIALOG,
  ɵtmLoad,
  type TmActionDialogContext,
  type TmActionDialogRunOptions,
  type TmEntityActionOptions,
  type TmEntityActionOutcome,
} from './tm-entity-actions';

// An entity action's dialog (spec 0031 §10.4), which `TmEntityActions.dialog`
// loads on first use: a `TmModal` titled with the action's label, holding
// either the dialog the action's declaration names or one generated from its
// arguments' fields, and the context both run the action through. A run goes
// under the busy overlay and through the confirmation loop; the server's
// argument errors land on the dialog's form by the error-path walk (§8.5),
// a step-up goes to the error presenter, which asks before it signs in again
// (spec 0032 §4.3), and every other failure lists in an alert atop the
// dialog, with the call's reference, headed as the presenter words the error
// (spec 0024 §11) once its chunk loads, else in the dialog's own words. A partial failure that carries results
// counts as a run, since the server kept them (spec 0018 §3.3). An action
// that committed and lost its result closes the dialog, whose form would
// run it again, and its opener shows the error. A history
// move closes the dialog once the page has moved, unless a run is in flight
// or the dialog's guard keeps it. Its strings ship here, under
// `tm.actionDialog`, since only this chunk reads them. A generated form's
// fields are the editing entry point's, loaded with `import()` before the
// modal opens, so this chunk never reaches the editors statically.

/**
 * The action dialog's English strings, under `tm.actionDialog`. Internal:
 * the dialog registers them.
 */
export const ɵTM_ACTION_DIALOG_STRINGS_EN = {
  failed: "The action couldn't be completed.",
  item: '{label}: {message}',
  outcomeUnknown: {
    title: "We couldn't confirm this",
    message: 'Check whether it ran before you run it again.',
  },
} as const satisfies TmStringTree;

/** What the dialog loads from `@tellma/core/entity-editing`, which it reaches only with `import()`. */
export interface ɵTmEntityEditingModule {
  /** A labelled value editor, one per generated argument. */
  readonly ɵTmValueFormField: Type<unknown>;
}

/**
 * Loads the error presenter's entry point, which words a failure and asks
 * before a step-up. Internal: the default loads the lazy entry point; a test
 * provides a loader that fails, as an offline load or a deploy that removed
 * the chunk would.
 */
export const ɵTM_ACTION_DIALOG_ERRORS = new InjectionToken<() => Promise<typeof import('@tellma/core/errors')>>('TmActionDialogErrors', {
  providedIn: 'root',
  factory: () => () => import('@tellma/core/errors'),
});

/** The kind of a server error placed on a dialog's field. */
const SERVER_ERROR = 'tm.server';

/** What the dialog host is opened with. */
interface TmActionDialogData {
  /** The entity. */
  readonly entity: string;
  /** The action. */
  readonly action: TmEntityActionDescriptor;
  /** The rows. */
  readonly ids: readonly TmId[];
  /** The invoker's initial arguments and request options. */
  readonly options: TmEntityActionOptions;
  /** The declared dialog's component; `null` for the generated one. */
  readonly component: Type<unknown> | null;
  /** The generated form's labelled value editor; `null` with a declared dialog. */
  readonly field: Type<unknown> | null;
  /** The outcome of the last run the server kept, a success or a partial failure's results, which a dismissal still reports; and the error of one that committed and lost its result. */
  readonly ran: { outcome: TmEntityActionOutcome | null; lost?: TmApiError };
}

/** One argument of the generated dialog. */
interface TmGeneratedField {
  /** The argument's metadata. */
  readonly field: TmActionFieldDescriptor;
  /** Its label. */
  readonly label: Signal<string>;
  /** What its editor reads: the type facts, with a slot's content direction; none for a field of no group. */
  readonly property: TmValueDescriptor & { readonly contentDir: 'ltr' | 'rtl' | undefined };
  /** Its field in the dialog's form. */
  readonly tree: FieldTree<unknown>;
}

/** A server error on a generated field, as the run that reported it recorded it. */
interface TmPlacedError {
  /** The field's value at that run, as JSON: the error shows while the value is that one. */
  readonly value: string;
  /** The message. */
  readonly message: Signal<string>;
}

/** A failure as the dialog's alert shows it. */
interface TmShownFailure {
  /** The alert's heading. */
  readonly heading: Signal<string>;
  /** The problem's detail; empty for none. */
  readonly detail: Signal<string>;
  /** The errors no field shows. */
  readonly items: readonly Signal<string>[];
  /** The call's reference for support; empty for none. */
  readonly traceId: string;
  /** The failure's code, which the dialog's page context lists. */
  readonly code: string;
}

/** The generated forms' per-dialog ids. */
let nextId = 0;

/**
 * A field's value as JSON, to compare with the value a server error was
 * reported for.
 *
 * @param value - The value.
 * @returns Its JSON.
 */
function json(value: unknown): string {
  return JSON.stringify(value ?? null);
}

/**
 * Opens an action's dialog and resolves once it closes. Internal: the
 * dialog's decision in the run's chunk calls it.
 *
 * @param injector - The root injector.
 * @param entity - The entity.
 * @param action - The action.
 * @param ids - The rows.
 * @param options - The initial arguments and request options.
 * @param editing - A generated form's editors, already loading; loaded here when absent.
 * @returns The outcome the dialog closed with, else that of its last run the server kept; `null` when nothing ran.
 * @throws TmApiError of kind `offline` when a declared dialog's code, or a generated form's editors, cannot load; the error of a run that committed and lost its result.
 */
export async function ɵtmOpenActionDialog(
  injector: Injector,
  entity: string,
  action: TmEntityActionDescriptor,
  ids: readonly TmId[],
  options: TmEntityActionOptions,
  editing?: Promise<ɵTmEntityEditingModule>,
): Promise<TmEntityActionOutcome | null> {
  injector.get(TmLocalization).ɵregisterStrings('actionDialog', ɵTM_ACTION_DIALOG_STRINGS_EN);
  // A declared dialog's code loads before the modal opens.
  const declared: TmLazyComponent | undefined = action.declaration?.dialog;
  const loaded = declared === undefined ? null : await ɵtmLoad(declared);
  const component = loaded === null ? null : typeof loaded === 'function' ? loaded : loaded.default;
  // A generated form's editors load before the modal opens, from the editing entry point.
  const field =
    component === null
      ? (await (editing ?? ɵtmLoad(() => import('@tellma/core/entity-editing' as string) as Promise<ɵTmEntityEditingModule>))).ɵTmValueFormField
      : null;
  const ran: TmActionDialogData['ran'] = { outcome: null };
  // A declared dialog may name its own size with a static `ɵtmModalSize`, such as a one-field dialog's `sm`.
  const size = (component as { readonly ɵtmModalSize?: TmModalSize } | null)?.ɵtmModalSize ?? 'md';
  const ref = injector.get(TmModal).open<TmEntityActionOutcome | null>(ɵTmActionDialog, {
    size,
    title: action.label(),
    data: { entity, action, ids, options, component, field, ran } satisfies TmActionDialogData,
    // The dialog answers a history move itself, once the page has moved.
    closeOnNavigation: false,
  });
  const result = await ref.closed;
  if (ran.lost) {
    throw ran.lost;
  }
  // A dismissal, or a close with no outcome, after a run that stayed open still reports that run.
  return (result.via === 'api' ? result.value : null) ?? ran.outcome;
}

/**
 * An action dialog's body: the alert of the last failed run, then the
 * declared dialog, or the generated form, one field per argument, and its
 * footer of Cancel and the action. Internal: opened by the action dialog.
 */
@Component({
  selector: 'tm-action-dialog',
  imports: [NgComponentOutlet, TmAlert, TmButton, TmModalFooter, TmReference],
  providers: [provideTmPageScope()],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: grid;
      gap: var(--space-4);
    }
    .tm-action-dialog__failure p,
    .tm-action-dialog__failure ul {
      margin: var(--space-1) 0 0;
    }
    .tm-action-dialog__failure ul {
      padding-inline-start: var(--space-5);
    }
    .tm-action-dialog__reference {
      margin-block-start: var(--space-2);
    }
    .tm-action-dialog__form {
      display: grid;
      gap: var(--space-4);
    }
  `,
  template: `
    <!-- The last failed run's errors that no field shows, and its reference -->
    @if (failure(); as shown) {
      <tm-alert class="tm-action-dialog__failure" kind="error" live="assertive" [heading]="shown.heading()">
        @if (shown.detail(); as detail) {
          <p>{{ detail }}</p>
        }
        @if (shown.items.length > 0) {
          <ul>
            @for (item of shown.items; track $index) {
              <li>{{ item() }}</li>
            }
          </ul>
        }
        @if (shown.traceId) {
          <tm-reference class="tm-action-dialog__reference" [value]="shown.traceId" />
        }
      </tm-alert>
    }
    @if (data.component; as component) {
      <!-- The declared dialog, which injects the context -->
      <ng-container *ngComponentOutlet="component; injector: outlet" />
    } @else {
      <!-- The generated form: one field per argument, in order -->
      <form class="tm-action-dialog__form" novalidate [id]="formId" (submit)="apply($event)">
        @for (generated of fields; track generated.field.name) {
          <ng-container *ngComponentOutlet="data.field; inputs: { label: generated.label(), property: generated.property, field: generated.tree }" />
        }
      </form>
      <div tmModalFooter>
        <button tmButton type="button" variant="secondary" (click)="context.close()">{{ cancel() }}</button>
        <button tmButton type="submit" [attr.form]="formId" [variant]="data.action.destructive ? 'danger' : 'primary'" [pending]="context.running()">
          {{ data.action.label() }}
        </button>
      </div>
    }
  `,
})
export class ɵTmActionDialog {
  readonly #injector = inject(Injector);
  readonly #ref = inject<TmModalRef<TmEntityActionOutcome | null>>(TmModalRef);
  readonly #busy = inject(TmBusyOverlay);
  readonly #localization = inject(TmLocalization);
  readonly #serverText = inject(TmServerText);
  readonly #names = inject(TmDisplayNames);
  readonly #entities = inject(TmEntities);
  readonly #errors = inject(ɵTM_ACTION_DIALOG_ERRORS);
  readonly #running = signal(false);
  readonly #failure = signal<TmShownFailure | null>(null);

  /** The server's errors on the generated form's fields, by argument, from the last run. */
  readonly #placed = signal<Readonly<Record<string, readonly TmPlacedError[]>>>({});

  /** The action, its rows and the invoker's options. */
  protected readonly data = inject<TmActionDialogData>(TM_MODAL_DATA);

  /** The last failed run's errors that no field shows. */
  protected readonly failure = this.#failure.asReadonly();

  /** Cancel's label, the component library's. */
  protected readonly cancel = inject(TM_UI_TRANSLATE)('confirm.cancel');

  /** The generated form's id, which its submit button names. */
  protected readonly formId = `tm-action-dialog-${nextId++}`;

  /** The context the dialog runs the action through. */
  protected readonly context: TmActionDialogContext = {
    entity: this.data.entity,
    action: this.data.action,
    ids: this.data.ids,
    initial: this.data.options.arguments ?? {},
    running: this.#running.asReadonly(),
    run: (args, options) => this.#run(args, options ?? {}),
    close: (outcome) => this.#ref.close(outcome ?? null),
    guard: (check, unsaved) => {
      this.#ref.ɵsetCanDismiss(check ?? undefined);
      this.#ref.unsaved = unsaved;
    },
  };

  /** The declared dialog's injector, which provides the context. */
  protected readonly outlet = Injector.create({ providers: [{ provide: ɵTM_ACTION_DIALOG, useValue: this.context }], parent: this.#injector });

  /** Registers the dialog's overlay page context, says whether its form holds input, and closes the dialog on a history move. */
  constructor() {
    // --- A history move (Back, Forward) that the page let through closes the dialog, as the user's own dismissal ---
    // Through the guard, so a shown secret is not lost, and never while a run is in flight, whose answer the opener
    // still needs; a move the page's leave guard refused leaves the dialog as it was.
    const router = inject(Router);
    const moves = router.events.subscribe((event) => {
      if (event instanceof NavigationEnd && router.lastSuccessfulNavigation()?.trigger === 'popstate' && !this.#running()) {
        this.#ref.ɵdismiss('close-button');
      }
    });
    inject(DestroyRef).onDestroy(() => moves.unsubscribe());

    // --- The generated form's changes are input that a reload would lose; a declared dialog says so with its guard ---
    if (this.data.component === null) {
      this.#ref.unsaved = this.#form().dirty;
    }

    // --- The dialog's overlay context (spec 0031 §16): the action, its rows and its last failure, above the page ---
    const { entity, action, ids } = this.data;
    inject(TmPageContexts).register({
      kind: 'details',
      entity,
      routeTemplate: 'dialog:action',
      overlay: true,
      title: action.label,
      status: computed(() => (this.#failure() === null ? 'ready' : 'error')),
      state: signal<TmJson>({ action: action.name, ids: [...ids] }).asReadonly(),
      errors: computed(() => {
        const shown = this.#failure();
        return shown === null
          ? []
          : [{ source: 'request' as const, code: shown.code, message: shown.heading(), ...(shown.traceId !== '' && { traceId: shown.traceId }) }];
      }),
      actions: signal([]).asReadonly(),
    });
  }

  /** The generated form's model: each argument's initial value, else its empty one. */
  readonly #model = signal<Readonly<Record<string, unknown>>>(
    Object.fromEntries(
      (this.data.action.fields ?? []).map((field) => [
        field.name,
        this.context.initial[field.name] ?? (field.value.array ? [] : field.value.type === 'bool' && !field.value.nullable ? false : null),
      ]),
    ),
  );

  /**
   * The generated form: each argument required as its metadata says (a
   * yes/no needs only an answer, since "no" is one), and the last run's
   * server errors on each, while its value is the one they were reported for.
   */
  readonly #form = form(this.#model, (root) => {
    const paths = root as unknown as Readonly<Record<string, SchemaPathTree<unknown>>>;
    for (const field of this.data.action.fields ?? []) {
      const path = paths[field.name]!;
      if (field.required && field.value.type === 'bool') {
        validate(path, ({ value }) => (value() === null || value() === undefined ? requiredError() : undefined));
      } else if (field.required) {
        required(path);
      }
      validate(path, ({ value }) => {
        const now = json(value());
        return (this.#placed()[field.name] ?? []).filter((placed) => placed.value === now).map((placed) => ({ kind: SERVER_ERROR, message: placed.message() }));
      });
    }
  });

  /**
   * The generated dialog's fields, in the metadata's order. An editor reads
   * its field's content direction, so an Arabic twin's input is
   * right-to-left; the getter reads the descriptor's, which follows the
   * tenant's languages, so the editor's computed sees a change.
   */
  protected readonly fields: readonly TmGeneratedField[] = (this.data.action.fields ?? []).map((field) => ({
    field,
    label: field.label,
    property: {
      ...field.value,
      get contentDir() {
        return field.contentDir;
      },
    },
    tree: (this.#form as unknown as Readonly<Record<string, FieldTree<unknown>>>)[field.name]!,
  }));

  /**
   * Runs the generated dialog's action, once its own checks pass.
   *
   * @param event - The form's submit event.
   */
  protected apply(event: Event): void {
    event.preventDefault();
    const state = this.#form();
    state.markAsTouched();
    // A server error does not stop a retry; a client check does.
    if (!state.errorSummary().some((error) => error.kind !== SERVER_ERROR)) {
      void this.#run(this.#model() as TmJsonObject, { form: this.#form as FieldTree<unknown> as FieldTree<TmJsonObject> });
    }
  }

  /**
   * Runs the action under the busy overlay, then closes with the outcome
   * or shows why it failed: a step-up through the error presenter, any
   * other failure on the form and in the alert.
   *
   * @param args - The arguments.
   * @param options - The form, whether to stay open, a subset of rows and the failures to rethrow.
   * @returns The outcome; `null` when errors show.
   */
  async #run<A>(args: A, options: TmActionDialogRunOptions<A>): Promise<TmEntityActionOutcome | null> {
    const { entity, ids } = this.data;
    // The action sent: the dialog's own, or another of the entity's that the run names.
    const action = this.#entities.get(entity).actions.find((candidate) => candidate.name === options.action) ?? this.data.action;
    let sent: readonly TmId[] = options.ids ?? ids;
    // What the dialog reports, whether this run closes it or a later close without an outcome does:
    // the run's outcome, or what the dialog reports in its place.
    const keep = (outcome: TmEntityActionOutcome): TmEntityActionOutcome => (this.data.ran.outcome = options.report?.(outcome) ?? outcome);
    // Every error of the last run clears as this one starts.
    this.#failure.set(null);
    this.#placed.set({});
    this.#running.set(true);
    try {
      const outcome = await this.#busy.run(
        ɵtmRunAction(this.#injector, entity, options.action ?? action.name, options.ids ?? ids, { ...this.data.options, ...(options.include && { include: options.include }), arguments: args as TmJsonObject }, (rows) => (sent = rows)),
      );
      // A declined warning keeps the dialog open, as it was; a success is reported however the dialog closes.
      if (outcome.kind !== 'declined') {
        const kept = keep(outcome);
        if (!options.keepOpen) {
          this.#ref.close(kept);
        }
      }
      return outcome;
    } catch (error) {
      // --- A partial failure's results were kept (spec 0018 §3.3): the opener re-reads them however the dialog closes ---
      const api = error instanceof TmApiError ? error : null;
      const kept = api?.kind === 'partial-failure' ? (api.problem?.['errorDetails'] as { readonly results?: TmJson } | null | undefined)?.results : null;
      if (Array.isArray(kept) && kept.length > 0) {
        keep({ kind: 'own', result: kept });
      }
      // --- A commit whose result was lost: the dialog closes rather than offer the run again, and the opener shows it ---
      if (api?.code === 'committed-result-lost') {
        this.data.ran.lost = api;
        options.failed?.(error);
        this.#ref.close(null);
        return null;
      }
      if (api !== null && options.rethrow?.includes(api.kind)) {
        throw error;
      }
      if (api === null) {
        // Not the server's answer: reported as the app's error, and shown as a failure.
        this.#injector.get(ErrorHandler).handleError(error);
      }
      options.failed?.(error);
      // --- Spec 0032 §4.3: a step-up asks before it signs in again, coming back to the page; an ended session has its own dialog ---
      if (api?.kind === 'step-up' || api?.kind === 'unauthenticated') {
        // The presenter shows it over the dialog, which stays as it was; the alert does, should its code fail to load.
        const errors = await this.#errors().catch(() => null);
        if (errors !== null) {
          void this.#injector.get(errors.TmErrorPresenter).present(api, { kind: 'action', entity });
          return null;
        }
      }
      await this.#show(api, options.form as FieldTree<unknown> | undefined, args as Readonly<Record<string, unknown>>, sent, action);
      return null;
    } finally {
      this.#running.set(false);
    }
  }

  /**
   * Shows a failed run: its argument errors on the form's fields, the rest
   * in the alert.
   *
   * @param api - The server's failure; `null` for the app's own error.
   * @param tree - The form the argument errors land on.
   * @param args - The arguments the run sent, whose values the generated form's errors are recorded for.
   * @param sent - The rows the last send carried, which a row error's index points into.
   * @param action - The action the run sent, whose fields its argument errors name.
   */
  async #show(
    api: TmApiError | null,
    tree: FieldTree<unknown> | undefined,
    args: Readonly<Record<string, unknown>>,
    sent: readonly TmId[],
    action: TmEntityActionDescriptor,
  ): Promise<void> {
    const { entity } = this.data;
    const generated = this.data.component === null;
    const placed: ValidationError.WithFieldTree[] = [];
    const recorded: Record<string, TmPlacedError[]> = {};
    const items: Signal<string>[] = [];
    // An item that names a field or a row reads "{label}: {message}".
    const listed = (label: (() => string) | null, message: Signal<string>): Signal<string> =>
      label === null ? message : computed(() => this.#localization.ɵtext('tm.actionDialog.item', { label: label(), message: message() })());

    // --- Each validation item: on its field, else listed with what it names ---
    const errors = api?.problem?.['errors'];
    for (const item of Array.isArray(errors) ? (errors as readonly TmProblemError[]) : []) {
      const path = typeof item['path'] === 'string' ? tmSplitErrorPath(item['path']) : null;
      if (path?.[0] === 'arguments') {
        const field = action.fields?.find((candidate) => candidate.name === path[1]);
        const message = this.#serverText.error(item);
        if (generated && field !== undefined && path.length === 2) {
          // The generated form records the error with the value it was sent for (spec 0031 §8.5 step 3).
          (recorded[field.name] ??= []).push({ value: json(args[field.name]), message });
          continue;
        }
        const target = generated || tree === undefined || path.length < 2 ? null : tmWalkErrorPath(tree, path.slice(1));
        if (target?.resolved) {
          placed.push({ kind: SERVER_ERROR, message: message(), fieldTree: target.field });
        } else {
          items.push(listed(field === undefined ? null : field.label, message));
        }
      } else if ((path?.[0] === 'ids' && typeof path[1] === 'number') || path?.[0] === 'id') {
        // A row's error, by its index in the rows sent.
        const row = sent[path[0] === 'id' ? 0 : (path[1] as number)];
        const message = this.#serverText.error(item, entity);
        if (row === undefined) {
          items.push(message);
        } else {
          this.#names.resolve(entity, [row]);
          const name = this.#names.label(entity, row);
          items.push(listed(() => name() ?? String(row), message));
        }
      } else {
        items.push(this.#serverText.error(item, entity));
      }
    }
    this.#placed.set(recorded);
    if (tree !== undefined && placed.length > 0) {
      // A declared dialog's form: each error clears once its field is edited.
      await submit(tree, { action: () => Promise.resolve(placed), ignoreValidators: 'all' });
    }

    // --- The alert: the problem's title and detail, unless every error is on a field ---
    if (api?.kind === 'validation' && items.length === 0 && placed.length + Object.keys(recorded).length > 0) {
      return;
    }
    // The server's answer is worded as the error table words it everywhere else (spec 0024 §11), by
    // the presenter's chunk, which loads only now; the dialog's own words stand in should it fail to
    // load, and for a failure that is not the server's answer.
    const view =
      api !== null
        ? await this.#errors().then(
            (errors) => this.#injector.get(errors.TmErrorPresenter).describe(api, { kind: 'action', entity, mutation: action.mutation }),
            () => null,
          )
        : null;
    this.#failure.set({
      ...(view === null ? this.#localText(api, action.mutation) : { heading: view.title, detail: view.message }),
      items,
      traceId: api?.traceId ?? '',
      code: api?.code ?? 'error',
    });
  }

  /**
   * A failure's heading and detail in the dialog's own words: the problem's
   * title and detail, else a generic heading.
   *
   * @param api - The server's failure; `null` for the app's own error.
   * @param mutation - Whether the action may write.
   * @returns The heading and detail, which follow the language.
   */
  #localText(api: TmApiError | null, mutation: boolean): Pick<TmShownFailure, 'heading' | 'detail'> {
    const text = api?.problem ? this.#serverText.problem(api.problem) : null;
    // A write that may have gone through is worded apart from one never sent or refused, and from an action that only reads.
    const unproven = api && mutation && ɵtmSaveMayHaveCommitted(api);
    // The offline message is the presenter's own string, which has not loaded here; the retry line is in the primary table.
    const words = unproven
      ? { title: 'tm.actionDialog.outcomeUnknown.title', message: 'tm.actionDialog.outcomeUnknown.message' }
      : api?.kind === 'offline'
        ? { title: 'tm.errors.offline.title', message: 'tm.errors.offline.retry' }
        : null;
    const failed = this.#localization.ɵtext('tm.actionDialog.failed');
    return {
      heading: words !== null ? this.#localization.ɵtext(words.title) : computed(() => text?.().title ?? failed()),
      detail: words !== null ? this.#localization.ɵtext(words.message) : computed(() => text?.().detail ?? ''),
    };
  }
}
