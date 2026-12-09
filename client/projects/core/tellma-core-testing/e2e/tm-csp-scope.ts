// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// Which content security policy violations count against the app. The
// outgoing email page's body is a `blob:` document whose own policy, in a
// meta tag the viewer writes, refuses every remote load by design (spec
// 0032 §10.2): a violation of that policy is the policy working on content
// that is not the app's. Every other violation counts, the app's own
// policy's in that same frame included, and so does any violation in
// another `blob:` frame, such as the file preview's. Chromium runs no init
// script in a frame sandboxed without scripts, so there the watch hears
// nothing from the email's frame at all; the rule matters in an engine that
// does run it. These functions are pure, so the unit suite checks them; the
// watch that applies them is in `tm-app.ts`. The outgoing email flow checks
// that the frame's policy is this one, so the copy cannot drift.

/** The policy the outgoing email page's body frame carries in its own meta tag, as the viewer writes it; a flow checks the frame against it. */
export const TM_EMAIL_FRAME_POLICY =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:";

/**
 * A policy's text in one form: each directive trimmed, its white space
 * folded to one space and in lower case, in order, so an engine that
 * serializes the policy it parsed compares equal to the text as written.
 *
 * @param policy - The policy's text.
 * @returns Its comparable form.
 */
function comparable(policy: string): string {
  return policy
    .split(';')
    .map((directive) => directive.trim().replace(/\s+/gu, ' ').toLowerCase())
    .filter((directive) => directive !== '')
    .join('; ');
}

/**
 * Whether a violation counts against the app: every one does but a
 * violation of the email body frame's own policy, in a `blob:` frame.
 *
 * @param frameUrl - The URL of the frame that reported it.
 * @param policy - The policy it violated, as the event's `originalPolicy` gives it.
 * @returns Whether it counts.
 */
export function tmCspViolationCounts(frameUrl: string, policy: string): boolean {
  return !(
    frameUrl.startsWith('blob:') && comparable(policy) === comparable(TM_EMAIL_FRAME_POLICY)
  );
}
