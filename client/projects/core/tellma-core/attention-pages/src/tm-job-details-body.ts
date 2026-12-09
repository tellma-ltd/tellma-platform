// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { LocationStrategy } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  inject,
  Injector,
  runInInjectionContext,
  signal,
  untracked,
} from '@angular/core';
import { Router } from '@angular/router';
import {
  TmApi,
  TmApiError,
  TmEntities,
  type TmEntityType,
  type TmId,
  type TmJsonObject,
  TmLaunchCache,
  TmLeader,
  TmLocalization,
  type TmProblemError,
  TmServerText,
  ɵTmClientMetadataStore,
} from '@tellma/core';
import { TmAttentionText, tmIcuArguments, ɵtmJobOwner } from '@tellma/core/attention-rows';
import { injectTmDetails, TmDetailsKit } from '@tellma/core/details';
import { TmL10n } from '@tellma/core-ui';
import { TmBadge, type TmBadgeTone } from '@tellma/core-ui/badge';
import { TmButton } from '@tellma/core-ui/button';
import { TmReference } from '@tellma/core-ui/copy';
import { TmProgressBar, type TmProgressTone } from '@tellma/core-ui/progress';
import { TmRelativeTime } from '@tellma/core-ui/relative-time';

import { tmRegisterAttentionCellsStrings } from './tm-attention-cells-strings';
import { tmRegisterJobDetailsStrings } from './tm-job-details-strings';

// The job details page's body (spec 0028 §10.5), view mode only:
// - the main card opens with a progress block of fixed geometry, so a status
//   change moves nothing: the status badge, the bar (absent while pending),
//   the progress or error message, "Started {time}", and the link to the
//   record that owns the job once it succeeded, failed or waits;
// - a confirmation-waiting job lists its warnings and offers Confirm to its
//   initiator alone (spec 0020 §3.8);
// - the fields card and the arguments as collapsed JSON follow;
// - while the job is pending or running the page follows it: `job.changed`
//   naming it, and a poll while the document is visible (every 5 s when the
//   event cannot reach this viewer, else every 30 s), run quiet refreshes
//   with at most one in flight and one queued; a status change is announced
//   politely.

/** How often the page polls a job whose events cannot reach this viewer. */
const FAST_POLL_MS = 5000;

/** How often the page polls a job whose events reach this viewer, so a lost event never strands it. */
const SLOW_POLL_MS = 30_000;

/** The statuses the page follows. */
const FOLLOWED: ReadonlySet<unknown> = new Set(['Pending', 'Running']);

/** The statuses whose job links to the record that owns it. */
const OWNED: ReadonlySet<unknown> = new Set(['Succeeded', 'Failed', 'PendingConfirmation']);

/** The code of a confirmation the job no longer waits for: its warnings moved on. */
const NOT_PENDING = 'Jobs.NotPendingConfirmation';

/** Each status's badge tone; any other status reads neutral. */
const BADGE_TONES: Readonly<Record<string, TmBadgeTone>> = {
  Running: 'accent',
  Succeeded: 'success',
  Failed: 'error',
  Held: 'warning',
  PendingConfirmation: 'warning',
};

/** Each status's bar tone; any other status's bar is the accent. */
const BAR_TONES: Readonly<Record<string, TmProgressTone>> = {
  Succeeded: 'success',
  Failed: 'error',
  Held: 'warning',
  PendingConfirmation: 'warning',
};

/** The announcement key of each status change worth announcing. */
const ANNOUNCED: Readonly<Record<string, string>> = {
  Succeeded: 'tm.attentionJob.finished',
  Failed: 'tm.attentionJob.failed',
  Cancelled: 'tm.attentionJob.stopped',
  PendingConfirmation: 'tm.attentionJob.awaiting',
};

/** A job, as the page reads it. */
type Job = TmEntityType<'core.Job'>;

/** The record that owns the job, once found. */
interface Owner {
  /** Its page's app URL. */
  readonly url: string;
  /** Its page's address. */
  readonly href: string;
  /** Its entity, such as `core.Export`. */
  readonly entity: string;
}

