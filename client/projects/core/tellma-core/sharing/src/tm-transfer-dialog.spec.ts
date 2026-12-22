// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { HarnessPredicate } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import type { TmJsonObject } from '@tellma/core';
import { TmEntityActions } from '@tellma/core/entity';
import { TmEntityFieldHarness, type TmFakeApiCall } from '@tellma/core-testing';

import { tmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';

// The Change owner dialog over a stored report: a small modal whose one
// field picks among active individual members, and whose action sends the
// pick as the `transfer` action's `ownerId` and closes with the row read
// back.

describe('the Change owner dialog', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('opens small, picks an active individual member, and sends it as the new owner', async () => {
    const rig = await tmEntityRig({ access: { isSystem: true } });
    rig.api.respond('users/query', (call: TmFakeApiCall) => {
      const select = String((call.body as TmJsonObject)['select']).split(',');
      return {
        rows: {
          columns: select.map((name) => ({ name, type: name === 'Id' ? 'Numeric' : 'String', nullable: name !== 'Id', path: [name], groupingKey: false })),
          rows: [select.map((column) => (column === 'Id' ? 3 : column === 'Name1' ? 'Farah' : null))],
        },
      };
    });
    rig.api.respond('reports/transfer', { entities: [{ id: 5, title1: 'Sales by region', ownerId: 3 }], related: {}, extras: {} });
    const outcome = TestBed.inject(TmEntityActions).dialog('core.Report', 'transfer', [5]);
    await tmSettleUntil(() => document.querySelector('tm-transfer-dialog tm-entity-field') !== null, 'the dialog opens');
    await tmSettle();
    expect(document.querySelector('.tm-modal-panel')!.classList.contains('tm-modal-panel--sm')).toBe(true);
    const apply = document.querySelector<HTMLButtonElement>('[data-tm-transfer]')!;
    expect(apply.disabled).toBe(true);

    const field = await TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(new HarnessPredicate(TmEntityFieldHarness, { ancestor: 'tm-transfer-dialog' }));
    await field.pick('Farah');
    await tmSettle();
    expect(JSON.stringify(rig.api.calls().filter((call) => call.route === 'users/query').at(-1)!.body)).toContain("Kind = 'Individual'");
    expect(apply.disabled).toBe(false);
    apply.click();

    expect((await outcome)?.kind).toBe('entities');
    expect(rig.api.calls().filter((call) => call.route === 'reports/transfer').map((call) => (call.body as TmJsonObject)['arguments'])).toEqual([{ ownerId: 3 }]);
  });
});
