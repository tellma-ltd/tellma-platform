// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { computed, DestroyRef, inject, Injectable, signal, type Signal } from '@angular/core';
import { TmApiError, type TmBlobDescriptor, TmTelemetry } from '@tellma/core';

import { ɵTM_UPLOAD_REFUSALS } from './tm-upload-failure';

// A form's uploads (spec 0029 §12.1): the image and file editors upload a
// pick as soon as it is made, and list its field's path here until the
// upload settles, so the form's schema reports the path pending and Save
// waits for it. The blob an upload staged stays here by path, for previews
// and drafts, and the share each upload has sent, for its progress ring.
// A child row's path holds its index (`attachments.2.fileId`), so removing
// a row moves the later rows' entries up with their rows (spec 0031 §6.5).
// A path whose last upload failed stays failed until it uploads again, is
// cancelled, cleared, dismissed or removed, so Save can refuse while a file
// the user picked has not arrived; the count of failures tells Save whether
// any upload it waited for failed, even one its editor dismissed at once.
// While a pick uploads, or waits to be tried again, no field holds it yet,
// so the form asks before it is discarded, as for any unsaved change.
// A form's host provides one; an editor outside any host uploads alone.
// Each upload is timed from the pick to its blob staged or its failure, as
// `tm.details.upload` (spec 0031 §18), and a pick the policy refuses before
// any upload counts as a refusal.

/** An upload in flight: what aborts it, and the share of the file it has sent. */
interface TmRunning {
  /** Aborts the upload. */
  readonly controller: AbortController;
  /** The share sent, from 0 to 1; `null` before the first progress report. */
  readonly sent: number | null;
}

/** A child row's path: the collection, the row's index, and the member under the row. */
const ROW_PATH = /^(.*?)\.(\d+)(\..+)$/;

/**
 * The uploads of one form: the paths with an upload in flight, the share
 * each has sent, and the blob each path's last upload staged. Provided by a
 * form's host.
 *
 * @example
 * ```ts
 * @Component({ providers: [TmUploads], template: '<tm-value-editor [property]="image" [field]="f.imageId" path="imageId" />' })
 * class Details {
 *   readonly uploads = inject(TmUploads);
 *   readonly saving = computed(() => this.uploads.running().size > 0);
 * }
 * ```
 */
@Injectable()
export class TmUploads {
  /** The uploads in flight, by path. */
  readonly #running = signal<ReadonlyMap<string, TmRunning>>(new Map());

  /** The blob each path's last upload staged. */
  readonly #staged = signal<ReadonlyMap<string, TmBlobDescriptor>>(new Map());

  /** The paths whose last upload failed, as a map so a removed row's entries move like the others. */
  readonly #failed = signal<ReadonlyMap<string, true>>(new Map());

  /** The failures so far. */
  readonly #failures = signal(0);

