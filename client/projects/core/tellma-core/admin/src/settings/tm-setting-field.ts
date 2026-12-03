// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { NgComponentOutlet, NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  type InputSignal,
  linkedSignal,
  signal,
  type TemplateRef,
  untracked,
  viewChild,
} from '@angular/core';
import { FormField, type FieldTree } from '@angular/forms/signals';
import { type TmId, type TmJson, type TmJsonObject, TmLocalization, type TmSettingKeyMetadata } from '@tellma/core';
import { TmBadge } from '@tellma/core-ui/badge';
import { TmButton } from '@tellma/core-ui/button';
import { TmChip, TmChipSet } from '@tellma/core-ui/chip';
import { TmIcon } from '@tellma/core-ui/icon';
import { TmInput } from '@tellma/core-ui/input';
import { TmMultiSelect } from '@tellma/core-ui/multi-select';
import { TmOption, TmSelect } from '@tellma/core-ui/select';
import { TmSkeleton } from '@tellma/core-ui/skeleton';
import { TmSwitch } from '@tellma/core-ui/switch';
import { ɵTM_DETAILS_SCOPE, ɵtmFieldEditorLoader } from '@tellma/core/details';
import { TmValue } from '@tellma/core/entity';
import Lock from 'lucide/dist/esm/icons/lock.mjs';

import { tmRegisterAdminStrings } from '../tm-admin-strings';
import { injectTmSettings } from './tm-settings-context';
import {
  tmHumanizeName,
  tmSettingControl,
  tmSettingDescriptor,
  tmSettingEnumKey,
  tmSettingEquals,
  tmSettingFallbackLabel,
  tmSettingInvalid,
  tmSettingJsonText,
  tmSettingLinesText,
  tmSettingParseJson,
  tmSettingParseLines,
  tmSettingWide,
} from './tm-settings-keys';

// One settings key as a field of a details card (spec 0032 §7.4): it joins
// the card's field grid as `tm-field` does, registers `entries.<key>` with
// the record, and draws its view and editor from the key's type. In view
// mode it is a description list's term and value box; in edit mode the
// details kit's editor, loaded on first use, around the value editor or
// one of this field's own controls: the switch, one line of text, an enum's
// options or its checked list, a text area of one value per line or of
// JSON, and a secret's password input with Replace and Clear. A key with no
// stored row shows "Default" after its label, and in edit mode a value
// that differs from the default offers "Reset to default"; both boxes are
// always reserved, so nothing moves as they come and go.

/** The JSON view's lines before it collapses. */
const JSON_LINES = 6;

/** What a field's view shows: by the key's control, and the value's form. */
type TmSettingView =
  | { readonly kind: 'value'; readonly value: unknown }
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'chips'; readonly items: readonly string[] }
  | { readonly kind: 'json'; readonly text: string; readonly long: boolean }
  | { readonly kind: 'none' };

/**
 * One settings key as a field of a details card, its view and editor drawn
 * from the key's type. The generic settings tabs render one per key, and a
 * feature's own tab body renders the keys it shows.
 *
 * @example
 * ```html
 * <tm-details-card titleKey="Acme_Settings_Numbering">
 *   <tm-setting-field key="acme.invoicing.prefix" />
 *   <tm-setting-field key="acme.invoicing.padding" />
 * </tm-details-card>
 * ```
 */
