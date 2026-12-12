// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  Injector,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  TmApi,
  TmApiError,
  TmDisplayNames,
  type TmEntityType,
  type TmId,
  type TmJson,
  type TmJsonObject,
  TmLaunchCache,
  TmLocalization,
  type TmProblemError,
  TmServerText,
  TmUrls,
} from '@tellma/core';
import { tmIcuArguments, ɵtmFollowJob } from '@tellma/core/attention-rows';
import { injectTmDetails, TmDetailsKit } from '@tellma/core/details';
import type { TmEntitiesResult } from '@tellma/core/entity';
import { TmImportResultView } from '@tellma/core/import-result';
import { TmAlert } from '@tellma/core-ui/alert';
import { TmButton } from '@tellma/core-ui/button';
import { TmSkeleton } from '@tellma/core-ui/skeleton';

import { TmJsonField } from '../json/tm-json-field';
import { ɵTmTransferExpiry, ɵTmTransferResource } from './tm-transfer-fields';
import { tmRegisterTransferStrings } from './tm-transfer-strings';

// The import page's layout (spec 0032 §11), view-only, since the imports'
// stack never saves. From the top:
// - a stopped import's warning, whose result lists the rows it saved;
// - an import paused on warnings (its job `PendingConfirmation`): a warning
//   that says so; anyone but the initiator also reads whom it waits for and
//   sees nothing more, while the initiator gets Confirm and Stop, and the
//   Result card lists the warnings, read through `jobs/get`, as the import
//   dialog lists confirmable errors (spec 0030 §13.3);
// - the import's fields;
// - the Result card over the stored result, with the bar and the job's
//   percent while it runs; or, for a job that ended with no result
//   (cancelled before its claim, or failed with no outcome recorded), an
//   alert in its place with a link to the job's page, which shows the error;
// - the request as the server stored it, in a collapsed card.
// While the import's job is pending or running, the page follows it by the
// shared rule (tmFollowJob), re-reading quietly, and announces each status
// change politely. The job's status and percent arrive with every read as
// the job's related row (spec 0020 §2.3), so following costs one read.

/** A paused import's warnings, ready for the result view and Confirm. */
interface TmImportWarnings {
  /** The result the view renders: each warning as a confirmable error, with the count of them all. */
  readonly result: TmJsonObject;
  /** The warnings' distinct keys, which Confirm sends. */
  readonly keys: readonly string[];
}

/** A job that ended with no result: how it ended, which says what its alert reads. */
type TmEndedJob = 'Cancelled' | 'Failed';

/** The code of a confirmation the job no longer waits for: its warnings moved on. */
const NOT_PENDING = 'Jobs.NotPendingConfirmation';

/** The announcement key of each status change worth announcing, but a failure, whose words depend on its result. */
const ANNOUNCED: Readonly<Record<string, string>> = {
  Succeeded: 'tm.admin.imports.finished',
  Cancelled: 'tm.admin.imports.stoppedNow',
  PendingConfirmation: 'tm.admin.imports.awaiting',
};

/**
 * An object member of a JSON value, or `null`.
 *
 * @param value - The value.
 * @returns The object, or `null` when the value is not one.
 */
function objectOf(value: TmJson | undefined): TmJsonObject | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as TmJsonObject) : null;
}

/**
 * A JSON text column's object.
 *
 * @param json - The text, or anything else.
 * @returns The object, or `null` when the text is absent or does not hold one.
 */
function parsed(json: unknown): TmJsonObject | null {
  if (typeof json !== 'string' || json === '') {
    return null;
  }
  try {
    return objectOf(JSON.parse(json) as TmJson);
  } catch {
    return null;
  }
}

/**
 * A paused job's warnings, `{ count, items }` as the server stores them, as
 * the result view renders confirmable errors: each item an error whose code
 * is its key, placed at the sheet and row its arguments name, and whose
 * message is the key's with those arguments; `totalErrors` the count, so
 * "and {n} more" follows the listed ones.
 *
 * @param json - The job's `PendingConfirmationsJson`.
 * @returns The warnings, or `null` when the record holds none.
 */
