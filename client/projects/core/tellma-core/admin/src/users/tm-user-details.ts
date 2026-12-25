// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { type TmEntityType, TmLocalization, TmPermissions } from '@tellma/core';
import { TmBadge } from '@tellma/core-ui/badge';
import { injectTmDetails, TmDetailsKit, TmFieldGroup } from '@tellma/core/details';

import { TmUserAccess } from '../access/tm-user-access';
import { TmCalendarField, TmDigitsField, TmLanguageField, TmRegionField, TmTimeZoneField } from '../locale/tm-locale-fields';
import { tmRegisterAdminStrings } from '../tm-admin-strings';
import { TmSignatureField } from './tm-signature-field';
import { TmUserMemberships } from './tm-user-memberships';
import { TmUserSignIn } from './tm-user-sign-in';
import { TM_USER_STATE_TONES } from './tm-user-state';

// The user page's layout (spec 0032 §4.1): one card of the user's fields
// with the tabs below them, then the collapsed audit card. The fields and
// the tabs are components of their own, with no card, so a distribution's
// layout reuses them beside its own. A person shows their contact details
// and their locale preferences, and their signature in a tab of its own; a
// service account, like the system user, shows its name, image and kind
// only. The title row's badge says where a person is in joining the tenant.

/** The user's members the layout reads, as the wire names them. */
interface TmUserFacts {
  /** Who the user is: `Individual`, `System` or `Service`. */
  readonly kind?: string | null;
  /** Where a person is in joining the tenant: `New`, `Invited` or `Joined`. */
  readonly state?: string | null;
}


/**
 * A person's invitation state as a badge, for the details title row: "Not
 * invited", "Invited" or "Joined". A service account and the system user
 * show none.
 *
 * @example
 * ```html
 * <ng-template tmDetailsTitleExtra><tm-user-state-badge /></ng-template>
 * ```
 */
@Component({
  selector: 'tm-user-state-badge',
  imports: [TmBadge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shown(); as badge) {
      <tm-badge [tone]="badge.tone">{{ badge.text }}</tm-badge>
    }
  `,
})
export class TmUserStateBadge {
  readonly #details = injectTmDetails();
  readonly #l10n = inject(TmLocalization);

  /** The badge, from the stored record: a person's state, else none. */
  protected readonly shown = computed(() => {
    const user = this.#details.entity() as TmUserFacts | undefined;
    const state = user?.state;
    if (user?.kind !== 'Individual' || typeof state !== 'string' || TM_USER_STATE_TONES[state] === undefined) {
      return null;
    }
    return { tone: TM_USER_STATE_TONES[state], text: this.#l10n.ɵtext(`tm.admin.users.state${state}`)() };
  });

  /** Registers the strings. */
  constructor() {
    tmRegisterAdminStrings(this.#l10n);
  }
}

/**
 * A user's five locale preferences as fields of a details layout, each
 * nullable, falling back to the tenant's: language, calendar, time zone,
 * region and digits. Region and digits offer every value the app offers,
 * since the administrator's language says nothing about the user's.
 *
 * @example
 * ```html
 * <tm-details-card><tm-user-locale-fields /></tm-details-card>
 * ```
 */
@Component({
  selector: 'tm-user-locale-fields',
  imports: [TmCalendarField, TmDigitsField, TmLanguageField, TmRegionField, TmTimeZoneField],
  hostDirectives: [TmFieldGroup],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The user's language, calendar and zone, then the region and digits from all the app offers -->
    <tm-language-field path="PreferredLanguage" />
    <tm-calendar-field path="PreferredCalendar" />
    <tm-time-zone-field path="PreferredTimeZone" />
    <tm-region-field path="PreferredRegion" scope="offered" />
    <tm-digits-field path="PreferredDigits" scope="offered" />
  `,
})
export class TmUserLocaleFields {}

/**
 * A user's stock fields, as cells of a details card's grid: the name, the
 * image and the kind; then, for a person, the sign-in email, which locks
 * once the invitation is sent, the contact details, the gender and the
 * locale preferences. It also puts the invitation state's badge in the
 * title row.
 *
 * @example
 * ```html
 * <tm-details-card><tm-user-fields /><tm-field path="Department" /></tm-details-card>
 * ```
 */
