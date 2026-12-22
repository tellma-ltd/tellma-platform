// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TmApiError, TmDisplayNames, type TmId, type TmJson, TmLaunchCache, TmLocalization, TmPermissions, TmServerText, TmTelemetry } from '@tellma/core';
import { TM_UI_TRANSLATE } from '@tellma/core-ui';
import { TmButton } from '@tellma/core-ui/button';
import { TmModalFooter } from '@tellma/core-ui/modal';
import { injectTmActionDialog, type TmEntityActionOutcome } from '@tellma/core/entity';

import { tmRegisterAdminStrings } from '../tm-admin-strings';

// The Invite dialog (spec 0032 §4.3), in a chunk of its own: it asks
// "Invite {name}?" or "Invite {n} users?" and explains what happens, on a
// sandbox tenant that no one is emailed, and that a sensitive action asks
// the user to confirm it is them. It runs the action and stays open: one
// user invited closes it; otherwise it lists each user's result. A 502
// partial failure lists the results the server got to, then offers to try
// again for the users it never attempted, whose ids the problem carries as
// strings; the server kept those results, so closing the dialog reports them
// and the page re-reads. A step-up asks the user to sign in again; a 422, or
// any other failure, shows in the dialog's alert.

/** One user's result, as `users/invite` answers it. */
interface TmInviteResult {
  /** The user's id. */
  readonly id: TmId;
  /** `Invited`, `Reinvited` or `Active`; `null` when the row failed. */
  readonly status: string | null;
  /** Why the row failed: a code such as `Users.SubjectMismatch` or `Unique`, or the identity server's text. */
  readonly error: string | null;
}

/** A line of the results list. */
interface TmInviteLine {
  /** The user's id. */
  readonly id: TmId;
  /** The user's name. */
  readonly name: string;
  /** What happened. */
  readonly text: string;
  /** Whether the row failed. */
  readonly failed: boolean;
}

/** The telemetry's outcome of a run. */
type TmInviteOutcome = 'ok' | 'mixed' | 'invalid' | 'partial' | 'error';

/** The results' texts by status, under `tm.admin.invite`. */
const STATUS_KEYS: Readonly<Record<string, string>> = { Invited: 'invited', Reinvited: 'reinvited', Active: 'active' };

/** A server error code, such as `Users.SubjectMismatch`; `Unique` is the one without a dot. */
const ERROR_CODE = /^(?:Unique|[A-Z][A-Za-z0-9]*(?:\.[A-Z][A-Za-z0-9]*)+)$/u;

/**
 * The results an answer lists, by user.
 *
 * @param value - The answer: the action's result, or a partial failure's `errorDetails.results`.
 * @returns The results.
 */
function resultsOf(value: TmJson | undefined): readonly TmInviteResult[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((row) => {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) {
      return [];
    }
    const { id, status, error } = row as { readonly id?: unknown; readonly status?: unknown; readonly error?: unknown };
    return typeof id === 'number' || typeof id === 'string'
      ? [{ id: id as TmId, status: typeof status === 'string' ? status : null, error: typeof error === 'string' ? error : null }]
      : [];
  });
}

/**
 * The count's bucket the telemetry reports.
 *
 * @param count - How many users the dialog invites.
 * @returns The bucket.
 */
function bucket(count: number): string {
  return count <= 1 ? '1' : count <= 10 ? '2-10' : '11+';
}

/**
 * The Invite dialog of `core.User`'s `invite` action: the confirmation,
 * then the results. Internal: the users' declaration loads it.
 */