export function ɵtmImportWarnings(json: unknown): TmImportWarnings | null {
  const record = parsed(json);
  if (record === null) {
    return null;
  }
  const items = (Array.isArray(record['items']) ? record['items'] : []).flatMap((item) => {
    const warning = objectOf(item);
    return warning !== null && typeof warning['key'] === 'string' ? [{ key: warning['key'], arguments: objectOf(warning['arguments']) }] : [];
  });
  const errors = items.map(({ key, arguments: args }) => ({
    code: key,
    sheet: args?.['sheet'] ?? null,
    row: args?.['row'] ?? null,
    // The arguments as the message formats them: objects and arrays flattened to text, as the notices' are.
    arguments: tmIcuArguments(JSON.stringify(args)) ?? null,
  }));
  const count = typeof record['count'] === 'number' ? record['count'] : items.length;
  return {
    result: { errors, totalErrors: Math.max(count, items.length) } as TmJsonObject,
    keys: [...new Set(items.map((item) => item.key))],
  };
}

/**
 * The import page's layout: the notices of a stopped or paused import, the
 * import's fields, its result or why it has none, and its request; it
 * follows the import's job while it runs. Internal: the core feature's
 * Imports declaration loads it.
 */
@Component({
  selector: 'tm-import-details',
  imports: [RouterLink, TmAlert, TmButton, TmDetailsKit, TmImportResultView, TmJsonField, TmSkeleton, ɵTmTransferExpiry, ɵTmTransferResource],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: contents;
    }

    .tm-import-details__notice {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }

    .tm-import-details__notice p {
      margin: 0;
    }

    .tm-import-details__actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
  `,
  template: `
    @if (stopped()) {
      <!-- A stopped import: the rows its result lists stay saved. -->
      <tm-alert kind="warning" data-tm-import-stopped>{{ text.stopped() }}</tm-alert>
    }

    @if (status() === 'PendingConfirmation') {
      <!-- Paused on warnings: the initiator confirms or stops it; anyone else reads whom it waits for. -->
      <tm-alert kind="warning" data-tm-import-pending>
        <div class="tm-import-details__notice">
          <p>{{ text.pending() }}</p>
          @if (mine()) {
            <div class="tm-import-details__actions">
              <button
                tmButton
                type="button"
                variant="primary"
                data-tm-import-confirm
                [pending]="confirming() || warningsLoading()"
                [disabledReason]="confirmReason()"
                (click)="confirm()"
              >
                {{ text.confirm() }}
              </button>
              <button tmButton type="button" data-tm-import-stop [pending]="stopping()" [disabledReason]="offline()" (click)="stop()">
                {{ text.stop() }}
              </button>
            </div>
            @if (stale(); as message) {
              <p role="alert" data-tm-import-stale>{{ message }}</p>
            }
          } @else {
            <p data-tm-import-waiting>{{ waitingFor() }}</p>
          }
        </div>
      </tm-alert>
    }

    <!-- The import's fields. -->
    <tm-details-card>
      <tm-transfer-resource />
      <tm-field path="Mode" />
      <tm-field path="File" />
      <tm-field path="RowCount" />
      <tm-field path="ErrorCount" />
      <tm-field path="Job" />
      <tm-transfer-expiry />
      <tm-field path="CreatedBy" />
    </tm-details-card>

    @if (ended(); as how) {
      <!-- A job that ended with no result, in the result's place, and the job's page, which shows why. -->
      <tm-alert [kind]="how === 'Failed' ? 'error' : 'warning'" data-tm-import-ended>
        <div class="tm-import-details__notice">
          <p>{{ how === 'Failed' ? text.failed() : text.cancelled() }}</p>
          @if (jobUrl(); as url) {
            <p><a [routerLink]="url">{{ text.viewJob() }}</a></p>
          }
        </div>
      </tm-alert>
    } @else if (resultShown()) {
      <!-- What the import came to, its warnings while it waits, or its bar while it runs. -->
      <tm-details-card id="result" titleKey="tm.admin.imports.result">
        @if (warningsLoading()) {
          <tm-skeleton [lines]="3" />
        } @else if (warningsFailed()) {
          <p class="tm-import-details__notice" data-tm-import-warnings-failed>
            {{ text.warningsFailed() }}
            <button tmButton type="button" size="sm" (click)="readWarnings()">{{ text.retry() }}</button>
          </p>
        } @else {
          <tm-import-result-view [result]="result()" [running]="running()" [percent]="percent()" />
        }
      </tm-details-card>
    }

    <!-- The request as the server stored it, collapsed. -->
    <tm-details-card id="request" titleKey="tm.admin.transfers.request" collapsible collapsed>
      <tm-json-field path="RequestJson" [span]="2" />
    </tm-details-card>
  `,
})
export class TmImportDetails {
  readonly #l10n = inject(TmLocalization);
  readonly #api = inject(TmApi);
  readonly #urls = inject(TmUrls);
  readonly #launch = inject(TmLaunchCache);
  readonly #names = inject(TmDisplayNames);
  readonly #serverText = inject(TmServerText);
  readonly #injector = inject(Injector);

  /** The record. */
  readonly #details = injectTmDetails<TmEntityType<'core.Import'>>();

  /** The import as the last read returned it. */
  readonly #import = computed(() => this.#details.entity() as TmJsonObject | undefined);

  /** The import's job's id; `null` once the job is gone, or before the read lands. */
  readonly #jobId = computed<TmId | null>(() => {
    const id = this.#import()?.['jobId'];
    return typeof id === 'number' ? id : null;
  });

  /** The import's job, as the read's related rows carry it: its status, percent and label. */
  readonly #job = computed(() => {
    const id = this.#jobId();
    return id === null ? undefined : this.#details.related.get('core.Job', id);
  });

  /** The job's status, such as `Running`; `null` without a job. */
  protected readonly status = computed(() => {
    const status = this.#job()?.['status'];
    return typeof status === 'string' ? status : null;
  });

  /** Whether the signed-in user started the import, as they requested its job. */
  protected readonly mine = computed(() => {
    const me = this.#launch.docs.me()?.user.id;
    return me !== undefined && this.#import()?.['createdById'] === me;
  });

  /** The stored result, parsed. */
  readonly #stored = computed(() => parsed(this.#import()?.['resultJson']));

  /** Whether the import was stopped: its result says so. */
  protected readonly stopped = computed(() => this.#stored()?.['stopped'] === true);

  /** How the job ended when it ended with no result; `null` otherwise. */
  protected readonly ended = computed<TmEndedJob | null>(() => {
    const status = this.status();
    return (status === 'Cancelled' || status === 'Failed') && this.#stored() === null ? status : null;
  });

  /** Whether the import's job may still run, which shows the result view's bar. */
  protected readonly running = computed(() => this.status() === 'Pending' || this.status() === 'Running');

  /** The job's percent while it runs; `null` while it waits or before it reports one. */
  protected readonly percent = computed(() => {
    const percent = this.#job()?.['progressPercent'];
    return this.status() === 'Running' && typeof percent === 'number' ? percent : null;
  });

  /** The link to the import's job's page; `null` without a job. */
  protected readonly jobUrl = computed(() => {
    const id = this.#jobId();
    return id === null ? null : this.#urls.details('core.Job', id);
  });

  /** "Waiting for {name}.", the initiator's name, from the read's related rows. */
  protected readonly waitingFor = computed(() => {
    const id = this.#import()?.['createdById'];
    const user = typeof id === 'number' ? this.#details.related.get('core.User', id) : undefined;
    const name = user !== undefined ? this.#names.of('core.User', user)() : typeof id === 'number' ? (this.#names.label('core.User', id)() ?? '') : '';
    return this.#l10n.ɵtext('tm.admin.imports.waitingFor', { name })();
  });

  // --- The initiator's warnings while the import waits ---

  /** The warnings, once read; `null` before, and while the import does not wait on its initiator. */
  readonly #warnings = signal<TmImportWarnings | null>(null);

  /** Whether the warnings' read is in flight. */
  protected readonly warningsLoading = signal(false);

  /** Whether the warnings' read failed, which offers Try again. */
  protected readonly warningsFailed = signal(false);

  /** The read in flight of the warnings, aborted when the page leaves or a newer read supersedes it. */
  #warningsRead: AbortController | null = null;

  /** Whether the import waits on the signed-in user's confirmation, which reads its warnings. */
  readonly #awaitsMe = computed(() => this.status() === 'PendingConfirmation' && this.mine() && this.#jobId() !== null);

  /** What the Result card shows: the warnings while the import waits on the user, else the stored result. */
  protected readonly result = computed<TmJsonObject | null>(() => (this.#awaitsMe() ? (this.#warnings()?.result ?? null) : this.#stored()));

  /** Whether the Result card shows: the import runs, waits on the user, or has a result. */
  protected readonly resultShown = computed(() => this.running() || this.#awaitsMe() || this.#stored() !== null);

  /** Whether Confirm's write is in flight. */
  protected readonly confirming = signal(false);

  /** Whether Stop's write is in flight. */
  protected readonly stopping = signal(false);

  /** The message of a confirmation the job no longer waited for; `null` otherwise. */
  protected readonly stale = signal<string | null>(null);

  /** Why the writes are refused while offline; `null` online. */
  protected readonly offline = computed(() => (this.#api.online() ? null : this.#l10n.ɵtext('tm.errors.offline.title')()));

  /**
   * Why Confirm is refused: a read-only or frozen tenant (confirm is not
   * allowed while read-only), offline, or warnings that could not be read;
   * `null` when it is allowed or while they load, when it is pending. No grant is needed: every user confirms the
   * jobs they requested.
   */
  protected readonly confirmReason = computed(() => {
    const state = this.#launch.docs.tenant()?.state;
    if (state === 'ReadOnly' || state === 'Frozen') {
      const names = this.#launch.docs.settings()?.names ?? [];
      const tenant = names[this.#l10n.contentSlot() - 1] ?? names[0] ?? '';
      return this.#l10n.ɵtext(state === 'Frozen' ? 'tm.entity.tenantFrozen' : 'tm.entity.tenantReadOnly', { tenant })();
    }
    if (this.offline() !== null) {
      return this.offline();
    }
    // Nothing to confirm until the warnings are read: while they load the button is pending; after a failed read it says why.
    return this.warningsFailed() ? this.text.warningsFailed() : null;
  });

  /** The page's own strings, in the active language. */
  protected readonly text = {
    stopped: this.#l10n.ɵtext('tm.admin.imports.stopped'),
    pending: this.#l10n.ɵtext('tm.admin.imports.pending'),
    cancelled: this.#l10n.ɵtext('tm.admin.imports.cancelled'),
    failed: this.#l10n.ɵtext('tm.admin.imports.failed'),
    viewJob: this.#l10n.ɵtext('tm.admin.imports.viewJob'),
    stop: this.#l10n.ɵtext('tm.admin.imports.stop'),
    warningsFailed: this.#l10n.ɵtext('tm.admin.imports.warningsFailed'),
    retry: this.#l10n.ɵtext('tm.errors.retry'),
    // The server's label of the job's confirm action, as the job page names it.
    confirm: this.#l10n.ɵtext('Core_Job_Action_Confirm'),
  };

  /** A quiet refresh that keeps one read in flight and one queued. */
  readonly #refresh: () => void;

  /** Creates the layout, which follows the import's job and reads a paused import's warnings for its initiator. */
  constructor() {
    tmRegisterTransferStrings(this.#l10n);
    inject(DestroyRef).onDestroy(() => this.#warningsRead?.abort());

    // --- Following the job while it is pending or running, and announcing its changes ---
    this.#refresh = ɵtmFollowJob({
      jobId: this.#jobId,
      status: this.status,
      mine: this.mine,
      reading: computed(() => this.#details.status() === 'loading'),
      // The follow's own reads are background work; the page's verbs re-read as the user's.
      refresh: ({ background }) => this.#details.refresh({ quiet: true, background }),
      announcement: (status) => this.#announcement(status),
    });

    // --- The warnings: read again with every read of the import while it waits on the user ---
    effect(() => {
      const awaits = this.#awaitsMe();
      this.#import();
      untracked(() => {
        if (awaits) {
          this.readWarnings();
        } else {
          this.#warningsRead?.abort();
          this.#warnings.set(null);
          this.warningsLoading.set(false);
          this.warningsFailed.set(false);
        }
      });
    });
  }

  /** Reads the import's job's warnings through `jobs/get`, superseding a read in flight. */
  protected readWarnings(): void {
    const jobId = untracked(this.#jobId);
    if (jobId === null) {
      return;
    }
    this.#warningsRead?.abort();
    const abort = new AbortController();
    this.#warningsRead = abort;
    this.warningsLoading.set(untracked(this.#warnings) === null);
    this.warningsFailed.set(false);
    this.#api.read<TmEntitiesResult<TmJsonObject>>('jobs/get', { id: jobId, include: [] }, { signal: abort.signal }).then(
      (answer) => {
        if (abort.signal.aborted) {
          return;
        }
        const job = answer.entities[0];
        if (job?.['status'] !== 'PendingConfirmation') {
          // The job moved on since the import was read, as a Confirm in another tab does: read the
          // import again, which shows where the job is; the warnings stay loading until it lands.
          this.#warnings.set(null);
          this.warningsLoading.set(true);
          this.#refresh();
          return;
        }
        const warnings = ɵtmImportWarnings(job['pendingConfirmationsJson']);
        this.#warnings.set(warnings);
        this.warningsLoading.set(false);
        // A waiting job with no warnings to show leaves nothing to confirm: say so, with Try again.
        this.warningsFailed.set(warnings === null);
      },
      () => {
        // A superseded or abandoned read says nothing; a failed one offers Try again.
        if (!abort.signal.aborted) {
          this.warningsLoading.set(false);
          this.warningsFailed.set(untracked(this.#warnings) === null);
        }
      },
    );
  }

  /**
   * Confirms the warnings: `jobs/confirm` with their distinct keys, then a
   * quiet re-read, after which the page follows the job again. A job that
   * no longer waits is re-read and its message shown; any other failure is
   * presented.
   */
  protected async confirm(): Promise<void> {
    const jobId = untracked(this.#jobId);
    const keys = untracked(this.#warnings)?.keys;
    if (jobId === null || keys === undefined || untracked(this.confirming)) {
      return;
    }
    this.confirming.set(true);
    this.stale.set(null);
    try {
      await this.#api.write('jobs/confirm', { ids: [jobId], arguments: { keys } });
      this.#refresh();
    } catch (error: unknown) {
      const problems = error instanceof TmApiError && Array.isArray(error.problem?.['errors']) ? (error.problem['errors'] as readonly TmProblemError[]) : [];
      const moved = problems.find((item) => item.code === NOT_PENDING);
      if (moved !== undefined) {
        // The list moved on: re-read, and say why the confirmation did not land.
        this.stale.set(this.#serverText.error(moved, 'core.Job')());
        this.#refresh();
      } else {
        await this.#present(error);
      }
    } finally {
      this.confirming.set(false);
    }
  }

  /**
   * Stops the import after asking first, as the bell's Stop does: the job
   * stops at its next claim, which records the stopped outcome; the page
   * reads it again at once and follows it from there.
   */
  protected async stop(): Promise<void> {
    const jobId = untracked(this.#jobId);
    if (jobId === null || untracked(this.stopping)) {
      return;
    }
    const { TmConfirm } = await import('@tellma/core-ui/confirm');
    const confirmed = await this.#injector.get(TmConfirm).confirm({
      title: this.#l10n.ɵtext('tm.admin.imports.stopTitle')(),
      message: this.#l10n.ɵtext('tm.admin.imports.stopMessage')(),
      confirmLabel: untracked(this.text.stop),
      cancelLabel: this.#l10n.ɵtext('tm.admin.imports.keepRunning')(),
      destructive: true,
    });
    if (!confirmed) {
      return;
    }
    this.stopping.set(true);
    try {
      await this.#api.write('jobs/cancel', { ids: [jobId] });
      this.#refresh();
    } catch (error: unknown) {
      await this.#present(error);
    } finally {
      this.stopping.set(false);
    }
  }

  /**
   * Presents a failed write as an action's failure; anything else is a bug, rethrown.
   *
   * @param error - The failure.
   */
  async #present(error: unknown): Promise<void> {
    if (!(error instanceof TmApiError)) {
      throw error;
    }
    const { TmErrorPresenter } = await import('@tellma/core/errors');
    await this.#injector.get(TmErrorPresenter).present(error, { kind: 'action', entity: 'core.Job' });
  }

  /**
   * What a status change of the job announces: a failure says how many
   * errors its result lists, when it lists any.
   *
   * @param status - The new status.
   * @returns The announcement, or `null` for a change not announced.
   */
  #announcement(status: string): string | null {
    if (status !== 'Failed') {
      const key = ANNOUNCED[status];
      return key === undefined ? null : this.#l10n.ɵtext(key)();
    }
    const result = untracked(this.#stored);
    const errors = Array.isArray(result?.['errors']) ? result['errors'].length : 0;
    const total = Math.max(errors, typeof result?.['totalErrors'] === 'number' ? result['totalErrors'] : 0);
    return total === 0
      ? this.#l10n.ɵtext('tm.admin.imports.failedPlain')()
      : this.#l10n.ɵtext('tm.admin.imports.failedWith', { message: this.#l10n.ɵtext('tm.admin.imports.errorCount', { n: total })() })();
  }
}