/** A string member of a job, else `null`. */
function textOf(job: Job | undefined, member: keyof Job & string): string | null {
  const value = job?.[member];
  return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * The warnings record a waiting job holds, `{ count, items }`, parsed as is:
 * its items stay arrays of objects, which the message arguments' rules would
 * flatten to text.
 *
 * @param json - The record's JSON, or `null`.
 * @returns The record, or `undefined` when it is absent or not an object.
 */
function pendingRecord(json: string | null): TmJsonObject | undefined {
  if (json === null) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return undefined;
  }
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as TmJsonObject) : undefined;
}

/**
 * The job details page's body: the progress block, the confirmation block,
 * the fields and the arguments, following the job while it runs. Internal:
 * the job details layout creates it in the record's context.
 */
@Component({
  selector: 'tm-job-details-body',
  imports: [TmDetailsKit, TmBadge, TmButton, TmProgressBar, TmReference, TmRelativeTime],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <tm-details-card>
      <!-- The progress block: a fixed box per line, so a status change moves nothing. -->
      <div class="tm-job-details__progress">
        <div class="tm-job-details__status">
          <tm-badge [tone]="badgeTone()">{{ statusLabel() }}</tm-badge>
          @if (percent(); as shown) {
            <span class="tm-job-details__percent">{{ shown }}</span>
          }
        </div>
        <div class="tm-job-details__bar">
          @if (status() !== 'Pending') {
            <tm-progress-bar [value]="barValue()" [tone]="barTone()" [label]="label()" />
          }
        </div>
        <p class="tm-job-details__message">{{ message() }}</p>
        <p class="tm-job-details__started">
          @if (startedAt(); as time) {
            @for (segment of started(); track $index) {
              @if (segment.arg) {
                <tm-relative-time [value]="time" textStyle="long" />
              } @else {
                {{ segment.text }}
              }
            }
          }
        </p>
        <!-- The owner link's line is reserved from the start, so the link's arrival moves nothing. -->
        <p class="tm-job-details__owner">
          @if (owner(); as found) {
            <a [attr.href]="found.href" (click)="openOwner($event, found)">{{ ownerLabel() }}</a>
          }
        </p>
      </div>

      <!-- The confirmation block: the initiator's warnings and Confirm. -->
      @if (confirmation(); as pending) {
        <div class="tm-job-details__confirmation">
          <p>{{ warningsLead() }}</p>
          <ul class="tm-job-details__warnings">
            @for (item of pending.items; track $index) {
              <li>{{ item() }}</li>
            }
          </ul>
          @if (pending.more > 0) {
            <p class="tm-job-details__more">{{ more(pending.more) }}</p>
          }
          @if (stale(); as text) {
            <p class="tm-job-details__stale" role="alert">{{ text }}</p>
          }
          <div>
            <button tmButton variant="primary" [pending]="confirming()" [disabledReason]="confirmReason()" (click)="confirm(pending.keys)">
              {{ confirmLabel() }}
            </button>
          </div>
        </div>
      }
    </tm-details-card>

    <!-- The fields. -->
    <tm-details-card>
      <tm-field path="LabelKey">
        <ng-template tmFieldView>{{ label() }}</ng-template>
      </tm-field>
      <tm-field path="HandlerKey" />
      <tm-field path="Attempts" />
      <tm-field path="CreatedAt" />
      <tm-field path="StartedAt" />
      <tm-field path="CompletedAt" />
      <tm-field path="RequestedBy" />
      <tm-field path="RunAsUser" />
      <tm-field path="Schedule" />
      <tm-field path="ErrorCode">
        <ng-template tmFieldView>
          <span class="tm-job-details__error">
            {{ error() }}
            @if (traceId(); as trace) {
              <tm-reference [value]="trace" [label]="traceLabel()" />
            }
          </span>
        </ng-template>
      </tm-field>
    </tm-details-card>

    <!-- The arguments, as indented JSON, collapsed. -->
    <tm-details-card id="arguments" titleKey="Core_Job_ArgumentsJson" collapsible collapsed>
      <pre class="tm-job-details__json">{{ argumentsText() }}</pre>
    </tm-details-card>
  `,
  styles: `
    :host {
      display: contents;
    }

    /* Each line keeps its box whatever the status, so nothing moves. */
    .tm-job-details__progress {
      display: grid;
      grid-template-rows: auto var(--progress-height) auto auto auto;
      gap: var(--space-2);
    }

    .tm-job-details__status {
      display: flex;
      align-items: center;
      gap: var(--space-2);
    }

    .tm-job-details__percent {
      font-variant-numeric: tabular-nums;
    }

    .tm-job-details__message,
    .tm-job-details__started,
    .tm-job-details__owner {
      margin: 0;
      min-block-size: 1lh;
    }

    .tm-job-details__started {
      color: var(--text-secondary);
    }

    /* The message changes with every refresh and status: one line, cut with an
       ellipsis, so it never wraps and moves what follows. The full error shows
       in the fields below. */
    .tm-job-details__message {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .tm-job-details__confirmation {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      margin-block-start: var(--space-4);
    }

    .tm-job-details__confirmation p,
    .tm-job-details__warnings {
      margin: 0;
    }

    .tm-job-details__more {
      color: var(--text-secondary);
    }

    .tm-job-details__stale {
      color: var(--error);
    }

    .tm-job-details__error {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
    }

    .tm-job-details__json {
      margin: 0;
      overflow: auto;
      font-family: var(--font-mono);
      white-space: pre;
    }
  `,
})
export class TmJobDetailsBody {
  /** The record's context. */
  readonly #details = injectTmDetails<Job>();

  /** The app's localization. */
  readonly #l10n = inject(TmLocalization);

  /** The number formats. */
  readonly #numbers = inject(TmL10n);

  /** The attention surfaces' server text. */
  readonly #text = inject(TmAttentionText);

  /** The server's messages, which render the warnings. */
  readonly #serverText = inject(TmServerText);

  /** The app's entities. */
  readonly #entities = inject(TmEntities);

  /** The API, which Confirm writes through. */
  readonly #api = inject(TmApi);

  /** The leader, whose hub delivers `job.changed`. */
  readonly #leader = inject(TmLeader);

  /** The launch documents, which name the user. */
  readonly #launch = inject(TmLaunchCache);

  /** The client metadata, whose job handlers name their result entities. */
  readonly #metadata = inject(ɵTmClientMetadataStore);

  /** The router, which the owner's link navigates with. */
  readonly #router = inject(Router);

  /** Writes an app URL as the address bar shows it. */
  readonly #location = inject(LocationStrategy);

  /** The body's injector, which the owner lookup and the error presenter run in. */
  readonly #injector = inject(Injector);

  /** The document, whose visibility gates the poll. */
  readonly #document = inject(DOCUMENT);

  /** Announces a status change politely. */
  readonly #announcer = inject(LiveAnnouncer);

  /** Ends the owner lookup when the page goes. */
  readonly #life = new AbortController();

  /** Whether a refresh waits for the one in flight. */
  #queued = false;

  /** The job. */
  readonly #job = computed(() => this.#details.entity());

  /** The job's status, such as `Running`. */
  protected readonly status = computed(() => textOf(this.#job(), 'status'));

  /** The user's id. */
  readonly #me = computed(() => this.#launch.docs.me()?.user.id);

  /** Whether the user requested the job. */
  readonly #mine = computed(() => {
    const me = this.#me();
    return me !== undefined && this.#job()?.['requestedById'] === me;
  });

  /** The status badge's text: the status's label in the reader's language. */
  protected readonly statusLabel = computed(() => {
    const status = this.status();
    return status === null ? '' : (this.#entities.enum('core.JobStatus')?.label(status)() ?? status);
  });

  /** The status badge's tone. */
  protected readonly badgeTone = computed<TmBadgeTone>(() => BADGE_TONES[this.status() ?? ''] ?? 'neutral');

  /** The bar's tone. */
  protected readonly barTone = computed<TmProgressTone>(() => BAR_TONES[this.status() ?? ''] ?? 'accent');

  /** The bar's fill: the percent while running, `null` (the sweep) before the job reports one, full once it ends. */
  protected readonly barValue = computed(() => {
    const percent = this.#job()?.['progressPercent'];
    if (this.status() === 'Running') {
      return typeof percent === 'number' ? percent : null;
    }
    return typeof percent === 'number' && this.status() === 'Cancelled' ? percent : 100;
  });

  /** The percent beside the badge while running; `null` otherwise. */
  protected readonly percent = computed(() => {
    const percent = this.#job()?.['progressPercent'];
    return this.status() === 'Running' && typeof percent === 'number' ? this.#numbers.formatNumber(percent / 100, { percent: true }) : null;
  });

  /** The job's label's text, rebuilt when the job changes. */
  readonly #label = computed(() => {
    const job = this.#job();
    return this.#text.job({
      handlerKey: textOf(job, 'handlerKey') ?? '',
      labelKey: textOf(job, 'labelKey'),
      labelArgumentsJson: textOf(job, 'labelArgumentsJson'),
    });
  });

  /** The job's label, which follows the language. */
  protected readonly label = computed(() => this.#label()());

  /** The error's message, rebuilt when the job changes. */
  readonly #error = computed(() => {
    const job = this.#job();
    return this.#text.jobMessage(textOf(job, 'errorCode'), textOf(job, 'errorArgumentsJson'));
  });

  /** The error's message, which follows the language; `null` without an error. */
  protected readonly error = computed(() => this.#error()());

  /** The progress message, rebuilt when the job changes. */
  readonly #progress = computed(() => {
    const job = this.#job();
    return this.#text.jobMessage(textOf(job, 'progressKey'), textOf(job, 'progressArgumentsJson'));
  });

  /** "Waiting to start". */
  readonly #waiting = this.#l10n.ɵtext('tm.attentionCells.waiting');

  /** The block's message: "Waiting to start", a failed or held job's error, else the progress message. */
  protected readonly message = computed(() => {
    const status = this.status();
    if (status === 'Pending') {
      return this.#waiting();
    }
    return (status === 'Failed' || status === 'Held' ? this.error() : null) ?? this.#progress()() ?? '';
  });

  /** When the job started, as ISO 8601; `null` before it starts. */
  protected readonly startedAt = computed(() => textOf(this.#job(), 'startedAt'));

  /** "Started {time}", split around the time, which renders as a relative time. */
  protected readonly started = this.#text.isolate('tm.attentionJob.started', { time: '' }, ['time']);

  /** The error's trace id, for support. */
  protected readonly traceId = computed(() => textOf(this.#job(), 'errorTraceId'));

  /** The trace id's label. */
  protected readonly traceLabel = this.#l10n.ɵtext('Core_Job_ErrorTraceId');

  /** The arguments as indented JSON; the raw text when it does not parse. */
  protected readonly argumentsText = computed(() => {
    const json = textOf(this.#job(), 'argumentsJson');
    if (json === null) {
      return '';
    }
    try {
      return JSON.stringify(JSON.parse(json), null, 2);
    } catch {
      return json;
    }
  });

  // --- The owning record ---

  /** The record that owns the job, once found; `null` before, and without one. */
  protected readonly owner = signal<Owner | null>(null);

  /** "Open {entity}", with the owner's entity label. */
  protected readonly ownerLabel = computed(() => {
    const owner = this.owner();
    return owner === null ? '' : this.#l10n.ɵtext('tm.attentionJob.open', { entity: this.#entities.label(owner.entity)() })();
  });

  // --- The confirmation ---

  /** The initiator's warnings while the job waits: each one's message, the count past them, and their distinct keys. */
  protected readonly confirmation = computed(() => {
    const job = this.#job();
    if (this.status() !== 'PendingConfirmation' || !this.#mine()) {
      return null;
    }
    const record = pendingRecord(textOf(job, 'pendingConfirmationsJson'));
    // Each warning stored as `{ key, ids, arguments }`; anything else is skipped.
    const items = (Array.isArray(record?.['items']) ? record['items'] : []).filter(
      (item): item is TmJsonObject & { readonly key: string } =>
        typeof item === 'object' && item !== null && !Array.isArray(item) && typeof item['key'] === 'string',
    );
    const count = typeof record?.['count'] === 'number' ? record['count'] : items.length;
    return {
      // Each warning renders as a server message: its key's resource with its
      // arguments, normalized for the message as the notifications' are.
      items: items.map((item) =>
        this.#serverText.error(
          { code: item.key, message: item.key, arguments: tmIcuArguments(JSON.stringify(item['arguments'] ?? null)) ?? null },
          'core.Job',
        ),
      ),
      more: Math.max(0, count - items.length),
      keys: [...new Set(items.map((item) => item.key))],
    };
  });

  /** The confirmation block's lead. */
  protected readonly warningsLead = this.#l10n.ɵtext('tm.attentionJob.warnings');

  /** Confirm's label: the server's label of the job's confirm action. */
  protected readonly confirmLabel = this.#l10n.ɵtext('Core_Job_Action_Confirm');

  /** Whether Confirm's write is in flight. */
  protected readonly confirming = signal(false);

  /** The message of a confirmation the job no longer waited for; `null` otherwise. */
  protected readonly stale = signal<string | null>(null);

  /**
   * Why Confirm is refused: a read-only or frozen tenant (confirm is not
   * allowed while read-only), else offline; `null` when it is allowed. No
   * grant is needed: every user confirms the jobs they requested.
   */
  protected readonly confirmReason = computed(() => {
    const state = this.#launch.docs.tenant()?.state;
    if (state === 'ReadOnly' || state === 'Frozen') {
      const names = this.#launch.docs.settings()?.names ?? [];
      const tenant = names[this.#l10n.contentSlot() - 1] ?? names[0] ?? '';
      return this.#l10n.ɵtext(state === 'Frozen' ? 'tm.entity.tenantFrozen' : 'tm.entity.tenantReadOnly', { tenant })();
    }
    return this.#api.online() ? null : this.#l10n.ɵtext('tm.errors.offline.title')();
  });

  /** Creates the body, which follows the job while it runs and announces its status changes. */
  constructor() {
    tmRegisterAttentionCellsStrings(this.#l10n);
    tmRegisterJobDetailsStrings(this.#l10n);
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => this.#life.abort());

    // --- Following: `job.changed` naming this job, while it is pending or running ---
    const events = this.#leader.events('job.changed').subscribe((event) => {
      const payload = event.payload;
      const jobId = typeof payload === 'object' && payload !== null && !Array.isArray(payload) ? (payload as TmJsonObject)['jobId'] : undefined;
      if (FOLLOWED.has(untracked(this.status)) && jobId !== undefined && String(jobId) === String(untracked(this.#details.id))) {
        this.#refresh();
      }
    });
    destroyRef.onDestroy(() => events.unsubscribe());

    // --- Following: the poll, fast when the event cannot reach this viewer ---
    const interval = computed(() => {
      if (!FOLLOWED.has(this.status())) {
        return null;
      }
      return !this.#mine() || this.#leader.hubStatus().state !== 'connected' ? FAST_POLL_MS : SLOW_POLL_MS;
    });
    effect((onCleanup) => {
      const ms = interval();
      if (ms === null) {
        return;
      }
      const visibleRefresh = (): void => {
        if (this.#document.visibilityState === 'visible') {
          this.#refresh();
        }
      };
      const timer = setInterval(visibleRefresh, ms);
      // When the event cannot reach this viewer, a tab coming back to view reads at once.
      if (ms === FAST_POLL_MS) {
        this.#document.addEventListener('visibilitychange', visibleRefresh);
      }
      onCleanup(() => {
        clearInterval(timer);
        this.#document.removeEventListener('visibilitychange', visibleRefresh);
      });
    });

    // --- The queued refresh runs once the one in flight lands ---
    effect(() => {
      const status = this.#details.status();
      untracked(() => {
        if (status !== 'loading' && this.#queued) {
          this.#refresh();
        }
      });
    });

    // --- Announcements: a status change after the first, politely ---
    let previous: string | null | undefined;
    effect(() => {
      const status = this.status();
      untracked(() => {
        const key = status === null ? undefined : ANNOUNCED[status];
        if (previous !== undefined && previous !== null && status !== previous && key !== undefined) {
          void this.#announcer.announce(this.#l10n.ɵtext(key, { message: this.error() ?? '' })(), 'polite');
        }
        if (status !== null) {
          previous = status;
        }
      });
    });

    // --- The owning record: looked up once the job succeeded, failed or waits ---
    let lookedUp: TmId | null = null;
    effect(() => {
      const job = this.#job();
      const id = job?.['id'] as TmId | undefined;
      if (id === undefined || !OWNED.has(this.status()) || lookedUp === id) {
        return;
      }
      lookedUp = id;
      untracked(() => this.#lookUpOwner(id, textOf(job, 'handlerKey')));
    });
  }

  /**
   * "and {count} more".
   *
   * @param count - The warnings past those listed.
   * @returns The text.
   */
  protected more(count: number): string {
    return this.#l10n.ɵtext('tm.attentionJob.more', { count })();
  }

  /**
   * Confirms the job's warnings: the write with their distinct keys, then a
   * re-read. A job that no longer waits is re-read and its message shown;
   * any other failure is presented.
   *
   * @param keys - The warnings' keys.
   */
  protected async confirm(keys: readonly string[]): Promise<void> {
    const id = untracked(this.#details.id);
    if (id === null || untracked(this.confirming)) {
      return;
    }
    this.confirming.set(true);
    this.stale.set(null);
    try {
      await this.#api.write('jobs/confirm', { ids: [id], arguments: { keys } });
      this.#refresh();
    } catch (error: unknown) {
      const problems = error instanceof TmApiError && Array.isArray(error.problem?.['errors']) ? (error.problem['errors'] as readonly TmProblemError[]) : [];
      const moved = problems.find((item) => item.code === NOT_PENDING);
      if (moved !== undefined) {
        // The list moved on: re-read, and say why the confirmation did not land.
        this.stale.set(this.#serverText.error(moved, 'core.Job')());
        this.#refresh();
      } else if (error instanceof TmApiError) {
        const { TmErrorPresenter } = await import('@tellma/core/errors');
        await this.#injector.get(TmErrorPresenter).present(error, { kind: 'action', entity: 'core.Job' });
      } else {
        throw error;
      }
    } finally {
      this.confirming.set(false);
    }
  }

  /**
   * The owner's link: a plain click navigates in the app; a modified click
   * opens the address, as the browser does.
   *
   * @param event - The click.
   * @param owner - The owner.
   */
  protected openOwner(event: MouseEvent, owner: Owner): void {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    void this.#router.navigateByUrl(owner.url);
  }

  /** A quiet refresh, unless one is in flight, in which case one more is queued behind it. */
  #refresh(): void {
    if (untracked(this.#details.status) === 'loading') {
      this.#queued = true;
      return;
    }
    this.#queued = false;
    this.#details.refresh({ quiet: true });
  }

  /**
   * Looks up the record that owns the job, once: the handler's result
   * entity's row that names the job.
   *
   * @param id - The job's id.
   * @param handlerKey - The job's handler key.
   */
  #lookUpOwner(id: TmId, handlerKey: string | null): void {
    const result = this.#metadata.current()?.jobHandlers.find((candidate) => candidate.key === handlerKey)?.result;
    if (handlerKey === null || result === undefined) {
      return;
    }
    // No deadline: the page waits for the lookup, which ends with the page.
    void runInInjectionContext(this.#injector, () => ɵtmJobOwner({ id, handlerKey }, this.#life.signal, null)).then((url) => {
      if (url !== null && !this.#life.signal.aborted) {
        this.owner.set({ url, href: this.#location.prepareExternalUrl(url), entity: result.entity });
      }
    });
  }
}
