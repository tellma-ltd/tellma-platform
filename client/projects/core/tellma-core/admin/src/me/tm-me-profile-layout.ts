// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TmLocalization } from '@tellma/core';
import { TmAlert } from '@tellma/core-ui/alert';
import { TmDetailsKit } from '@tellma/core/details';

import { TmSignatureField } from '../users/tm-signature-field';
import { tmRegisterAdminStrings } from '../tm-admin-strings';
import { tmRegisterMeStrings } from './tm-me-strings';
import { tmMeTenant } from './tm-me-tenant';

// Profile's layout (spec 0032 §8.2): one card of the user's own fields,
// the sign-in email read-only, and the signature in a card of its own. The
// hub's scope line and a frozen tenant's notice open the band, right under
// the header's title, since the details header has no line of its own for
// them (spec 0032 §8.1).

/**
 * The layout of My settings' Profile section: the image, the name, the
 * sign-in email, the contact details and the gender, then the signature.
 *
 * @example
 * ```html
 * <tm-details-page [source]="source" [layout]="TmMeProfileLayout" />
 * ```
 */
@Component({
  selector: 'tm-me-profile-layout',
  imports: [TmAlert, TmDetailsKit, TmSignatureField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .tm-me-profile-layout__scope {
      margin: 0;
      color: var(--text-secondary);
    }
  `,
  template: `
    <!-- Under the title: where the profile applies, and why nothing may change on a frozen tenant -->
    @if (tenant.scoped()) {
      <p class="tm-me-profile-layout__scope">{{ tenant.scope() }}</p>
    }
    @if (tenant.frozen()) {
      <tm-alert kind="info">{{ tenant.frozenText() }}</tm-alert>
    }

    <!-- The user's own fields -->
    <tm-details-card>
      <tm-field path="Image" />
      <tm-field path="Name" />
      <tm-field path="Email" readonly hintKey="tm.admin.me.emailHint" />
      <tm-field path="ContactEmail" />
      <tm-field path="ContactMobile" />
      <tm-field path="Gender" />
    </tm-details-card>

    <!-- The signature, on its paper -->
    <tm-details-card titleKey="tm.admin.me.signature">
      <tm-signature-field path="Signature" />
    </tm-details-card>
  `,
})
export class TmMeProfileLayout {
  /** The routed tenant's facts. */
  protected readonly tenant = tmMeTenant();

  /** Registers the strings the layout reads. */
  constructor() {
    const l10n = inject(TmLocalization);
    tmRegisterAdminStrings(l10n);
    tmRegisterMeStrings(l10n);
  }
}
