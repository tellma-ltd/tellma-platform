// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  Directive,
  inject,
  input,
  type InputSignal,
  type InputSignalWithTransform,
  model,
  type ModelSignal,
  type Signal,
} from '@angular/core';
import {
  type TmLanguageMetadata,
  type TmValueDescriptor,
  TmEntities,
  TmLaunchCache,
  TmLocalization,
  ɵTmClientMetadataStore,
  ɵtmFormattingLocale,
} from '@tellma/core';
import { ɵTM_DETAILS_CONTEXT, TmFieldEdit, TmField, TmFieldGroup, TmFieldView } from '@tellma/core/details';
import { TmValue } from '@tellma/core/entity';

import { tmRegisterAdminStrings } from '../tm-admin-strings';
import {
  type TmCalendarScope,
  tmDigitsSample,
  type TmLanguageScope,
  type TmLocaleOption,
  type TmLocaleRun,
  tmNativeDigits,
  type TmRegionScope,
  tmRegionSample,
  tmRegionsInScope,
  tmZoneOffsets,
  tmZoneRuns,
} from './tm-locale-options';
import { ɵTmLocaleSelect } from './tm-locale-select';

// The five locale fields (spec 0032 §4.2): language, calendar, time zone,
// region and digits. Each offers only valid codes in edit mode, from its
// scope, with the value set's labels, so its edit options read as its view
// mode does: the kit's `tm-value` over the set's label (digits, which is no
// value set, has a view of its own). In a details layout each wraps a
// `tm-field` with a `tmFieldEdit` template; with no details page above it, it
// renders its select alone in a form field, bound through `value`, where its
// owner may disable it or give it an error. A
// nullable field lists "Tenant default (…)" first, naming the value the
// tenant gives. The server stays the authority: a value outside its set
// comes back as the field's error.

/** The template of a field whose view is the kit's own: the four value-set fields. */
const VALUE_SET_TEMPLATE = `
  @if (standalone) {
    <!-- No details page above: the select alone, in a form field of its own. -->
    <tm-locale-select
      [label]="standaloneLabel()"
      [(value)]="value"
      [options]="runs()"
      [nullLabel]="nullable() ? nullLabel() : null"
      [storedText]="storedText"
      [disabled]="disabled()"
      [error]="error()"
    />
  } @else {
    <!-- In a details layout: the record's field, editing through the select. -->
    <tm-field [path]="path()">
      <ng-template tmFieldEdit let-field let-property="property" let-label="label">
        <tm-locale-select [field]="field" [name]="label" [options]="runs()" [nullLabel]="isNullable(property) ? nullLabel() : null" [storedText]="storedText" />
      </ng-template>
    </tm-field>
  }
`;

/**
 * What every locale field shares: its inputs, its mode, its default option
 * and the facts its options read. Internal: the five fields extend it.
 */
@Directive()
export abstract class ɵTmLocaleField {
  /** The localization, whose active language and formats the options read. */
  protected readonly l10n = inject(TmLocalization);

  /** The entity registry, whose value sets label the options. */
  protected readonly entities = inject(TmEntities);

  /** The client metadata, with the offered languages and the registered calendars. */
  readonly #metadata = inject(ɵTmClientMetadataStore);

  /** The routed tenant's settings, or `undefined` outside a tenant. */
  protected readonly settings = inject(TmLaunchCache).docs.settings;

  /** The record's member, such as `PreferredLanguage`, in a details layout. */
  readonly path: InputSignal<string> = input('');

  /** The value, bound instead of `path` when no details page is above the field. */
  readonly value: ModelSignal<string | null> = model<string | null>(null);

  /** The standalone field's label; the field's own name when omitted. */
  readonly label: InputSignal<string | undefined> = input<string | undefined>(undefined);

  /** Whether the standalone field offers the default option; the record's property decides in a details layout. */
  readonly nullable: InputSignalWithTransform<boolean, unknown> = input(true, { transform: booleanAttribute });

  /** The default option's text in place of "Tenant default (…)", such as the Settings page's "Language default". */
  readonly defaultLabel: InputSignal<string | undefined> = input<string | undefined>(undefined);

  /** Whether the standalone field takes no input, such as on a frozen tenant. */
  readonly disabled: InputSignalWithTransform<boolean, unknown> = input(false, { transform: booleanAttribute });

  /** The standalone field's error, such as the server's refusal of its value, which marks it invalid; empty for none. */
  readonly error: InputSignal<string> = input('');

  /** Whether no details page is above the field, so it binds `value`. */
  protected readonly standalone: boolean = inject(ɵTM_DETAILS_CONTEXT, { optional: true }) === null;

  /** The field's options, in runs. */
  protected abstract readonly runs: Signal<readonly TmLocaleRun[]>;

