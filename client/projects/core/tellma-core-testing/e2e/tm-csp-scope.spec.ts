// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  TM_EMAIL_FRAME_POLICY,
  tmCountedCspViolations,
  type TmHeardCspViolation,
} from './tm-csp-scope';

/** A frame's `blob:` URL, as the email body and the file preview have. */
const BLOB = 'blob:https://localhost:5001/0b1c2d3e-4f50-4617-8293-a4b5c6d7e8f9';

/** Another `blob:` frame's URL. */
const OTHER_BLOB = 'blob:https://localhost:5001/9f8e7d6c-5b4a-4392-8170-6e5d4c3b2a19';

/** A policy like the app's own, which a `blob:` document inherits from the page that made it. */
const APP_POLICY =
  "default-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; frame-src 'self' blob:";

/** A remote image an email asks for. */
const PIXEL = 'https://remote.invalid/pixel.png';

/**
 * A violation heard from a frame.
 *
 * @param frameUrl - The frame's URL.
 * @param policy - The policy it violated.
 * @param directive - The directive.
 * @param blocked - What was blocked.
 * @returns The violation.
 */
function heard(
  frameUrl: string,
  policy: string,
  directive = 'img-src',
  blocked = PIXEL,
): TmHeardCspViolation {
  return { frameUrl, policy, directive, blocked };
}

/**
 * Whether a violation, heard alone, counts.
 *
 * @param frameUrl - The frame's URL.
 * @param policy - The policy it violated.
 * @returns Whether it counts.
 */
function counts(frameUrl: string, policy: string): boolean {
  return tmCountedCspViolations([heard(frameUrl, policy)]).length === 1;
}

describe('the violations the CSP watch counts', () => {
  // --- The email body frame's own policy ---
  it("leaves out a violation of the email body frame's own policy, however an engine spaces or cases it", () => {
    expect(counts(BLOB, TM_EMAIL_FRAME_POLICY)).toBe(false);
    expect(
      counts(
        BLOB,
        " Default-Src  'none' ;img-src data:;style-src 'unsafe-inline'; font-src data:; ",
      ),
    ).toBe(false);
  });

  it("leaves out the app's report of a load the frame's own policy refused too, in either order", () => {
    const app = heard(BLOB, APP_POLICY);
    const frame = heard(BLOB, TM_EMAIL_FRAME_POLICY);
    expect(tmCountedCspViolations([app, frame])).toEqual([]);
    expect(tmCountedCspViolations([frame, app])).toEqual([]);
  });

  // --- Everything else ---
  it("counts the app's policy in the email's frame, in the file preview's and in the page", () => {
    expect(counts(BLOB, APP_POLICY)).toBe(true);
    const page = 'https://localhost:5001/1/outgoing-emails/7';
    expect(counts(page, APP_POLICY)).toBe(true);
  });

  it("counts the app's report of a load the frame's own policy did not refuse there", () => {
    const frame = heard(BLOB, TM_EMAIL_FRAME_POLICY);
    // Another load, another directive, another frame: each is the app's policy refusing alone.
    const font = heard(BLOB, APP_POLICY, 'font-src', 'data');
    const sheet = heard(BLOB, APP_POLICY, 'style-src-elem', PIXEL);
    const elsewhere = heard(OTHER_BLOB, APP_POLICY);
    expect(tmCountedCspViolations([frame, font, sheet, elsewhere])).toEqual([
      font,
      sheet,
      elsewhere,
    ]);
  });

  it('counts a policy that only resembles the email frame’s, and that policy outside a blob: frame', () => {
    expect(counts(BLOB, "default-src 'none'; img-src data:")).toBe(true);
    expect(counts(BLOB, `${TM_EMAIL_FRAME_POLICY}; script-src 'self'`)).toBe(true);
    expect(counts('https://localhost:5001/1', TM_EMAIL_FRAME_POLICY)).toBe(true);
    expect(counts('about:srcdoc', TM_EMAIL_FRAME_POLICY)).toBe(true);
  });

  it("does not let a resembling policy's or a page's refusal excuse the app's report", () => {
    const app = heard(BLOB, APP_POLICY);
    expect(tmCountedCspViolations([heard(BLOB, "default-src 'none'"), app])).toHaveLength(2);
    expect(
      tmCountedCspViolations([heard('https://localhost:5001/1', TM_EMAIL_FRAME_POLICY), app]),
    ).toHaveLength(2);
  });
});
