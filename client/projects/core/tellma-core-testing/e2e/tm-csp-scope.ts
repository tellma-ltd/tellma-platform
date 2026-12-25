// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// Which content security policy violations count against the app. The
// outgoing email page's body is a `blob:` document whose own policy, in a
// meta tag the viewer writes, refuses every remote load by design (spec
// 0032 §10.2): a violation of that policy is the policy working on content
// that is not the app's. The app's own policy applies in that frame too, as
// the frame's document inherits it, and an engine that reports a load both
// refuse reports it once against each (Firefox does): the app's report of a
// load the frame's own policy refuses as well is left out with it. Every
// other violation counts: the app's policy refusing in that frame what the
// frame's own policy admits, and any violation in another `blob:` frame,
// such as the file preview's. Chromium runs no init script in a frame
// sandboxed without scripts, so there the watch hears nothing from the
// email's frame at all; the rule matters in an engine that does run it.
// These functions are pure, so the unit suite checks them; the watch that
// applies them is in `tm-app.ts`. The outgoing email flow checks that the
// frame's policy is this one, so the copy cannot drift.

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

/** A violation as the watch hears it: the frame that reported it, and the policy, directive and load it names. */
export interface TmHeardCspViolation {
  /** The URL of the frame that reported it. */
  readonly frameUrl: string;
  /** The policy it violated, as the event's `originalPolicy` gives it. */
  readonly policy: string;
  /** The directive that was violated, as the event's `effectiveDirective` gives it. */
  readonly directive: string;
  /** What was blocked, as the event's `blockedURI` gives it. */
  readonly blocked: string;
}

/**
 * Whether a violation is the email body frame's own policy at work: a
 * violation of that policy, in a `blob:` frame.
 *
 * @param violation - The violation.
 * @returns Whether it is.
 */
function isEmailFramePolicy(violation: TmHeardCspViolation): boolean {
  return (
    violation.frameUrl.startsWith('blob:') &&
    comparable(violation.policy) === comparable(TM_EMAIL_FRAME_POLICY)
  );
}

/**
 * The violations that count against the app, of those heard, in the order
 * heard: every one but a violation of the email body frame's own policy in
 * a `blob:` frame, and any other violation in that frame of a load the
 * frame's own policy refused too.
 *
 * @param heard - Every violation heard so far.
 * @returns Those that count.
 */
export function tmCountedCspViolations<T extends TmHeardCspViolation>(heard: readonly T[]): T[] {
  // The loads the email frame's own policy refused, by frame, directive and load.
  const key = (violation: TmHeardCspViolation): string =>
    JSON.stringify([violation.frameUrl, violation.directive, violation.blocked]);
  const refusedByFrame = new Set(heard.filter(isEmailFramePolicy).map(key));
  return heard.filter(
    (violation) => !isEmailFramePolicy(violation) && !refusedByFrame.has(key(violation)),
  );
}
