// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  ɵTM_PIVOT_RESIZE_RANGE,
  ɵtmPivotDefaultRowHeader,
  ɵtmPivotResizeLimits,
  ɵtmPivotSameLayout,
  ɵtmPivotStickyCount,
  ɵtmPivotWidthOf,
  ɵtmPivotWidthPlan,
  ɵtmPivotWithWidth,
  type ɵTmPivotWidthInput,
} from './pivot-widths';

/** A plan input over a 1,000px host with two attributes and four groups of two measures. */
function input(overrides: Partial<ɵTmPivotWidthInput> = {}): ɵTmPivotWidthInput {
  return {
    hostWidth: 1000,
    available: 1000,
    attributeCount: 2,
    slotCount: 4,
    fits: [60, 130],
    user: {},
    frozen: null,
    held: null,
    ...overrides,
  };
}

describe('ɵtmPivotDefaultRowHeader', () => {
  it('takes 40% of the host within 120–280, and 120 below a 300px host', () => {
    expect(ɵtmPivotDefaultRowHeader(1280)).toBe(280);
    expect(ɵtmPivotDefaultRowHeader(700)).toBe(280);
    expect(ɵtmPivotDefaultRowHeader(500)).toBe(200);
    expect(ɵtmPivotDefaultRowHeader(301)).toBe(120);
    expect(ɵtmPivotDefaultRowHeader(299)).toBe(120);
    expect(ɵtmPivotDefaultRowHeader(0)).toBe(120);
  });
});

describe('ɵtmPivotStickyCount', () => {
  it('matches the sticky table for two attributes', () => {
    // 1,180px and up: 280 + 96 + 96 fits 40%; 940–1,179: the first
    // attribute; 300–939: the row header alone; below 300: nothing.
    expect(ɵtmPivotStickyCount(1280, 2)).toBe(3);
    expect(ɵtmPivotStickyCount(1180, 2)).toBe(3);
    expect(ɵtmPivotStickyCount(1179, 2)).toBe(2);
    expect(ɵtmPivotStickyCount(940, 2)).toBe(2);
    expect(ɵtmPivotStickyCount(939, 2)).toBe(1);
    expect(ɵtmPivotStickyCount(300, 2)).toBe(1);
    expect(ɵtmPivotStickyCount(299, 2)).toBe(0);
  });

  it('sticks the row header alone without attributes', () => {
    expect(ɵtmPivotStickyCount(1280, 0)).toBe(1);
    expect(ɵtmPivotStickyCount(280, 0)).toBe(0);
  });

  it('sticks the row header at every host from 300px, its rounding up included', () => {
    // round(0.4 × 344) = 138 is half a pixel over 40% of 344.
    for (let host = 300; host < 940; host++) {
      expect(ɵtmPivotStickyCount(host, 2)).toBe(1);
    }
  });
});

