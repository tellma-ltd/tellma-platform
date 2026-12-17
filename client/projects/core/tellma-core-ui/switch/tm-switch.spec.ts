// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { disabled, form, FormField, readonly, validate } from '@angular/forms/signals';

import { provideTellmaUi } from '@tellma/core-ui';
import { TmSwitchHarness } from '@tellma/core-ui-testing';
import { userEvent } from 'vitest/browser';

import { TmSwitch } from './tm-switch';

/** A switch bound to a Signal Forms field. */
@Component({
  imports: [FormField, TmSwitch],
  // Unit tests load no token sheet: the track's geometry is set inline, with no motion.
  template: `
    <tm-switch
      [formField]="prefs.notify"
      [labelPosition]="position()"
      [disabledReason]="reason()"
      style="--switch-track-width: 28px; --switch-track-height: 16px; --switch-knob-size: 12px; --switch-gap: 8px; --tooltip-delay: 0ms; --border-width: 1px"
      >Notify me</tm-switch
    >
  `,
})
class Host {
  readonly position = signal<'start' | 'end'>('end');
  readonly reason = signal<string | null>(null);
  readonly locked = signal(false);
  readonly off = signal(false);
  readonly mustBeOn = signal(false);
  readonly model = signal({ notify: false });
  readonly prefs = form(this.model, (path) => {
    readonly(path.notify, () => this.locked());
    disabled(path.notify, () => this.off());
    validate(path.notify, (ctx) =>
      this.mustBeOn() && !ctx.value() ? { kind: 'required', message: 'Turn it on' } : undefined,
    );
  });
}

async function setup() {
  TestBed.configureTestingModule({ providers: [provideTellmaUi()] });
  const fixture = TestBed.createComponent(Host);
  await fixture.whenStable();
  const loader = TestbedHarnessEnvironment.loader(fixture);
  return { fixture, switcher: await loader.getHarness(TmSwitchHarness) };
}

