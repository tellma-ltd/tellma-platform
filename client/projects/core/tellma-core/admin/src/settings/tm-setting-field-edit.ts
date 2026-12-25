// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  type InputSignal,
  linkedSignal,
  signal,
} from '@angular/core';
import { FormField, type FieldTree } from '@angular/forms/signals';
import { type TmJson, TmLocalization, type TmSettingKeyMetadata } from '@tellma/core';
import { TmButton } from '@tellma/core-ui/button';
import { TmInput } from '@tellma/core-ui/input';
import { TmMultiSelect } from '@tellma/core-ui/multi-select';
import { TmOption, TmSelect } from '@tellma/core-ui/select';
import { TmSwitch } from '@tellma/core-ui/switch';

import { injectTmSettings } from './tm-settings-context';
import { tmSettingControl, tmSettingEnumLabel, tmSettingJsonText } from './tm-settings-keys';
import { tmSettingLinesText, tmSettingParseJson, tmSettingParseLines } from './tm-settings-text';

// A settings key's own controls in edit mode (spec 0032 §7.4), in a chunk
// that loads with the details kit's field editor, which wraps them in its
// labelled group: the switch, one line of text, an enum's options or its
// checked list, a text area of one value per line or of JSON, which keeps
// unreadable text as typed, and a secret's password input with Replace,
// Clear and Keep current. A key edited by the value editor has none.

/**
 * A settings key's own controls in edit mode. Internal: `tm-setting-field`
 * renders it inside the field editor once both have loaded.
 */
