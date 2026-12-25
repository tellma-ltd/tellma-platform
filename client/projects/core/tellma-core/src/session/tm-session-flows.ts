// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  inject,
  Injectable,
  Injector,
  signal,
  untracked,
  type Signal,
  type WritableSignal,
} from '@angular/core';
import { TmClientCache } from '@tellma/core-ui';
import { TmBusyOverlay } from '@tellma/core-ui/busy-overlay';
import { TmButton } from '@tellma/core-ui/button';
import { TmConfirm } from '@tellma/core-ui/confirm';
import { TM_MODAL_DATA, TmModal, TmModalFooter } from '@tellma/core-ui/modal';
import { TmToasts } from '@tellma/core-ui/toast';

import { TM_API_HOST } from '../api/tm-api-host';
import { TmApi } from '../api/tm-api';
import { TmApiError } from '../api/tm-api-error';
import type { TmStringTree } from '../app/tm-app-config';
import { TM_NOW } from '../app/tm-now';
import { TM_BOOT_RESULT } from '../boot/tm-boot-result';
import { TmLocalization } from '../l10n/tm-localization';
import { TmTelemetry } from '../observe/tm-telemetry';
import type { TmBusMessage } from '../state/bus/tm-bus-messages';
import { TmTabBus } from '../state/bus/tm-tab-bus';
import { TM_DRAFT_KEY_PREFIX, TM_DRAFTS_STORAGE, tmDraftPrefix, tmRemoveDrafts, tmStorageKeys } from '../state/memory/tm-draft-keys';
import { TmLaunchCache } from '../state/launch/tm-launch-cache';
import { TmClientStore } from '../state/store/tm-client-store';
import { TM_STORE_DATABASE } from '../state/store/tm-store-layout';
import { TM_BOOT_RECORD_KEY } from '../state/tm-boot-record';
import { TM_STATE_PARTS } from '../state/tm-state-parts';
import { TmUrls } from '../urls/tm-urls';
import { tmReadCookie } from './tm-profile';
import { TmSession } from './tm-session';
import { TM_SESSION_END_KEY, type TmSessionEnd, tmWriteSessionEnd } from './tm-session-end';
import { TM_SESSION_HOST } from './tm-session-host';
import { TmSessionPaths } from './tm-session-paths';

// The session's flows across tabs (spec 0024 §8.4-§8.8, spec 0025 §2.6,
// §6.2), in a chunk the primary loads after the first render:
//
// - sign-out: the busy overlay at once, the drafts query repeated every
//   second while any tab saves (at most the 60 s write watchdog), the one
//   confirm about what is still at risk, then the telemetry flush, the
//   signing-out broadcast, `/bff/logout`, the session clean-up and the
//   signed-out broadcast; a failure restores the session and shows a toast.
//   Each drafts query first makes every tab send what it holds unsaved
//   behind a timer (preferences, the locale write), so the wait for running
//   saves covers those writes too. The tab leaves with a replace, so Back
//   never returns to its page;
// - the other tabs' side: the signing-out overlay, lifted after 15 s with no
//   signed-out message; the signed-out page; the session-ended dialog; the
//   reload after the user signed in again; another user's session. A
//   message about a session the cookie no longer names is stale, and
//   neither deletes the newer session's cookie nor clears its drafts;
// - signed out elsewhere, which the leader tab hears from its hub, and which
//   a tab that is already signing out ignores: it is the echo of its own
//   sign-out;
// - a session that a sign-in in this browser replaced: the server ends it
//   before its answer brings the new cookie, so a tab refused in between
//   waits a few seconds for that cookie and goes on under it, and the
//   leader's hub waits for it too before it connects again;
// - the expiry path: the clean-up, the stale cookie, the broadcast and the
//   session-ended dialog, or the sign-in-failed page right after a sign-in.
//   The session's end, or a new session's cookie, can reach the tab while
//   that clean-up still runs, and neither is undone by it: a tab that finds
//   a new session follows it;
// - the changed-user path, and the re-check triggers of §8.8, among them a
//   page that comes back from the back-forward cache after it left, which
//   leaves again at once, hidden.
//
// The session ends that no longer have a session to send their telemetry
// under (an expiry, a sign-out heard from another tab or the server, a
// change of user) are kept for the tab's next authenticated start to report.

