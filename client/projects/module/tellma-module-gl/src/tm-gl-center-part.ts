// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmEntity } from '@tellma/core';

// The lazy part of the centers' declaration (spec 0032 §6): the search
// page's columns and order and the picker's description, which no first
// frame reads. The entity registry loads it with the entity metadata, in a
// chunk of its own.

/**
 * The centers' lazy part: the search page's columns (name, code, type,
 * active; the first one holds the tree) ordered by code, and the picker's
 * description (code and type).
 */
export default tmEntity('gl.Center', {
  columns: ['Name', 'Code', 'CenterType', 'IsActive'],
  orderBy: 'Code',
  picker: { description: ['Code', 'CenterType'] },
});
