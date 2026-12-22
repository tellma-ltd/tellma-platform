// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { beforeAll, describe, expect, it } from 'vitest';

import {
  recordedDocShapes,
  staleFormats,
  storedDocShapes,
  type StoredDocShapes,
} from '../goldens/stored-doc-shapes.mjs';

// The documents the client stores in the browser against their recording. A
// document outlives the build that wrote it, so its shape and its format
// change together: the recording script refuses one without the other.

describe('the stored documents', () => {
  let current: StoredDocShapes;

  // The types compile once for every test.
  beforeAll(() => {
    current = storedDocShapes();
  }, 60_000);

  it('keep their formats while their shapes do, and raise them when a shape changes', () => {
    expect(staleFormats(recordedDocShapes(), current)).toEqual([]);
  });

  it('match the recording; once the formats are raised, run `pnpm run doc-shapes:approve`', () => {
    expect(current).toEqual(recordedDocShapes());
  });

  it('are read to their scalars', () => {
    // A list's member, a union, a member that may be absent, and a map's value.
    expect(current['tenants']!.shape).toEqual(
      expect.arrayContaining(['[].id: number', '[].category: "Live" | "Sandbox"']),
    );
    expect(current['me']!.shape).toEqual(
      expect.arrayContaining(['.user.imageId?: number', '.tags{}: string']),
    );
    // The rows a document relates its own to name their texts as an entity list's do.
    const names = current['entity:']!.shape;
    expect(names).toHaveLength(3);
    for (const name of ['inbox', 'assignments']) {
      expect(current[name]!.shape).toEqual(
        expect.arrayContaining(names.map((line) => `.related{}${line}`)),
      );
    }
    expect(current['me']!.serverFormat).toBeGreaterThan(0);
  });

  it('are refused under an unchanged client or server format, and accepted under raised ones', () => {
    const before: StoredDocShapes = {
      me: { format: 1, serverFormat: 1, shape: ['.name: string'] },
      zone: { format: 1, shape: ['.at: number'] },
    };
    const renamed = ['.name1: string'];
    expect(staleFormats(before, { me: { format: 1, serverFormat: 1, shape: renamed } })).toEqual([
      'me changed its shape: raise its client format from 1.',
      'me changed its shape: raise its server format version from 1.',
    ]);
    expect(staleFormats(before, { me: { format: 2, serverFormat: 1, shape: renamed } })).toEqual([
      'me changed its shape: raise its server format version from 1.',
    ]);
    expect(
      staleFormats(before, {
        me: { format: 2, serverFormat: 2, shape: renamed },
        zone: { format: 1, shape: ['.at: number'] },
      }),
    ).toEqual([]);
  });
});
