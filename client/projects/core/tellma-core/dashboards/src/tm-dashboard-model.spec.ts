// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmJsonObject } from '@tellma/core';

import { tmDashboardModel, ɵtmWidgetInvalid } from './tm-dashboard-model';

// A stored dashboard's row as the grid lays it out: its widgets' keys,
// reports, texts, places and settings, its parameters and its interval,
// with JSON that does not parse failing nothing.

/** A widget row as `dashboards/get` returns it. */
function row(values: TmJsonObject): TmJsonObject {
  return { id: 7, dashboardId: 3, type: 'core.report', reportId: null, reportKey: null, x: 0, y: 0, w: 6, h: 8, refreshMinutes: null, settingsJson: null, ...values };
}

describe('tmDashboardModel', () => {
  it('keys a saved widget by its id and an unsaved one by its place, and reads its report by id or key', () => {
    const model = tmDashboardModel({
      widgets: [row({ id: 42, reportId: 9 }), row({ id: 0, reportKey: 'acme-credit-exposure', x: 6 }), row({ id: null, type: 'core.recents' })],
    });
    expect(model.widgets.map((widget) => [widget.key, widget.type, widget.report ?? null])).toEqual([
      ['w42', 'core.report', { id: 9 }],
      ['n1', 'core.report', { key: 'acme-credit-exposure' }],
      ['n2', 'core.recents', null],
    ]);
  });

  it('reads the place, the interval and the parsed settings', () => {
    const [widget] = tmDashboardModel({
      widgets: [row({ x: 2, y: 4, w: 4, h: 6, refreshMinutes: 5, settingsJson: '{"bindings":{"Year":{"value":2025}}}' })],
    }).widgets;
    expect(widget).toMatchObject({ x: 2, y: 4, w: 4, h: 6, refreshMinutes: 5, settings: { bindings: { Year: { value: 2025 } } } });
    expect(ɵtmWidgetInvalid(widget!)).toBe(false);
  });

  it('carries the title and description slots only when one has text', () => {
    const [titled, plain] = tmDashboardModel({
      widgets: [row({ title1: 'Cash', title2: '', title3: 'نقد', description2: 'Bargeld' }), row({ title1: '', title2: null })],
    }).widgets;
    expect(titled!.title).toEqual(['Cash', null, 'نقد']);
    expect(titled!.description).toEqual([null, 'Bargeld', null]);
    expect(plain!.title).toBeUndefined();
    expect(plain!.description).toBeUndefined();
  });

  it('marks a widget whose settings do not parse, which the grid shows as not available', () => {
    const [widget] = tmDashboardModel({ widgets: [row({ settingsJson: '{not json' })] }).widgets;
    expect(widget!.settings).toBeUndefined();
    expect(ɵtmWidgetInvalid(widget!)).toBe(true);
  });

  it('parses the parameters, and reads none from JSON that does not parse or is not a list', () => {
    const parameters = [{ key: 'Year', type: 'Numeric', required: true }];
    expect(tmDashboardModel({ parametersJson: JSON.stringify(parameters) }).parameters).toEqual(parameters);
    expect(tmDashboardModel({ parametersJson: '[oops' }).parameters).toEqual([]);
    expect(tmDashboardModel({ parametersJson: '{"key":"Year"}' }).parameters).toEqual([]);
    expect(tmDashboardModel({}).parameters).toEqual([]);
  });

  it('reads the interval, and none on a dashboard without one or without widgets', () => {
    expect(tmDashboardModel({ refreshMinutes: 5 }).refreshMinutes).toBe(5);
    expect(tmDashboardModel({ refreshMinutes: null })).toEqual({ parameters: [], refreshMinutes: null, widgets: [] });
  });
});
