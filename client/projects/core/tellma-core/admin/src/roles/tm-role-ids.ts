// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// The roles every tenant seeds (spec 0014 §3.5), which the role page treats
// apart: a module of its own, so the layout and the chunks it loads share it
// without importing each other.

/** The Administrator role's id, whose `IsPublic` and full grant are locked. */
export const TM_ADMINISTRATOR_ROLE_ID = 1;
