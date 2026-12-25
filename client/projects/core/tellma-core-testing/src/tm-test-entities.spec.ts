// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmTestEntities, type TmTestEntityRecording } from './tm-test-entities';

// The recorded entity model: the test model's own tree under its test-only
// key, and a pack's recorded entities beside the model's own or in the place
// of those the recording replaces.

/** The names of a list's items, in order. */
function names(items: readonly { readonly name: string }[]): string[] {
  return items.map((item) => item.name);
}

/** The names a list holds, in the order the server writes them. */
function sorted(items: readonly { readonly name: string }[]): string[] {
  return [...names(items)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * A pack's recording: one entity and one enum, shaped as the test model's
 * tree and its enum.
 *
 * @param pack - The pack's name.
 * @param segment - The entity's route segment.
 * @param replaces - What the recording replaces.
 * @returns The recording.
 */
function recording(
  pack: string,
  segment: string,
  replaces?: readonly string[],
): TmTestEntityRecording {
  const { summaries, chunk } = tmTestEntities();
  const named = <T extends { readonly name: string }>(items: readonly T[], name: string): T =>
    items.find((item) => item.name === name)!;
  return {
    summaries: [{ ...named(summaries, 'test.Center'), name: `${pack}.Thing`, segment }],
    entities: [{ ...named(chunk.entities, 'test.Center'), name: `${pack}.Thing`, segment }],
    enums: [{ ...named(chunk.enums, 'test.CenterType'), name: `${pack}.ThingType` }],
    ...(replaces === undefined ? {} : { replaces }),
  };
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

  it("adds a recording's entities and enums to the model, in the server's name order", () => {
    const { summaries, chunk } = tmTestEntities({ recordings: [recording('bbb', 'things')] });
    expect(names(summaries)).toEqual(expect.arrayContaining(['bbb.Thing', 'test.Center']));
    expect(names(chunk.enums)).toEqual(
      expect.arrayContaining(['bbb.ThingType', 'test.CenterType']),
    );
    for (const items of [summaries, chunk.entities, chunk.enums]) {
      expect(names(items)).toEqual(sorted(items));
    }

    // --- Every other item as recorded ---
    const recorded = tmTestEntities();
    expect(chunk.entities.filter((entity) => entity.name !== 'bbb.Thing')).toEqual(
      recorded.chunk.entities,
    );
    expect(summaries.filter((summary) => summary.name !== 'bbb.Thing')).toEqual(recorded.summaries);
  });

  it('puts a recording in the place of what it replaces, an earlier recording included', () => {
    const first = recording('bbb', 'centers', ['test.Center', 'test.CenterType']);
    const { summaries, chunk } = tmTestEntities({
      recordings: [first, recording('ccc', 'centers', ['bbb.Thing'])],
    });
    expect(names(summaries).filter((name) => /^(?:test|bbb|ccc)\./.test(name))).toEqual([
      'ccc.Thing',
    ]);
    expect(names(chunk.entities).filter((name) => /^(?:test|bbb|ccc)\./.test(name))).toEqual([
      'ccc.Thing',
    ]);
    expect(names(chunk.enums).filter((name) => /^(?:test|bbb|ccc)\./.test(name))).toEqual([
      'bbb.ThingType',
      'ccc.ThingType',
    ]);
  });

  it('refuses a recording whose name or route segment the model already has, and one that replaces nothing', () => {
    // --- A segment the test tree holds ---
    expect(() => tmTestEntities({ recordings: [recording('bbb', 'centers')] })).toThrow(
      /entities 'bbb\.Thing' and 'test\.Center' share the route segment 'centers'/,
    );
    expect(() => tmTestEntities({ recordings: [recording('bbb', 'Centers')] })).toThrow(
      /share the route segment/,
    );
    // --- The same names twice: each list says so ---
    const twice = [recording('bbb', 'things'), recording('bbb', 'things')];
    expect(() => tmTestEntities({ recordings: twice })).toThrow(
      /two entity summaries are named 'bbb\.Thing'; two entities are named 'bbb\.Thing'; two enums are named 'bbb\.ThingType'/,
    );
    // --- A name the model lacks ---
    expect(() =>
      tmTestEntities({ recordings: [recording('bbb', 'things', ['test.Centre'])] }),
    ).toThrow(/the model has no 'test\.Centre' to replace/);
  });

  it('returns an independent deep copy on every call, and never shares a recording', () => {
    const pack = recording('bbb', 'things');
    const first = tmTestEntities({ recordings: [pack] });
    for (const name of ['bbb.Thing', 'acme.Customer']) {
      (
        first.chunk.entities.find((entity) => entity.name === name) as { labelKey: string }
      ).labelKey = 'Patched';
    }

    expect(pack.entities[0]!.labelKey).toBe('Test_Center');
    const second = tmTestEntities({ recordings: [pack] });
    expect(second.chunk.entities.filter((entity) => entity.labelKey === 'Patched')).toEqual([]);
    expect(tmTestEntities({ recordings: [] })).toEqual(tmTestEntities());
  });
});
