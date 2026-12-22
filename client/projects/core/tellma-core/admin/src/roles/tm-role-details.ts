// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  untracked,
} from '@angular/core';
import { type TmEntityType, TmLocalization } from '@tellma/core';
import { TmAlert } from '@tellma/core-ui/alert';
import { TmSkeleton } from '@tellma/core-ui/skeleton';
import { injectTmDetails, TmDetailsKit, TmDetailsTab, TmFieldGroup, ɵTM_DETAILS_RECORD } from '@tellma/core/details';

import { tmRegisterAdminStrings } from '../tm-admin-strings';
import { TM_ADMINISTRATOR_ROLE_ID } from './tm-role-ids';
import { TmRoleMembers } from './tm-role-members';
import { TmRolePermissions } from './tm-role-permissions';

// The role page's layout (spec 0032 §5.1): the Administrator's notice, then
// one card of the role's fields with the Permissions and Members tabs below
// them, then the collapsed audit card. The fields and the tabs are
// components of their own, with no card, so a distribution's layout reuses
// them beside its own. The permissions grid and the members list load in
// chunks of their own as their tab first renders; the Permissions tab's
// place registers at once, so a failed save's summary can open the tab and
// wait for the grid to take the user to a row.

/** The collection the permissions grid edits. */
const PERMISSIONS = 'Permissions';

/**
 * A role's stock fields, as cells of a details card's grid: the name, the
 * code, and whether the role is public, which the Administrator role
 * cannot change.
 *
 * @example
 * ```html
 * <tm-details-card><tm-role-fields /><tm-field path="Department" /></tm-details-card>
 * ```
 */
@Component({
  selector: 'tm-role-fields',
  imports: [TmDetailsKit],
  hostDirectives: [TmFieldGroup],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The name and code, then whether the role applies to everyone -->
    <tm-field path="Name" />
    <tm-field path="Code" />
    <tm-field path="IsPublic" hintKey="tm.admin.roles.publicHint" [readonly]="details.id() === administrator" />
  `,
})
export class TmRoleFields {
  /** The record. */
  protected readonly details = injectTmDetails<TmEntityType<'core.Role'>>();

  /** The Administrator role's id. */
  protected readonly administrator = TM_ADMINISTRATOR_ROLE_ID;

  /** Registers the strings, which the hint reads. */
  constructor() {
    tmRegisterAdminStrings(inject(TmLocalization));
  }
}

/**
 * The Permissions tab's body: registers where the collection renders, then
 * loads the permissions grid in a chunk of its own, a skeleton holding its
 * place meanwhile. Internal: the role tabs render it.
 */
@Component({
  selector: 'tm-role-permissions-slot',
  imports: [TmRolePermissions, TmSkeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-role-permissions-slot', 'data-tm-collection': PERMISSIONS },
  styles: `
    :host {
      display: block;
      min-inline-size: 0;
    }
  `,
  template: `
    @defer (on immediate) {
      <tm-role-permissions />
    } @placeholder {
      <tm-skeleton [lines]="4" />
    }
  `,
})
export class ɵTmRolePermissionsSlot {
  /** Registers the collection's place with the record, in the tab around it. */
  constructor() {
    const tab = inject(TmDetailsTab, { optional: true });
    inject(ɵTM_DETAILS_RECORD).registerPlace(
      { name: () => PERMISSIONS, scope: tab?.scope ?? null, element: inject<ElementRef<HTMLElement>>(ElementRef).nativeElement, grid: true },
      inject(DestroyRef),
    );
  }
}

/**
 * The Members tab's body: loads the members list in a chunk of its own, a
 * skeleton holding its place meanwhile. Internal: the role tabs render it.
 */
@Component({
  selector: 'tm-role-members-slot',
  imports: [TmRoleMembers, TmSkeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: block;
      min-inline-size: 0;
    }
  `,
  template: `
    @defer (on immediate) {
      <tm-role-members />
    } @placeholder {
      <tm-skeleton [lines]="4" />
    }
  `,
})
export class ɵTmRoleMembersSlot {}