describe('ɵtmPivotWidthPlan', () => {
  it('defaults the leading block and fits each measure at 96px or more', () => {
    const plan = ɵtmPivotWidthPlan(input({ available: 0 }));
    expect(plan.rowHeader).toBe(280);
    expect(plan.attributes).toEqual([96, 96]);
    // Not fitting: each measure is max(112, fit).
    expect(plan.measures).toEqual([112, 130]);
    expect(plan.slotWidth).toBe(242);
    expect(plan.corner).toBe(472);
    expect(plan.total).toBe(472 + 4 * 242);
  });

  it('shares the slack equally per column among measures without a user width', () => {
    // Natural: 472 + 4 × (96 + 130) = 1,376; 1,600 leaves 224 over 8 columns.
    const plan = ɵtmPivotWidthPlan(input({ available: 1600 }));
    expect(plan.measures).toEqual([96 + 28, 130 + 28]);
    expect(plan.slack).toEqual([28, 28]);
    expect(plan.total).toBeLessThanOrEqual(1600);
  });

  it('never changes a user width, and gives the slack to the other measures', () => {
    const plan = ɵtmPivotWidthPlan(input({ available: 1600, user: { measures: [200] } }));
    // Natural: 472 + 4 × (200 + 130) = 1,792 > 1,600, so nothing is shared.
    expect(plan.measures).toEqual([200, 130]);
    const roomy = ɵtmPivotWidthPlan(input({ available: 2000, user: { measures: [200] } }));
    // 2,000 − 1,792 = 208 over the second measure's 4 columns.
    expect(roomy.measures).toEqual([200, 130 + 52]);
    expect(roomy.slack).toEqual([0, 52]);
  });

  it('keeps user widths inside their ranges', () => {
    const plan = ɵtmPivotWidthPlan(
      input({ user: { rowHeader: 9999, attributes: [10, undefined], measures: [undefined, Number.NaN] } }),
    );
    expect(plan.rowHeader).toBe(ɵTM_PIVOT_RESIZE_RANGE.rowHeader.max);
    expect(plan.attributes).toEqual([ɵTM_PIVOT_RESIZE_RANGE.attribute.min, 96]);
    expect(plan.measures[1]).toBe(130);
  });

  it('holds every other measure as it was at the press while a drag is under way', () => {
    const plan = ɵtmPivotWidthPlan(input({ available: 400, frozen: [124, 158], user: { measures: [undefined, 200] } }));
    expect(plan.measures).toEqual([124, 200]);
  });

  it('keeps every held width when a later result still fits it, so a swap moves nothing', () => {
    // The first result shares 224px of slack: [124, 158]. The next one's first
    // measure is wider, 110px, which its 124px column still holds.
    const first = ɵtmPivotWidthPlan(input({ available: 1600 }));
    expect(first.measures).toEqual([124, 158]);
    const next = ɵtmPivotWidthPlan(input({ available: 1600, fits: [110, 130], held: first.measures }));
    expect(next.measures).toEqual([124, 158]);
    expect(next.total).toBe(first.total);
    expect(next.held).toEqual([124, 158]);
  });

  it('widens only the measure a later result no longer fits, narrows none, and scrolls sideways', () => {
    const first = ɵtmPivotWidthPlan(input({ available: 1600 }));
    // 180px no longer fits the first measure's 124px column.
    const next = ɵtmPivotWidthPlan(input({ available: 1600, fits: [180, 130], held: first.measures }));
    expect(next.measures).toEqual([180, 158]);
    expect(next.total).toBeGreaterThan(1600);
    // Without the held widths, the slack is shared again and the second measure narrows.
    const fresh = ɵtmPivotWidthPlan(input({ available: 1600, fits: [180, 130] }));
    expect(fresh.measures[1]).toBeLessThan(158);
  });

  it('keeps a held width in a pivot that already scrolls, at 112px or more', () => {
    const first = ɵtmPivotWidthPlan(input({ available: 0 }));
    expect(first.measures).toEqual([112, 130]);
    const next = ɵtmPivotWidthPlan(input({ available: 0, fits: [40, 150], held: first.measures }));
    expect(next.measures).toEqual([112, 150]);
  });

  it('keeps every held width when a later result has more column groups or fewer, and narrows none', () => {
    const first = ɵtmPivotWidthPlan(input({ available: 1600 }));
    // A fifth group no longer fits the held widths: they stay, and the pivot scrolls sideways.
    const more = ɵtmPivotWidthPlan(input({ available: 1600, slotCount: 5, held: first.measures }));
    expect(more.measures).toEqual([124, 158]);
    expect(more.total).toBeGreaterThan(1600);
    // Without them, the fifth group's room comes out of every measure.
    expect(ɵtmPivotWidthPlan(input({ available: 1600, slotCount: 5 })).measures).toEqual([112, 130]);
    // Three groups leave more slack, which only widens them.
    const fewer = ɵtmPivotWidthPlan(input({ available: 1600, slotCount: 3, held: first.measures }));
    expect(fewer.measures).toEqual([171, 205]);
  });

  it('never holds against a user width', () => {
    const plan = ɵtmPivotWidthPlan(input({ available: 1600, user: { measures: [80] }, held: [124, 158] }));
    expect(plan.measures[0]).toBe(80);
  });

  it('decides the sticky block on default widths, so a resize never toggles it', () => {
    const wide = ɵtmPivotWidthPlan(input({ hostWidth: 1180, user: { rowHeader: 600 } }));
    expect(wide.sticky).toBe(3);
    expect(wide.stickyWidth).toBe(600 + 96 + 96);
  });

  it('sticks only the prefix that leaves the data 112px when a user width is wider than a resize allows', () => {
    // A 600px row header restored into a 500px host: nothing sticks, and the width is kept.
    const restored = ɵtmPivotWidthPlan(input({ hostWidth: 500, available: 500, user: { rowHeader: 600 } }));
    expect(restored.sticky).toBe(0);
    expect(restored.stickyWidth).toBe(0);
    expect(restored.rowHeader).toBe(600);
    // At 1,180px the defaults stick three columns, and 1,068px is the room:
    // 600 + 400 fits, the second attribute's 96 more does not.
    const attribute = ɵtmPivotWidthPlan(input({ hostWidth: 1180, user: { rowHeader: 600, attributes: [400] } }));
    expect(attribute.sticky).toBe(2);
    expect(attribute.stickyWidth).toBe(1000);
    // At 1,000px the defaults stick two, and 888px is the room: 600 + 400 does not fit.
    const both = ɵtmPivotWidthPlan(input({ hostWidth: 1000, user: { rowHeader: 600, attributes: [400] } }));
    expect(both.sticky).toBe(1);
    expect(both.stickyWidth).toBe(600);
  });
});

