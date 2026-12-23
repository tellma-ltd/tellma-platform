// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Component, inject, InjectionToken, Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';

// A canary for the unit runner's configuration, not for the library: the
// project's files share one browser page per worker, so a spy or a stub one
// test leaves behind would reach whatever runs after it in that page, on the
// schedules that put it there. The workspace's Vitest preset restores every
// spy and global stub before each test. The first test below leaves both
// behind on purpose; the second, which Vitest runs after it, fails at once
// if the restore ever stops reaching this project. The third and fourth tests
// do the same for focus, which the preset takes out of the field a test left
// it in before the TestBed is reset.

/** The global the first test stubs and leaves stubbed. */
const PROBE = 'tmUnitRunnerProbe';

/** What the field of the third test read as focus left it: a value from its injector, or the error the read threw. */
const departures: unknown[] = [];

/** A field that reads its injector as focus leaves it, as an entity picker does to look up its text. */
@Component({ template: `<input (focusout)="leave()" />` })
class LeavingField {
  /** The field's injector. */
  readonly #injector = inject(Injector);

  /** Reads the injector, and keeps what came of it. */
  protected leave(): void {
    try {
      departures.push(this.#injector.get(ANSWER));
    } catch (error: unknown) {
      departures.push(error);
    }
  }
}

/** A value the field's injector makes on the first read, which a destroyed injector refuses. */
const ANSWER = new InjectionToken<string>('answer', { providedIn: 'root', factory: () => 'answered' });

describe('the unit runner', () => {
  it('lets a test leave a spy on a shared prototype and a stubbed global behind', () => {
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    vi.stubGlobal(PROBE, 'left behind');
    expect(vi.isMockFunction(HTMLAnchorElement.prototype.click)).toBe(true);
    expect(Reflect.get(globalThis, PROBE)).toBe('left behind');
  });

  it("starts the next test with the prototype's own method and without the stubbed global", () => {
    expect(vi.isMockFunction(HTMLAnchorElement.prototype.click)).toBe(false);
    // The real method dispatches the click; a leftover mock would dispatch nothing.
    const link = document.body.appendChild(document.createElement('a'));
    try {
      let clicks = 0;
      link.addEventListener('click', () => clicks++);
      link.click();
      expect(clicks).toBe(1);
    } finally {
      link.remove();
    }
    expect(PROBE in globalThis).toBe(false);
  });

  it('lets a test end with focus in a field that acts as focus leaves it', () => {
    const fixture = TestBed.createComponent(LeavingField);
    fixture.detectChanges();
    const input = (fixture.nativeElement as HTMLElement).querySelector('input')!;
    input.focus();
    expect(document.activeElement).toBe(input);
    expect(departures).toEqual([]);
  });

  it('has taken that focus away once, while the field could still read its injector', () => {
    expect(departures).toEqual(['answered']);
  });
});
