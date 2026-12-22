// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmTestEntities } from '@tellma/core-testing';

import { tmGlRecording } from './tm-gl-recording';

// The module's recording, in the test model through the public test kit: its
// real entities and enums in the place of the test model's own tree.

/** The names of a list's items, in order. */
function names(items: readonly { readonly name: string }[]): string[] {
  return items.map((item) => item.name);
}

describe('the general ledger recording', () => {
  it("holds the module's own entities and enums alone, as the server writes them", () => {
    const { summaries, entities, enums } = tmGlRecording();
    expect(names(summaries)).toContain('gl.Center');
    expect(names(enums)).toContain('gl.CenterType');
    expect(
      [...names(summaries), ...names(entities), ...names(enums)].filter(
        (name) => !name.startsWith('gl.'),
      ),
    ).toEqual([]);

    // --- The module's center: no manager, which only a distribution's may have ---
    const center = entities.find((entity) => entity.name === 'gl.Center')!;
    expect(center.segment).toBe('centers');
    expect(names(center.properties)).not.toContain('ManagerId');
    expect(names(center.navigations)).not.toContain('Manager');
    expect(center.navigations.find((navigation) => navigation.name === 'Parent')?.target).toBe(
      'gl.Center',
    );
  });

  it("takes the place of the test model's tree and its enum, so one entity holds the centers' segment", () => {
    const { summaries, chunk } = tmTestEntities({ recordings: [tmGlRecording()] });
    const all = [...names(summaries), ...names(chunk.entities), ...names(chunk.enums)];
    expect(all).toEqual(expect.arrayContaining(['gl.Center', 'gl.CenterType']));
    expect(all.filter((name) => name.startsWith('test.'))).toEqual([]);
    expect(summaries.filter((summary) => summary.segment === 'centers')).toHaveLength(1);
  });

  it('returns an independent copy on every call', () => {
    const first = tmGlRecording();
    (first.entities[0] as { labelKey: string }).labelKey = 'Patched';
    (first.replaces as string[]).push('acme.Customer');
    expect(tmGlRecording().entities[0]!.labelKey).toBe('Gl_Center');
    expect(tmGlRecording().replaces).toEqual(['test.Center', 'test.CenterType']);
  });
});
