// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmUrlPath } from './tm-url-path';

describe('tmUrlPath', () => {
  it.each([
    ['/17/centers', '/17/centers'],
    ['/17/centers?x=1#top', '/17/centers'],
    ['/17/centers#top?x=1', '/17/centers'],
    ['/?x=1', '/'],
    ['centers/query?x=1', 'centers/query'],
    ['', ''],
  ])('takes the query and the fragment off %s', (url, path) => {
    expect(tmUrlPath(url)).toBe(path);
  });
});
