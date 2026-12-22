// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmEntityDeclaration } from '@tellma/core';
import { TmGlCenterDetails } from '@tellma/module-gl/centers';

import { tmGlCenters, tmGlFeature } from './tm-gl-feature';

// The GL pack's declarations as data: the feature under the server
// feature's name, its Financials section and icons, the centers' entry and
// layout, which loads on demand, and its lazy part's columns, order and
// picker.

describe('tmGlFeature', () => {
  it("declares the Financials section first in the launcher, under the GL module's own string", () => {
    const feature = tmGlFeature();

    expect(feature.key).toBe('gl');
    expect(feature.sections).toEqual([{ id: 'financials', labelKey: 'Gl_Nav_Financials', icon: 'scale', order: 10 }]);
  });

  it('declares the centers, and the icons the section and their entry draw', () => {
    const feature = tmGlFeature();

    expect(feature.entities).toEqual([tmGlCenters]);
    expect(Object.keys(feature.icons ?? {}).sort()).toEqual(['network', 'scale']);
  });
});

describe('tmGlCenters', () => {
  it('places the entry under Administration, and keeps its columns, order and picker description for its lazy part', () => {
    expect(tmGlCenters.name).toBe('gl.Center');
    expect(tmGlCenters).toEqual(expect.objectContaining({ section: 'administration', order: 30, icon: 'network' }));
    expect(tmGlCenters['columns']).toBeUndefined();
  });

  it('loads its columns, order and picker description in its lazy part', async () => {
    const load = tmGlCenters['lazy'] as () => Promise<{ readonly default: TmEntityDeclaration }>;
    const part = (await load()).default;

    expect(part.name).toBe('gl.Center');
    expect(part).toEqual(
      expect.objectContaining({
        columns: ['Name', 'Code', 'CenterType', 'IsActive'],
        orderBy: 'Code',
        picker: { description: ['Code', 'CenterType'] },
      }),
    );
  });

  it('loads its layout on demand', async () => {
    const load = tmGlCenters['details'] as () => Promise<unknown>;

    expect(await load()).toBe(TmGlCenterDetails);
  });
});