  /** The text of the value the tenant gives when the field is empty, or `null` when it is unknown. */
  protected abstract readonly fallback: Signal<string | null>;

  /** The key of the standalone field's own name, under `tm.admin.locale`. */
  protected abstract readonly nameKey: string;

  /** The offered languages' metadata, in order. */
  protected readonly languages = computed<readonly TmLanguageMetadata[]>(() => this.#metadata.current()?.languages ?? []);

  /** The active language's metadata. */
  protected readonly activeLanguage = computed(() => this.languages().find((language) => language.code === this.l10n.language()));

  /** The registered calendars. */
  protected readonly registeredCalendars = computed(() => this.#metadata.current()?.calendars ?? []);

  /** The default option's text. */
  protected readonly nullLabel = computed(() => {
    const own = this.defaultLabel();
    if (own !== undefined) {
      return own;
    }
    const value = this.fallback();
    return value === null ? this.l10n.ɵtext('tm.admin.locale.tenantDefaultUnknown')() : this.l10n.ɵtext('tm.admin.locale.tenantDefault', { value })();
  });

  /** A stored value's text when the options lack it, so edit mode names it as the view does. */
  protected readonly storedText = (value: string): string => this.textOfStored(value);

  /** The standalone field's label. */
  protected readonly standaloneLabel = computed(() => this.label() ?? this.l10n.ɵtext(`tm.admin.locale.${this.nameKey}`)());

  /** Registers the strings, and loads the value sets when no details page has. */
  constructor() {
    tmRegisterAdminStrings(this.l10n);
    if (!this.entities.loaded()) {
      // A standalone field may render before any page loads the Entities chunk; its labels follow once it lands.
      this.entities.load().catch(() => undefined);
    }
  }

  /**
   * A stored value's text when the options lack it: the value itself, unless
   * the field names its values from a set.
   *
   * @param value - The stored value.
   * @returns The text.
   */
  protected textOfStored(value: string): string {
    return value;
  }

  /**
   * Whether the record's property takes no value.
   *
   * @param property - The property, from the field's edit context.
   * @returns Whether it is nullable.
   */
  protected isNullable(property: unknown): boolean {
    return typeof property === 'object' && property !== null && (property as { readonly nullable?: boolean }).nullable === true;
  }

  /**
   * A value's label in a value set, or the value itself until the set loads.
   *
   * @param set - The value set, such as `core.Region`.
   * @param value - The value.
   * @returns The label.
   */
  protected labelIn(set: string, value: string): string {
    return (this.entities.loaded() ? this.entities.enum(set)?.label(value)() : undefined) || value;
  }

  /**
   * One ungrouped run of options, each a value with its set's label.
   *
   * @param set - The value set.
   * @param values - The values, in order.
   * @returns The runs.
   */
  protected labelled(set: string, values: readonly string[]): TmLocaleRun[] {
    const options = values.map((value): TmLocaleOption => {
      const label = this.labelIn(set, value);
      return { value, label, text: label, detail: null };
    });
    return [{ key: '', label: null, options }];
  }
}

/**
 * A language field: the tenant's content languages, or every offered
 * language, each named in itself.
 *
 * @example
 * ```html
 * <tm-language-field path="PreferredLanguage" scope="offered" />
 * ```
 */
@Component({
  selector: 'tm-language-field',
  imports: [TmField, TmFieldEdit, ɵTmLocaleSelect],
  hostDirectives: [TmFieldGroup],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: VALUE_SET_TEMPLATE,
})
export class TmLanguageField extends ɵTmLocaleField {
  /** Which languages the field offers: the tenant's content languages, or every offered language. */
  readonly scope: InputSignal<TmLanguageScope> = input<TmLanguageScope>('tenant');

  /** The key of the field's own name. */
  protected readonly nameKey = 'language';

  /** The field's options. */
  protected readonly runs = computed(() => {
    const codes = this.scope() === 'tenant' ? (this.settings()?.languages.map((language) => language.code) ?? []) : this.languages().map((language) => language.code);
    return this.labelled('core.Language', codes);
  });

  /** The text of the value the tenant gives. */
  protected readonly fallback = computed(() => {
    const primary = this.settings()?.languages[0]?.code;
    return primary === undefined ? null : this.labelIn('core.Language', primary);
  });

  /**
   * A stored value's text when the options lack it: its `core.Language` label.
   *
   * @param value - The stored value.
   * @returns The label.
   */
  protected override textOfStored(value: string): string {
    return this.labelIn('core.Language', value);
  }
}

/**
 * A calendar field: the tenant's calendars, or every calendar the
 * distribution registers.
 *
 * @example
 * ```html
 * <tm-calendar-field path="PreferredCalendar" />
 * ```
 */
@Component({
  selector: 'tm-calendar-field',
  imports: [TmField, TmFieldEdit, ɵTmLocaleSelect],
  hostDirectives: [TmFieldGroup],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: VALUE_SET_TEMPLATE,
})
export class TmCalendarField extends ɵTmLocaleField {
  /** Which calendars the field offers: the tenant's, or every registered one. */
  readonly scope: InputSignal<TmCalendarScope> = input<TmCalendarScope>('tenant');

  /** The key of the field's own name. */
  protected readonly nameKey = 'calendar';

  /** The field's options. */
  protected readonly runs = computed(() => this.labelled('core.Calendar', this.scope() === 'tenant' ? (this.settings()?.calendars ?? []) : this.registeredCalendars()));

  /** The text of the value the tenant gives. */
  protected readonly fallback = computed(() => {
    const primary = this.settings()?.calendars[0];
    return primary === undefined ? null : this.labelIn('core.Calendar', primary);
  });

  /**
   * A stored value's text when the options lack it: its `core.Calendar` label.
   *
   * @param value - The stored value.
   * @returns The label.
   */
  protected override textOfStored(value: string): string {
    return this.labelIn('core.Calendar', value);
  }
}

/**
 * A time zone field: the current zones of the `core.TimeZone` set, never its
 * aliases, grouped by their first segment, each with its offset now; a zone
 * this browser does not know shows without one.
 *
 * @example
 * ```html
 * <tm-time-zone-field path="TimeZoneId" />
 * ```
 */
@Component({
  selector: 'tm-time-zone-field',
  imports: [TmField, TmFieldEdit, ɵTmLocaleSelect],
  hostDirectives: [TmFieldGroup],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: VALUE_SET_TEMPLATE,
})
export class TmTimeZoneField extends ɵTmLocaleField {
  /** The key of the field's own name. */
  protected readonly nameKey = 'timeZone';

  /** The field's options. */
  protected readonly runs = computed(() => {
    // The set's values are the current ids; its aliases map old ids to them and are never offered.
    const ids = this.entities.loaded() ? (this.entities.enum('core.TimeZone')?.values.map((value) => value.value) ?? []) : [];
    return tmZoneRuns(ids, tmZoneOffsets(this.l10n.locale(), new Date()));
  });

  /** The text of the value the tenant gives. */
  protected readonly fallback = computed(() => {
    // Plain text: messages carry no bidi control, and the select's markup isolates its text.
    return this.settings()?.timeZone ?? null;
  });

  /**
   * A stored value's text when the options lack it: its `core.TimeZone` label.
   *
   * @param value - The stored value.
   * @returns The label.
   */
  protected override textOfStored(value: string): string {
    return this.labelIn('core.TimeZone', value);
  }
}

/**
 * A region field: the regions offered with the active language, or with
 * any offered language, sorted by their names, each with a sample of the
 * numbers and dates it gives.
 *
 * @example
 * ```html
 * <tm-region-field path="PreferredRegion" scope="offered" />
 * ```
 */
@Component({
  selector: 'tm-region-field',
  imports: [TmField, TmFieldEdit, ɵTmLocaleSelect],
  hostDirectives: [TmFieldGroup],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: VALUE_SET_TEMPLATE,
})
export class TmRegionField extends ɵTmLocaleField {
  /** Which regions the field offers: the active language's, or every offered language's. */
  readonly scope: InputSignal<TmRegionScope> = input<TmRegionScope>('language');

  /** The key of the field's own name. */
  protected readonly nameKey = 'region';

  /** The field's options. */
  protected readonly runs = computed((): TmLocaleRun[] => {
    const languages = this.languages();
    const active = this.activeLanguage();
    const fallbackLanguage = languages[0];
    const today = new Date();
    const zone = this.l10n.timeZone();
    const digits = this.l10n.digits();
    const collator = new Intl.Collator(this.l10n.language());
    const options = tmRegionsInScope(this.scope(), active, languages).map((region): TmLocaleOption => {
      // The sample is in the active language when it offers the region, else in the first language that does.
      const owner = active?.regions.includes(region) ? active : languages.find((language) => language.regions.includes(region));
      const label = this.labelIn('core.Region', region);
      const detail = owner === undefined || fallbackLanguage === undefined ? null : tmRegionSample(ɵtmFormattingLocale(owner, region, digits, fallbackLanguage).locale, today, zone);
      return { value: region, label, text: label, detail };
    });
    return [{ key: '', label: null, options: options.sort((a, b) => collator.compare(a.label, b.label)) }];
  });

  /** The text of the value the tenant gives. */
  protected readonly fallback = computed(() => {
    const settings = this.settings();
    if (settings === undefined) {
      return null;
    }
    // The tenant's own region when it sets one, whatever the viewer's language, since the field may edit another
    // user's preference; else the active language's region, the formats' own default.
    const region = settings.region ?? this.activeLanguage()?.region;
    return region === undefined ? null : this.labelIn('core.Region', region);
  });

  /**
   * A stored value's text when the options lack it: its `core.Region` label.
   *
   * @param value - The stored value.
   * @returns The label.
   */
  protected override textOfStored(value: string): string {
    return this.labelIn('core.Region', value);
  }
}

/**
 * A digits field: Latin, and the native numbering system of the active
 * language or, under `offered` when it has none, of the first offered
 * language that has one. It renders nothing when no language in its scope
 * has native digits.
 *
 * @example
 * ```html
 * <tm-digits-field path="PreferredDigits" scope="offered" />
 * ```
 */
@Component({
  selector: 'tm-digits-field',
  imports: [TmField, TmFieldEdit, TmFieldView, TmValue, ɵTmLocaleSelect],
  hostDirectives: [TmFieldGroup],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (native()) {
      @if (standalone) {
        <!-- No details page above: the select alone, in a form field of its own. -->
        <tm-locale-select
          [label]="standaloneLabel()"
          [(value)]="value"
          [options]="runs()"
          [nullLabel]="nullable() ? nullLabel() : null"
          [storedText]="storedText"
          [disabled]="disabled()"
          [error]="error()"
        />
      } @else {
        <!-- In a details layout: the record's field, viewed as its option reads and edited through the select. -->
        <tm-field [path]="path()">
          <ng-template tmFieldView let-stored let-property="property">
            @if (textOf(stored); as text) {
              <span dir="auto">{{ text }}</span>
            } @else if (descriptorOf(property); as descriptor) {
              <tm-value [property]="descriptor" [value]="null" />
            }
          </ng-template>
          <ng-template tmFieldEdit let-field let-property="property" let-label="label">
            <tm-locale-select [field]="field" [name]="label" [options]="runs()" [nullLabel]="isNullable(property) ? nullLabel() : null" [storedText]="storedText" />
          </ng-template>
        </tm-field>
      }
    }
  `,
})
export class TmDigitsField extends ɵTmLocaleField {
  /** Which languages' native digits the field offers: the active language's, or the first offered language's that has them. */
  readonly scope: InputSignal<TmRegionScope> = input<TmRegionScope>('language');

  /** The key of the field's own name. */
  protected readonly nameKey = 'digits';

  /** The native numbering system offered, or `null` when no language in scope has one, which hides the field. */
  protected readonly native = computed(() => tmNativeDigits(this.scope(), this.activeLanguage(), this.languages()));

  /** Each `core.DigitStyle` value's text: its system's name and `123` written in it. */
  readonly #texts = computed(() => {
    const name = (system: string): string => `${this.l10n.ɵtext(`tm.digits.${system}`, undefined, system)()} (${tmDigitsSample(system)})`;
    const native = this.native();
    return new Map<string, string>([['Latin', name('latn')], ...(native === null ? [] : [['Native', name(native)] as [string, string]])]);
  });

  /** The field's options. */
  protected readonly runs = computed<readonly TmLocaleRun[]>(() => [
    { key: '', label: null, options: [...this.#texts()].map(([value, text]): TmLocaleOption => ({ value, label: text, text, detail: null })) },
  ]);

  /** The text of the value the tenant gives. */
  protected readonly fallback = computed(() => {
    const settings = this.settings();
    const active = this.activeLanguage();
    if (settings === undefined || active === undefined) {
      return null;
    }
    if (settings.digits !== undefined) {
      return this.#texts().get(settings.digits) ?? null;
    }
    // No tenant choice: the digits the region writes by default, as the formats resolve them.
    const region = settings.region !== undefined && active.regions.includes(settings.region) ? settings.region : active.region;
    const system = new Intl.NumberFormat(`${active.code}-${region}`).resolvedOptions().numberingSystem;
    return this.#texts().get(system === 'latn' ? 'Latin' : 'Native') ?? null;
  });

  /**
   * The field's property as a value's descriptor, for the empty view.
   *
   * @param property - The property, from the field's view context.
   * @returns The descriptor, or `null` for a navigation.
   */
  protected descriptorOf(property: unknown): TmValueDescriptor | null {
    return typeof property === 'object' && property !== null && 'type' in property ? (property as TmValueDescriptor) : null;
  }

  /**
   * A stored value's text in view mode.
   *
   * @param value - The stored value.
   * @returns The text, or `null` for none.
   */
  protected textOf(value: unknown): string | null {
    return typeof value === 'string' && value !== '' ? (this.#texts().get(value) ?? value) : null;
  }

  /**
   * A stored value's text when the options lack it, as the view names it.
   *
   * @param value - The stored value.
   * @returns The text.
   */
  protected override textOfStored(value: string): string {
    return this.textOf(value) ?? value;
  }
}