  /** The paths with an upload in flight. */
  readonly running: Signal<ReadonlySet<string>> = computed(() => new Set(this.#running().keys()));

  /** The paths whose last upload failed, other than by an abort, and that nothing has cleared since. */
  readonly failed: Signal<ReadonlySet<string>> = computed(() => new Set(this.#failed().keys()));

  /** How many uploads have failed, other than by an abort, since the form began; it only grows. */
  readonly failures: Signal<number> = this.#failures.asReadonly();

  /**
   * Whether the form holds a pick it has not stored: one that uploads, or
   * one whose upload failed and waits to be tried again. Internal: the
   * details record counts it among the form's unsaved changes.
   */
  readonly ɵheld: Signal<boolean> = computed(() => this.#running().size + this.#failed().size > 0);

  /** Where each upload's timing goes. */
  readonly #telemetry = inject(TmTelemetry);

  /** Creates the uploads, which abort those in flight as their host goes. */
  constructor() {
    // A host that goes away takes its uploads with it.
    inject(DestroyRef).onDestroy(() => this.#running().forEach((running) => running.controller.abort()));
  }

  /**
   * The blob staged for a path: what its last upload returned, until the
   * path is cleared.
   *
   * @param path - The field's path, such as `imageId`.
   * @returns The blob, or `undefined`.
   */
  staged(path: string): TmBlobDescriptor | undefined {
    return this.#staged().get(path);
  }

  /**
   * How far a path's upload has got: the share of the file sent, from 0
   * to 1, read in a reactive context to follow it.
   *
   * @param path - The field's path.
   * @returns The share; `null` while the upload has reported none, and when no upload runs for the path.
   */
  progress(path: string): number | null {
    return this.#running().get(path)?.sent ?? null;
  }

  /**
   * Runs an upload for a path, listing the path as running until it
   * settles. A new upload for a path aborts the one in flight there, whose
   * result is then ignored, and clears the path's failure. A successful
   * upload stages its blob, under the path its row has moved to if a row
   * before it was removed meanwhile; a failed one, other than by an abort,
   * lists the path as failed.
   *
   * @param path - The field's path.
   * @param upload - The upload, given the signal that aborts it and the callback that reports the share sent.
   * @returns The staged blob.
   * @throws The upload's error, or an `AbortError` when a later upload, a removal, `cancelAll` or the host aborted it.
   */
  async start(path: string, upload: (signal: AbortSignal, progress: (sent: number) => void) => Promise<TmBlobDescriptor>): Promise<TmBlobDescriptor> {
    this.cancel(path);
    const controller = new AbortController();
    this.#running.update((running) => new Map(running).set(path, { controller, sent: null }));
    const report = (sent: number): void => {
      const at = this.#pathOf(controller);
      if (at !== null && !controller.signal.aborted) {
        this.#running.update((running) => new Map(running).set(at, { controller, sent: Math.min(1, Math.max(0, sent)) }));
      }
    };
    const started = performance.now();
    try {
      const blob = await upload(controller.signal, report);
      controller.signal.throwIfAborted();
      this.stage(this.#pathOf(controller) ?? path, blob);
      this.#telemetry.timing('tm.details.upload', performance.now() - started, { outcome: 'ok' });
      return blob;
    } catch (error) {
      // --- A failure the upload's own abort did not cause marks the path its row holds now ---
      const at = this.#pathOf(controller);
      const aborted = controller.signal.aborted || (error instanceof TmApiError && error.kind === 'cancelled');
      if (at !== null && !controller.signal.aborted) {
        this.#failed.update((failed) => new Map(failed).set(at, true));
        this.#failures.update((count) => count + 1);
      }
      // A refusal of the file as sent, such as `blob-rejected`, against a failure a retry may mend; an abort is neither.
      if (!aborted) {
        const outcome = error instanceof TmApiError && ɵTM_UPLOAD_REFUSALS.has(error.kind) ? 'rejected' : 'error';
        this.#telemetry.timing('tm.details.upload', performance.now() - started, { outcome });
      }
      throw error;
    } finally {
      // Only the upload's own entry leaves, wherever its row has moved; a later upload has replaced an aborted one.
      const at = this.#pathOf(controller);
      if (at !== null) {
        this.#running.update((running) => {
          const next = new Map(running);
          next.delete(at);
          return next;
        });
      }
    }
  }

  /** Records a pick the blob kind's policy refused, for its type or size, before any upload started. */
  refused(): void {
    this.#telemetry.timing('tm.details.upload', 0, { outcome: 'rejected' });
  }

  /**
   * Aborts the upload in flight for a path, if any, and clears its failure.
   *
   * @param path - The field's path.
   */
  cancel(path: string): void {
    this.dismiss(path);
    const running = this.#running().get(path);
    if (running !== undefined) {
      running.controller.abort();
      this.#running.update((entries) => {
        const next = new Map(entries);
        next.delete(path);
        return next;
      });
    }
  }

  /**
   * Discards every upload of the form, as Cancel does with its changes:
   * each upload in flight aborts, so its result is ignored, and every
   * staged blob and failure clears.
   *
   * @example
   * ```ts
   * uploads.cancelAll(); // running() and failed() are empty, and staged('imageId') is undefined
   * ```
   */
  cancelAll(): void {
    this.#running().forEach((running) => running.controller.abort());
    this.#running.set(new Map());
    this.#staged.set(new Map());
    this.#failed.set(new Map());
  }

  /**
   * Clears a path's failure without staging anything: its editor has shown
   * a refusal that no retry mends, and the field keeps the value it had.
   *
   * @param path - The field's path.
   */
  dismiss(path: string): void {
    if (this.#failed().has(path)) {
      this.#failed.update((failed) => {
        const next = new Map(failed);
        next.delete(path);
        return next;
      });
    }
  }

  /**
   * Stages a blob for a path, as a successful upload does, or clears it;
   * either way the path's failure clears. A host restoring a draft stages
   * the blobs the draft held.
   *
   * @param path - The field's path.
   * @param blob - The blob, or `null` to clear the path.
   */
  stage(path: string, blob: TmBlobDescriptor | null): void {
    this.dismiss(path);
    this.#staged.update((staged) => {
      const next = new Map(staged);
      if (blob === null) {
        next.delete(path);
      } else {
        next.set(path, blob);
      }
      return next;
    });
  }

  /**
   * Follows the removal of a child row: the row's uploads abort and its
   * staged blobs and failures clear, and every later row's entries move up
   * one index with their row, as the form's paths do.
   *
   * @param collection - The collection's path, such as `attachments`.
   * @param index - The removed row's index.
   *
   * @example
   * ```ts
   * uploads.removeRow('attachments', 0); // attachments.1.fileId's upload is now attachments.0.fileId's
   * ```
   */
  removeRow(collection: string, index: number): void {
    // --- The removed row's uploads abort first, so their settling reports nothing ---
    for (const [path, running] of this.#running()) {
      if (rowOf(path, collection)?.index === index) {
        running.controller.abort();
      }
    }
    this.#running.update((running) => shifted(running, collection, index));
    this.#staged.update((staged) => shifted(staged, collection, index));
    this.#failed.update((failed) => shifted(failed, collection, index));
  }

  /**
   * The path an upload in flight is listed under now.
   *
   * @param controller - The upload's controller.
   * @returns The path, or `null` once it is no longer listed.
   */
  #pathOf(controller: AbortController): string | null {
    for (const [path, running] of this.#running()) {
      if (running.controller === controller) {
        return path;
      }
    }
    return null;
  }
}

/**
 * A path's place in a collection's rows.
 *
 * @param path - The path, such as `attachments.2.fileId`.
 * @param collection - The collection's path.
 * @returns The row's index and the member under it, or `null` for a path outside the collection's rows.
 */
function rowOf(path: string, collection: string): { readonly index: number; readonly rest: string } | null {
  const match = ROW_PATH.exec(path);
  return match === null || match[1] !== collection ? null : { index: Number(match[2]), rest: match[3]! };
}

/**
 * A map by path after a row's removal: the row's entries gone, later rows' moved up one index.
 *
 * @param entries - The entries, by path.
 * @param collection - The collection's path.
 * @param removed - The removed row's index.
 * @returns The entries after the removal.
 */
function shifted<V>(entries: ReadonlyMap<string, V>, collection: string, removed: number): ReadonlyMap<string, V> {
  const next = new Map<string, V>();
  for (const [path, value] of entries) {
    const row = rowOf(path, collection);
    if (row === null || row.index < removed) {
      next.set(path, value);
    } else if (row.index > removed) {
      next.set(`${collection}.${row.index - 1}${row.rest}`, value);
    }
  }
  return next;
}