/** The session flows' English strings, under `tm.session`. */
export const TM_SESSION_STRINGS_EN = {
  signingOut: 'Signing out…',
  waiting: 'Waiting for a save to finish…',
  signOut: 'Sign out',
  dirty: {
    title: 'Sign out and discard unsaved changes?',
    message: 'You have unsaved changes in {count, plural, one {# tab} other {# tabs}}.',
  },
  busy: {
    title: 'Sign out while a save is running?',
    message: "A save is still running. If you sign out now, you won't see whether it finished.",
  },
  failed: "Couldn't sign out. Check your connection and try again.",
  ended: {
    title: 'Your session ended',
    message: 'Sign in to continue. Your work is kept.',
  },
  stepUpFailed: {
    title: "Couldn't confirm it's you",
    unmet: "This needs a stronger way to sign in, such as a passkey, which your account doesn't have yet. Add one on your account page, then try again.",
    other: 'Try again. If it keeps happening, contact your administrator.',
    account: 'My account',
  },
} as const satisfies TmStringTree;

/** The cookie in which the BFF names the protocol error of a sign-in that came back without completing. */
export const TM_SIGN_IN_ERROR_COOKIE = 'tellma.signin-error';

/** The assignment that deletes the sign-in error cookie, with the attributes the server sets it with. */
const TM_SIGN_IN_ERROR_COOKIE_DELETE = `${TM_SIGN_IN_ERROR_COOKIE}=; Max-Age=0; Path=/; Secure`;

/** The sign-out write's route. */
const LOGOUT_ROUTE = '/bff/logout';

/** How long a drafts query collects the other tabs' replies, in milliseconds. */
export const TM_DRAFTS_QUERY_MS = 300;

/** How often a waiting sign-out asks again, in milliseconds. */
const WAIT_STEP_MS = 1_000;

/** The longest a sign-out waits for running saves: the write watchdog's 60 s. */
export const TM_SIGN_OUT_WAIT_MS = 60_000;

/** How long another tab's sign-out may run before this tab lifts its overlay, in milliseconds. */
export const TM_SIGNING_OUT_LIFT_MS = 15_000;

/** The time box of the clean-up's sweep: the boot script's expiry delete's. */
const SWEEP_BOX_MS = 1_000;

/**
 * How long after a sign-in an expiry counts as the sign-in failing: the
 * window of the boot script's own sign-in loop guard.
 */
const SIGN_IN_LOOP_WINDOW_MS = 60_000;

/** What the user's tabs answered a drafts query: how many hold unsaved drafts, and whether any saves. */
interface TmDraftsAnswers {
  /** How many tabs hold unsaved drafts of the user. */
  readonly dirty: number;
  /** Whether any tab has a write in flight. */
  readonly busy: boolean;
}

/** What the session-ended dialog shows, and its one action. */
interface TmSessionEndedData {
  /** The id of the message, which describes the alert dialog. */
  readonly messageId: string;
  /** The message. */
  readonly message: string;
  /** The button's label. */
  readonly label: string;
  /** Signs in again. */
  readonly signIn: () => void;
}

/** A promise that settles after a delay. */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let nextMessageId = 0;

/**
 * The session-ended dialog's content: the message, and the Sign in button,
 * which takes the focus. Internal.
 */
