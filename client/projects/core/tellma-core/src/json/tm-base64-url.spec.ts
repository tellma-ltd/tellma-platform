// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmDecodeBase64Url } from './tm-base64-url';

describe('tmDecodeBase64Url', () => {
  it('decodes UTF-8 text, with the URL-safe characters and with or without padding', () => {
    expect(tmDecodeBase64Url('')).toBe('');
    expect(tmDecodeBase64Url('YQ')).toBe('a');
    expect(tmDecodeBase64Url('YQ==')).toBe('a');
    // `>>>` and `???` encode with the two characters that differ from plain base64.
    expect(tmDecodeBase64Url('Pj4-')).toBe('>>>');
    expect(tmDecodeBase64Url('Pz8_')).toBe('???');
    expect(tmDecodeBase64Url('2YXYsdit2KjYpw')).toBe('\u0645\u0631\u062d\u0628\u0627');
  });

  it.each([
    ['plain base64 characters', 'Pj4+'],
    ['a space', 'YQ =='],
    ['a lone character in the last group', 'YWJjZ'],
    ['padding that does not complete the last group', 'YWI=='],
    ['too much padding', 'YQ==='],
    ['bytes that are not UTF-8', '_w'],
  ])('refuses %s', (_, text) => {
    expect(tmDecodeBase64Url(text)).toBeNull();
  });
});
