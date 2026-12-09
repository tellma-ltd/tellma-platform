// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TmDetailsKit, TmFieldGroup } from '@tellma/core/details';

// The Centers page's layout (spec 0032 §6). The field group is its own
// component, so a distribution's layout reuses the stock fields beside its
// extra ones. The parent picker offers grouping centers only; the server's
// cycle and grouping rules land on the field.

/**
 * A center's stock fields, as cells of the card's grid: the name, the code
 * with its hint, the type, and the parent, whose picker offers grouping
 * centers only. A distribution's centers layout puts it in a card beside its
 * own fields.
 *
 * @example
 * ```html
 * <tm-details-card><tm-gl-center-fields /><tm-field path="Manager" /></tm-details-card>
 * ```
 */
@Component({
  selector: 'tm-gl-center-fields',
  hostDirectives: [TmFieldGroup],
  imports: [TmDetailsKit],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The name, the code with its hint, the type, then the parent, picked from grouping centers only. -->
    <tm-field path="Name" />
    <tm-field path="Code" [hintKey]="codeHint" />
    <tm-field path="CenterType" />
    <tm-field path="Parent" filter="CenterType in ('Abstract', 'BusinessUnit')" />
  `,
})
export class TmGlCenterFields {
  /**
   * The code's hint key. It is a string literal of the class rather than an
   * attribute of the template, so the server's resource audit finds the key
   * the GL module ships.
   */
  protected readonly codeHint = 'Gl_Center_CodeHint';
}

/**
 * The Centers page's layout: a card of the center's stock fields, then the
 * collapsed audit card. The details page loads it with the first center's
 * page.
 */
@Component({
  selector: 'tm-gl-center-details',
  imports: [TmDetailsKit, TmGlCenterFields],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The center's stock fields, then who created and last modified it, and when. -->
    <tm-details-card><tm-gl-center-fields /></tm-details-card>
    <tm-details-audit />
  `,
})
export class TmGlCenterDetails {}
