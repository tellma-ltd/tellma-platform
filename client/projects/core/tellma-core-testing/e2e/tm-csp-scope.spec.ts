// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TM_EMAIL_FRAME_POLICY, tmCspViolationCounts } from './tm-csp-scope';

/** A frame's `blob:` URL, as the email body and the file preview have. */
const BLOB = 'blob:https://localhost:5001/0b1c2d3e-4f50-4617-8293-a4b5c6d7e8f9';

/** A policy like the app's own, which a `blob:` document inherits from the page that made it. */
const APP_POLICY =
  "default-src 'self'; img-src 'self' data: blob:; font-src 'self'; frame-src 'self' blob:";

describe('the violations the CSP watch counts', () => {
  // --- The email body frame's own policy ---
  it("leaves out a violation of the email body frame's own policy, however an engine spaces or cases it", () => {
    expect(tmCspViolationCounts(BLOB, TM_EMAIL_FRAME_POLICY)).toBe(false);
    expect(
      tmCspViolationCounts(
        BLOB,
        " Default-Src  'none' ;img-src data:;style-src 'unsafe-inline'; font-src data:; ",
      ),
    ).toBe(false);
  });

  // --- Everything else ---
  it("counts the app's policy in the email's frame, in the file preview's and in the page", () => {
    expect(tmCspViolationCounts(BLOB, APP_POLICY)).toBe(true);
    const page = 'https://localhost:5001/1/outgoing-emails/7';
    expect(tmCspViolationCounts(page, APP_POLICY)).toBe(true);
  });

  it('counts a policy that only resembles the email frame’s, and that policy outside a blob: frame', () => {
    expect(tmCspViolationCounts(BLOB, "default-src 'none'; img-src data:")).toBe(true);
    expect(tmCspViolationCounts(BLOB, `${TM_EMAIL_FRAME_POLICY}; script-src 'self'`)).toBe(true);
    expect(tmCspViolationCounts('https://localhost:5001/1', TM_EMAIL_FRAME_POLICY)).toBe(true);
    expect(tmCspViolationCounts('about:srcdoc', TM_EMAIL_FRAME_POLICY)).toBe(true);
  });
});
