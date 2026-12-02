// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { TmApi, TmDisplayNames, type TmId, type TmJson, type TmJsonObject, TmLocalization, TmTelemetry } from '@tellma/core';
import { TM_UI_TRANSLATE } from '@tellma/core-ui';
import { TmAlert } from '@tellma/core-ui/alert';
import { TmButton } from '@tellma/core-ui/button';
import { TmConfirm } from '@tellma/core-ui/confirm';
import { TmCopyButton } from '@tellma/core-ui/copy';
import { TmFormField } from '@tellma/core-ui/form-field';
import { TmInput } from '@tellma/core-ui/input';
import { TmModalFooter, TmModalRef } from '@tellma/core-ui/modal';
import { injectTmActionDialog, type TmEntitiesResult, type TmEntityActionOutcome } from '@tellma/core/entity';

import { tmRegisterAdminStrings } from '../tm-admin-strings';

// The Issue credentials dialog (spec 0032 §4.4), in a chunk of its own. It
// reads the service account first, for its name and whether it already
// has a client: rotating stops the current secret at once, which the
// confirmation says. The run stays open and the dialog becomes
// "Credentials for {name}", showing the client id and the secret once,
// each with Copy, and Copy both. Closing before any copy asks first. The
// secret lives in this component's memory only: the outcome the dialog
// reports, to the page and to an assistant, leaves it out, and the dialog
// publishes no page context.

/** A service account's members the dialog reads. */
interface TmServiceFacts {
  /** The account's client id, once it has credentials. */
  readonly subject?: string | null;
}

/** What `users/issue-credentials` answers. */
interface TmCredentials {
  /** The user's id. */
  readonly id: TmId;
  /** The client id. */
  readonly clientId: string;
  /** The client secret, shown once. */
  readonly clientSecret: string;
}

/** What the confirmation knows of the account: loading, or whether a secret is rotated. */
type TmCredentialsRead = { readonly kind: 'reading' } | { readonly kind: 'read'; readonly rotation: boolean };

/**
 * The credentials an answer holds.
 *
 * @param result - The action's result.
 * @returns The credentials, or `null` when the answer holds none.
 */
function credentialsOf(result: TmJson): TmCredentials | null {
  if (result === null || typeof result !== 'object' || Array.isArray(result)) {
    return null;
  }
  const { id, clientId, clientSecret } = result as { readonly id?: unknown; readonly clientId?: unknown; readonly clientSecret?: unknown };
  return (typeof id === 'number' || typeof id === 'string') && typeof clientId === 'string' && typeof clientSecret === 'string'
    ? { id: id as TmId, clientId, clientSecret }
    : null;
}

/**
 * The outcome the dialog reports: the answer without its secret.
 *
 * @param outcome - The run's outcome.
 * @returns The outcome without the secret.
 */