@Component({
  selector: 'tm-setting-field',
  imports: [
    FormField,
    NgComponentOutlet,
    NgTemplateOutlet,
    TmBadge,
    TmButton,
    TmChip,
    TmChipSet,
    TmIcon,
    TmInput,
    TmMultiSelect,
    TmOption,
    TmSelect,
    TmSkeleton,
    TmSwitch,
    TmValue,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-setting-field', '[class.tm-setting-field--wide]': 'wide()', '[attr.data-tm-setting]': 'key()' },
  styles: `
    /* One item of the card's grid, with the field size ladder tm-form-field uses, so both modes measure the same. */
    :host {
      display: flex;
      flex-direction: column;
      grid-column: span 1;
      min-inline-size: 0;
      font-family: var(--font-ui);
    }

    :host(.tm-setting-field--wide) {
      grid-column: 1 / -1;
    }

    /* View mode: a one-item description list, laid out as tm-form-field lays out its field. */
    .tm-setting-field__view {
      margin: 0;
    }

    .tm-setting-field__item {
      display: flex;
      flex-direction: column;
      gap: var(--field-label-gap);
    }

    .tm-setting-field__label {
      display: flex;
      align-items: baseline;
      gap: var(--space-1);
      color: var(--text-strong);
      font-size: var(--field-label-font-size);
      font-weight: var(--weight-medium);
    }

    /* The value box: the control's height and inline padding, its border transparent. */
    .tm-setting-field__box {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      box-sizing: border-box;
      min-block-size: var(--field-height);
      margin: 0;
      padding-inline: var(--field-padding-x);
      overflow: hidden;
      border: var(--border-width) solid transparent;
      color: var(--text-default);
      font-size: var(--field-font-size);
    }

    .tm-setting-field__box:focus-visible {
      outline: var(--focus-ring-width) solid transparent;
      box-shadow: var(--focus-ring);
    }

    .tm-setting-field__value {
      flex: 1 1 auto;
      min-inline-size: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    /* JSON: monospace, left to right, six lines until shown in full. */
    .tm-setting-field__json {
      flex: 1 1 auto;
      min-inline-size: 0;
      margin: 0;
      padding-block: var(--field-padding-y);
      overflow: auto;
      font-family: var(--font-mono);
      line-height: var(--leading-ui);
      white-space: pre;
    }

    .tm-setting-field__json--collapsed {
      max-block-size: calc(${JSON_LINES}lh + 2 * var(--field-padding-y));
      overflow: hidden;
    }

    .tm-setting-field__chips {
      flex: 1 1 auto;
      min-inline-size: 0;
      padding-block: var(--space-1);
    }

    .tm-setting-field__lock {
      --icon-size: var(--icon-size-xs);

      flex: none;
      color: var(--text-secondary);
    }

    .tm-setting-field__hint {
      margin: 0;
      color: var(--text-secondary);
      font-size: var(--field-hint-font-size);
      line-height: var(--leading-snug);
    }

    /* The Default chip's box: always reserved, painted only for a key at its default. */
    .tm-setting-field__default {
      visibility: hidden;
    }

    .tm-setting-field__default--shown {
      visibility: visible;
    }

    /* The reset row's box: always reserved, its button shown only for a value off its default. */
    .tm-setting-field__reset {
      display: flex;
      align-items: center;
      min-block-size: var(--control-height-sm, 28px);
    }

    .tm-setting-field__reset-button {
      visibility: hidden;
    }

    .tm-setting-field__reset-button--shown {
      visibility: visible;
    }

    /* A secret's controls: its state, then Replace and Clear or Keep current, on one line. */
    .tm-setting-field__secret {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
    }

    .tm-setting-field__secret-input {
      flex: 1 1 12rem;
      min-inline-size: 0;
    }

    .tm-setting-field__mono {
      font-family: var(--font-mono);
    }

    /* The edit side's failed load: the message in the error colour, then Try again. */
    .tm-setting-field__failed {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      margin: 0;
      color: var(--error);
      font-size: var(--field-hint-font-size);
    }
  `,
  template: `
    @if (loading()) {
      <!-- Loading with nothing held: the label and a skeleton in the value box. -->
      <dl class="tm-setting-field__view">
        <div class="tm-setting-field__item">
          <dt class="tm-setting-field__label">{{ label() }}</dt>
          <dd class="tm-setting-field__box"><tm-skeleton class="tm-setting-field__value" width="60%" /></dd>
        </div>
      </dl>
    } @else if (editing() && editor(); as component) {
      <!-- Edit mode: the kit's editor, around the value editor or this field's own control. -->
      <ng-container *ngComponentOutlet="component; inputs: editorInputs()" />
    } @else {
      <!-- View mode, a read-only key in edit mode with its lock, and edit mode until the editor loads. -->
      <dl class="tm-setting-field__view">
        <div class="tm-setting-field__item">
          <dt class="tm-setting-field__label">
            {{ label() }}
            <ng-container [ngTemplateOutlet]="defaultChip" />
          </dt>
          <dd class="tm-setting-field__box" tabindex="-1">
            @switch (view().kind) {
              @case ('value') {
                <tm-value class="tm-setting-field__value" [property]="descriptor()" [value]="viewValue()" />
              }
              @case ('text') {
                <span class="tm-setting-field__value">{{ viewText() }}</span>
              }
              @case ('chips') {
                <tm-chip-set class="tm-setting-field__chips" [ariaLabel]="label()">
                  @for (item of viewChips(); track $index) {
                    <tm-chip [label]="item" />
                  }
                </tm-chip-set>
              }
              @case ('json') {
                <pre class="tm-setting-field__json" dir="ltr" [class.tm-setting-field__json--collapsed]="viewJsonLong() && !expanded()">{{ viewText() }}</pre>
              }
              @default {
                <tm-value class="tm-setting-field__value" [property]="descriptor()" [value]="null" />
              }
            }
            @if (locked()) {
              <tm-icon class="tm-setting-field__lock" [svg]="lockIcon" [label]="text('tm.details.readOnly')" />
            }
          </dd>
          @if (hint()) {
            <dd class="tm-setting-field__hint">{{ hint() }}</dd>
          }
          @if (viewJsonLong()) {
            <!-- Long JSON: shown in six lines until the user asks for all of it. -->
            <dd class="tm-setting-field__hint">
              <button tmButton type="button" variant="ghost" size="sm" [attr.aria-expanded]="expanded()" (click)="expanded.set(!expanded())">
                {{ text(expanded() ? 'tm.admin.settingsPage.showLess' : 'tm.admin.settingsPage.showAll') }}
              </button>
            </dd>
          }
          @if (editorFailed() && editing()) {
            <!-- The edit side failed to load: say so, and offer the load again. -->
            <dd class="tm-setting-field__failed">
              <span>{{ text('tm.details.editorFailed') }}</span>
              <button tmButton type="button" variant="ghost" size="sm" (click)="loadEditor()">{{ text('tm.details.retry') }}</button>
            </dd>
          }
        </div>
      </dl>
    }

    <!-- The reset row, reserved in both modes; its button shows in edit mode for a value off its default. -->
    <div class="tm-setting-field__reset">
      <button
        tmButton
        class="tm-setting-field__reset-button"
        [class.tm-setting-field__reset-button--shown]="resettable()"
        type="button"
        variant="ghost"
        size="sm"
        [attr.aria-hidden]="resettable() ? null : 'true'"
        [attr.tabindex]="resettable() ? null : -1"
        [attr.aria-label]="text('tm.admin.settingsPage.resetLabel', { label: label() })"
        (click)="reset()"
      >
        {{ text('tm.admin.settingsPage.reset') }}
      </button>
    </div>

    <!-- The Default chip, after the label in both modes; its box is always reserved. -->
    <ng-template #defaultChip>
      <tm-badge
        class="tm-setting-field__default"
        [class.tm-setting-field__default--shown]="atDefault()"
        tone="neutral"
        [attr.aria-hidden]="atDefault() ? null : 'true'"
        >{{ text('tm.admin.settingsPage.default') }}</tm-badge
      >
    </ng-template>

    <!-- This field's own controls, in the kit's labelled group. -->
    <ng-template #custom>
      @let node = entryNode();
      @switch (control()) {
        @case ('bool') {
          @if (node) {
            <tm-switch [formField]="$any(node)" [aria-label]="label()" />
          }
        }
        @case ('text') {
          @if (node) {
            <input tmInput [formField]="$any(node)" [attr.aria-label]="label()" />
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
          <textarea
            tmInput
            class="tm-setting-field__mono"
            rows="6"
            dir="ltr"
            [attr.aria-label]="label()"
            [value]="lines()"
            [readonly]="!editing()"
            [invalid]="invalid()"
            (valueChange)="writeLines($event)"
          ></textarea>
        }
        @case ('json') {
          <textarea
            tmInput
            class="tm-setting-field__mono"
            rows="6"
            dir="ltr"
            [attr.aria-label]="label()"
            [value]="lines()"
            [readonly]="!editing()"
            [invalid]="invalid()"
            (valueChange)="writeJson($event)"
          ></textarea>
        }
        @case ('secret') {
          <div class="tm-setting-field__secret">
            @switch (secretState()) {
              @case ('set') {
                <!-- Stored: say so, and offer Replace and Clear. -->
                <span>{{ text('tm.admin.settingsPage.set') }}</span>
                <button tmButton type="button" variant="secondary" size="sm" (click)="replace()">{{ text('tm.admin.settingsPage.replace') }}</button>
                <button tmButton type="button" variant="ghost" size="sm" (click)="clear()">{{ text('tm.admin.settingsPage.clear') }}</button>
              }
              @case ('cleared') {
                <!-- Cleared: the save deletes it; Keep current takes the stored one back. -->
                <span>{{ text('tm.admin.settingsPage.cleared') }}</span>
                <button tmButton type="button" variant="ghost" size="sm" (click)="keep()">{{ text('tm.admin.settingsPage.keep') }}</button>
              }
              @default {
                <!-- Not stored, or being replaced: an empty password input. -->
                <input
                  #secretInput
                  tmInput
                  class="tm-setting-field__secret-input"
                  type="password"
                  autocomplete="new-password"
                  [attr.aria-label]="label()"
                  [value]="secretText()"
                  (valueChange)="writeSecret($event)"
                />
                @if (secretState() === 'replacing') {
                  <button tmButton type="button" variant="ghost" size="sm" (click)="keep()">{{ text('tm.admin.settingsPage.keep') }}</button>
                }
              }
            }
          </div>
        }
      }
    </ng-template>
  `,
})
export class TmSettingField {
  readonly #settings = injectTmSettings();
  readonly #details = this.#settings.details;
  readonly #l10n = inject(TmLocalization);
  readonly #injector = inject(Injector);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** The card or tab around the field. */
  readonly #scope = inject(ɵTM_DETAILS_SCOPE, { optional: true });

  /** The key's name, such as `acme.invoicing.prefix`. */
  readonly key: InputSignal<string> = input.required<string>();

  /** The label's key; the key's own label when omitted. */
  readonly labelKey: InputSignal<string | undefined> = input<string | undefined>(undefined);

  /** The help text's key; the key's description when omitted. */
  readonly hintKey: InputSignal<string | undefined> = input<string | undefined>(undefined);

  /** The grid columns the field takes: 2 for JSON and lists of text or numbers when omitted, else 1. */
  readonly span: InputSignal<1 | 2 | undefined> = input<1 | 2 | undefined>(undefined);

  /** The glyph of a read-only key in edit mode. */
  protected readonly lockIcon = Lock;

  /** The key's metadata. */
  readonly #meta = computed<TmSettingKeyMetadata>(() => this.#settings.key(this.key()));

  /** The type facts the view and the value editor take. */
  protected readonly descriptor = computed(() => tmSettingDescriptor(this.#meta()));

  /** The control the key edits with. */
  protected readonly control = computed(() => tmSettingControl(this.#meta()));

  /** Whether the field takes two grid columns. */
  protected readonly wide = computed(() => (this.span() ?? (tmSettingWide(this.#meta()) ? 2 : 1)) === 2);

  /** The label: the layout's key, else the key's, else its name's last segment humanized. */
  protected readonly label = computed(() => {
    const meta = this.#meta();
    return this.#l10n.ɵtext(this.labelKey() ?? meta.labelKey, undefined, tmSettingFallbackLabel(meta))();
  });

  /** The help text under the field, or empty. */
  protected readonly hint = computed(() => {
    const key = this.hintKey() ?? this.#meta().descriptionKey;
    return key === undefined ? '' : this.#l10n.ɵtext(key, undefined, '')();
  });

  /** Whether the record loads with nothing held. */
  protected readonly loading = computed(() => this.#details.status() === 'loading' && this.#details.entity() === undefined);

  /** Whether the key takes input: edit mode, and the user may save its category. */
  protected readonly editing = computed(() => this.#settings.editable(this.#meta().category)());

  /** Whether the key shows its lock: edit mode, and the user may not save its category. */
  protected readonly locked = computed(() => this.#details.mode() !== 'view' && !this.editing());

  /** The key's entry in the working copy; `undefined` for an untouched secret. */
  readonly #value = computed<TmJson | undefined>(() => (this.#details.model() as { readonly entries?: Readonly<Record<string, TmJson>> }).entries?.[this.key()]);

  /** Whether the working copy holds the key's entry. */
  readonly #present = computed(() => {
    const entries = (this.#details.model() as { readonly entries?: Readonly<Record<string, TmJson>> }).entries;
    return entries !== undefined && this.key() in entries;
  });

  /** The key's form node; `undefined` for an untouched secret. */
  protected readonly entryNode = computed<FieldTree<unknown> | undefined>(() => (this.#present() ? this.#settings.entry<unknown>(this.key()) : undefined));

  /** Whether the key has a stored row. */
  readonly #isSet = computed(() => this.#settings.isSet(this.key())());

  /** Whether the Default chip shows: no stored row in view mode; a value at its default, or an untouched secret, in edit mode. */
  protected readonly atDefault = computed(() => {
    const meta = this.#meta();
    if (this.#details.mode() === 'view' || meta.visibility === 'Secret') {
      return !this.#isSet() && !(meta.visibility === 'Secret' && this.#present());
    }
    return tmSettingEquals(meta, this.#value(), meta.defaultJson);
  });

  /** Whether Reset to default shows: a value that takes input and differs from the default; a secret clears instead. */
  protected readonly resettable = computed(() => {
    const meta = this.#meta();
    return this.editing() && meta.visibility !== 'Secret' && this.#present() && !tmSettingEquals(meta, this.#value(), meta.defaultJson);
  });

  /** Whether the node holds an error the field shows. */
  protected readonly invalid = computed(() => {
    const state = this.entryNode()?.();
    return state !== undefined && state.invalid();
  });

  /** Whether JSON in view mode shows all its lines. */
  protected readonly expanded = signal(false);

  /** What the view shows. */
  protected readonly view = computed<TmSettingView>(() => this.#viewOf(this.#meta(), this.#value()));

  /** The view's value, for `tm-value`: a reference's related row, else its id. */
  protected readonly viewValue = computed(() => {
    const view = this.view();
    return view.kind === 'value' ? view.value : null;
  });

  /** The view's text. */
  protected readonly viewText = computed(() => {
    const view = this.view();
    return view.kind === 'text' || view.kind === 'json' ? view.text : '';
  });

  /** The view's chips. */
  protected readonly viewChips = computed(() => {
    const view = this.view();
    return view.kind === 'chips' ? view.items : [];
  });

  /** Whether the view's JSON runs past six lines. */
  protected readonly viewJsonLong = computed(() => {
    const view = this.view();
    return view.kind === 'json' && view.long && this.#details.mode() === 'view';
  });

  /** An enum's values with their labels, in the key's order. */
  protected readonly enumOptions = computed(() => {
    const meta = this.#meta();
    return (meta.enumValues ?? []).map((value) => ({ value, label: this.#enumLabel(meta, value) }));
  });

  /** The value the text areas last wrote, so its own write keeps the text as typed. */
  #written: TmJson | undefined = undefined;

  /** The text a list's or JSON's text area shows: the user's own text while it is theirs, else the value's. */
  protected readonly lines = linkedSignal<TmJson | undefined, string>({
    source: this.#value,
    computation: (value, previous) =>
      previous !== undefined && Object.is(value, this.#written) ? previous.value : this.control() === 'json' ? tmSettingJsonText(value) : tmSettingLinesText(value),
  });

  /** Whether a stored secret is being replaced. */
  readonly #replacing = signal(false);

  /** A secret's state: stored, cleared, being replaced, or not stored. */
  protected readonly secretState = computed<'set' | 'cleared' | 'replacing' | 'empty'>(() => {
    if (this.#present() && this.#value() === null) {
      return 'cleared';
    }
    if (this.#isSet()) {
      return this.#replacing() || (this.#present() && typeof this.#value() === 'string') ? 'replacing' : 'set';
    }
    return 'empty';
  });

  /** The text a secret's input shows: its replacement as typed. */
  protected readonly secretText = computed(() => {
    const value = this.#value();
    return typeof value === 'string' ? value : '';
  });

  /** This field's own controls. */
  private readonly custom = viewChild.required<TemplateRef<unknown>>('custom');

  /** The Default chip, which the editor puts after its label. */
  private readonly defaultChip = viewChild.required<TemplateRef<unknown>>('defaultChip');

  /** The editor's component, once any field has loaded it. */
  protected readonly editor = ɵtmFieldEditorLoader.loaded.asReadonly();

  /** Whether the edit side failed to load while the key takes input. */
  protected readonly editorFailed = signal(false);

  /** The editor's inputs, rebuilt when the key or its node changes. */
  protected readonly editorInputs = computed(() => {
    const node = this.entryNode();
    const control = this.control();
    return {
      cell: { label: this.label, json: null, edits: this.descriptor() },
      editing: {
        // An untouched secret has no node: the entries stand in for it, and its own control writes the value.
        node: node ?? (this.#details.form as unknown as { readonly entries: FieldTree<unknown> }).entries,
        hint: this.hint,
        template: computed(() => (control === 'value' ? null : this.custom())),
        filter: signal<string | null>(null).asReadonly(),
        offerCreate: signal(false).asReadonly(),
        creating: signal(false).asReadonly(),
        labelExtra: computed(() => this.defaultChip()),
      },
    };
  });

  /** Registers the field and its error, loads the edit side, and ends a replacement when the edit ends. */
  constructor() {
    tmRegisterAdminStrings(this.#l10n);

    // --- The field registers under `entries.<key>`, a secret marked so its value never reaches the page context ---
    effect((onCleanup) => {
      const key = this.key();
      const meta = this.#meta();
      untracked(() => {
        const lifetime = Injector.create({ providers: [], parent: this.#injector });
        const life = lifetime.get(DestroyRef);
        this.#details.registerField(
          `entries.${key}`,
          { labelKey: this.labelKey() ?? meta.labelKey, label: this.label, editable: this.editing, secret: meta.visibility === 'Secret', focus: () => this.#focus() },
          life,
        );
        // An error shows once its field is touched or dirty, and only while the record is edited.
        const shows = computed(() => {
          const state = this.entryNode()?.();
          return this.#details.mode() !== 'view' && state !== undefined && state.invalid() && (state.touched() || state.dirty());
        });
        this.#scope?.hold(shows, life);
        onCleanup(() => lifetime.destroy());
      });
    });

    // --- The edit side loads once the record may be edited, so Edit finds it ready ---
    effect(() => {
      const editable = this.#details.can.edit();
      const mode = this.#details.mode();
      if ((editable || mode !== 'view') && this.editor() === null) {
        untracked(() => void this.loadEditor());
      }
    });

    // --- A replacement ends with the edit, and JSON collapses again ---
    effect(() => {
      if (this.#details.mode() === 'view') {
        untracked(() => {
          this.#replacing.set(false);
          this.expanded.set(false);
        });
      }
    });
  }

  /**
   * A string in the active language.
   *
   * @param key - Its full key.
   * @param params - Its arguments.
   * @returns The text.
   */
  protected text(key: string, params?: Readonly<Record<string, unknown>>): string {
    return this.#l10n.ɵtext(key, params)();
  }

  /** Loads the edit side, or again after a failed load. */
  protected loadEditor(): void {
    ɵtmFieldEditorLoader.load().then(
      (component) => {
        this.editorFailed.set(false);
        ɵtmFieldEditorLoader.loaded.set(component);
      },
      () => this.editorFailed.set(untracked(this.#details.mode) !== 'view'),
    );
  }

  /** Writes the key's default: Reset to default. */
  protected reset(): void {
    const meta = this.#meta();
    this.#write(structuredClone(meta.defaultJson));
    this.entryNode()?.().markAsTouched();
  }

  /**
   * Writes a list's text: the list while every line reads, else the invalid marker.
   *
   * @param text - The text area's text.
   */
  protected writeLines(text: string): void {
    this.#writeText(tmSettingParseLines(this.#meta(), text) as TmJson);
  }

  /**
   * Writes JSON's text: the value while it parses, else the invalid marker.
   *
   * @param text - The text area's text.
   */
  protected writeJson(text: string): void {
    this.#writeText(tmSettingParseJson(text) as TmJson);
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
   * Writes a text area's value, keeping its text as typed.
   *
   * @param value - The parsed value, or the invalid marker.
   */
  #writeText(value: TmJson): void {
    this.#written = value;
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

  /** Focuses the field: opens its tab, expands its card, then focuses its control or its value box. */
  #focus(): void {
    this.#scope?.reveal();
    afterNextRender(
      () => {
        const control = this.#element.querySelector<HTMLElement>(
          'input:not([type="hidden"]), textarea, select, [role="combobox"], [role="switch"], button:not([disabled]):not(.tm-setting-field__reset-button)',
        );
        (control ?? this.#element.querySelector<HTMLElement>('.tm-setting-field__box'))?.focus();
      },
      { injector: this.#injector },
    );
  }

  /**
   * An enum value's label: its key in the string pack, else the value humanized.
   *
   * @param meta - The key.
   * @param value - The value.
   * @returns The label.
   */
  #enumLabel(meta: TmSettingKeyMetadata, value: string): string {
    return meta.enumType === undefined ? tmHumanizeName(value) : this.#l10n.ɵtext(tmSettingEnumKey(meta.enumType, value), undefined, tmHumanizeName(value))();
  }

  /**
   * What the view shows for a value.
   *
   * @param meta - The key.
   * @param value - The value.
   * @returns The view.
   */
  #viewOf(meta: TmSettingKeyMetadata, value: TmJson | undefined): TmSettingView {
    const control = tmSettingControl(meta);
    // --- A secret: whether one is stored, never its value ---
    if (control === 'secret') {
      return { kind: 'text', text: this.text(this.#isSet() ? 'tm.admin.settingsPage.set' : 'tm.admin.settingsPage.notSet') };
    }
    if (value === null || value === undefined || tmSettingInvalid(value)) {
      return { kind: 'none' };
    }
    switch (control) {
      case 'enum':
        return { kind: 'text', text: this.#enumLabel(meta, String(value)) };
      case 'enums': {
        // The labels joined as the active language joins a list.
        const labels = (Array.isArray(value) ? value : []).map((item) => this.#enumLabel(meta, String(item)));
        return labels.length === 0 ? { kind: 'none' } : { kind: 'text', text: new Intl.ListFormat(this.#l10n.locale(), { type: 'conjunction' }).format(labels) };
      }
      case 'lines': {
        const items = (Array.isArray(value) ? value : []).map((item) => String(item));
        return items.length === 0 ? { kind: 'none' } : { kind: 'chips', items };
      }
      case 'json': {
        const text = tmSettingJsonText(value);
        return { kind: 'json', text, long: text.split('\n').length > JSON_LINES };
      }
      default:
        return { kind: 'value', value: this.#related(meta, value) };
    }
  }

  /**
   * A reference's related rows in place of its ids, where the read returned them.
   *
   * @param meta - The key.
   * @param value - The value.
   * @returns The value, each id a related row where one is held.
   */
  #related(meta: TmSettingKeyMetadata, value: TmJson): unknown {
    const target = meta.references;
    if (target === undefined) {
      return value;
    }
    const row = (id: TmJson): TmJsonObject | TmJson => this.#details.related.get(target, id as TmId) ?? id;
    return Array.isArray(value) ? value.map(row) : row(value);
  }
}
