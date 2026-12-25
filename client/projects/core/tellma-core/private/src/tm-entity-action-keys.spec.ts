// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ɵtmEntityActionId } from './tm-entity-action-keys';

// The page action id of an entity's own action, over plain names, acronyms,
// digits and an action name with a path.

describe('the page action id of an entity action', () => {
  it("is the schema, the entity's name in kebab case with an acronym's run kept whole, and the action's name", () => {
    expect(ɵtmEntityActionId('acme.Customer', 'archive')).toBe('acme.customer.archive');
    expect(ɵtmEntityActionId('acme.SalesInvoice', 'close')).toBe('acme.sales-invoice.close');
    expect(ɵtmEntityActionId('gl.HTMLTemplate', 'render')).toBe('gl.html-template.render');
    expect(ɵtmEntityActionId('Acme.Line2Item', 'preferences/set')).toBe('acme.line2-item.preferences.set');
  });
});