function withoutSecret(outcome: TmEntityActionOutcome): TmEntityActionOutcome {
  if (outcome.kind !== 'own' || outcome.result === null || typeof outcome.result !== 'object' || Array.isArray(outcome.result)) {
    return outcome;
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the secret is the member left out
  const { clientSecret, ...rest } = outcome.result as TmJsonObject;
  return { kind: 'own', result: rest };
}

/**
 * The Issue credentials dialog of `core.User`'s `issue-credentials`
 * action: the confirmation, then the credentials, shown once. Internal:
 * the users' declaration loads it.
 */
@Component({
  selector: 'tm-credentials-dialog',
  imports: [TmAlert, TmButton, TmCopyButton, TmFormField, TmInput, TmModalFooter],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-credentials-dialog' },
  styles: `
    :host {
      display: grid;
      gap: var(--space-4);
    }

    p {
      margin: 0;
    }

    .tm-credentials-dialog__question {
      color: var(--text-strong);
      font-weight: var(--weight-semibold);
    }

    /* The id and the secret: monospaced, left to right in every language. */
    .tm-credentials-dialog__value {
      font-family: var(--font-mono);
    }

    .tm-credentials-dialog__both {
      justify-self: start;
    }
  `,
  template: `
    @if (shown(); as credentials) {
      <!-- The credentials, shown once: each with Copy, then Copy both and the warning -->
      <tm-form-field [label]="text('clientId')">
        <input tmInput class="tm-credentials-dialog__value" dir="ltr" readonly [value]="credentials.clientId" />
        <tm-copy-button tmSuffix size="sm" [text]="credentials.clientId" [label]="text('clientId')" (copied)="copy()" />
      </tm-form-field>
      <tm-form-field [label]="text('clientSecret')">
        <input tmInput class="tm-credentials-dialog__value" dir="ltr" readonly autocomplete="off" [value]="credentials.clientSecret" />
        <tm-copy-button tmSuffix size="sm" [text]="credentials.clientSecret" [label]="text('clientSecret')" (copied)="copy()" />
      </tm-form-field>
      <tm-copy-button class="tm-credentials-dialog__both" showLabel [text]="both" [label]="text('copyBoth')" (copied)="copy()" />
      <tm-alert kind="warning">{{ text('warning') }}</tm-alert>
      <div tmModalFooter>
        <button tmButton type="button" variant="primary" (click)="done()">{{ text('done') }}</button>
      </div>
    } @else {
      <!-- The confirmation, with the rotation's warning when the account already has a client -->
      <p class="tm-credentials-dialog__question">{{ text('confirm', { name: name() }) }}</p>
      @if (rotation()) {
        <p>{{ text('rotation') }}</p>
      }
      <div tmModalFooter>
        <button tmButton type="button" variant="secondary" (click)="dialog.close()">{{ cancel() }}</button>
        <button tmButton type="button" variant="primary" [disabled]="read().kind === 'reading'" [pending]="dialog.running()" (click)="issue()">
          {{ dialog.action.label() }}
        </button>
      </div>
    }
  `,
})
export class TmCredentialsDialog {
  readonly #l10n = inject(TmLocalization);
  readonly #names = inject(TmDisplayNames);
  readonly #api = inject(TmApi);
  readonly #telemetry = inject(TmTelemetry);
  readonly #confirm = inject(TmConfirm);
  readonly #ref = inject(TmModalRef);

  /** The action dialog's context. */
  protected readonly dialog = injectTmActionDialog();

  /** Cancel's label, the component library's. */
  protected readonly cancel = inject(TM_UI_TRANSLATE)('confirm.cancel');

  /** The service account. */
  readonly #id: TmId = this.dialog.ids[0]!;

  /** Whether the account's client is read, and whether it already has one. */
  protected readonly read = signal<TmCredentialsRead>({ kind: 'reading' });

  /** Whether issuing rotates a secret: when the account has a client, or when that is unknown. */
  protected readonly rotation = computed(() => {
    const read = this.read();
    return read.kind === 'read' && read.rotation;
  });

  /** The account's name, else its id while it is unknown. */
  protected readonly name = computed(() => this.#names.label('core.User', this.#id)() ?? String(this.#id));

  /** The credentials, once issued; held in this component only. */
  protected readonly shown = signal<TmCredentials | null>(null);

  /** Whether any of the credentials was copied. */
  #copied = false;

  /** How the run went, for the telemetry: `null` until it runs. */
  #outcome: 'ok' | 'error' | null = null;

  /** Copy both's text. */
  protected readonly both = (): string => {
    const credentials = this.shown();
    return credentials === null ? '' : this.text('both', { clientId: credentials.clientId, clientSecret: credentials.clientSecret });
  };

  /** Registers the strings, reads the account, and reports how the dialog went once it closes. */
  constructor() {
    tmRegisterAdminStrings(this.#l10n);
    const abort = new AbortController();
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => {
      abort.abort();
      this.#telemetry.event('tm.admin.users.credentials', { rotation: this.rotation(), copied: this.#copied, outcome: this.#outcome ?? 'cancelled' });
    });
    this.#api.read<TmEntitiesResult<TmServiceFacts>>('users/get', { id: this.#id, include: [] }, { signal: abort.signal }).then(
      (result) => {
        const subject = result.entities[0]?.subject;
        this.read.set({ kind: 'read', rotation: typeof subject === 'string' && subject !== '' });
      },
      // An unknown client may be rotated: the warning shows.
      () => {
        if (!abort.signal.aborted) {
          this.read.set({ kind: 'read', rotation: true });
        }
      },
    );
  }

  /**
   * A string of the dialog's words.
   *
   * @param key - The key under `tm.admin.credentials`.
   * @param args - Its arguments.
   * @returns The text.
   */
  protected text(key: string, args?: Readonly<Record<string, string>>): string {
    return this.#l10n.ɵtext(`tm.admin.credentials.${key}`, args)();
  }

  /** Issues the credentials and shows them, guarding the dialog's close until one is copied. */
  protected async issue(): Promise<void> {
    const outcome = await this.dialog.run({}, { keepOpen: true, report: withoutSecret, failed: () => (this.#outcome = 'error') });
    const credentials = outcome?.kind === 'own' ? credentialsOf(outcome.result) : null;
    if (credentials === null) {
      return;
    }
    this.#outcome = 'ok';
    this.shown.set(credentials);
    this.#ref.ɵsetTitle(this.text('title', { name: this.name() }));
    this.dialog.guard(() => this.#mayClose());
  }

  /** Notes a copy, after which the dialog closes without asking. */
  protected copy(): void {
    this.#copied = true;
  }

  /** Closes the dialog, asking first when nothing was copied; it reports the outcome without the secret. */
  protected async done(): Promise<void> {
    const credentials = this.shown();
    if (credentials !== null && (await this.#mayClose())) {
      this.dialog.close({ kind: 'own', result: { id: credentials.id, clientId: credentials.clientId } });
    }
  }

  /**
   * Whether the dialog may close: once a copy was made, or the user confirms closing without one.
   *
   * @returns Whether it may close.
   */
  #mayClose(): boolean | Promise<boolean> {
    return (
      this.#copied ||
      this.#confirm.confirm({
        title: this.text('closeUncopied'),
        message: this.text('warning'),
        confirmLabel: this.text('close'),
        cancelLabel: this.text('keepOpen'),
        destructive: true,
      })
    );
  }
}