@Component({
  selector: 'tm-invite-dialog',
  imports: [TmButton, TmModalFooter],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-invite-dialog' },
  styles: `
    :host {
      display: grid;
      gap: var(--space-3);
    }

    p,
    ul {
      margin: 0;
    }

    .tm-invite-dialog__question {
      color: var(--text-strong);
      font-weight: var(--weight-semibold);
    }

    .tm-invite-dialog__results {
      display: grid;
      gap: var(--space-1);
      max-block-size: 50vh;
      overflow: auto;
      padding: 0;
      list-style: none;
    }

    .tm-invite-dialog__name {
      font-weight: var(--weight-semibold);
    }

    .tm-invite-dialog__failed {
      color: var(--error);
    }

    .tm-invite-dialog__retry {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
    }
  `,
  template: `
    @if (lines() === null) {
      <!-- The confirmation: the question, what happens, and the step-up note -->
      <p class="tm-invite-dialog__question">{{ question() }}</p>
      <p>{{ explanation() }}</p>
      @if (sensitive) {
        <p>{{ text('sensitive') }}</p>
      }
      <div tmModalFooter>
        <button tmButton type="button" variant="secondary" (click)="dialog.close()">{{ cancel() }}</button>
        <button tmButton type="button" variant="primary" [pending]="dialog.running()" (click)="invite()">{{ dialog.action.label() }}</button>
      </div>
    } @else {
      <!-- The results: one line per user, then the users never attempted -->
      <p class="tm-invite-dialog__question">{{ text('results') }}</p>
      <ul class="tm-invite-dialog__results">
        @for (line of lines(); track line.id) {
          <li>
            <span class="tm-invite-dialog__name">{{ line.name }}</span>:
            <span [class.tm-invite-dialog__failed]="line.failed">{{ line.text }}</span>
          </li>
        }
      </ul>
      @if (failed().length > 0) {
        <p class="tm-invite-dialog__retry">
          <span>{{ text('notAttempted', { n: failed().length.toString() }) }}</span>
          <button tmButton type="button" variant="secondary" size="sm" [pending]="dialog.running()" (click)="retry()">{{ text('retry') }}</button>
        </p>
      }
      <div tmModalFooter>
        <button tmButton type="button" variant="primary" (click)="dialog.close()">{{ text('close') }}</button>
      </div>
    }
  `,
})
export class TmInviteDialog {
  readonly #l10n = inject(TmLocalization);
  readonly #names = inject(TmDisplayNames);
  readonly #serverText = inject(TmServerText);
  readonly #telemetry = inject(TmTelemetry);
  readonly #docs = inject(TmLaunchCache).docs;

  /** The action dialog's context. */
  protected readonly dialog = injectTmActionDialog();

  /** Whether the action asks the user to confirm it is them. */
  protected readonly sensitive = inject(TmPermissions).sensitive('core.User', 'Invite');

  /** Cancel's label, the component library's. */
  protected readonly cancel = inject(TM_UI_TRANSLATE)('confirm.cancel');

  /** Each user's result so far, by id, in the order they came. */
  readonly #results = signal<ReadonlyMap<string, TmInviteResult> | null>(null);

  /** The ids the server never attempted, from the last partial failure. */
  protected readonly failed = signal<readonly number[]>([]);