@Component({
  selector: 'tm-setting-field-edit',
  imports: [FormField, TmButton, TmInput, TmMultiSelect, TmOption, TmSelect, TmSwitch],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    /* The controls fill the editor's control slot. */
    :host {
      display: contents;
    }

    /* A secret's controls: its state, then Replace and Clear or Keep current, on one line. */
    .tm-setting-field-edit__secret {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
    }

    .tm-setting-field-edit__secret-input {
      flex: 1 1 12rem;
      min-inline-size: 0;
    }

    .tm-setting-field-edit__mono {
      font-family: var(--font-mono);
    }
  `,
  template: `
    @let node = entryNode();
    @switch (control()) {
      @case ('bool') {
        @if (node) {
          <tm-switch [formField]="$any(node)" [aria-label]="label()" />
        }
      }
      @case ('text') {
        @if (node) {
          <input tmInput class="tm-input--boxed" [formField]="$any(node)" [attr.aria-label]="label()" />
        }
      }
      @case ('enum') {
        @if (node) {
          <tm-select [formField]="$any(node)" [aria-label]="label()">
            @for (option of enumOptions(); track option.value) {
              <tm-option [value]="option.value" [label]="option.label">{{ option.label }}</tm-option>
            }
          </tm-select>
        }
      }
      @case ('enums') {
        @if (node) {
          <tm-multi-select [formField]="$any(node)" [aria-label]="label()">
            @for (option of enumOptions(); track option.value) {
              <tm-option [value]="option.value" [label]="option.label">{{ option.label }}</tm-option>
            }
          </tm-multi-select>
        }
      }
      @case ('lines') {
        <!-- A list: one value per line, the text kept as typed while a line does not read. -->
        <textarea
          tmInput
          class="tm-input--boxed tm-setting-field-edit__mono"
          rows="6"
          dir="ltr"
          [attr.aria-label]="label()"
          [value]="lines()"
          [invalid]="invalid()"
          (valueChange)="writeLines($event)"
        ></textarea>
      }
      @case ('json') {
        <!-- JSON: the text kept as typed while it does not parse. -->
        <textarea
          tmInput
          class="tm-input--boxed tm-setting-field-edit__mono"
          rows="6"
          dir="ltr"
          [attr.aria-label]="label()"
          [value]="lines()"
          [invalid]="invalid()"
          (valueChange)="writeJson($event)"
        ></textarea>
      }
      @case ('secret') {
        <div class="tm-setting-field-edit__secret">
          @switch (secretState()) {
            @case ('set') {
              <!-- Stored: say so, and offer Replace and Clear. -->
              <span>{{ text('set') }}</span>
              <button tmButton type="button" variant="secondary" size="sm" (click)="replace()">{{ text('replace') }}</button>
              <button tmButton type="button" variant="ghost" size="sm" (click)="clear()">{{ text('clear') }}</button>
            }
            @case ('cleared') {
              <!-- Cleared: the save deletes it; Keep current takes the stored one back. -->
              <span>{{ text('cleared') }}</span>
              <button tmButton type="button" variant="ghost" size="sm" (click)="keep()">{{ text('keep') }}</button>
            }
            @default {
              <!-- Not stored, or being replaced: an empty password input. -->
              <input
                tmInput
                class="tm-input--boxed tm-setting-field-edit__secret-input"
                type="password"
                autocomplete="new-password"
                [attr.aria-label]="label()"
                [value]="secretText()"
                (valueChange)="writeSecret($event)"
              />
              @if (secretState() === 'replacing') {
                <button tmButton type="button" variant="ghost" size="sm" (click)="keep()">{{ text('keep') }}</button>
              }
            }
          }
        </div>
      }
    }
  `,
})
export class TmSettingFieldEdit {
  readonly #settings = injectTmSettings();
  readonly #details = this.#settings.details;
  readonly #l10n = inject(TmLocalization);
  readonly #injector = inject(Injector);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** The key's name. */
  readonly key: InputSignal<string> = input.required<string>();

  /** The field's label, which names each control. */
  readonly label: InputSignal<string> = input.required<string>();

  /** The key's metadata. */
  readonly #meta = computed<TmSettingKeyMetadata>(() => this.#settings.key(this.key()));

  /** The control the key edits with. */
  protected readonly control = computed(() => tmSettingControl(this.#meta()));

  /** The working copy's entries. */
  readonly #entries = computed(() => (this.#details.model() as { readonly entries?: Readonly<Record<string, TmJson>> }).entries);

  /** The key's entry in the working copy; `undefined` for an untouched secret. */
  readonly #value = computed<TmJson | undefined>(() => this.#entries()?.[this.key()]);

  /** Whether the working copy holds the key's entry. */
  readonly #present = computed(() => {
    const entries = this.#entries();
    return entries !== undefined && this.key() in entries;
  });

  /** The key's form node; `undefined` for an untouched secret. */
  protected readonly entryNode = computed<FieldTree<unknown> | undefined>(() => (this.#present() ? this.#settings.entry<unknown>(this.key()) : undefined));

  /** Whether the node holds an error, which a text area marks. */
  protected readonly invalid = computed(() => {
    const state = this.entryNode()?.();
    return state !== undefined && state.invalid();
  });

  /** An enum's values with their labels, in the key's order. */
  protected readonly enumOptions = computed(() => {
    const meta = this.#meta();
    return (meta.enumValues ?? []).map((value) => ({ value, label: tmSettingEnumLabel(this.#l10n, meta, value) }));
  });

  /** The value the text areas last wrote, so its own write keeps the text as typed. */
  #written: TmJson | undefined = undefined;

  /** The text a list's or JSON's text area shows: the user's own text while it is theirs, else the value's. */
  protected readonly lines = linkedSignal<TmJson | undefined, string>({
    source: this.#value,
    computation: (value, previous) =>
      previous !== undefined && Object.is(value, this.#written) ? previous.value : this.control() === 'json' ? tmSettingJsonText(value) : tmSettingLinesText(value),
  });

  /** Whether a stored secret is being replaced; it ends with the edit, which ends this component. */
  readonly #replacing = signal(false);

  /** A secret's state: stored, cleared, being replaced, or not stored. */
  protected readonly secretState = computed<'set' | 'cleared' | 'replacing' | 'empty'>(() => {
    if (this.#present() && this.#value() === null) {
      return 'cleared';
    }
    if (this.#settings.isSet(this.key())()) {
      return this.#replacing() || (this.#present() && typeof this.#value() === 'string') ? 'replacing' : 'set';
    }
    return 'empty';
  });

  /** The text a secret's input shows: its replacement as typed. */
  protected readonly secretText = computed(() => {
    const value = this.#value();
    return typeof value === 'string' ? value : '';
  });

  /**
   * A string of the settings page.
   *
   * @param key - Its key under `tm.admin.settingsPage`.
   * @returns The text.
   */
  protected text(key: string): string {
    return this.#l10n.ɵtext(`tm.admin.settingsPage.${key}`)();
  }

  /**
   * Writes a list's text: the list while every line reads, else the invalid marker.
   *
   * @param text - The text area's text.
   */
  protected writeLines(text: string): void {
    this.#writeText(tmSettingParseLines(this.#meta(), text) as TmJson, text);
  }

  /**
   * Writes JSON's text: the value while it parses, else the invalid marker.
   *
   * @param text - The text area's text.
   */
  protected writeJson(text: string): void {
    this.#writeText(tmSettingParseJson(text) as TmJson, text);
  }

  /**
   * Writes a secret's replacement: the text, or the untouched secret again when it is empty.
   *
   * @param text - The password input's text.
   */
  protected writeSecret(text: string): void {
    if (text === '') {
      this.#forget();
    } else {
      this.#write(text);
    }
  }

  /** Starts replacing a stored secret: the empty password input, focused. */
  protected replace(): void {
    this.#replacing.set(true);
    afterNextRender(() => this.#element.querySelector<HTMLInputElement>('input[type="password"]')?.focus(), { injector: this.#injector });
  }

  /** Clears a stored secret: the save deletes it. */
  protected clear(): void {
    this.#replacing.set(false);
    this.#write(null);
  }

  /** Keeps the stored secret: the replacement or the clearing is dropped. */
  protected keep(): void {
    this.#replacing.set(false);
    this.#forget();
  }

  /**
   * Writes a text area's value, keeping its text as typed: the text is the
   * area's own, so a later write from outside, such as Reset to default,
   * shows its value's text even when that is the text shown before.
   *
   * @param value - The parsed value, or the invalid marker.
   * @param text - The text as typed.
   */
  #writeText(value: TmJson, text: string): void {
    this.#written = value;
    this.lines.set(text);
    this.#write(value);
    this.entryNode()?.().markAsDirty();
  }

  /**
   * Writes the key's entry into the working copy.
   *
   * @param value - The value.
   */
  #write(value: TmJson): void {
    const key = this.key();
    this.#details.update((model) => {
      const current = model as unknown as { readonly entries: Readonly<Record<string, TmJson>> };
      return { ...model, entries: { ...current.entries, [key]: value } };
    });
  }

  /** Drops a secret's entry, so the save leaves the stored one alone. */
  #forget(): void {
    const key = this.key();
    this.#written = undefined;
    this.#details.update((model) => {
      const held = (model as unknown as { readonly entries: Readonly<Record<string, TmJson>> }).entries;
      return { ...model, entries: Object.fromEntries(Object.entries(held).filter(([name]) => name !== key)) };
    });
  }
}
