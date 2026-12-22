// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { NgComponentOutlet } from '@angular/common';
import type { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { ChangeDetectionStrategy, Component, Injector, input, signal, type Type } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { TmEntitiesChunk, TmJsonObject } from '@tellma/core';
import { TmDetailsKit } from '@tellma/core/details';
import { type TmFakeDetails, TmFieldHarness, tmFakeDetails, tmTestEntities } from '@tellma/core-testing';
import { TmFormFieldHarness, TmSelectHarness } from '@tellma/core-ui-testing';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../../src/routes/tm-app.testing.util';
import { TmCalendarField, TmDigitsField, TmLanguageField, TmRegionField, TmTimeZoneField } from './tm-locale-fields';

// The five locale fields over the recorded user model and value sets, in a
// warm tenant 17 whose content languages are English and Arabic: each
// field's view reads as its value set's label, and its edit options are its
// scope's codes under those labels, the default option first when the
// property is nullable; the zones come from core.TimeZone, grouped by their
// first segment, with an offset unless the browser does not know the zone;
// the regions carry a sample; the digits field hides when no language in
// its scope has native digits; and each field also stands alone, bound
// through `value`.

/** A user as `users/get` returns it, with a value in each locale member. */
const USER: TmJsonObject = {
  id: 7,
  name1: 'Huda',
  kind: 'Individual',
  state: 'Joined',
  isActive: true,
  preferredLanguage: 'ar',
  preferredCalendar: 'gc',
  preferredTimeZone: 'Asia/Riyadh',
  preferredRegion: 'SA',
  preferredDigits: 'Native',
  createdAt: '2026-11-01T08:00:00.0000000+00:00',
  createdById: 1,
  modifiedAt: '2026-11-02T08:00:00.0000000+00:00',
  modifiedById: 1,
};

/** "123" in Arabic-Indic digits. */
const ARABIC_123 = '\u0661\u0662\u0663';

/** The five fields in a user's layout, the digits field over every offered language. */
@Component({
  selector: 'tm-test-locale-layout',
  imports: [TmDetailsKit, TmLanguageField, TmCalendarField, TmTimeZoneField, TmRegionField, TmDigitsField],
  template: `
    <tm-details-card>
      <tm-language-field path="PreferredLanguage" />
      <tm-calendar-field path="PreferredCalendar" />
      <tm-time-zone-field path="PreferredTimeZone" />
      <tm-region-field path="PreferredRegion" />
      <tm-digits-field path="PreferredDigits" scope="offered" />
    </tm-details-card>
  `,
})
class TmTestLocaleLayout {}

/** The region and digits fields over every offered language. */
@Component({
  selector: 'tm-test-offered-layout',
  imports: [TmDetailsKit, TmRegionField, TmDigitsField],
  template: `
    <tm-details-card>
      <tm-region-field path="PreferredRegion" scope="offered" />
      <tm-digits-field path="PreferredDigits" />
    </tm-details-card>
  `,
})
class TmTestOfferedLayout {}

/** The language and calendar fields under their wider scopes. */
@Component({
  selector: 'tm-test-scopes-layout',
  imports: [TmDetailsKit, TmLanguageField, TmCalendarField],
  template: `
    <tm-details-card>
      <tm-language-field path="PreferredLanguage" scope="offered" />
      <tm-calendar-field path="PreferredCalendar" scope="registered" />
    </tm-details-card>
  `,
})
class TmTestScopesLayout {}

/** Renders a layout in a details record's injector, as the page's frame does. */
@Component({
  selector: 'tm-test-locale-host',
  imports: [NgComponentOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ng-container *ngComponentOutlet="layout(); injector: injector()" />`,
})
class TmTestLocaleHost {
  /** The layout. */
  readonly layout = input.required<Type<unknown>>();

  /** The record's injector. */
  readonly injector = input.required<Injector>();
}

/** The five fields standing alone, bound through `value`; the calendar takes no default. */
@Component({
  selector: 'tm-test-standalone-fields',
  imports: [TmLanguageField, TmCalendarField, TmTimeZoneField, TmRegionField, TmDigitsField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <tm-language-field class="language" [(value)]="language" />
    <tm-calendar-field class="calendar" [(value)]="calendar" [nullable]="false" />
    <tm-time-zone-field class="zone" [(value)]="zone" label="Zone" />
    <tm-region-field class="region" [(value)]="region" />
    <tm-digits-field class="digits" [(value)]="digits" scope="offered" defaultLabel="Language default" />
  `,
})
class TmTestStandaloneFields {
  /** The language. */
  readonly language = signal<string | null>('en');

  /** The calendar. */
  readonly calendar = signal<string | null>('gc');

  /** The time zone. */
  readonly zone = signal<string | null>(null);

  /** The region. */
  readonly region = signal<string | null>(null);

  /** The digits. */
  readonly digits = signal<string | null>(null);
}

/** What a spec drives once a layout renders. */
interface TmTestRendered {
  /** The rig. */
  readonly rig: TmEntityRig;
  /** The fake details context. */
  readonly details: TmFakeDetails<TmJsonObject>;
  /** The fixture. */
  readonly fixture: ComponentFixture<TmTestLocaleHost>;
  /** The fixture's harness loader. */
  readonly loader: HarnessLoader;
}

/**
 * Renders a layout over the user, in a tenant with English and Arabic.
 *
 * @param layout - The layout.
 * @param options - The rig's options beyond the two content languages.
 * @returns What the spec drives.
 */
async function render(layout: Type<unknown>, options: TmEntityRigOptions = {}): Promise<TmTestRendered> {
  const rig = await tmEntityRig({ languages: 2, ...options });
  const details = TestBed.runInInjectionContext(() =>
    tmFakeDetails<TmJsonObject>({ entity: 'core.User', record: { entity: USER, related: {}, extras: { permissions: [] } } }),
  );
  const fixture = TestBed.createComponent(TmTestLocaleHost);
  fixture.componentRef.setInput('layout', layout);
  fixture.componentRef.setInput('injector', Injector.create({ providers: details.providers, parent: TestBed.inject(Injector) }));
  await tmSettle();
  return { rig, details, fixture, loader: TestbedHarnessEnvironment.loader(fixture) };
}

/**
 * Switches a rendered layout to edit mode and waits for its selects.
 *
 * @param rendered - The rendering.
 */
async function edit(rendered: TmTestRendered): Promise<void> {
  rendered.details.edit();
  await tmSettleUntil(() => rendered.fixture.nativeElement.querySelector('tm-locale-select tm-select') !== null, 'the edit controls load');
  await tmSettle();
}

/**
 * The select inside a field's cell or a standalone field's host.
 *
 * @param loader - The fixture's loader.
 * @param selector - The cell's or host's selector.
 * @returns The select's harness.
 */
async function selectIn(loader: HarnessLoader, selector: string): Promise<TmSelectHarness> {
  return (await loader.getChildLoader(selector)).getHarness(TmSelectHarness);
}

/**
 * The texts of a select's options, in order.
 *
 * @param select - The select.
 * @returns The texts.
 */
async function optionTexts(select: TmSelectHarness): Promise<string[]> {
  const texts = await Promise.all((await select.getOptions()).map((option) => option.getText()));
  await select.close();
  return texts;
}

/**
 * A value set's label of a value, as the registry gives it.
 *
 * @param rig - The rig.
 * @param set - The value set.
 * @param value - The value.
 * @returns The label.
 */
function labelOf(rig: TmEntityRig, set: string, value: string): string {
  return rig.entities.enum(set)!.label(value)();
}

/**
 * The open panel's rows, each its text and its muted detail.
 *
 * @returns The rows, in order.
 */
function panelRows(): { text: string; detail: string | null }[] {
  return [...document.querySelectorAll<HTMLElement>('.tm-option__row')].map((row) => {
    const text = row.querySelector('.tm-locale-select__row > span:first-child') ?? row.querySelector('.tm-option__content > span');
    return {
      text: text?.textContent?.trim() ?? '',
      detail: row.querySelector('.tm-locale-select__detail')?.textContent?.trim() ?? null,
    };
  });
}

describe('the locale fields', () => {
  // The fields' edit side loads once, so a test that waits for the edit controls does not time its cold load.
  beforeAll(async () => {
    await import('@tellma/core/entity-editing');
  }, 60_000);

  describe('in a details layout', () => {
    it("view each value as its value set's label, and the digits as their system's name and sample", async () => {
      const { rig, loader } = await render(TmTestLocaleLayout);
      const text = async (path: string): Promise<string | null> => (await loader.getHarness(TmFieldHarness.with({ path }))).getValueText();

      expect(await text('PreferredLanguage')).toBe('العربية');
      expect(await text('PreferredCalendar')).toBe(labelOf(rig, 'core.Calendar', 'gc'));
      expect(await text('PreferredTimeZone')).toBe('Asia/Riyadh');
      expect(await text('PreferredRegion')).toBe(labelOf(rig, 'core.Region', 'SA'));
      expect(await text('PreferredDigits')).toBe(`Arabic-Indic (${ARABIC_123})`);
    });

    it("name each select by its field's label, which the group around it carries too", async () => {
      const rendered = await render(TmTestLocaleLayout);
      await edit(rendered);
      const host = rendered.fixture.nativeElement as HTMLElement;
      for (const path of ['PreferredLanguage', 'PreferredCalendar', 'PreferredTimeZone', 'PreferredRegion', 'PreferredDigits']) {
        const cell = host.querySelector(`[data-tm-field="${path}"]`)!;
        const group = cell.querySelector('[role="group"]')!;
        const label = document.getElementById(group.getAttribute('aria-labelledby')!)!.textContent!.trim();
        expect(label).not.toBe('');
        expect(cell.querySelector('[role="combobox"]')!.getAttribute('aria-label')).toBe(label);
      }
    });

    it("offer the tenant's languages and calendars under their labels, after the tenant's default", async () => {
      const rendered = await render(TmTestLocaleLayout);
      await edit(rendered);
      const gregorian = labelOf(rendered.rig, 'core.Calendar', 'gc');

      expect(await optionTexts(await selectIn(rendered.loader, '[data-tm-field="PreferredLanguage"]'))).toEqual([
        'Tenant default (English)',
        'English',
        'العربية',
      ]);
      expect(await optionTexts(await selectIn(rendered.loader, '[data-tm-field="PreferredCalendar"]'))).toEqual([`Tenant default (${gregorian})`, gregorian]);
    });

    it("offer core.TimeZone's zones grouped by their first segment, each with its offset, and an unknown zone with none", async () => {
      // The recorded set, with a zone no browser knows.
      const { chunk } = tmTestEntities();
      const zones = (chunk as unknown as { enums: { name: string; values: { value: string; label: string }[] }[] }).enums.find((set) => set.name === 'core.TimeZone')!;
      zones.values.push({ value: 'Mars/Olympus_Mons', label: 'Mars/Olympus_Mons' });
      const rendered = await render(TmTestLocaleLayout, { chunk: chunk as TmEntitiesChunk });
      await edit(rendered);
      const select = await selectIn(rendered.loader, '[data-tm-field="PreferredTimeZone"]');
      const groups = await Promise.all((await select.getGroups()).map((group) => group.getLabel()));
      const rows = panelRows();
      await select.close();

      // The default, then UTC, which has no segment, then the groups in the set's order.
      expect(rows.slice(0, 2).map((row) => row.text)).toEqual(['Tenant default (Asia/Riyadh)', 'UTC']);
      expect(rows[0]!.detail).toBeNull();
      // ICU writes UTC's long offset as GMT, or as GMT+00:00 in some versions.
      expect(rows[1]!.detail).toMatch(/^GMT(\+00:00)?$/);
      expect(groups).toEqual([...new Set(zones.values.map((zone) => zone.value).filter((id) => id.includes('/')).map((id) => id.split('/')[0]))]);
      expect(rows.find((row) => row.text === 'Asia/Riyadh')?.detail).toBe('GMT+03:00');
      expect(rows.find((row) => row.text === 'America/Argentina/Buenos_Aires')).toBeDefined();
      expect(rows.find((row) => row.text === 'Mars/Olympus_Mons')).toEqual(expect.objectContaining({ detail: null }));
      expect(rows.some((row) => row.text === 'Asia/Calcutta')).toBe(false);
    });

    it("offer the active language's regions sorted by their labels, each with a sample", async () => {
      const rendered = await render(TmTestLocaleLayout);
      await edit(rendered);
      const select = await selectIn(rendered.loader, '[data-tm-field="PreferredRegion"]');
      await select.open();
      const rows = panelRows();
      await select.close();
      const labels = ['US', 'GB'].map((region) => labelOf(rendered.rig, 'core.Region', region)).sort((a, b) => a.localeCompare(b, 'en'));

      // The stored region, which English does not offer, stays an option of its own, first, named as the view names it.
      const saudi = labelOf(rendered.rig, 'core.Region', 'SA');
      expect(rows.map((row) => row.text)).toEqual([`Tenant default (${labelOf(rendered.rig, 'core.Region', 'US')})`, saudi, ...labels]);
      for (const row of rows.slice(2)) {
        expect(row.detail).toMatch(/^\S+ · \S+$/);
      }
    });

    it("offer every offered language's regions under the offered scope, and hide the digits when the active language has no native ones", async () => {
      const rendered = await render(TmTestOfferedLayout);
      await edit(rendered);
      const select = await selectIn(rendered.loader, '[data-tm-field="PreferredRegion"]');
      await select.open();
      const rows = panelRows();
      await select.close();

      expect(rows.slice(1).map((row) => row.text).sort()).toEqual(['US', 'GB', 'SA', 'AE'].map((region) => labelOf(rendered.rig, 'core.Region', region)).sort());
      expect(rendered.fixture.nativeElement.querySelector('tm-digits-field')!.childElementCount).toBe(0);
    });

    it("write each region's sample in the locale the region gives with its language", async () => {
      const rendered = await render(TmTestOfferedLayout, { language: 'ar' });
      await edit(rendered);
      const select = await selectIn(rendered.loader, '[data-tm-field="PreferredRegion"]');
      await select.open();
      const rows = panelRows();
      await select.close();
      const detail = (region: string): string | null | undefined => rows.find((row) => row.text === labelOf(rendered.rig, 'core.Region', region))?.detail;

      // ar-SA writes Arabic-Indic digits with the Arabic separators; ar-AE writes Latin digits; both write the day first.
      expect(detail('SA')).toMatch(/^\u0661\u066c\u0662\u0663\u0664\u066b\u0665 · \u0662\u0661\u200f?\/\u0660\u0668\u200f?\/\u0662\u0660\u0662\u0665$/);
      expect(detail('AE')).toMatch(/^1,234\.5 · 21\u200f?\/08\u200f?\/2025$/);
    });

    it("write the samples' date on a day that tells month-first regions from day-first ones, whatever today is", async () => {
      // 12 December: today's date would read 12/12/2026 under both regions.
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-12T09:00:00Z') });
      try {
        const rendered = await render(TmTestLocaleLayout);
        await edit(rendered);
        const select = await selectIn(rendered.loader, '[data-tm-field="PreferredRegion"]');
        await select.open();
        const rows = panelRows();
        await select.close();
        const detail = (region: string): string | null | undefined => rows.find((row) => row.text === labelOf(rendered.rig, 'core.Region', region))?.detail;

        // One fixed date, 21 August 2025, in every zone: the US writes its month first, the United Kingdom its day.
        expect([detail('US'), detail('GB')]).toEqual(['1,234.5 · 08/21/2025', '1,234.5 · 21/08/2025']);
      } finally {
        vi.useRealTimers();
      }
    });

    it("name the tenant's own region in the default option, even where the active language does not offer it", async () => {
      const rendered = await render(TmTestOfferedLayout);
      await rendered.rig.move({ ...rendered.rig.docs, settings: { ...rendered.rig.docs.settings!, region: 'SA' } });
      await edit(rendered);

      expect((await optionTexts(await selectIn(rendered.loader, '[data-tm-field="PreferredRegion"]')))[0]).toBe(
        `Tenant default (${labelOf(rendered.rig, 'core.Region', 'SA')})`,
      );
    });

    it("name the digits the active language's region gives in the default option when the tenant sets none", async () => {
      const rendered = await render(TmTestLocaleLayout, { language: 'ar' });
      await edit(rendered);

      // Arabic's region is SA, whose numbers are written in Arabic-Indic digits.
      expect((await optionTexts(await selectIn(rendered.loader, '[data-tm-field="PreferredDigits"]')))[0]).toMatch(/\(\u0661\u0662\u0663\)\)$/);
    });

    it("offer every offered language under the offered scope, and every registered calendar under the registered scope", async () => {
      // One content language, and a tenant calendar the app does not register.
      const rendered = await render(TmTestScopesLayout, { languages: 1, calendars: ['gc', 'uq'] });
      await edit(rendered);
      const gregorian = labelOf(rendered.rig, 'core.Calendar', 'gc');

      expect(await optionTexts(await selectIn(rendered.loader, '[data-tm-field="PreferredLanguage"]'))).toEqual([
        'Tenant default (English)',
        'English',
        'العربية',
      ]);
      expect(await optionTexts(await selectIn(rendered.loader, '[data-tm-field="PreferredCalendar"]'))).toEqual([`Tenant default (${gregorian})`, gregorian]);
    });

    it("keep a stored value the tenant's scope lacks, named as the view names it", async () => {
      const rendered = await render(TmTestLocaleLayout, { languages: 1, calendars: ['gc', 'uq'] });
      await edit(rendered);
      const gregorian = labelOf(rendered.rig, 'core.Calendar', 'gc');

      // The user's Arabic is no content language of this tenant; Umm al-Qura is one of its calendars.
      expect(await optionTexts(await selectIn(rendered.loader, '[data-tm-field="PreferredLanguage"]'))).toEqual([
        'Tenant default (English)',
        'العربية',
        'English',
      ]);
      expect(await optionTexts(await selectIn(rendered.loader, '[data-tm-field="PreferredCalendar"]'))).toEqual([
        `Tenant default (${gregorian})`,
        gregorian,
        labelOf(rendered.rig, 'core.Calendar', 'uq'),
      ]);
    });

    it("offer Latin and the native digits under the active language's scope when it has them", async () => {
      const rendered = await render(TmTestOfferedLayout, { language: 'ar' });
      await edit(rendered);
      const select = await selectIn(rendered.loader, '[data-tm-field="PreferredDigits"]');
      const texts = await optionTexts(select);

      expect(texts.slice(1)).toEqual([expect.stringContaining('(123)'), expect.stringContaining(`(${ARABIC_123})`)]);
    });

    it("offer the native digits under the offered scope from the first language that has them, and bind the choice to the record", async () => {
      const rendered = await render(TmTestLocaleLayout);
      await edit(rendered);
      const select = await selectIn(rendered.loader, '[data-tm-field="PreferredDigits"]');

      expect(await optionTexts(select)).toEqual([expect.stringMatching(/^Tenant default \(Latin \(123\)\)$/), 'Latin (123)', `Arabic-Indic (${ARABIC_123})`]);
      await select.selectOption('Latin (123)');
      await tmSettle();
      expect(rendered.details.model()['preferredDigits']).toBe('Latin');
      await select.selectOption('Tenant default (Latin (123))');
      await tmSettle();
      expect(rendered.details.model()['preferredDigits']).toBeNull();
    });
  });

  describe('standing alone', () => {
    /**
     * Renders the standalone fields.
     *
     * @returns The rig, the fixture and its loader.
     */
    async function standalone(): Promise<{ rig: TmEntityRig; fixture: ComponentFixture<TmTestStandaloneFields>; loader: HarnessLoader }> {
      const rig = await tmEntityRig({ languages: 2 });
      const fixture = TestBed.createComponent(TmTestStandaloneFields);
      await tmSettleUntil(() => fixture.nativeElement.querySelectorAll('tm-select').length === 5, 'the five selects render');
      return { rig, fixture, loader: TestbedHarnessEnvironment.loader(fixture) };
    }

    it('label each field by its own name, or the label it is given', async () => {
      const { loader } = await standalone();
      const labels = await Promise.all((await loader.getAllHarnesses(TmFormFieldHarness)).map((field) => field.getLabelText()));

      expect(labels).toEqual(['Language', 'Calendar', 'Zone', 'Region', 'Digits']);
    });

    it('bind the choice through value, the default option included, and leave it out when the field is not nullable', async () => {
      const { rig, fixture, loader } = await standalone();
      const language = await selectIn(loader, '.language');

      expect(await language.getTriggerText()).toBe('English');
      await language.selectOption('العربية');
      await tmSettle();
      expect(fixture.componentInstance.language()).toBe('ar');
      await language.selectOption('Tenant default (English)');
      await tmSettle();
      expect(fixture.componentInstance.language()).toBeNull();

      expect(await optionTexts(await selectIn(loader, '.calendar'))).toEqual([labelOf(rig, 'core.Calendar', 'gc')]);
      expect((await optionTexts(await selectIn(loader, '.digits')))[0]).toBe('Language default');
    });

    it('show the tenant default in the trigger while the value is empty', async () => {
      const { loader } = await standalone();

      expect(await (await selectIn(loader, '.zone')).getTriggerText()).toBe('Tenant default (Asia/Riyadh)');
    });
  });
});
