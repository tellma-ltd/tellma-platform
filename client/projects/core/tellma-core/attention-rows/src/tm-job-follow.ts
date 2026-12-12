// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { computed, DestroyRef, DOCUMENT, effect, inject, type Signal, untracked } from '@angular/core';
import { type TmId, type TmJsonObject, TmLeader } from '@tellma/core';

// Following a job from the page of a record that shows it (spec 0028 §10.5,
// spec 0032 §11): the job details page follows its own job, and an import's
// page follows its import's job. While the job is pending or running:
// - `job.changed` naming the job runs a quiet refresh of the page's record;
// - a poll runs one while the document is visible: every 5 s when the event
//   cannot reach this viewer (someone else requested the job, or the hub is
//   not connected), and once when the document becomes visible again; else
//   every 30 s, so a lost event never strands the page;
// - at most one read is in flight and one queued: a refresh asked while the
//   record is read waits for that read to land, and asks of it collapse;
// - the event's and the poll's reads are background work (spec 0016 §6.1):
//   they renew no session, so an unattended page never keeps one alive. The
//   page's own verbs re-read as the user's.
// A terminal, held or confirmation-waiting status stops both, since only a
// person moves the job on from there, and their verb re-reads. A status
// change after the first status the page showed is announced politely, in
// the page's own words; a percent change is not, since the bar exposes it.

/** How often the page polls a job whose events cannot reach this viewer. */
const FAST_POLL_MS = 5000;

/** How often the page polls a job whose events reach this viewer, so a lost event never strands it. */
const SLOW_POLL_MS = 30_000;

/** The statuses a page follows. */
const FOLLOWED: ReadonlySet<string | null> = new Set(['Pending', 'Running']);

/** A job a page follows, as the page reads it. */
export interface TmJobFollow {
  /** The job's id; `null` while the page shows no job. */
  readonly jobId: Signal<TmId | null>;
  /** The job's status, such as `Running`; `null` while the page shows no job. */
  readonly status: Signal<string | null>;
  /** Whether the signed-in user requested the job, so its events reach this viewer. */
  readonly mine: Signal<boolean>;
  /** Whether the page's record is being read, so a refresh asked now waits for that read to land. */
  readonly reading: Signal<boolean>;
  /**
   * Reads the page's record again, quietly: no progress bar and no busy state.
   *
   * @param options - Whether the read is background work, as a poll's and an event's are, which renews no session.
   */
  refresh(options: { readonly background: boolean }): void;
  /**
   * What a status change announces, in the page's own words.
   *
   * @param status - The new status.
   * @returns The announcement, or `null` for a change the page does not announce.
   */
  announcement(status: string): string | null;
}

/**
 * Follows a job for as long as the calling component lives: quiet refreshes
 * on the job's events and on a poll while it is pending or running, with at
 * most one read in flight and one queued, and a polite announcement of each
 * status change after the first. Call it in a component's injection context.
 *
 * @param job - The job, as the page reads it, and the page's refresh.
 * @returns A refresh that keeps the rule of one read in flight and one queued, for the page's own verbs: the user's read, not background work.
 *
 * @example
 * ```ts
 * readonly #refresh = tmFollowJob({
 *   jobId: computed(() => this.details.entity()?.jobId ?? null),
 *   status: this.status,
 *   mine: this.mine,
 *   reading: computed(() => this.details.status() === 'loading'),
 *   refresh: ({ background }) => this.details.refresh({ quiet: true, background }),
 *   announcement: (status) => (status === 'Succeeded' ? 'Import finished.' : null),
 * });
 * ```
 */
export function tmFollowJob(job: TmJobFollow): () => void {
  const leader = inject(TmLeader);
  const document = inject(DOCUMENT);
  const announcer = inject(LiveAnnouncer);
  const destroyRef = inject(DestroyRef);

  // --- At most one read in flight and one queued; a queued read is background work only while every ask of it was ---
  let queued: { readonly background: boolean } | null = null;
  const read = (background: boolean): void => {
    if (untracked(job.reading)) {
      queued = { background: background && (queued?.background ?? true) };
      return;
    }
    queued = null;
    job.refresh({ background });
  };
  effect(() => {
    const reading = job.reading();
    untracked(() => {
      if (!reading && queued !== null) {
        read(queued.background);
      }
    });
  });
  const follow = (): void => read(true);

  // --- The job's events, while it is pending or running ---
  const events = leader.events('job.changed').subscribe((event) => {
    const payload = event.payload;
    const jobId = typeof payload === 'object' && payload !== null && !Array.isArray(payload) ? (payload as TmJsonObject)['jobId'] : undefined;
    const followed = untracked(job.jobId);
    if (FOLLOWED.has(untracked(job.status)) && followed !== null && jobId !== undefined && String(jobId) === String(followed)) {
      follow();
    }
  });
  destroyRef.onDestroy(() => events.unsubscribe());

  // --- The poll, fast when the event cannot reach this viewer ---
  const interval = computed(() => {
    if (job.jobId() === null || !FOLLOWED.has(job.status())) {
      return null;
    }
    return !job.mine() || leader.hubStatus().state !== 'connected' ? FAST_POLL_MS : SLOW_POLL_MS;
  });
  effect((onCleanup) => {
    const ms = interval();
    if (ms === null) {
      return;
    }
    const visibleRefresh = (): void => {
      if (document.visibilityState === 'visible') {
        follow();
      }
    };
    const timer = setInterval(visibleRefresh, ms);
    // When the event cannot reach this viewer, a tab coming back to view reads at once.
    if (ms === FAST_POLL_MS) {
      document.addEventListener('visibilitychange', visibleRefresh);
    }
    onCleanup(() => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visibleRefresh);
    });
  });

  // --- Announcements: a status change after the first status shown, politely ---
  let previous: string | null = null;
  effect(() => {
    const status = job.status();
    untracked(() => {
      if (status === null) {
        return;
      }
      const message = previous !== null && status !== previous ? job.announcement(status) : null;
      if (message !== null) {
        void announcer.announce(message, 'polite');
      }
      previous = status;
    });
  });

  return () => read(false);
}
