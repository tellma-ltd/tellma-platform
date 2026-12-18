// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// The lazy parts of the core feature's stock entity declarations (spec 0029
// §3): one module, which each declaration's `lazy` imports, so the entity
// registry's load fetches them all in one chunk beside the entity metadata.
// Each area keeps its part beside its declaration; this module gathers them.

export {
  tmExportsPart,
  tmImportsPart,
  tmOutgoingEmailsPart,
  tmRolesPart,
  tmSchedulesPart,
  tmUsersPart,
} from '../admin/tm-admin-entity-parts';
export { tmAssignmentsPart, tmJobsPart, tmNotificationsPart } from '../attention/tm-attention-entity-parts';
export { tmDashboardsPart } from '../dashboards/tm-dashboards-part';
export { tmReportsPart } from '../reports/tm-reports-part';
export { tmSupportRequestsPart } from '../support/tm-support-requests-part';
