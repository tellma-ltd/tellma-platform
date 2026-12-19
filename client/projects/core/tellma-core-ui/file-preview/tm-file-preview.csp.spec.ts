// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Component } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';

import { provideTellmaUi } from '@tellma/core-ui';

import { TmFilePreview } from './tm-file-preview';

/*
 * The app's web host serves a policy with `script-src 'self'` and Trusted
 * Types required for scripts, whose allowlist names Angular's own policies
 * and the app's, but not Angular's `angular#unsafe-bypass` (spec 0024 §6).
 * The PDF view points its frame at the PDF's object URL by setting the
 * frame's `src` itself: a `[src]` binding of a bypassed resource URL would
 * create that refused policy. This file enforces the policy on its test page
 * and only then opens a PDF; any refused policy or sink would report a
 * violation.
 *
 * A CSP <meta> can never be lifted once applied, so this is a
 * `*.csp.spec.ts`, run by the `test-csp` target in a page of its own.
 */
const POLICY =
  "script-src 'self'; require-trusted-types-for 'script'; trusted-types angular angular#bundler tellma";

/** An empty host: the viewer opens in an overlay of its own. */
@Component({ template: `` })
class Host {}

/**
 * Detects change and waits until a condition holds.
 *
 * @param fixture - The host's fixture.
 * @param predicate - The condition.
 */
async function until(fixture: ComponentFixture<Host>, predicate: () => boolean): Promise<void> {
  const start = Date.now();
  for (;;) {
    await fixture.whenStable();
    if (predicate()) {
      return;
    }
    if (Date.now() - start > 15_000) {
      throw new Error('condition not met in time');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe('the file preview under a strict Content Security Policy', () => {
  it('shows a PDF in its frame with no Trusted Types policy of its own', async () => {
    // Everything that may legitimately need the JIT (TestBed's dynamic test
    // module) is created BEFORE the policy applies; the viewer opens only
    // after it.
    TestBed.configureTestingModule({ providers: [provideTellmaUi()] });
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const preview = TestBed.inject(TmFilePreview);
    // The PDF view needs the browser's viewer, which a headless browser may not report.
    Object.defineProperty(navigator, 'pdfViewerEnabled', { value: true, configurable: true });

    const violations: string[] = [];
    document.addEventListener('securitypolicyviolation', (event) =>
      violations.push(`${event.violatedDirective}: ${event.sample}`),
    );
    const meta = document.createElement('meta');
    meta.httpEquiv = 'Content-Security-Policy';
    meta.content = POLICY;
    document.head.appendChild(meta);
    // The policy is live in this frame: a markup sink is refused.
    expect(() => {
      document.createElement('div').innerHTML = '<b>x</b>';
    }).toThrow();

    // --- The PDF opens, and its frame shows the object URL ---
    preview.open({
      name: 'doc.pdf',
      type: 'application/pdf',
      source: new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
    });
    const frame = (): HTMLIFrameElement | null =>
      document.querySelector<HTMLIFrameElement>('tm-file-preview-content iframe.tm-preview__frame');
    await until(fixture, () => Boolean(frame()?.getAttribute('src')));
    expect(frame()!.getAttribute('src')!.startsWith('blob:')).toBe(true);
    // Let a late violation report arrive before it is read.
    await new Promise((resolve) => setTimeout(resolve, 0));
    // Only the probe above may have been refused.
    expect(violations.filter((violation) => !violation.includes('<b>x</b>'))).toEqual([]);
  });
});
