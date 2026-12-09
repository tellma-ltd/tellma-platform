// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Component, resource, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import {
  disabled,
  email,
  form,
  FormField,
  minLength,
  required,
  validateAsync,
} from '@angular/forms/signals';

import { provideTellmaUi, TM_CELL_EDITOR_HOST } from '@tellma/core-ui';
import { TmFormField } from '@tellma/core-ui/form-field';
import { TmFormFieldHarness, TmInputHarness } from '@tellma/core-ui-testing';

import { TmInput } from './tm-input';

describe('tmInput + tm-form-field (Signal Forms, §3.1/§3.2/§5)', () => {
  async function setup<T>(component: new () => T) {
    TestBed.configureTestingModule({ providers: [provideTellmaUi()] });
    const fixture = TestBed.createComponent(component);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0)); // i18n settle
    await fixture.whenStable();
    const loader = TestbedHarnessEnvironment.loader(fixture);
    return {
      fixture,
      input: await loader.getHarness(TmInputHarness),
      field: await loader.getHarness(TmFormFieldHarness),
    };
  }

  describe('value flow', () => {
    @Component({
      imports: [TmInput, TmFormField, FormField],
      template: `
        <tm-form-field label="Email" hint="Your work email">
          <input tmInput [formField]="f.email" />
        </tm-form-field>
      `,
    })
    class Host {
      readonly model = signal({ email: '' });
      readonly f = form(this.model, (p) => {
        required(p.email);
        email(p.email);
      });
    }

    it('user typing flows into the model; external writes flow into the input', async () => {
      const { fixture, input } = await setup(Host);
      const host = fixture.componentInstance;

      await input.setValue('a@b.co');
      await fixture.whenStable();
      expect(host.model().email).toBe('a@b.co');

      host.f.email().value.set('x@y.org');
      await fixture.whenStable();
      expect(await input.getValue()).toBe('x@y.org');
    });

    it('adds the localized error when touched-and-invalid, and keeps the hint', async () => {
      const { fixture, input, field } = await setup(Host);

      // Pristine: hint visible, no error, not marked invalid.
      expect(await field.getHintText()).toBe('Your work email');
      expect(await field.getErrorTexts()).toEqual([]);
      expect(await input.isInvalid()).toBe(false);

      // Blur without typing -> touched + required error, localized.
      await input.focus();
      await input.blur();
      await fixture.whenStable();
      expect(await field.getErrorTexts()).toEqual(['This field is required']);
      // The hint is the field's standing instruction and stays put: it is
      // most useful exactly when the value is wrong.
      expect(await field.getHintText()).toBe('Your work email');
      expect(await input.isInvalid()).toBe(true);

      // The message region is described, live, and never removed — so what
      // assistive technology gets does not depend on where focus is.
      const describedBy = (await input.getDescribedBy())!.split(' ');
      const errorEl = document.getElementById(describedBy[describedBy.length - 1]);
      expect(errorEl?.textContent?.trim()).toBe('This field is required');
      expect(errorEl?.getAttribute('aria-live')).toBe('polite');
    });

    it('shows the bubble only while focused; the message region never moves', async () => {
      const { fixture, input, field } = await setup(Host);

      await input.focus();
      await input.blur();
      await fixture.whenStable();

      // Blurred and invalid: no bubble, but the words are still there for
      // assistive technology and the field still reads as invalid.
      expect(await field.isErrorPopoverOpen()).toBe(false);
      expect(await field.getErrorTexts()).toEqual(['This field is required']);
      expect(await input.isInvalid()).toBe(true);

      await input.focus();
      await fixture.whenStable();
      expect(await field.isErrorPopoverOpen()).toBe(true);

      // The bubble is decoration: it must not be announced a second time.
      expect(document.querySelector('tm-error-popover')?.getAttribute('aria-hidden')).toBe(
        'true',
      );

      await input.blur();
      await fixture.whenStable();
      expect(await field.isErrorPopoverOpen()).toBe(false);
      expect(await field.getErrorTexts()).toEqual(['This field is required']);
    });

    it('a press into the bubble holds it open, so the message can be selected', async () => {
      const { fixture, input, field } = await setup(Host);

      await input.focus();
      await input.blur();
      await input.focus();
      await fixture.whenStable();
      expect(await field.isErrorPopoverOpen()).toBe(true);

      // Pressing into the bubble blurs the control (the bubble is
      // decoration and takes no focus), and the bubble must survive that
      // blur or the drag has nothing left to select. The press bubbles all
      // the way to the document, which is where the release is judged.
      const bubble = document.querySelector('tm-error-popover')!;
      bubble.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      (document.activeElement as HTMLElement | null)?.blur();
      await fixture.whenStable();
      expect(await field.isErrorPopoverOpen()).toBe(true);

      // A press anywhere else ends the grip.
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      await fixture.whenStable();
      expect(await field.isErrorPopoverOpen()).toBe(false);
    });

    it('bullets every message with its own glyph', async () => {
      const { fixture, input } = await setup(Host);
      await input.focus();
      await input.blur();
      await input.focus();
      await fixture.whenStable();

      const messages = document.querySelectorAll('.tm-error-popover__message');
      expect(messages.length).toBe(1);
      // One glyph per message, not one for the bubble: with two messages a
      // single glyph reads as decoration on the first line.
      for (const message of messages) {
        expect(message.querySelector('.tm-error-popover__icon')).not.toBeNull();
      }
    });

    it('marks required from the schema and renders the required marker', async () => {
      const { input, field } = await setup(Host);
      expect(await input.isRequired()).toBe(true);
      expect(await field.hasRequiredMarker()).toBe(true);
    });

    it('label is associated via <label for> and click focuses the input', async () => {
      const { fixture, input, field } = await setup(Host);
      const label = fixture.nativeElement.querySelector('label') as HTMLLabelElement;
      const inputEl = fixture.nativeElement.querySelector('input') as HTMLInputElement;
      expect(label.htmlFor).toBe(inputEl.id);

      await field.labelClick();
      await fixture.whenStable();
      expect(await input.isFocused()).toBe(true);
    });
  });

  describe('label extra', () => {
    @Component({
      imports: [TmInput, TmFormField, FormField],
      template: `
        <tm-form-field label="Code">
          <input tmInput [formField]="f.code" />
          <span tmLabelExtra class="extra" title="Filled in for you">*</span>
        </tm-form-field>
      `,
    })
    class Host {
      readonly model = signal({ code: '' });
      readonly f = form(this.model, (p) => required(p.code));
    }

    it('projects the label extra into the label, after its text and the required marker, never into the box', async () => {
      const { fixture } = await setup(Host);
      const label = fixture.nativeElement.querySelector('label') as HTMLLabelElement;
      const extra = fixture.nativeElement.querySelector('.extra') as HTMLElement;
      expect(extra.parentElement).toBe(label);
      expect(label.lastElementChild).toBe(extra);
      expect(extra.previousElementSibling?.classList.contains('tm-form-field__required')).toBe(true);
      expect(fixture.nativeElement.querySelector('.tm-form-field__box .extra')).toBeNull();
    });
  });

  describe('message precedence + ICU (§5, DoD 15)', () => {
    @Component({
      imports: [TmInput, TmFormField, FormField],
      template: `
        <tm-form-field label="Username">
          <input tmInput [formField]="f.username" />
        </tm-form-field>
      `,
    })
    class Host {
      readonly model = signal({ username: '' });
      readonly f = form(this.model, (p) => {
        required(p.username, { message: 'Inline: pick a username' });
        minLength(p.username, 5);
      });
    }

    it('schema-inline message wins; kind default interpolates ICU params', async () => {
      const { fixture, input, field } = await setup(Host);

      await input.focus();
      await input.blur();
      await fixture.whenStable();
      // Inline message beats the localized 'required' default.
      expect(await field.getErrorText()).toBe('Inline: pick a username');

      await input.setValue('abc');
      await fixture.whenStable();
      // minLength has no inline message -> localized ICU default with params.
      expect(await field.getErrorText()).toBe('Enter at least 5 characters');
    });
  });

  describe('disabled/readonly/required precedence (§5, DoD 3)', () => {
    // NOTE: the spec's "single regression test pinning the framework's
    // write order for a conflicting template binding" is impossible AND
    // unnecessary in v22: the Angular compiler REJECTS such a binding
    // outright (NG8022 "Binding to '[disabled]' is not allowed on nodes
    // using the '[formField]' directive") — verified during this stage.
    // The conflict the spec forbids by lint cannot even compile; our
    // template lint remains as the earlier, friendlier message.
    @Component({
      imports: [TmInput, TmFormField, FormField],
      template: `
        <tm-form-field label="Code">
          <input tmInput [formField]="f.code" />
        </tm-form-field>
      `,
    })
    class BoundHost {
      readonly model = signal({ code: 'x' });
      readonly f = form(this.model, (p) => {
        disabled(p.code, { when: () => true });
      });
    }

    it('the bound field is authoritative for disabled state', async () => {
      const { input } = await setup(BoundHost);
      expect(await input.isDisabled()).toBe(true);
    });

    @Component({
      imports: [TmInput],
      template: `<input tmInput disabled readonly required placeholder="Bare" />`,
    })
    class UnboundHost {}

    it('component inputs apply in unbound usage', async () => {
      TestBed.configureTestingModule({ providers: [provideTellmaUi()] });
      const fixture = TestBed.createComponent(UnboundHost);
      await fixture.whenStable();
      const loader = TestbedHarnessEnvironment.loader(fixture);
      const input = await loader.getHarness(TmInputHarness);
      expect(await input.isDisabled()).toBe(true);
      expect(await input.isReadonly()).toBe(true);
      expect(await input.isRequired()).toBe(true);
      expect(await input.getPlaceholder()).toBe('Bare');
    });
  });

  describe('non-form error input (§3.1)', () => {
    @Component({
      imports: [TmInput, TmFormField],
      template: `
        <tm-form-field label="Code" error="That code is not valid">
          <input tmInput value="XYZ" />
        </tm-form-field>
      `,
    })
    class UnboundHost {}

    it('shows the plain error for an unbound control and describes the input with it', async () => {
      const { fixture, field } = await setup(UnboundHost);
      expect(await field.getErrorText()).toBe('That code is not valid');

      const inputEl = fixture.nativeElement.querySelector('input') as HTMLInputElement;
      const ids = inputEl.getAttribute('aria-describedby')!.split(' ');
      const errorEl = document.getElementById(ids[ids.length - 1]);
      expect(errorEl?.textContent?.trim()).toBe('That code is not valid');
    });

    @Component({
      imports: [TmInput, TmFormField, FormField],
      template: `
        <tm-form-field label="Email" error="Manual fallback">
          <input tmInput [formField]="f.email" />
        </tm-form-field>
      `,
    })
    class BoundHost {
      readonly model = signal({ email: '' });
      readonly f = form(this.model, (p) => {
        required(p.email);
      });
    }

    it("a bound control's displayed errors take precedence over the plain error", async () => {
      const { fixture, input, field } = await setup(BoundHost);
      // The plain error is author-controlled and unconditional while the
      // control displays nothing (here: pristine, policy not showing yet).
      expect(await field.getErrorText()).toBe('Manual fallback');

      await input.focus();
      await input.blur();
      await fixture.whenStable();
      expect(await field.getErrorText()).toBe('This field is required');
    });
  });

  describe('author-supplied aria-describedby (§2.1)', () => {
    @Component({
      imports: [TmInput],
      template: `
        <span id="ext-desc">External description</span>
        <input tmInput aria-describedby="ext-desc" />
      `,
    })
    class BareHost {}

    it('survives on a bare input outside any field', async () => {
      TestBed.configureTestingModule({ providers: [provideTellmaUi()] });
      const fixture = TestBed.createComponent(BareHost);
      await fixture.whenStable();
      const inputEl = fixture.nativeElement.querySelector('input') as HTMLInputElement;
      expect(inputEl.getAttribute('aria-describedby')).toBe('ext-desc');
    });

    @Component({
      imports: [TmInput, TmFormField, FormField],
      template: `
        <span id="ext-desc">External description</span>
        <tm-form-field label="Email" hint="Work email">
          <input tmInput aria-describedby="ext-desc" [formField]="f.email" />
        </tm-form-field>
      `,
    })
    class FieldHost {
      readonly model = signal({ email: '' });
      readonly f = form(this.model, (p) => {
        required(p.email);
      });
    }

    it("merges ahead of the field's hint/error ids, never clobbered", async () => {
      const { fixture, input } = await setup(FieldHost);
      const inputEl = fixture.nativeElement.querySelector('input') as HTMLInputElement;

      const ids = inputEl.getAttribute('aria-describedby')!.split(' ');
      expect(ids[0]).toBe('ext-desc');
      expect(document.getElementById(ids[1])?.textContent?.trim()).toBe('Work email');

      await input.focus();
      await input.blur();
      await fixture.whenStable();
      // The hint no longer drops out when an error appears, so all three
      // ids are present: author's first, then hint, then error.
      const after = inputEl.getAttribute('aria-describedby')!.split(' ');
      expect(after[0]).toBe('ext-desc'); // author id stays first
      expect(document.getElementById(after[1])?.textContent?.trim()).toBe('Work email');
      expect(document.getElementById(after[2])?.textContent?.trim()).toBe(
        'This field is required',
      );
    });
  });

  describe('validation messages', () => {
    @Component({
      imports: [TmInput, TmFormField, FormField],
      template: `
        <tm-form-field label="Email">
          <input tmInput [formField]="f.email" />
        </tm-form-field>
      `,
    })
    class MultiErrorHost {
      readonly model = signal({ email: '' });
      readonly f = form(this.model, (p) => {
        minLength(p.email, 5);
        email(p.email);
      });
    }

    it('lists EVERY displayed error, not just the first', async () => {
      const { fixture, input, field } = await setup(MultiErrorHost);

      // One value breaking two rules at once. Reporting one, then the next
      // once it is fixed, reads as the form moving the goalposts — and the
      // bubble has room for both.
      await input.setValue('ab');
      await input.blur();
      await fixture.whenStable();
      expect(await field.getErrorTexts()).toEqual([
        'Enter at least 5 characters',
        'Enter a valid email address',
      ]);

      // One atomic live region holding both, so the pair is announced as a
      // single message rather than two interleaved ones.
      const errorEl = document.querySelector('.tm-form-field__error');
      expect(errorEl?.getAttribute('aria-live')).toBe('polite');
      expect(errorEl?.getAttribute('aria-atomic')).toBe('true');
    });
  });

  describe('pending/async validation (§5, DoD 8)', () => {
    let releaseValidation: () => void;
    let pendingGate: Promise<void>;

    @Component({
      imports: [TmInput, TmFormField, FormField],
      template: `
        <tm-form-field label="Handle">
          <input tmInput [formField]="f.handle" />
        </tm-form-field>
      `,
    })
    class Host {
      // Starts sync-invalid (required + empty) so the async validator does
      // NOT run at setup — async validation only runs once sync passes.
      readonly model = signal({ handle: '' });
      readonly f = form(this.model, (p) => {
        required(p.handle);
        validateAsync(p.handle, {
          params: (ctx) => ctx.value(),
          factory: (params) =>
            resource({
              params,
              loader: async ({ params: handle }) => {
                await pendingGate;
                return handle === 'taken' ? 'taken' : 'free';
              },
            }),
          onError: () => undefined,
          onSuccess: (result) =>
            result === 'taken' ? { kind: 'handleTaken', message: 'Handle is taken' } : undefined,
        });
      });
    }

    it('sets aria-busy + shows the spinner while pending, and holds errors', async () => {
      pendingGate = new Promise<void>((resolve) => {
        releaseValidation = resolve;
      });
      const { fixture } = await setup(Host);
      const host = fixture.componentInstance;
      const inputEl = fixture.nativeElement.querySelector('input') as HTMLInputElement;
      const errorEl = fixture.nativeElement.querySelector(
        '.tm-form-field__error',
      ) as HTMLElement;

      // While the gated resource is in flight the app is deliberately
      // UNSTABLE — whenStable()/harness auto-stabilize would hang, so this
      // block drives the DOM raw and flushes change detection manually.
      inputEl.focus();
      inputEl.value = 'taken';
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      inputEl.blur();
      await new Promise((resolve) => setTimeout(resolve, 20));
      fixture.detectChanges();

      // Async validation in flight: busy, spinner visible, NO stale verdict.
      expect(host.f.handle().pending()).toBe(true);
      expect(inputEl.getAttribute('aria-busy')).toBe('true');
      expect(fixture.nativeElement.querySelector('.tm-form-field__spinner')).toBeTruthy();
      expect(errorEl.textContent?.trim()).toBe('');

      releaseValidation();
      await new Promise((resolve) => setTimeout(resolve, 20));
      await fixture.whenStable();

      expect(host.f.handle().pending()).toBe(false);
      expect(inputEl.getAttribute('aria-busy')).toBeNull();
      expect(fixture.nativeElement.querySelector('.tm-form-field__spinner')).toBeNull();
      expect(errorEl.textContent?.trim()).toBe('Handle is taken');
    });
  });

  describe('textarea host (§4)', () => {
    @Component({
      imports: [TmInput, TmFormField, FormField],
      template: `
        <tm-form-field label="Notes" hint="Team-visible">
          <textarea tmInput rows="4" [formField]="f.notes"></textarea>
        </tm-form-field>
      `,
    })
    class TextareaHost {
      readonly model = signal({ notes: '' });
      readonly f = form(this.model, (p) => {
        required(p.notes);
      });
    }

    it('the value channel, blur touch, and field wiring apply unchanged', async () => {
      const { fixture, input } = await setup(TextareaHost);
      const host = fixture.componentInstance;
      expect(await input.hostTagName()).toBe('TEXTAREA');

      await input.setValue('First line');
      expect(host.model().notes).toBe('First line');

      host.model.set({ notes: 'External write' });
      await fixture.whenStable();
      expect(await input.getValue()).toBe('External write');

      // Label association still targets the control id.
      const textarea = fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
      const label = fixture.nativeElement.querySelector('label') as HTMLLabelElement;
      expect(label.htmlFor).toBe(textarea.id);
    });

    it('carries the multiline class and keeps the authored rows', async () => {
      const { fixture } = await setup(TextareaHost);
      const textarea = fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
      expect(textarea.classList).toContain('tm-input--multiline');
      expect(textarea.rows).toBe(4);
    });

    it('never registers as a grid cell editor (cells are single-line)', async () => {
      const registered: unknown[] = [];
      @Component({
        imports: [TmInput],
        template: `<textarea tmInput></textarea><input tmInput data-testid="line" />`,
      })
      class CellHostProbe {}
      TestBed.configureTestingModule({
        providers: [
          provideTellmaUi(),
          {
            provide: TM_CELL_EDITOR_HOST,
            useValue: { register: (editor: unknown) => registered.push(editor) },
          },
        ],
      });
      const fixture = TestBed.createComponent(CellHostProbe);
      await fixture.whenStable();
      // Only the single-line input registered — not the textarea.
      expect(registered).toHaveLength(1);
      expect((registered[0] as { text(): string | null }).text()).toBe('');
    });
  });

  describe('a message two rules report', () => {
    @Component({
      imports: [TmInput, TmFormField, FormField],
      template: `
        <tm-form-field label="Code">
          <input tmInput [formField]="f.code" />
        </tm-form-field>
      `,
    })
    class Host {
      readonly model = signal({ code: '' });
      // The platform's rule and a form's own rule, both required.
      readonly f = form(this.model, (p) => {
        required(p.code);
        required(p.code, { when: () => true });
      });
    }

    it('shows it once', async () => {
      const { fixture, input, field } = await setup(Host);

      await input.focus();
      await input.blur();
      await fixture.whenStable();
      expect(fixture.componentInstance.f.code().errors()).toHaveLength(2);
      expect(await field.getErrorTexts()).toEqual(['This field is required']);
    });
  });
});
