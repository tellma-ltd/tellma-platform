// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { booleanAttribute, ChangeDetectionStrategy, Component, computed, inject, Injector, input, type InputSignal, type InputSignalWithTransform, output, signal, untracked } from '@angular/core';
import { TmApiError, TmDisplayNames, type TmId, TmLocalization, type TmProblemError, TmServerText, TmUrls } from '@tellma/core';
import { TmAlert } from '@tellma/core-ui/alert';
import { TmButton } from '@tellma/core-ui/button';
import { ɵTM_DETAILS_RECORD } from '@tellma/core/details';
import { TmEntityActions } from '@tellma/core/entity';

// "Review and confirm" of a filter written in an older version of the
// expression language (spec 0032 §5.3, spec 0014 §3.7 rule 4), under the
// text in the Filter cell's pane, in a chunk of its own, since hardly a role
// ever has one. Confirm sends all the user read: the text, the permission's
// resource and action, whether the role is public, and the time of the role
// they read it on, so the server refuses anything that is not what it
// stores. The server stamps the stored permission, so while an unsaved edit
// shows another resource, action or public switch Confirm is disabled, and
// the notice says what to put back;
// the server validates the text, runs the role save's own rules and alone
// moves the version. A refusal shows its messages here, any other failure
// goes to the error presenter, and either way nothing changed. A success
// closes the pane and carries the role as it now stands: in view mode it
// replaces the one on screen; in edit mode it becomes the edit's base, so a
// Save checks against the new stamp and every unsaved edit stays.

/** The roles' entity. */
const ROLE = 'core.Role';

/** The English strings of the review, under `tm.admin.roles.confirmation`. */
export const TM_FILTER_REVIEW_STRINGS_EN = {
  // What an older version means for the filter, then the button that confirms it.
  notice: 'This filter was written using an older version of the expression language. Review it before confirming that it should use the current version.',
  // After the notice, while an unsaved edit of the permission or of the role's public switch keeps the filter from being confirmed.
  moved: "To confirm it, change the permission's resource and action and the role's Public setting back to what was saved. Or change the filter's text.",
  confirm: 'Confirm',
};

/** The members the confirmation reads of a permission. */
interface TmPermissionFacts {
  /** Its id. */
  readonly id?: TmId;
  /** Its resource. */
  readonly resource?: string | null;
  /** Its action. */
  readonly action?: string | null;
}

/** The members the confirmation reads of a role. */
interface TmRoleFacts {
  /** Whether it applies to every user. */
  readonly isPublic?: boolean | null;
  /** When the role was last modified. */
  readonly modifiedAt?: string;
  /** Its permissions. */
  readonly permissions?: readonly TmPermissionFacts[] | null;
}

/**
 * Says that a stored filter was written in an older version of the
 * expression language, and confirms that it should use the current one.
 * Internal: the Filter cell's pane loads it, in a chunk of its own.
 */