describe('tm-switch', () => {
  it('binds `checked` to a Signal Forms field both ways', async () => {
    const { fixture, switcher } = await setup();
    expect(await switcher.isChecked()).toBe(false);
    await switcher.toggle();
    expect(fixture.componentInstance.model().notify).toBe(true);
    fixture.componentInstance.model.set({ notify: false });
    await fixture.whenStable();
    expect(await switcher.isChecked()).toBe(false);
  });

  it('carries its knob to the end edge by a transform, which moves no layout', async () => {
    const { fixture, switcher } = await setup();
    const knob = fixture.nativeElement.querySelector('.tm-switch__knob') as HTMLElement;
    const off = { left: knob.offsetLeft, x: knob.getBoundingClientRect().x };
    fixture.componentInstance.model.set({ notify: true });
    await fixture.whenStable();
    expect(await switcher.isChecked()).toBe(true);
    // Its layout box stays at the start edge; the transform draws it the track's width less its height along.
    expect(knob.offsetLeft).toBe(off.left);
    expect(knob.getBoundingClientRect().x - off.x).toBe(12);
  });

  it('is a native checkbox with the switch role and its label as the name', async () => {
    const { fixture, switcher } = await setup();
    const native = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    expect(native.type).toBe('checkbox');
    expect(native.getAttribute('role')).toBe('switch');
    expect(native.labels?.[0]?.textContent?.trim()).toBe('Notify me');
    expect(await switcher.getLabelText()).toBe('Notify me');
  });

  it('never toggles while readonly', async () => {
    const { fixture, switcher } = await setup();
    fixture.componentInstance.locked.set(true);
    await fixture.whenStable();
    await switcher.toggle();
    expect(fixture.componentInstance.model().notify).toBe(false);
    expect(await switcher.isChecked()).toBe(false);
    const native = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    expect(native.getAttribute('aria-readonly')).toBe('true');
  });

  it('reflects a bound disabled state', async () => {
    const { fixture, switcher } = await setup();
    fixture.componentInstance.off.set(true);
    await fixture.whenStable();
    expect(await switcher.isDisabled()).toBe(true);
  });

  it('keeps focus but never toggles while unavailable for a reason, described by it', async () => {
    const { fixture, switcher } = await setup();
    fixture.componentInstance.reason.set('Add a measure first');
    await fixture.whenStable();
    const native = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    expect(native.disabled).toBe(false);
    expect(native.getAttribute('aria-disabled')).toBe('true');
    const described = (native.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent?.trim());
    expect(described).toContain('Add a measure first');
    await switcher.toggle();
    expect(fixture.componentInstance.model().notify).toBe(false);
    expect(await switcher.isChecked()).toBe(false);
    fixture.componentInstance.reason.set(null);
    await fixture.whenStable();
    expect(native.hasAttribute('aria-disabled')).toBe(false);
    await switcher.toggle();
    expect(fixture.componentInstance.model().notify).toBe(true);
  });

  it("shows the reason as its tooltip on hover, on keyboard focus and on a tap, and drops it with the reason", async () => {
    const { fixture } = await setup();
    fixture.componentInstance.reason.set('Add a measure first');
    await fixture.whenStable();
    const host = fixture.nativeElement.querySelector('tm-switch') as HTMLElement;
    const native = host.querySelector('input') as HTMLInputElement;
    const tooltip = (): string | null => document.querySelector('.tm-tooltip__panel')?.textContent?.trim() ?? null;
    const settle = async (): Promise<void> => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      await fixture.whenStable();
    };

    // The label row's hover shows it, and leaving hides it.
    host.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    await settle();
    expect(tooltip()).toBe('Add a measure first');
    host.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
    await new Promise((resolve) => setTimeout(resolve, 150));
    await fixture.whenStable();
    expect(tooltip()).toBeNull();

    // A tap, which toggles nothing, shows it.
    const touch = { pointerType: 'touch', isPrimary: true, pointerId: 3, bubbles: true };
    host.dispatchEvent(new PointerEvent('pointerdown', touch));
    host.dispatchEvent(new PointerEvent('pointerup', touch));
    await settle();
    expect(tooltip()).toBe('Add a measure first');
    document.body.dispatchEvent(new PointerEvent('pointerdown', { ...touch, pointerId: 4 }));
    await settle();
    expect(tooltip()).toBeNull();

    // The native input's keyboard focus shows it; its description stays the reason's own text, once.
    await userEvent.keyboard('{Tab}');
    await settle();
    expect(document.activeElement).toBe(native);
    expect(tooltip()).toBe('Add a measure first');
    const described = (native.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent?.trim());
    expect(described.filter((text) => text === 'Add a measure first').length).toBe(1);
    native.blur();
    await settle();
    expect(tooltip()).toBeNull();

    // No reason, no tooltip.
    fixture.componentInstance.reason.set(null);
    await fixture.whenStable();
    expect(host.classList.contains('tm-tooltip-host')).toBe(false);
    host.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    await settle();
    expect(tooltip()).toBeNull();
  });

  it('marks itself invalid once touched', async () => {
    const { fixture, switcher } = await setup();
    fixture.componentInstance.mustBeOn.set(true);
    await fixture.whenStable();
    expect(await switcher.isInvalid()).toBe(false);
    await switcher.focus();
    await switcher.blur();
    await fixture.whenStable();
    expect(await switcher.isInvalid()).toBe(true);
  });

  it('puts the label on the start side on request', async () => {
    const { fixture } = await setup();
    const host = fixture.nativeElement.querySelector('tm-switch') as HTMLElement;
    const track = host.querySelector('.tm-switch__track') as HTMLElement;
    const label = host.querySelector('.tm-switch__label') as HTMLElement;
    expect(label.getBoundingClientRect().left).toBeGreaterThan(track.getBoundingClientRect().left);
    fixture.componentInstance.position.set('start');
    await fixture.whenStable();
    expect(label.getBoundingClientRect().left).toBeLessThan(track.getBoundingClientRect().left);
  });
});