@Component({
  selector: 'tm-user-fields',
  imports: [TmDetailsKit, TmUserLocaleFields, TmUserStateBadge],
  hostDirectives: [TmFieldGroup],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The invitation state, in the title row -->
    <ng-template tmDetailsTitleExtra><tm-user-state-badge /></ng-template>
    <!-- The name in each language, then the picture after them -->
    <tm-field path="Name" />
    <tm-field path="Image" />
    <!-- System is the platform's own user, which no one creates, so the editor does not offer it -->
    <tm-field path="Kind" [omitValues]="systemOnly" />
    @if (individual()) {
      <!-- A person's sign-in email, then contacts and locale preferences -->
      <tm-field path="Email" [readonly]="emailLocked()" hintKey="tm.admin.users.emailHint" />
      <tm-field path="ContactEmail" />
      <tm-field path="ContactMobile" />
      <tm-field path="Gender" />
      <tm-user-locale-fields />
    }
  `,
})
export class TmUserFields {
  readonly #details = injectTmDetails<TmEntityType<'core.User'>>();

  /** Whether the user is a person, by the working copy, so a new user's fields follow the kind chosen. */
  protected readonly individual = computed(() => (this.#details.model() as TmUserFacts).kind === 'Individual');

  /** The kinds the Kind editor does not offer: System, the platform's own user, which the server refuses to create. */
  protected readonly systemOnly: readonly string[] = ['System'];

  /** Whether the email is locked: once a stored person has left `New`. */
  protected readonly emailLocked = computed(() => this.#details.mode() !== 'create' && (this.#details.entity() as TmUserFacts | undefined)?.state !== 'New');

  /** Registers the strings. */
  constructor() {
    tmRegisterAdminStrings(inject(TmLocalization));
  }
}

/**
 * A user's tabs, for a details card's section: Roles, the memberships
 * grid; Sign-in, how the user signs in and was last active; Access, for a
 * reader of roles; and Signature, for a person.
 *
 * The memberships grid fills its tab; the other tabs pad their content.
 *
 * @example
 * ```html
 * <tm-details-card><tm-user-fields /><tm-user-tabs tmDetailsCardSection /></tm-details-card>
 * ```
 */
@Component({
  selector: 'tm-user-tabs',
  imports: [TmDetailsKit, TmSignatureField, TmUserAccess, TmUserMemberships, TmUserSignIn],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    /* A tab whose content is no grid: room between it and the card's edges, as the fields have. */
    .tm-user-tabs__padded {
      padding: var(--space-6) var(--space-8);
    }

    @container (width < 576px) {
      .tm-user-tabs__padded {
        padding: var(--card-body-padding);
      }
    }
  `,
  template: `
    <tm-details-tabs>
      <!-- The memberships, which hold the collection's count and errors -->
      <tm-details-tab id="roles" collection="RoleMemberships">
        <ng-template tmDetailsTabContent><tm-user-memberships /></ng-template>
      </tm-details-tab>
      <!-- A person's signature, at the size it is drawn on paper, beside the memberships -->
      @if (individual()) {
        <tm-details-tab id="signature" labelKey="tm.admin.users.signature">
          <ng-template tmDetailsTabContent><div class="tm-user-tabs__padded"><tm-signature-field path="Signature" /></div></ng-template>
        </tm-details-tab>
      }
      <tm-details-tab id="sign-in" labelKey="tm.admin.users.signIn">
        <ng-template tmDetailsTabContent><div class="tm-user-tabs__padded"><tm-user-sign-in /></div></ng-template>
      </tm-details-tab>
      <!-- What the user may do, for a reader of roles -->
      @if (canSeeAccess()) {
        <tm-details-tab id="access" labelKey="tm.admin.users.access">
          <ng-template tmDetailsTabContent><div class="tm-user-tabs__padded"><tm-user-access [user]="details.id()" /></div></ng-template>
        </tm-details-tab>
      }
    </tm-details-tabs>
  `,
})
export class TmUserTabs {
  /** The record. */
  protected readonly details = injectTmDetails<TmEntityType<'core.User'>>();

  /** Whether the user is a person, by the working copy, so a new user's tabs follow the kind chosen. */
  protected readonly individual = computed(() => (this.details.model() as TmUserFacts).kind === 'Individual');

  /** Whether the Access tab shows: for a reader of roles. */
  protected readonly canSeeAccess = inject(TmPermissions).can('core.Role', 'Read');

  /** Registers the strings, which the tabs' labels read. */
  constructor() {
    tmRegisterAdminStrings(inject(TmLocalization));
  }
}

/**
 * The user page's layout: a card of the user's fields with the tabs below
 * them, then the collapsed audit card. The core feature's users page
 * loads it.
 */
@Component({
  selector: 'tm-user-details',
  imports: [TmDetailsKit, TmUserFields, TmUserTabs],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The fields, then the tabs, in one card; then who created and last modified the user, and when -->
    <tm-details-card>
      <tm-user-fields />
      <tm-user-tabs tmDetailsCardSection />
    </tm-details-card>
    <tm-details-audit />
  `,
})
export class TmUserDetails {}
