// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmTestEntities } from './tm-test-entities';

// The recorded entity model: the test model's own tree under its test-only
// key, and the general ledger module's real entities in that tree's place
// when a spec asks for them.

/** The names of a list's items, in order. */
function names(items: readonly { readonly name: string }[]): string[] {
  return items.map((item) => item.name);
}

/** The names a list holds, in the order the server writes them. */
function sorted(items: readonly { readonly name: string }[]): string[] {
  return [...names(items)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

describe('the recorded entity model', () => {
  it("holds the test model's tree under its test-only key, and no entity of the general ledger module", () => {
    const { summaries, chunk } = tmTestEntities();

    expect(names(summaries)).toContain('test.Center');
    const tree = chunk.entities.find((entity) => entity.name === 'test.Center')!;
    expect(names(tree.navigations)).toContain('Manager');
    expect(names(chunk.enums)).toContain('test.CenterType');
    expect(
      [...names(summaries), ...names(chunk.entities), ...names(chunk.enums)].filter((name) =>
        name.startsWith('gl.'),
      ),
    ).toEqual([]);
  });

  it("puts the module's real entities and enums in the test tree's place, in the server's name order", () => {
    const { summaries, chunk } = tmTestEntities({ gl: true });

    // --- The module's center, as the server writes it: no manager, and the module's own enum ---
    const center = chunk.entities.find((entity) => entity.name === 'gl.Center')!;
    expect(center.segment).toBe('centers');
    expect(names(center.properties)).not.toContain('ManagerId');
    expect(names(center.navigations)).not.toContain('Manager');
    expect(center.navigations.find((navigation) => navigation.name === 'Parent')?.target).toBe(
      'gl.Center',
    );
    expect(names(chunk.enums)).toContain('gl.CenterType');
    expect(names(summaries)).toContain('gl.Center');

    // --- The test tree is gone, so one entity holds the centers' segment ---
    expect(
      [...names(summaries), ...names(chunk.entities), ...names(chunk.enums)].filter((name) =>
        name.startsWith('test.'),
      ),
    ).toEqual([]);
    expect(summaries.filter((summary) => summary.segment === 'centers')).toHaveLength(1);

    // --- Every other item as recorded, each list still in name order ---
    const recorded = tmTestEntities();
    expect(chunk.entities.find((entity) => entity.name === 'acme.Customer')).toEqual(
      recorded.chunk.entities.find((entity) => entity.name === 'acme.Customer'),
    );
    expect(names(summaries)).toEqual(sorted(summaries));
    expect(names(chunk.entities)).toEqual(sorted(chunk.entities));
    expect(names(chunk.enums)).toEqual(sorted(chunk.enums));
  });

  it('returns an independent deep copy on every call, with the module or without', () => {
    const first = tmTestEntities({ gl: true });
    const center = first.chunk.entities.find((entity) => entity.name === 'gl.Center')!;
    (center as { labelKey: string }).labelKey = 'Patched';

    const second = tmTestEntities({ gl: true });
    expect(second.chunk.entities.find((entity) => entity.name === 'gl.Center')?.labelKey).toBe(
      'Gl_Center',
    );
    expect(tmTestEntities().chunk).toEqual(tmTestEntities({ gl: false }).chunk);
  });
});