@Component({
  selector: 'tm-filter-review',
  imports: [TmAlert, TmButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: grid;
      gap: var(--space-2);
      justify-items: start;
    }

    .tm-alert {
      justify-self: stretch;
    }
  `,
  template: `
    <!-- Why the filter grants nothing, what Confirm does, and what to put back before it can be pressed -->
    <tm-alert kind="warning">{{ notice() }} {{ moved() ? movedText() : '' }}</tm-alert>
    <!-- Why the server refused the last Confirm -->
    @for (message of refusal(); track $index) {
      <tm-alert kind="error" live="assertive">{{ message }}</tm-alert>
    }
    <!-- Confirm is of the stored permission alone: a text the user changed takes the current version on Save -->
    <button tmButton type="button" size="sm" [pending]="confirming()" [disabled]="edited() || moved()" (click)="confirm()">{{ confirmText() }}</button>
  `,
})
export class ɵTmFilterReview {
  readonly #injector = inject(Injector);
  readonly #l10n = inject(TmLocalization);
  readonly #record = inject(ɵTM_DETAILS_RECORD);

  /** The permission that holds the filter. */
  readonly permissionId: InputSignal<number> = input.required<number>();

  /** The filter's text, as the user reads it. */
  readonly filter: InputSignal<string> = input.required<string>();

  /** Whether the user changed the text in the pane, which there is then nothing to confirm of. */
  readonly edited: InputSignalWithTransform<boolean, unknown> = input(false, { transform: booleanAttribute });

  /** The server confirmed the filter: the pane closes, before the page takes the confirmed role. */
  readonly confirmed = output();

  /** What an older version means for the filter. */
  protected readonly notice = this.#l10n.ɵtext('tm.admin.roles.confirmation.notice');

  /** What to put back before the filter can be confirmed. */
  protected readonly movedText = this.#l10n.ɵtext('tm.admin.roles.confirmation.moved');

  /** Confirm's label. */
  protected readonly confirmText = this.#l10n.ɵtext('tm.admin.roles.confirmation.confirm');

  /** The role as the user began from: an edit's base, which a restored draft gives the draft's own stamp, else the server copy. */
  readonly #read = computed(() => (this.#record.base() ?? this.#record.entity()) as TmRoleFacts | undefined);

  /** What the page shows of the permission, by its working copy. */
  readonly #shown = computed(() => this.#factsOf(this.#record.model() as TmRoleFacts));

  /** Whether an unsaved edit shows another resource, action or public switch than the stored ones, which are what a confirmation is of. */
  protected readonly moved = computed(() => JSON.stringify(this.#shown()) !== JSON.stringify(this.#factsOf(this.#read())));

  /** Whether a confirmation is on its way. */
  protected readonly confirming = signal(false);

  /** Why the server refused the last confirmation. */
  protected readonly refusal = signal<readonly string[]>([]);

  /** Registers the strings. */
  constructor() {
    this.#l10n.ɵregisterStrings('admin.roles.confirmation', TM_FILTER_REVIEW_STRINGS_EN);
  }

  /** Confirms the filter as it reads. */
  protected async confirm(): Promise<void> {
    this.confirming.set(true);
    this.refusal.set([]);
    try {
      await this.#run();
    } catch (error) {
      if (!(error instanceof TmApiError)) {
        throw error;
      }
      const errors = error.problem?.['errors'];
      if (error.kind === 'validation' && Array.isArray(errors)) {
        const server = this.#injector.get(TmServerText);
        this.refusal.set((errors as readonly TmProblemError[]).map((item) => untracked(server.error(item, ROLE))));
      } else {
        const { TmErrorPresenter } = await import('@tellma/core/errors');
        void this.#injector.get(TmErrorPresenter).present(error, { kind: 'action', entity: ROLE });
      }
    } finally {
      this.confirming.set(false);
    }
  }

  /**
   * What decides a permission's grant beside its filter.
   *
   * @param role - The role that holds it.
   * @returns The resource, the action and whether the role is public.
   */
  #factsOf(role: TmRoleFacts | undefined): { readonly resource: string | null; readonly action: string | null; readonly isPublic: boolean } {
    const row = role?.permissions?.find(({ id }) => id === this.permissionId());
    return { resource: row?.resource ?? null, action: row?.action ?? null, isPublic: role?.isPublic === true };
  }

  /** Sends the confirmation, then shows the role as it now stands. */
  async #run(): Promise<void> {
    const record = this.#record;
    const permissionId = untracked(this.permissionId);
    // Loaded before anything is sent, so a success has nothing left to load.
    const { TmPageState } = await import('@tellma/core/memory');
    const outcome = await this.#injector.get(TmEntityActions).run(ROLE, 'confirm-filters', [untracked(record.id)!], {
      arguments: { filters: [{ permissionId, ...untracked(this.#shown), filter: untracked(this.filter), modifiedAt: untracked(this.#read)?.modifiedAt ?? null }] },
      include: [...record.descriptor.extras],
      returnEntities: true,
    });
    if (outcome.kind !== 'entities') {
      return;
    }

    // --- The lists that show the role refetch; the pane closes before the confirmed role replaces the row it hangs from ---
    const { entities, related, extras } = outcome.result;
    const tenantId = untracked(this.#injector.get(TmUrls).tenantId);
    if (tenantId !== null) {
      this.#injector.get(TmPageState).markStale({ tenantId, entity: ROLE });
    }
    this.confirmed.emit();
    const [entity] = entities;
    if (entity === undefined) {
      // The write's read no longer sees the role: its own read says why.
      record.refresh();
      return;
    }

    // --- The page takes the role: over the server copy in view mode, under the unsaved edits in edit mode ---
    const names = this.#injector.get(TmDisplayNames);
    names.rememberRelated(related ?? {}, outcome.result.unnamedUsers);
    names.remember(ROLE, [entity]);
    const editing = untracked(record.mode) !== 'view';
    if (editing) {
      record.ɵrebase(entity);
      // A refusal the last Save left on this filter no longer holds.
      const rows = (untracked(record.model) as TmRoleFacts).permissions ?? [];
      record.errors.update((errors) => errors.filter(({ segments }) => !(segments[0] === 'permissions' && segments[2] === 'filter' && rows[segments[1] as number]?.id === permissionId)));
    }
    record.land({ entity, related: related ?? {}, extras: extras ?? {} });
    if (!editing) {
      record.form().reset();
    }
    if (untracked(record.status) === 'loading') {
      // A read sent before the confirmation would land the older role, or its problems, over this one; a newer read supersedes it.
      record.refresh();
    }
  }
}