  /** The question. */
  protected readonly question = computed(() => {
    const ids = this.dialog.ids;
    return ids.length === 1 ? this.text('one', { name: this.#name(ids[0]!) }) : this.text('many', { n: ids.length.toString() });
  });

  /** What happens: on a sandbox, that no one is emailed. */
  protected readonly explanation = computed(() => {
    if (this.#docs.tenant()?.category === 'Sandbox') {
      return this.text('sandbox');
    }
    const settings = this.#docs.settings();
    const tenant = settings?.names[this.#l10n.contentSlot() - 1] ?? settings?.names[0] ?? '';
    return this.text('normal', { tenant });
  });

  /** The results list's lines, once a run has answered; `null` while the dialog asks. */
  protected readonly lines = computed<readonly TmInviteLine[] | null>(() => {
    const results = this.#results();
    return results === null
      ? null
      : [...results.values()].map((result) => ({
          id: result.id,
          name: this.#name(result.id),
          text: result.status !== null && STATUS_KEYS[result.status] !== undefined ? this.text(STATUS_KEYS[result.status]!) : this.#error(result.error),
          failed: result.status === null,
        }));
  });

  /** Registers the strings. */
  constructor() {
    tmRegisterAdminStrings(this.#l10n);
  }

  /**
   * A string of the dialog's words.
   *
   * @param key - The key under `tm.admin.invite`.
   * @param args - Its arguments.
   * @returns The text.
   */
  protected text(key: string, args?: Readonly<Record<string, string>>): string {
    return this.#l10n.ɵtext(`tm.admin.invite.${key}`, args)();
  }

  /** Invites the dialog's users. */
  protected invite(): Promise<void> {
    return this.#run(undefined);
  }

  /** Invites again the users the server never attempted. */
  protected retry(): Promise<void> {
    return this.#run(this.failed());
  }

  /**
   * Runs the action, staying open, and shows its answer: one user invited
   * closes the dialog, any other answer lists the results, and a partial
   * failure adds the users never attempted.
   *
   * @param ids - The users to retry; the dialog's own when `undefined`.
   */
  async #run(ids: readonly number[] | undefined): Promise<void> {
    const count = this.dialog.ids.length;
    let shown: unknown = null;
    let outcome: TmEntityActionOutcome | null;
    try {
      outcome = await this.dialog.run(
        {},
        { keepOpen: true, rethrow: ['partial-failure'], failed: (error) => (shown = error), ...(ids !== undefined && { ids }) },
      );
    } catch (error) {
      if (!(error instanceof TmApiError) || error.kind !== 'partial-failure') {
        throw error;
      }
      // The server stopped part way: what it did, then the users it never attempted, whose ids come as strings.
      const details = error.problem?.['errorDetails'] as { readonly results?: TmJson; readonly failed?: readonly unknown[] } | undefined;
      this.#merge(resultsOf(details?.results));
      this.failed.set((details?.failed ?? []).map(Number).filter((id) => Number.isFinite(id)));
      this.#report(count, 'partial');
      return;
    }
    if (outcome === null) {
      // The alert shows it: a 422's rows' errors, or any other failure.
      this.#report(count, shown instanceof TmApiError && shown.kind === 'validation' ? 'invalid' : 'error');
      return;
    }
    const results = outcome.kind === 'own' ? resultsOf(outcome.result) : [];
    this.failed.set([]);
    const sentAll = results.every((result) => result.status !== null);
    this.#report(count, sentAll ? 'ok' : 'mixed');
    // One user invited closes the dialog; the re-read page shows the new state.
    if (ids === undefined && count === 1 && results.length === 1 && results[0]!.status !== null) {
      this.dialog.close(outcome);
      return;
    }
    this.#merge(results);
  }

  /**
   * Adds results to the list, a retried user's replacing their earlier one.
   *
   * @param results - The results.
   */
  #merge(results: readonly TmInviteResult[]): void {
    this.#results.update((current) => {
      const next = new Map(current ?? []);
      for (const result of results) {
        next.set(String(result.id), result);
      }
      return next;
    });
  }

  /**
   * Reports a run to the telemetry.
   *
   * @param count - How many users the dialog invites.
   * @param outcome - How the run went.
   */
  #report(count: number, outcome: TmInviteOutcome): void {
    this.#telemetry.event('tm.admin.users.invite', { count: bucket(count), outcome });
  }

  /**
   * A user's name, else their id while it is unknown.
   *
   * @param id - The user's id.
   * @returns The name.
   */
  #name(id: TmId): string {
    return this.#names.label('core.User', id)() ?? String(id);
  }

  /**
   * A failed row's error: a server code's message in the active language, else the identity server's text.
   *
   * @param error - The row's error.
   * @returns The text.
   */
  #error(error: string | null): string {
    if (error === null || error === '') {
      return '';
    }
    return ERROR_CODE.test(error) ? this.#serverText.error({ code: error, message: error })() : error;
  }
}
