// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ɵtmSlotName } from './tm-slot-name';

// The names of a group's slots, in both casings and behind a path.

describe("the name of a multilingual group's slot", () => {
  it("carries the slot's number in every slot, in the group's casing", () => {
    expect(([1, 2, 3] as const).map((slot) => ɵtmSlotName('Title', slot))).toEqual(['Title1', 'Title2', 'Title3']);
    expect(([1, 2, 3] as const).map((slot) => ɵtmSlotName('label', slot))).toEqual(['label1', 'label2', 'label3']);
    expect(ɵtmSlotName('Customer.Name', 3)).toBe('Customer.Name3');
  });
});
