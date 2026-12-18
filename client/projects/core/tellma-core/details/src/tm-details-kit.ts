// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TmChildFiles } from './tm-child-files';
import { TmChildGrid } from './tm-child-grid';
import { TmDetailsAside } from './tm-details-aside';
import { TmDetailsAudit } from './tm-details-audit';
import { TmDetailsCard, TmDetailsCardSection } from './tm-details-card';
import { TmDetailsExtra, TmDetailsHeaderBand, TmDetailsHeaderEnd, TmDetailsTitleExtra } from './tm-details-extra';
import { TmDetailsTab, TmDetailsTabContent, TmDetailsTabs } from './tm-details-tabs';
import { TmField, TmFieldEdit, TmFieldView } from './tm-field';
import { TmFieldGroup } from './tm-field-group';

// The layout kit as one import (spec 0031 §6): a layout's `imports` takes
// the array, and the compiler keeps only the parts its template uses.

/**
 * Every part of the details layout kit, for a layout's `imports`: cards
 * and their sections, fields and their own templates, the field group,
 * child grids and child files, tabs, the aside, the audit card, the
 * record's extras and title extras, and a page hatch's header band.
 *
 * @example
 * ```ts
 * @Component({
 *   imports: [TmDetailsKit],
 *   template: '<tm-details-card><tm-field path="Name" /></tm-details-card><tm-details-audit />',
 * })
 * export class AcmeCustomerDetails {}
 * ```
 */
export const TmDetailsKit = [
  TmDetailsCard,
  TmDetailsCardSection,
  TmField,
  TmFieldEdit,
  TmFieldView,
  TmFieldGroup,
  TmChildGrid,
  TmChildFiles,
  TmDetailsTabs,
  TmDetailsTab,
  TmDetailsTabContent,
  TmDetailsAside,
  TmDetailsAudit,
  TmDetailsExtra,
  TmDetailsTitleExtra,
  TmDetailsHeaderEnd,
  TmDetailsHeaderBand,
] as const;
