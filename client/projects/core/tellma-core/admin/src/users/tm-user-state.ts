// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ɵTM_USER_STATE_TONES } from '@tellma/core';

// Where a person is in joining the tenant (spec 0032 §4.1), as a badge: the
// user page's title row and the role page's members list both show it, its
// words under `tm.admin.users.state<State>`. The tones are the users'
// declaration's, so the search page's badges match.

/** The badge's tone for each invitation state: `New`, `Invited` and `Joined`. */
export const TM_USER_STATE_TONES = ɵTM_USER_STATE_TONES;
