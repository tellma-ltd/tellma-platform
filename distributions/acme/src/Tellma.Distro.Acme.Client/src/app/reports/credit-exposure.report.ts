// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmCodedReport } from '@tellma/core';

/**
 * The credit exposure report's launcher placement: the Sales section. The
 * server declares the report itself (its key, title, kind, securable, the
 * required `AsOf` date with its default, the optional `Customer` and the
 * optional `MinimumUtilizationPercent`) and runs it on its own route, so the
 * patch sets nothing else; its page, its parameter bar and its Export derive
 * from that declaration.
 */
export const creditExposureReport = tmCodedReport('acme-credit-exposure', { section: 'sales' });
