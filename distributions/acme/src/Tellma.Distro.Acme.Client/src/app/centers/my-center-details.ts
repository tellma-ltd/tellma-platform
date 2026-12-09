// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TmDetailsKit } from '@tellma/core/details';
import { TmGlCenterFields } from '@tellma/module-gl/centers';

/**
 * Acme's centers layout, in place of the GL module's (spec 0032 §6): the
 * module's stock fields with Acme's own manager beside them, a user picked
 * in edit mode and a link to the user's page in view mode, then the
 * collapsed audit card. The details page loads it with the first center's
 * page, in a chunk of its own.
 */
@Component({
  selector: 'acme-center-details',
  imports: [TmDetailsKit, TmGlCenterFields],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The GL module's stock fields, then the center's manager, Acme's own column. -->
    <tm-details-card><tm-gl-center-fields /><tm-field path="Manager" /></tm-details-card>
    <!-- Who created and last modified the center, and when. -->
    <tm-details-audit />
  `,
})
export default class MyCenterDetails {}