@Component({
  selector: 'tm-session-ended',
  imports: [TmButton, TmModalFooter],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The message, which describes the alert dialog. -->
    <p [id]="data.messageId">{{ data.message }}</p>
    <!-- The one way on: signing in again. -->
    <div tmModalFooter>
      <button tmButton variant="primary" type="button" cdkFocusInitial (click)="data.signIn()">{{ data.label }}</button>
    </div>
  `,
})
export class TmSessionEndedDialog {
  /** What the dialog shows. */
  protected readonly data = inject<TmSessionEndedData>(TM_MODAL_DATA);
}

/** The session's flows across tabs. Internal: `TmSessionPaths` loads and calls them. */
@Injectable({ providedIn: 'root' })
export class TmSessionFlows {
  readonly #injector = inject(Injector);
  readonly #paths = inject(TmSessionPaths);
  readonly #host = inject(TM_SESSION_HOST);
  readonly #document = inject(DOCUMENT);
  readonly #telemetry = inject(TmTelemetry);
  readonly #bus = inject(TmTabBus);
  readonly #l10n = inject(TmLocalization);
  readonly #now = inject(TM_NOW);
  readonly #boot = inject(TM_BOOT_RESULT);
  readonly #parts = inject(TM_STATE_PARTS);
  readonly #storage = inject(TM_DRAFTS_STORAGE);

  /** The sign-out in progress, which a second call joins. */
  #signingOut: Promise<void> | null = null;
  /** Whether the tab is leaving for good: signing out, signed out, or restarting for another user. */
  #leaving = false;
  /** Where the tab left for, which a return from the back-forward cache leaves for again. */
  #leftFor: string | null = null;
  /** Whether the user chose to sign in again after an expiry. */
  #signingIn = false;
  /** Whether the session-ended dialog is open. */
  #ended = false;
  /** The timer that lifts the overlay another tab's sign-out showed here; one that ran is harmless to clear. */
  #lift: ReturnType<typeof setTimeout> | undefined;

  /** Registers the strings and starts the re-check triggers. */
  constructor() {
    this.#l10n.ɵregisterStrings('session', TM_SESSION_STRINGS_EN);
    // --- Re-check triggers (§8.8): the tab comes into view, or back from the back-forward cache ---
    // A `pageshow` after this chunk loaded is always a return from the
    // cache: the document's own first one fired long before. A page that
    // had left for good (a sign-out, another user) leaves again at once,
    // hidden, so Back never shows the previous session's page.
    const host = inject(TM_API_HOST);
    const recheck = (): void => this.#recheck();
    const stops = [
      host.listen('document', 'visibilitychange', () => host.visible() && recheck()),
      host.listen('window', 'pageshow', () => this.#restored()),
    ];
    inject(DestroyRef).onDestroy(() => stops.forEach((stop) => stop()));
  }

  /**
   * Handles another tab's session message or drafts query.
   *
   * @param message - The message.
   */
  received(message: TmBusMessage): void {
    const own = this.#sub();
    switch (message.type) {
      case 'drafts.query':
        // The query travels on the user's channel, so it is this user's.
        // What the tab holds unsaved goes out first, so the answer counts it
        // as a running save and the sign-out waits for it.
        if (own !== null) {
          this.#flush();
          this.#bus.post({ type: 'drafts.reply', replyTo: message.replyTo, ...this.#answer(own) });
        }
        break;
      case 'session.signing-out':
        if (message.sub === own && this.#paths.ɵnewer(message.sh) === null) {
          this.#otherSigningOut();
        }
        break;
      case 'session.signed-out':
        if (message.sub === own) {
          void this.#signedOut(own, 'other-tab', message.sh);
        }
        break;
      case 'session.expired':
        if (message.sub === own && this.#active()) {
          // The tab that found the expiry cleaned up; this one keeps its drafts.
          this.#paths.state.set('expired');
          this.#showEnded(() => void this.#session().signIn());
        }
        break;
      case 'session.started':
      case 'session.changed':
        if (message.sub !== own) {
          this.changedUser();
        } else if (message.type === 'session.started' && !this.#active()) {
          // The user signed in again in another tab: this one restores its drafts on reload.
          this.#host.location.reload();
        }
        break;
    }
  }

  /**
   * Tells the user's other tabs that the session started, so the ones that
   * saw it end reload.
   *
   * @param sub - The signed-in user's subject identifier.
   */
  started(sub: string): void {
    this.#bus.post({ type: 'session.started', sub });
    this.#signInError(sub);
  }

  /**
   * Says why a sign-in again as the same user came back without completing:
   * a step-up the identity server refused returns to the page it left, with
   * the session it left from, and the BFF names the protocol error in a
   * short-lived cookie. The cookie is deleted however it is read.
   *
   * @param sub - The signed-in user's subject identifier.
   */
  #signInError(sub: string): void {
    const error = tmReadCookie(this.#host.cookies(), TM_SIGN_IN_ERROR_COOKIE);
    if (error === undefined) {
      return;
    }
    this.#host.writeCookie(TM_SIGN_IN_ERROR_COOKIE_DELETE);
    // Only a tab that left as this user hears it: after a first sign-in, or
    // another user's, the error belongs to an earlier attempt, whose own
    // page (the boot's sign-in-failed page) has already said so.
    if (this.#boot?.mark?.sub !== sub) {
      return;
    }
    // The one error a user can act on: the account has no method strong enough.
    const unmet = error === 'unmet_authentication_requirements';
    const accountUrl = unmet ? this.#injector.get(TmLaunchCache).distribution()?.identity?.accountUrl : undefined;
    const language = this.#host.language() || 'en';
    const view = this.#document.defaultView;
    this.#injector.get(TmToasts).show({
      tone: 'error',
      title: this.#text('stepUpFailed.title')(),
      detail: this.#text(unmet ? 'stepUpFailed.unmet' : 'stepUpFailed.other')(),
      duration: 'sticky',
      action:
        accountUrl === undefined || view === null
          ? undefined
          : {
              label: this.#text('stepUpFailed.account')(),
              // Spec 0027 §10.1's account link: it returns to this page, in the active language.
              run: () =>
                void view.open(
                  `${accountUrl}&return_url=${encodeURIComponent(view.location.href)}&ui_locales=${encodeURIComponent(language)}`,
                  '_blank',
                  'noopener',
                ),
            },
    });
  }

  /**
   * Signs the user out of every tab.
   *
   * @returns A promise that never settles once the tab leaves; it resolves
   *   when the user cancels or no one is signed in, and rejects when the
   *   sign-out fails.
   */
  signOut(): Promise<void> {
    return (this.#signingOut ??= this.#signOut().finally(() => (this.#signingOut = null)));
  }

  /**
   * The rest of the expiry path, once the session turned expired: the
   * session clean-up, the stale cookie's delete, the expiry kept for the
   * next sign-in to report, and the broadcast, then the session-ended
   * dialog, whose Sign in waits for them. Right after a sign-in the sign-in
   * is failing, so the boot's sign-in-failed page shows instead, and its
   * Try again signs in. A tab that is leaving, or starts to during the
   * clean-up, for the signed-out page or for another user, does none of the
   * rest. When the cookie names a new session by then, the user or another
   * one signed in meanwhile: the cookie stays, the other tabs hear nothing,
   * and the tab follows that session.
   *
   * @param source - What found the expiry: the cookie check, or a `401` from the server.
   * @param sh - The handle the cookie named when the expiry was found; empty when it named none.
   */
  expired(source: 'cookie' | '401', sh: string): void {
    // The tab may have started to leave while this chunk loaded.
    if (this.#leaving) {
      return;
    }
    const done = this.#expire(source, sh);
    // Sign in goes on at once: the user is not made to wait for another tab's sign-in.
    // A tab that left meanwhile has nothing to sign in to, and one with a new session
    // goes on under it, also when the user declined the reload the browser asked about.
    const signIn = (): void => {
      this.#signingIn = true;
      void done.then(() => this.#leaving || this.#follow(sh) || this.#session().signIn());
    };
    // The boot's loop guard (spec 0024 §4.2 step 3b) only sees a sign-in that
    // comes back without a cookie; this one catches a sign-in that comes back
    // with a cookie the server then refuses.
    const boot = this.#boot;
    const since = this.#now() - (boot?.mark?.at ?? NaN);
    if (boot !== null && since >= 0 && since < SIGN_IN_LOOP_WINDOW_MS) {
      boot.showPage('sign-in-failed', signIn);
    } else {
      this.#showEnded(signIn);
    }
  }

  /**
   * The expiry path behind the dialog.
   *
   * @param source - What found the expiry.
   * @param sh - The handle the cookie named then; empty when it named none.
   * @returns A promise that settles once the tab may sign in, unless it is leaving.
   */
  async #expire(source: 'cookie' | '401', sh: string): Promise<void> {
    const sub = this.#sub();
    // --- A 401 under a cookie that is still there may be a sign-in under way in another tab ---
    // The server ends the session a sign-in replaces before its answer sets
    // the new cookie. Nothing expired then, so nothing is cleaned up or told.
    if (source === '401') {
      await this.#renewed(sh, () => this.#signingIn || this.#leaving);
    }
    if (this.#leaving || this.#follow(sh)) {
      return;
    }
    // Spec 0024 §8.6 step 2: the expiry keeps the drafts, and the boot record's user and tenant.
    await this.#cleanUp(sub, false);
    // The session's end can reach the tab during the clean-up: another tab's
    // sign-out, or another user's sign-in. That path then owns the cookie,
    // which may be the new user's, the kept end and what the tabs hear.
    if (this.#leaving) {
      return;
    }
    this.#keepEnd({ event: 'expired', source });
    // The cookie itself is asked, not the messages: a sign-in sets it well
    // before the new page announces its session, and one that began without
    // the app's mark announces nothing. One that appeared where there was
    // none is a new session's too.
    if (this.#follow(sh)) {
      return;
    }
    // After a 401 the cookie may still be present; deleting it keeps the
    // returning boot from running the app again into the same 401.
    this.#paths.ɵdropCookie(sh);
    if (sub !== null) {
      this.#bus.post({ type: 'session.expired', sub });
    }
  }

  /**
   * Waits for the cookie of a sign-in that may be under way in another tab,
   * once the server refused this tab's session. A page closed during the
   * wait leaves its clean-up to the next launch: with the ended session's
   * cookie deleted, the boot script takes its expiry branch, which deletes
   * the user's stored data. A page kept in the back-forward cache comes
   * back to its wait, so it deletes nothing.
   *
   * @param sh - The handle of the session refused.
   * @param cancelled - Ends the wait early once it answers true.
   * @returns A promise that settles once the wait is over.
   */
  async #renewed(sh: string | undefined, cancelled?: () => boolean): Promise<void> {
    const view = this.#document.defaultView!;
    const closed = (event: PageTransitionEvent): void => {
      if (!event.persisted) {
        this.#paths.ɵdropCookie(sh);
      }
    };
    view.addEventListener('pagehide', closed);
    await this.#paths.ɵrenewed(sh, cancelled);
    view.removeEventListener('pagehide', closed);
  }

  /**
   * Runs the changed-user path, once: the previous user's drafts go, the
   * other tabs hear of the new user, and the app restarts at the root,
   * whose boot sweeps the previous user's stored data.
   */
  changedUser(): void {
    if (this.#leaving) {
      return;
    }
    this.#leaving = true;
    // Spec 0026 §3.4: the previous user's queue is never sent; the new
    // session's start reports the change.
    this.#telemetry.event('tm.session.changed-user');
    this.#clearDrafts(this.#sub());
    const now = this.#paths.ɵnewer('');
    if (now !== null) {
      this.#bus.post({ type: 'session.changed', sub: now.sub });
    }
    this.#keepEnd({ event: 'changed-user' });
    this.#depart('/');
  }

  /**
   * Runs the signed-out-elsewhere path: this tab cleans up
   * for every tab, tells them, and shows the signed-out page. A tab already
   * signing out ignores it: the server ends the session it signs out of
   * before it answers, so this is the echo of that sign-out, which its own
   * tab finishes and announces.
   *
   * @param sh - The handle of the session that ended; without one, as from an older server, the cookie's now.
   */
  signedOutElsewhere(sh = this.#paths.ɵnewer('')?.sh): void {
    const sub = this.#sub();
    if (sub !== null && untracked(this.#paths.state) !== 'signing-out') {
      // The other tabs check the session that ended against theirs.
      void this.#signedOut(sub, 'elsewhere', sh);
    }
  }

  // Spec 0024 §8.4.
  /** The sign-out's steps. */
  async #signOut(): Promise<void> {
    const sub = this.#sub();
    if (sub === null || !this.#active()) {
      return;
    }
    // --- 1-2. The overlay at once, and the wait while any tab saves ---
    const overlay = this.#injector.get(TmBusyOverlay);
    const waiting = signal(false);
    const signingOut = this.#text('signingOut');
    const waitingFor = this.#text('waiting');
    const options = { label: computed(() => (waiting() ? waitingFor() : signingOut())), immediate: true };
    const answers = await overlay.run(
      (async () => {
        const found = await this.#wait(sub, this.#now() + TM_SIGN_OUT_WAIT_MS, waiting);
        // --- 3-4. Nothing at risk: sign out with no question ---
        if (found.dirty === 0 && !found.busy) {
          await this.#leave(sub);
        }
        return found;
      })(),
      options,
    );
    // --- 3. Something at risk: the overlay closes and the confirm asks once,
    // unless the session ended during the wait, whose path then goes on ---
    if (!this.#active() || !(await this.#confirm(answers))) {
      return;
    }
    // --- 4. A confirmed sign-out waits, without asking again, for a save
    // that started while the confirm was open; a save it already waited the
    // full minute for is not waited for again ---
    await overlay.run(
      (async () => {
        if (!answers.busy) {
          await this.#wait(sub, this.#now() + TM_SIGN_OUT_WAIT_MS, waiting);
        }
        await this.#leave(sub);
      })(),
      options,
    );
  }

  /**
   * Asks the user's tabs about their unsaved work until none saves, or
   * until the deadline passes.
   *
   * @param sub - The user.
   * @param deadline - When the wait ends, in epoch milliseconds.
   * @param waiting - True while a save runs, so the overlay says so; false again once the wait is over.
   * @returns The last answers.
   */
  async #wait(sub: string, deadline: number, waiting: WritableSignal<boolean>): Promise<TmDraftsAnswers> {
    let answers = await this.#ask(sub);
    while (answers.busy && this.#now() < deadline) {
      waiting.set(true);
      // One query a second: the query's own window, then the rest of the second.
      await delay(WAIT_STEP_MS - TM_DRAFTS_QUERY_MS);
      answers = await this.#ask(sub);
    }
    // The overlay outlasts the wait: from here it covers the sign-out itself.
    waiting.set(false);
    return answers;
  }

  /**
   * Posts a drafts query and collects the answers of the tabs that reply
   * within the window, this tab's own included.
   *
   * @param sub - The user.
   * @returns The answers.
   */
  async #ask(sub: string): Promise<TmDraftsAnswers> {
    const replyTo = crypto.randomUUID();
    // This tab's unsaved preferences go out first, as every other tab's do on the query.
    this.#flush();
    const replies = [this.#answer(sub)];
    const subscription = this.#bus.messages.subscribe((message) => {
      if (message.type === 'drafts.reply' && message.replyTo === replyTo) {
        replies.push(message);
      }
    });
    this.#bus.post({ type: 'drafts.query', replyTo });
    await delay(TM_DRAFTS_QUERY_MS);
    subscription.unsubscribe();
    return { dirty: replies.filter((reply) => reply.dirty > 0).length, busy: replies.some((reply) => reply.busy) };
  }

  /**
   * This tab's answer to a drafts query: its unsaved drafts of the user,
   * counted by the drafts service once it exists and in session storage
   * before, and whether it has a write in flight.
   *
   * @param sub - The user.
   * @returns The answer.
   */
  #answer(sub: string): { dirty: number; busy: boolean } {
    const service = this.#parts.draftsService;
    return {
      dirty: service ? untracked(service.dirtyCount) : tmStorageKeys(this.#storage, tmDraftPrefix(sub)).length,
      busy: untracked(this.#injector.get(TmApi).writesInFlight) > 0,
    };
  }

  /**
   * Asks once about what is still at risk, when anything is: unsaved
   * drafts, a save still running, or both.
   *
   * @param answers - The tabs' last answers.
   * @returns Whether to sign out.
   */
  #confirm(answers: TmDraftsAnswers): Promise<boolean> {
    const dirty = answers.dirty > 0;
    const parts = [dirty && this.#text('dirty.message', { count: answers.dirty })(), answers.busy && this.#text('busy.message')()];
    return this.#injector.get(TmConfirm).confirm({
      title: this.#text(dirty ? 'dirty.title' : 'busy.title')(),
      message: parts.filter(Boolean).join(' '),
      confirmLabel: this.#text('signOut')(),
      destructive: true,
    });
  }

  /**
   * Leaves: the telemetry goes first, then every tab turns signing-out, the
   * BFF ends the session, the clean-up runs, the other tabs hear it, and
   * the tab follows the identity server's sign-out. A session that had
   * already ended counts as signed out, and leaves for the signed-out page;
   * any other failure restores the session and says so. A session that ended
   * before the tab leaves has a path of its own, and this does nothing.
   *
   * @param sub - The user.
   * @returns A promise that never settles once the tab leaves, and resolves when the session had ended.
   */
  async #leave(sub: string): Promise<void> {
    if (!this.#active()) {
      return;
    }
    // From here the tab is leaving: the server's session-ended push and the
    // other tabs' signed-out messages are the echo of this sign-out.
    this.#leaving = true;
    const sh = this.#paths.ɵnewer('')?.sh;
    this.#telemetry.event('tm.session.signed-out', { origin: 'self' });
    this.#telemetry.flush();
    this.#paths.state.set('signing-out');
    this.#bus.post({ type: 'session.signing-out', sub, sh });
    let redirect: unknown;
    try {
      redirect = (await this.#injector.get(TmApi).write<{ readonly redirectUrl?: unknown } | null>(LOGOUT_ROUTE, { scope: 'global' }))
        ?.redirectUrl;
    } catch (error) {
      // A session that had already ended (the server answered 401, or the
      // cookie was gone before the call left) is signed out already: the
      // user gets the sign-out they asked for rather than a toast whose
      // advice cannot work (spec 0024 §8.6, which §8.4's failure rule
      // otherwise covers). When a sign-in in another tab replaced the session
      // meanwhile, the user is still signed in, so the sign-out failed; the
      // server refuses the old session before that sign-in's cookie arrives.
      const ended = error instanceof TmApiError && error.kind === 'unauthenticated';
      if (ended) {
        await this.#renewed(sh);
      }
      if (!ended || this.#paths.ɵnewer(sh) !== null) {
        // Spec 0028 §8.1: a failure is a sticky toast; the other tabs lift their overlay after 15 s.
        this.#leaving = false;
        this.#paths.state.set('active');
        this.#injector.get(TmToasts).show({ tone: 'error', title: this.#text('failed')(), duration: 'sticky' });
        throw error;
      }
      // The server cleared no cookie, so the stale profile cookie goes here.
      this.#paths.ɵdropCookie(sh);
    }
    await this.#cleanUp(sub, true);
    this.#bus.post({ type: 'session.signed-out', sub, sh });
    // The BFF answers its end-session URL; the signed-out page is the
    // local sign-out's, and the fallback for an answer without one. A
    // return from the back-forward cache goes to the signed-out page.
    const signedOut = this.#injector.get(TmUrls).signedOut();
    this.#depart(typeof redirect === 'string' && redirect !== '' ? redirect : signedOut, signedOut);
    return new Promise<never>(() => undefined);
  }

  /**
   * Shows the signing-out overlay of another tab's sign-out. Without the
   * signed-out message within 15 s, the sign-out failed or its tab closed,
   * so the overlay lifts and the tab re-checks its cookie.
   */
  #otherSigningOut(): void {
    if (!this.#active()) {
      return;
    }
    this.#paths.state.set('signing-out');
    let lift!: () => void;
    const lifted = new Promise<void>((resolve) => (lift = resolve));
    void this.#injector.get(TmBusyOverlay).run(lifted, { label: this.#text('signingOut'), immediate: true });
    this.#lift = setTimeout(() => {
      lift();
      this.#paths.state.set('active');
      this.#recheck();
    }, TM_SIGNING_OUT_LIFT_MS);
  }

  /**
   * Leaves for the signed-out page: the user signed out in another tab, or
   * the server ended the session. The tab that heard the server cleans up
   * for every tab first and tells them; every other tab clears its own
   * session storage.
   *
   * A message about a session the cookie no longer names arrived after the
   * user signed in again: the tab reloads into the new session, or, for
   * another user, takes the changed-user path, and in neither case deletes
   * the cookie or clears the drafts. A sign-in that lands during the
   * clean-up keeps its cookie too, and the tab follows it the same way.
   *
   * @param sub - The user.
   * @param origin - Where the sign-out came from.
   * @param sh - The handle of the session that ended, when known.
   */
  async #signedOut(sub: string, origin: 'other-tab' | 'elsewhere', sh: string | undefined): Promise<void> {
    if (this.#leaving || this.#follow(sh)) {
      return;
    }
    this.#leaving = true;
    clearTimeout(this.#lift);
    this.#paths.state.set('signing-out');
    this.#telemetry.event('tm.session.signed-out', { origin });
    if (origin === 'elsewhere') {
      await this.#cleanUp(sub, true);
    } else {
      // The signing-out tab swept the shared stores; a tab's session storage is its own.
      await this.#injector.get(TmClientCache).clearAll({ keep: (_name, area) => area !== 'session-storage' });
      this.#clearDrafts(sub);
    }
    // A sign-in during the clean-up: its cookie is not the ended session's to delete.
    if (this.#follow(sh)) {
      return;
    }
    if (origin === 'elsewhere') {
      this.#bus.post({ type: 'session.signed-out', sub, sh });
    }
    this.#keepEnd({ event: 'signed-out', origin });
    this.#paths.ɵdropCookie(sh);
    this.#depart(this.#injector.get(TmUrls).signedOut());
  }

  /**
   * Goes on under the session that took the ended one's place, when the
   * cookie names one: the tab reloads into its own user's, restoring its
   * drafts, and takes the changed-user path into another's, also when it was
   * about to leave for the signed-out page. A tab that reloads is not taken
   * for leaving: while a save runs the browser asks first, and a user who
   * stays must still be able to go on, sign out or change user here.
   *
   * @param sh - The handle of the session that ended, when known; empty when there was none.
   * @returns Whether there is such a session, so the caller does no more.
   */
  #follow(sh: string | undefined): boolean {
    const newer = this.#paths.ɵnewer(sh);
    if (newer === null) {
      return false;
    }
    this.#leaving = false;
    if (newer.sub === this.#sub()) {
      this.#host.location.reload();
    } else {
      clearTimeout(this.#lift);
      this.changedUser();
    }
    return true;
  }

  /**
   * Leaves the tab for good with a replace, so the page it leaves is not in
   * the history.
   *
   * @param url - Where to go.
   * @param restore - Where a return from the back-forward cache goes, when not `url`.
   */
  #depart(url: string, restore = url): void {
    this.#leftFor = restore;
    this.#host.location.replace(url);
  }

  /**
   * Handles a return from the back-forward cache: a page that had left for
   * good hides and leaves again at once; any other re-checks its cookie.
   */
  #restored(): void {
    if (this.#leftFor !== null) {
      this.#document.documentElement.style.setProperty('visibility', 'hidden');
      this.#host.location.replace(this.#leftFor);
    } else {
      this.#recheck();
    }
  }

  /**
   * Keeps a session end for the tab's next authenticated start to report:
   * its telemetry can no longer leave under the session that ended.
   *
   * @param end - The session end.
   */
  #keepEnd(end: TmSessionEnd): void {
    tmWriteSessionEnd(this.#host.sessionStorage, end);
  }

  /** Runs the services' sign-out flushes, so what they hold unsaved goes out as writes now; one that throws stops none of the others. */
  #flush(): void {
    for (const flush of [this.#parts.preferencesFlush, this.#parts.localeFlush]) {
      try {
        flush?.();
      } catch (error) {
        this.#telemetry.error(error, { where: 'tm-session' });
      }
    }
  }

  /**
   * The session clean-up: every user's stored data, in a
   * time box; every other `tm` store but the store's database and the boot
   * record, and on expiry the drafts and the kept session end; then, on a
   * sign-out, the boot record's user and last tenant and the user's drafts.
   * An expiry whose sweep did not apply leaves the boot record naming no
   * user, so the next launch sweeps again; it keeps the last tenant.
   *
   * @param sub - The user, or `null`.
   * @param signOut - Whether the session ended by signing out, rather than expiring.
   */
  async #cleanUp(sub: string | null, signOut: boolean): Promise<void> {
    const store = this.#injector.get(TmClientStore);
    // A sweep that could not reach the disk counts as cut short.
    const swept = await Promise.race([store.sweep('session-ended').catch(() => false), delay(SWEEP_BOX_MS)]);
    await this.#injector.get(TmClientCache).clearAll({
      // An expiry's sweep may have waited while a sign-out or another user's
      // session reached the tab, which kept its end and is leaving: that
      // record stays. A sign-out writes its own once this returns.
      keep: (name) =>
        name === TM_STORE_DATABASE ||
        name === TM_BOOT_RECORD_KEY ||
        (!signOut && (name === TM_SESSION_END_KEY || name.startsWith(TM_DRAFT_KEY_PREFIX))),
    });
    if (signOut) {
      store.boot.patch({ sub: null, lastTenantId: null });
      this.#clearDrafts(sub);
    } else if (!swept) {
      store.boot.patch({ sub: null });
    }
  }

  /**
   * Opens the session-ended dialog, once: an alert dialog whose only way
   * on is Sign in, so Escape, the backdrop and history navigation do nothing.
   *
   * @param signIn - What Sign in does.
   */
  #showEnded(signIn: () => void): void {
    if (this.#ended) {
      return;
    }
    this.#ended = true;
    const messageId = `tm-session-ended-${nextMessageId++}`;
    this.#injector.get(TmModal).open(TmSessionEndedDialog, {
      size: 'sm',
      role: 'alertdialog',
      title: this.#text('ended.title')(),
      describedBy: messageId,
      showClose: false,
      backdropDismiss: false,
      escapeDismiss: false,
      // Back or Forward must not close it either: the session is gone, and
      // only Sign in leads on.
      closeOnNavigation: false,
      data: {
        messageId,
        message: this.#text('ended.message')(),
        label: this.#l10n.ɵtext('tm.shell.signedOut.signIn')(),
        signIn,
      } satisfies TmSessionEndedData,
    });
  }

  /**
   * Re-checks the profile cookie of a signed-in tab, as a tab does when it
   * comes back into view: no session runs the expiry path, and another
   * user's the changed-user path.
   */
  #recheck(): void {
    if (this.#active() && this.#sub() !== null) {
      const check = this.#session().check();
      if (check === 'missing') {
        this.#paths.expired('cookie');
      } else if (check === 'changed') {
        this.changedUser();
      }
    }
  }

  /** Deletes a user's drafts, when there is one: through the drafts service once it exists, so no pending save comes back. */
  #clearDrafts(sub: string | null): void {
    const service = this.#parts.draftsService;
    if (sub === null) {
      return;
    }
    if (service) {
      service.clearAll(sub);
    } else {
      tmRemoveDrafts(this.#storage, sub);
    }
  }

  /** Whether the tab's session runs: it neither expired nor is signing out. */
  #active(): boolean {
    return untracked(this.#paths.state) === 'active';
  }

  /** The tab's session. */
  #session(): TmSession {
    return this.#injector.get(TmSession);
  }

  /** The tab's user, or `null`. */
  #sub(): string | null {
    return untracked(this.#session().profile)?.sub ?? null;
  }

  /** One of the flows' strings. */
  #text(key: string, params?: Readonly<Record<string, unknown>>): Signal<string> {
    return this.#l10n.ɵtext(`tm.session.${key}`, params);
  }
}
