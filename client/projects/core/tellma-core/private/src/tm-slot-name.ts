// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// How a multilingual group's slots are named where no metadata is at hand: a
// report document's labels, which no entity describes, and the records of
// the reports and the dashboards, whose groups the platform knows. Code that
// holds an entity's metadata reads the slots' names from it instead. This is
// the one place the client spells the rule.

/** The names of a multilingual group's three slots, from the group's name. Internal. */
export type ɵTmSlotName<TGroup extends string> = TGroup | `${TGroup}2` | `${TGroup}3`;

/**
 * The name a multilingual group's slot has: the group's own in slot 1, and
 * the group's with the slot's number in the others. It keeps the group's
 * casing, so it serves C# and JSON names alike. Internal: the report studio,
 * the reports and the dashboards name their slots with it.
 *
 * @param group - The group's name, such as `Title`, `title` or `Customer.Name`.
 * @param slot - The slot.
 * @returns The slot's name, such as `title2`.
 */
export function ɵtmSlotName<TGroup extends string>(group: TGroup, slot: 1 | 2 | 3): ɵTmSlotName<TGroup> {
  return slot === 1 ? group : `${group}${slot}`;
}