describe('ɵtmPivotSameLayout', () => {
  it('holds while only the fits, the column group count or a drag differ', () => {
    expect(ɵtmPivotSameLayout(input(), input({ fits: [500, 10] }))).toBe(true);
    expect(ɵtmPivotSameLayout(input({ user: { measures: [undefined, 90] } }), input({ user: { measures: [undefined, 90] } }))).toBe(
      true,
    );
    expect(ɵtmPivotSameLayout(input(), input({ slotCount: 5 }))).toBe(true);
    // A press, and its release with no movement: the user widths are the same.
    expect(ɵtmPivotSameLayout(input(), input({ frozen: [124, 158] }))).toBe(true);
    expect(ɵtmPivotSameLayout(input({ frozen: [124, 158] }), input())).toBe(true);
  });

  it('ends with a change of the host, the leading columns, the measures or the user widths', () => {
    expect(ɵtmPivotSameLayout(input(), input({ hostWidth: 999 }))).toBe(false);
    expect(ɵtmPivotSameLayout(input(), input({ available: 999 }))).toBe(false);
    expect(ɵtmPivotSameLayout(input(), input({ attributeCount: 1 }))).toBe(false);
    expect(ɵtmPivotSameLayout(input(), input({ fits: [60] }))).toBe(false);
    expect(ɵtmPivotSameLayout(input(), input({ user: { rowHeader: 200 } }))).toBe(false);
    expect(ɵtmPivotSameLayout(input(), input({ user: { attributes: [100] } }))).toBe(false);
    expect(ɵtmPivotSameLayout(input(), input({ user: { measures: [undefined, 90] } }))).toBe(false);
  });
});

describe('resizing', () => {
  it('caps a sticky column where the sticky block would leave less than 112px', () => {
    const plan = ɵtmPivotWidthPlan(input({ hostWidth: 1180 }));
    // W − 112 − the other sticky widths (96 + 96) = 876, above the 600 max.
    expect(ɵtmPivotResizeLimits(plan, { kind: 'rowHeader' })).toEqual({ min: 120, max: 600 });
    const narrow = ɵtmPivotWidthPlan(input({ hostWidth: 500, attributeCount: 0 }));
    // 500 − 112 = 388.
    expect(ɵtmPivotResizeLimits(narrow, { kind: 'rowHeader' })).toEqual({ min: 120, max: 388 });
    // A non-sticky attribute keeps its own range.
    expect(ɵtmPivotResizeLimits(plan, { kind: 'measure', index: 0 })).toEqual({ min: 64, max: 600 });
  });

  it('reads and writes one column’s width', () => {
    const plan = ɵtmPivotWidthPlan(input({ available: 0 }));
    expect(ɵtmPivotWidthOf(plan, { kind: 'attribute', index: 1 })).toBe(96);
    expect(ɵtmPivotWidthOf(plan, { kind: 'measure', index: 1 })).toBe(130);
    const widths = ɵtmPivotWithWidth({ measures: [undefined, 150] }, { kind: 'measure', index: 0 }, 80);
    expect(widths).toEqual({ measures: [80, 150] });
    expect(ɵtmPivotWithWidth(widths, { kind: 'attribute', index: 1 }, 70)).toEqual({
      measures: [80, 150],
      attributes: [undefined, 70],
    });
    expect(ɵtmPivotWithWidth({}, { kind: 'rowHeader' }, 300)).toEqual({ rowHeader: 300 });
  });
});