/**
 * The content slot each `members` extra was read in. Keyed by the extra
 * itself, which a page the tab remembers holds too.
 */
const MEMBERS_READ_IN = new WeakMap<object, number>();

/**
 * A role's tabs, for a details card's section: Permissions, the grid of
 * what the role grants, and Members, who holds it now or will.
 *
 * @example
 * ```html
 * <tm-details-card><tm-role-fields /><tm-role-tabs tmDetailsCardSection /></tm-details-card>
 * ```
 */
@Component({
  selector: 'tm-role-tabs',
  imports: [TmDetailsKit, ɵTmRoleMembersSlot, ɵTmRolePermissionsSlot],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <tm-details-tabs>
      <!-- The permissions, which hold the collection's count and errors -->
      <tm-details-tab id="permissions" collection="Permissions">
        <ng-template tmDetailsTabContent><tm-role-permissions-slot /></ng-template>
      </tm-details-tab>
      <!-- Who holds the role, read-only -->
      <tm-details-tab id="members" labelKey="tm.admin.roles.members">
        <ng-template tmDetailsTabContent><tm-role-members-slot /></ng-template>
      </tm-details-tab>
    </tm-details-tabs>
  `,
})
export class TmRoleTabs {
  /** Registers the strings, which the tabs' labels read, and keeps the members in the order of the names shown. */
  constructor() {
    const l10n = inject(TmLocalization);
    tmRegisterAdminStrings(l10n);

    // The server orders the members by their names in the reader's language and cuts a long list by that
    // order, so another language reads them again, whichever tab shows; in edit mode, the extras alone.
    // A page restored from the tab's memory may hold members of the language before a switch made
    // elsewhere, and a switch back may come while the read of the one before is on its way.
    const details = injectTmDetails<TmEntityType<'core.Role'>>();
    let readIn: number | undefined;
    effect(() => {
      const slot = l10n.contentSlot();
      const members = details.extras()['members'] as
        | { readonly rows?: readonly unknown[] }
        | undefined;
      const held = members && MEMBERS_READ_IN.get(members);
      const moved = (from: number | undefined): boolean => from !== undefined && from !== slot;
      if ((moved(readIn) || moved(held)) && (members?.rows?.length ?? 0) > 1) {
        untracked(() => details.refresh({ quiet: true }));
      }
      if (members !== undefined && held === undefined) {
        MEMBERS_READ_IN.set(members, slot);
      }
      readIn = slot;
    });
  }
}

/**
 * The role page's layout: the Administrator role's notice, a card of the
 * role's fields with the tabs below them, then the collapsed audit card.
 * The core feature's roles page loads it.
 */
@Component({
  selector: 'tm-role-details',
  imports: [TmAlert, TmDetailsKit, TmRoleFields, TmRoleTabs],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (details.id() === administrator) {
      <!-- The Administrator role grants everything, whatever its permissions say -->
      <tm-alert kind="info">{{ notice() }}</tm-alert>
    }
    <!-- The fields, then the tabs, in one card; then who created and last modified the role, and when -->
    <tm-details-card>
      <tm-role-fields />
      <tm-role-tabs tmDetailsCardSection />
    </tm-details-card>
    <tm-details-audit />
  `,
})
export class TmRoleDetails {
  readonly #l10n = inject(TmLocalization);

  /** The record. */
  protected readonly details = injectTmDetails<TmEntityType<'core.Role'>>();

  /** The Administrator role's id. */
  protected readonly administrator = TM_ADMINISTRATOR_ROLE_ID;

  /** The Administrator's notice. */
  protected readonly notice = this.#l10n.ɵtext('tm.admin.roles.administratorNotice');

  /** Registers the strings, which the notice reads. */
  constructor() {
    tmRegisterAdminStrings(this.#l10n);
  }
}
