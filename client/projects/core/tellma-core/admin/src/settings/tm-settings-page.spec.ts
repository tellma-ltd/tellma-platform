// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { manualChangeDetection } from '@angular/cdk/testing';
import { Location } from '@angular/common';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { FieldTree } from '@angular/forms/signals';
import { By } from '@angular/platform-browser';
import { Router } from '@angular/router';
import {
  TmApiError,
  TmCacheRefresher,
  TmClientStore,
  TmEntities,
  type TmJson,
  type TmJsonObject,
  TmLaunchCache,
  TmPageContexts,
  type TmTenantSettingsForClient,
  tmFeature,
  ɵTmChunkRecovery,
} from '@tellma/core';
import { TmDrafts } from '@tellma/core/drafts';
import { type TmFakeApiCall, type TmSettingFieldHarness, TmSettingsPageHarness, tmTestMetadata } from '@tellma/core-testing';
import { TmSelectHarness } from '@tellma/core-ui-testing';
import { page as browserPage } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../../src/routes/tm-app.testing.util';
import { tmFakeSessionHostProvider, TmFakeSessionHost } from '../../../src/session/tm-session.testing.util';
import { injectTmSettings, type TmSettingsContext } from './tm-settings-context';
import { TmSettingsLayout } from './tm-settings-layout';
import { ɵtmSettingsSaveLoader } from './tm-settings-source';

// The settings page on its route over the fixture's categories and keys,
// in a warm tenant 17: the nav's sections follow the user's Read grants in the
// metadata's order, an unknown or unreadable category says so and links to
// the first section, a category without Save stays read-only in the one edit
// mode, a section's link opens it in place with the host and the working
// copy kept, Edit stays on the shown section, a failed save's error marks
// its section and leads to it, one not visited yet included, what the
// fields hide from sight stays inside the scrolling band, the save's field-mask body with its
// stamps and its nulls at the default, a conflict's Overwrite resending
// under Override, the content language's confirmation, the Formats card's
// first options, the save's client view adopted under its own tag with no
// sync from its header, a view-mode re-read when the stored settings move
// (also under a read in flight, and once Cancel ends an edit) and none in
// edit mode, a draft resumed with only its own entries and typed members
// over a colleague's save, the step-up notice for General alone, a 422 on
// an entry's field, a secret's replacement kept out of the draft even off
// screen and named as not kept when the draft resumes, a language the save
// adds whose name becomes editable, the entities' metadata that fails to
// load (loaded again in place, or the document again after its module
// failed), a save chunk that loads late or not at all, a feature's own
// body and a later feature hiding it, Refresh caches, the page drawn while
// its read is held, and a new region re-formatting the page in place.

/** The typed row's stamp. */
const STAMP = '2026-10-01T08:00:00.0000000+00:00';

/** A stored row's stamp. */
const ROW_STAMP = '2026-11-01T08:00:00.0000000+00:00';

/** The typed row `settings/details` returns. */
const GENERAL: TmJsonObject = {
  id: 1,
  tenantId: 17,
  name1: 'Acme Trading',
  name2: null,
  name3: null,
  primaryLanguage: 'en',
  secondaryLanguage: null,
  tertiaryLanguage: null,
  primaryCalendar: 'gc',
  secondaryCalendar: null,
  timeZone: 'Asia/Riyadh',
  region: null,
  digits: null,
  modifiedAt: STAMP,
};

/** Every non-secret key at its default. */
const DEFAULTS: Readonly<Record<string, TmJson>> = Object.fromEntries(
  tmTestMetadata()
    .settingKeys.filter((key) => key.visibility !== 'Secret')
    .map((key) => [key.name, key.defaultJson]),
);

/**
 * The editor's view, as `settings/details` and a save's `details` return it.
 *
 * @param patch - What differs from every key at its default with no stored row.
 * @returns The view.
 */
function details(patch: { readonly values?: Readonly<Record<string, TmJson>>; readonly setKeys?: readonly string[]; readonly entryStamps?: Readonly<Record<string, string>> } = {}): TmJsonObject {
  return {
    general: GENERAL,
    values: { ...DEFAULTS, ...patch.values },
    setKeys: [...(patch.setKeys ?? [])],
    entryStamps: { ...patch.entryStamps },
    related: {},
  };
}

/**
 * A grant of each action on each category.
 *
 * @param categories - The categories, `General` for the typed row's.
 * @param actions - The actions.
 * @returns The grants.
 */
function grants(categories: readonly string[], actions: readonly string[] = ['Read']): { readonly resource: string; readonly action: string; readonly hasFilter: boolean; readonly hasDirectGrant: boolean }[] {
  return categories.flatMap((category) => actions.map((action) => ({ resource: `core.Settings.${category}`, action, hasFilter: false, hasDirectGrant: true })));
}

/** A colleague's stamp, newer than the edit's. */
const LATER_STAMP = '2026-11-20T08:00:00.0000000+00:00';

/**
 * A 422 naming errors.
 *
 * @param errors - The validation items.
 * @returns The error.
 */
function invalid(...errors: readonly TmJsonObject[]): TmApiError {
  return new TmApiError({
    kind: 'validation',
    status: 422,
    code: 'validation',
    problem: { code: 'validation', status: 422, instance: 'trace-2', title: 'The request has errors', errors: [...errors] },
  });
}

/** A 409 for a newer version, without who saved it. */
function conflict(): TmApiError {
  return new TmApiError({
    kind: 'conflict',
    status: 409,
    code: 'concurrency-conflict',
    problem: { code: 'concurrency-conflict', status: 409, instance: 'trace-3', title: 'The settings changed' },
  });
}

/** The open modals, topmost last. */
function modals(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('tm-modal-shell')];
}

/** The topmost modal's button labels, in order. */
function choices(): string[] {
  return [...modals().at(-1)!.querySelectorAll<HTMLButtonElement>('button')].map((button) => button.textContent!.trim()).filter((label) => label !== '');
}

/**
 * Clicks a button of the topmost modal by its text, and settles.
 *
 * @param text - The button's text.
 */
async function choose(text: string): Promise<void> {
  const button = [...modals().at(-1)!.querySelectorAll<HTMLButtonElement>('button')].find((candidate) => candidate.textContent?.trim() === text);
  expect(button, `a button "${text}"`).toBeDefined();
  button!.click();
  await tmSettle();
}

/** A feature's own body for the Invoicing section: the prefix's preview. */
@Component({
  selector: 'tm-test-invoicing-tab',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p class="tm-test-invoicing-tab">Next: {{ next() }}</p>`,
})
class TmTestInvoicingTab {
  /** The settings context. */
  readonly #settings = injectTmSettings();

  /** The next invoice's number, from the prefix in the working copy. */
  protected readonly next = computed(() => `${this.#settings.entry<string>('acme.invoicing.prefix')?.().value() ?? ''}00042`);
}

describe('the settings page', () => {
  let rig: TmEntityRig;

  // From md up the nav is a column of links.
  beforeEach(async () => {
    await browserPage.viewport(1280, 900);
  });

  afterEach(async () => {
    await browserPage.viewport(1280, 900);
  });

  /**
   * Starts the app with grants, `settings/details` answering every key at its default.
   *
   * @param granted - The user's grants.
   * @param options - More of the rig's options.
   */
  async function start(granted: ReturnType<typeof grants>, options: TmEntityRigOptions = {}): Promise<void> {
    rig = await tmEntityRig({ ...options, access: { securables: granted } });
    rig.api.respond('settings/details', () => details());
  }

  /** The settings context, once the layout renders. */
  function context(): TmSettingsContext | undefined {
    const layout = rig.router.fixture.debugElement.query(By.directive(TmSettingsLayout));
    return layout === null ? undefined : (layout.componentInstance as unknown as { readonly settings: TmSettingsContext }).settings;
  }

  /** The record's form, by member. */
  function form(): Readonly<Record<string, FieldTree<unknown>>> {
    return context()!.details.form as unknown as Readonly<Record<string, FieldTree<unknown>>>;
  }

  /**
   * Opens a settings URL, and waits for the record to land.
   *
   * @param url - The URL.
   * @returns The page's harness.
   */
  async function open(url: string): Promise<TmSettingsPageHarness> {
    await rig.router.navigateByUrl(url);
    await tmSettleUntil(() => context()?.details.status() === 'ready', 'the settings land');
    return TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmSettingsPageHarness);
  }

  /**
   * Clicks Edit, and waits for the shown section's editors to load: each section a test edits has a key the user may save.
   *
   * @param harness - The page's harness.
   */
  async function edit(harness: TmSettingsPageHarness): Promise<void> {
    await (await harness.getDetailsPage())!.click('edit');
    await tmSettleUntil(() => document.querySelector('tm-setting-field tm-field-editor') !== null, 'the editors load');
    await tmSettle();
  }

  /**
   * Clicks Save, and waits for the page to return to view mode.
   *
   * @param harness - The page's harness.
   */
  async function save(harness: TmSettingsPageHarness): Promise<void> {
    await (await harness.getDetailsPage())!.click('save');
    await tmSettleUntil(() => context()?.details.mode() === 'view', 'the save lands');
  }

  /**
   * A field in the shown section.
   *
   * @param harness - The page's harness.
   * @param key - The key's name.
   * @returns Its harness.
   */
  async function field(harness: TmSettingsPageHarness, key: string): Promise<TmSettingFieldHarness> {
    const found = await harness.getField(key);
    expect(found, `the field ${key}`).not.toBeNull();
    return found!;
  }

  /** The reads of the settings so far. */
  function reads(): TmFakeApiCall[] {
    return rig.api.calls().filter((call) => call.route === 'settings/details');
  }

  /** The saves so far. */
  function writes(): TmFakeApiCall[] {
    return rig.api.calls().filter((call) => call.route === 'settings/save');
  }

  /** The properties of the settings saves reported to telemetry so far. */
  function savedEvents(): Readonly<Record<string, unknown>>[] {
    return rig.telemetry
      .recent()
      .filter((item) => item.name === 'tm.admin.settings.saved')
      .map((item) => item.props as Readonly<Record<string, unknown>>);
  }

  /**
   * The answer of `settings/save`: the editor's view, the client view and the tag.
   *
   * @param view - The editor's view after the save.
   * @param entries - The client view's entries.
   * @param tag - The settings tag.
   * @returns The answer.
   */
  function saved(view: TmJsonObject, entries: Readonly<Record<string, TmJson>>, tag: string): TmJsonObject {
    const client: TmTenantSettingsForClient = { ...rig.docs.settings, entries };
    return { details: view, client: client as unknown as TmJsonObject, settingsTag: tag };
  }

  // --- Sections ---

  it("shows a section per category the user may read, in the metadata's order, with the first current on the bare route and its name as the title", async () => {
    await start(grants(['General', 'invoicing', 'integration']), { metadata: { settingCategories: [...tmTestMetadata().settingCategories].reverse() } });
    const harness = await open('/17/settings');

    expect(await harness.getSections()).toEqual(['General', 'Invoicing', 'Integration']);
    expect(await harness.getCurrentSection()).toBe('General');
    expect(document.querySelector('tm-settings-page [tmPageTitle]')?.textContent?.trim()).toBe('General');
    expect(document.title).toBe('General · Settings · Acme');
    expect(TestBed.inject(Location).path()).toBe('/17/settings');
    expect(await harness.getCardTitles()).toEqual(['Organization', 'Languages', 'Calendars', 'Time zone', 'Formats', 'Posting']);
    expect(await (await field(harness, 'core.general.shortCompanyName')).getLabel()).toBe('Short company name');
    expect(await (await field(harness, 'gl.posting.autoNumberOnPost')).isDefault()).toBe(true);
  });

  it('says a category the user may not read, or that does not exist, is unknown, and links to the first section', async () => {
    await start(grants(['General', 'invoicing']));
    const harness = await open('/17/settings/integration');

    expect(await harness.getUnknownMessage()).toBe("This settings category doesn't exist or you can't see it.");
    expect([await harness.getSections(), await harness.getCurrentSection()]).toEqual([['General', 'Invoicing'], null]);
    const link = (await harness.getFirstSectionLink())!;
    expect(await link.text()).toBe('Go to General');
    await link.click();
    await tmSettleUntil(() => TestBed.inject(Location).path() === '/17/settings/general', 'the first section opens');
    expect(await harness.getCurrentSection()).toBe('General');

    await rig.router.navigateByUrl('/17/settings/nonsense');
    await tmSettle();
    expect(await harness.getUnknownMessage()).toBe("This settings category doesn't exist or you can't see it.");
    expect(reads()).toHaveLength(1);
  });

  it('keeps a category without Save read-only in edit mode, its keys locked, and the typed row with it', async () => {
    await start([...grants(['General']), ...grants(['invoicing'], ['Read', 'Save'])]);
    const harness = await open('/17/settings/invoicing');
    await edit(harness);

    const prefix = await field(harness, 'acme.invoicing.prefix');
    expect([await prefix.isEditing(), await prefix.isLocked(), await prefix.isDefault()]).toEqual([true, false, true]);

    await harness.openSection('General');
    await tmSettle();
    const name = await field(harness, 'core.general.shortCompanyName');
    expect([await name.isEditing(), await name.isLocked()]).toEqual([false, true]);
    expect(form()['name1']!().readonly()).toBe(true);
  });

  it('opens a section from its link in place, keeping the host, the edit and its working copy, and Back returns to the one before', async () => {
    await start(grants(['General', 'invoicing'], ['Read', 'Save']));
    const harness = await open('/17/settings');
    // The testing harness starts the router without its popstate listener.
    TestBed.inject(Router).setUpLocationChangeListener();
    const host = document.querySelector('tm-settings-page');
    await edit(harness);
    await (await field(harness, 'core.general.shortCompanyName')).setText('Acme');

    await harness.openSection('Invoicing');
    await tmSettleUntil(() => TestBed.inject(Location).path() === '/17/settings/invoicing', 'the section is named in the URL');

    expect(modals()).toHaveLength(0);
    expect(await harness.getCurrentSection()).toBe('Invoicing');
    expect(document.querySelector('tm-settings-page')).toBe(host);
    expect(context()!.details.mode()).toBe('edit');
    expect(context()!.details.model().entries['core.general.shortCompanyName']).toBe('Acme');
    expect(reads()).toHaveLength(1);

    // A link is a navigation, so focus moves to the section's title, and Back goes to the section before it, in the same edit.
    expect(document.activeElement).toBe(document.querySelector('tm-settings-page [tmPageTitle]'));
    TestBed.inject(Location).back();
    await tmSettleUntil(() => context()?.category() === 'general', 'Back returns');
    expect(TestBed.inject(Location).path()).toBe('/17/settings');
    await tmSettle();
    expect([await harness.getCurrentSection(), context()!.details.mode(), modals().length]).toEqual(['General', 'edit', 0]);
    expect(await (await (await field(harness, 'core.general.shortCompanyName')).getControl())!.getProperty('value')).toBe('Acme');
  });

  it('offers the same sections in a menu below md, its button naming the shown one', async () => {
    await browserPage.viewport(600, 900);
    await start(grants(['General', 'invoicing']));
    const harness = await open('/17/settings');

    expect(document.querySelector('tm-settings-page nav')).toBeNull();
    expect(document.querySelector('.tm-section-nav__menu-button')?.textContent?.trim()).toBe('General');
    expect([await harness.getSections(), await harness.getCurrentSection()]).toEqual([['General', 'Invoicing'], 'General']);
    await harness.openSection('Invoicing');
    await tmSettleUntil(() => TestBed.inject(Location).path() === '/17/settings/invoicing', 'the section opens');
    await tmSettle();
    expect(document.querySelector('.tm-section-nav__menu-button')?.textContent?.trim()).toBe('Invoicing');
  });

  it('stays on the shown section on Edit, focusing its first field, with the section visited before it kept out of sight', async () => {
    await start(grants(['General', 'invoicing'], ['Read', 'Save']));
    const harness = await open('/17/settings');
    await harness.openSection('Invoicing');
    await tmSettle();
    await edit(harness);

    await tmSettleUntil(() => document.activeElement?.closest('[data-tm-setting="acme.invoicing.prefix"]') != null, 'the first field takes focus');
    expect([await harness.getCurrentSection(), TestBed.inject(Location).path()]).toEqual(['Invoicing', '/17/settings/invoicing']);
    expect(document.querySelector<HTMLElement>('[data-tm-settings-section="general"]')!.checkVisibility()).toBe(false);
  });

  it('gives the title focus on Edit when the shown section holds no field the user may edit and no other was visited', async () => {
    await start([...grants(['General']), ...grants(['invoicing'], ['Read', 'Save'])]);
    const harness = await open('/17/settings');
    const button = document.querySelector<HTMLButtonElement>('.tm-details__edit')!;
    button.focus();
    await (await harness.getDetailsPage())!.click('edit');
    await tmSettleUntil(() => context()?.details.mode() === 'edit', 'edit mode starts');
    await tmSettle();

    expect(await harness.getCurrentSection()).toBe('General');
    expect(document.activeElement).toBe(document.querySelector('tm-settings-page [tmPageTitle]'));
  });

  it("marks the section of a failed save's error, and its summary item leads to the field, in a section not visited yet too", async () => {
    await start(grants(['General', 'invoicing'], ['Read', 'Save']));
    const harness = await open('/17/settings/general');
    await edit(harness);
    await (await field(harness, 'core.general.shortCompanyName')).setText('Acme');
    // The working copy holds a change to a key whose section never rendered, as a resumed draft's may.
    context()!.entry<string>('acme.invoicing.prefix')!().value.set('SI-');
    rig.api.respond('settings/save', () => {
      throw invalid({ path: 'entries.acme.invoicing.prefix', code: 'Acme_PrefixTaken', message: 'This prefix is taken' });
    });

    await (await harness.getDetailsPage())!.click('save');
    await tmSettleUntil(() => document.querySelector('tm-details-summary') !== null, 'the summary opens');
    await tmSettle();
    expect(await harness.getCurrentSection()).toBe('General');
    expect(await harness.getSections()).toEqual(['General', 'Invoicing, has errors']);

    const summary = (await (await harness.getDetailsPage())!.getErrorSummary())!;
    await (await summary.getItems())[0]!.activate();
    await tmSettleUntil(() => document.activeElement?.closest('[data-tm-setting="acme.invoicing.prefix"]') != null, 'the field takes focus');
    await tmSettleUntil(() => TestBed.inject(Location).path() === '/17/settings/invoicing', 'the section is named in the URL');
    await tmSettle();
    expect(document.activeElement?.closest('[data-tm-setting="acme.invoicing.prefix"]')).not.toBeNull();
    expect(context()!.details.mode()).toBe('edit');
  });

  it("keeps what the fields hide from sight inside the scrolling band, so the document doesn't grow a scrollbar of its own", async () => {
    await start(grants(['General'], ['Read', 'Save']));
    await edit(await open('/17/settings'));

    const band = document.querySelector<HTMLElement>('tm-settings-page .tm-details__band')!;
    const hidden = [...band.querySelectorAll<HTMLElement>('*')].filter((element) => getComputedStyle(element).position === 'absolute' && element.offsetParent !== null);
    expect(hidden.length).toBeGreaterThan(0);
    // Each one's containing block is the band or something in it, never an ancestor of the scroller.
    expect(hidden.filter((element) => !band.contains(element.offsetParent))).toEqual([]);
  });

  // --- Saving ---

  it("sends the changed entries with their own stamps, a value at its default as null, and no typed row's stamp", async () => {
    await start([...grants(['General']), ...grants(['invoicing'], ['Read', 'Save'])]);
    rig.api.respond('settings/details', () =>
      details({ values: { 'acme.invoicing.padding': 7 }, setKeys: ['acme.invoicing.padding'], entryStamps: { 'acme.invoicing.padding': ROW_STAMP } }),
    );
    const harness = await open('/17/settings/invoicing');
    expect(await (await field(harness, 'acme.invoicing.padding')).isDefault()).toBe(false);
    await edit(harness);
    await (await field(harness, 'acme.invoicing.prefix')).setText('SI-');
    const padding = await field(harness, 'acme.invoicing.padding');
    expect(await padding.getResetLabel()).toBe('Reset Padding to default');
    await padding.reset();
    rig.api.respond('settings/save', () =>
      saved(
        details({ values: { 'acme.invoicing.prefix': 'SI-' }, setKeys: ['acme.invoicing.prefix'], entryStamps: { 'acme.invoicing.prefix': ROW_STAMP } }),
        { 'acme.invoicing.prefix': 'SI-' },
        'S2',
      ),
    );
    await save(harness);

    expect(writes().map((call) => call.body)).toEqual([
      {
        fields: ['entries.acme.invoicing.prefix', 'entries.acme.invoicing.padding'],
        entries: { 'acme.invoicing.prefix': 'SI-', 'acme.invoicing.padding': null },
        expectedEntryStamps: { 'acme.invoicing.prefix': null, 'acme.invoicing.padding': ROW_STAMP },
        concurrency: 'Check',
      },
    ]);
    expect(await (await field(harness, 'acme.invoicing.prefix')).getValueText()).toBe('SI-');
    expect(await (await field(harness, 'acme.invoicing.prefix')).isDefault()).toBe(false);
    expect(await (await field(harness, 'acme.invoicing.padding')).isDefault()).toBe(true);
    // One category, no typed member: the save's closed facts and its outcome.
    expect(savedEvents()).toEqual([{ categories: '1', typed: false, languages: false, outcome: 'ok' }]);
  });

  it('offers Overwrite on a conflict that names no author, and resends the same patch under Override', async () => {
    await start(grants(['General', 'invoicing'], ['Read', 'Save']));
    const harness = await open('/17/settings/invoicing');
    await edit(harness);
    await (await field(harness, 'acme.invoicing.prefix')).setText('SI-');
    rig.api.respond('settings/save', () => {
      if (writes().length === 1) {
        throw conflict();
      }
      return saved(details({ values: { 'acme.invoicing.prefix': 'SI-' }, setKeys: ['acme.invoicing.prefix'] }), {}, 'S2');
    });

    await (await harness.getDetailsPage())!.click('save');
    await tmSettleUntil(() => modals().length === 1, 'the concurrency dialog opens');
    expect(choices()).toEqual(['Overwrite', 'Reload']);
    await choose('Overwrite');
    await tmSettleUntil(() => context()?.details.mode() === 'view', 'the overwrite lands');

    const [first, second] = writes().map((call) => call.body as TmJsonObject);
    expect([first!['concurrency'], second!['concurrency']]).toEqual(['Check', 'Override']);
    expect({ ...second, concurrency: 'Check' }).toEqual(first);
    expect(savedEvents().map((event) => event['outcome'])).toEqual(['conflict', 'ok']);
  });

  it('shows the step-up notice for a change to a General key or the typed row, and not for another category', async () => {
    await start(grants(['General', 'invoicing'], ['Read', 'Save']));
    const harness = await open('/17/settings/invoicing');
    await edit(harness);
    const page = (await harness.getDetailsPage())!;
    expect(await page.getNotice()).toBeNull();

    await (await field(harness, 'acme.invoicing.prefix')).setText('SI-');
    await tmSettle();
    expect(await page.getNotice()).toBeNull();

    await harness.openSection('General');
    await tmSettle();
    const name = await field(harness, 'core.general.shortCompanyName');
    await name.setText('Acme');
    await tmSettle();
    expect(await page.getNotice()).toBe("Saving asks you to confirm it's you.");
    await name.reset();
    await tmSettle();
    expect(await page.getNotice()).toBeNull();

    form()['name1']!().value.set('Acme Holdings');
    await tmSettle();
    expect(await page.getNotice()).toBe("Saving asks you to confirm it's you.");
  });

  it("lands a 422 on the entry's field and its summary item, which focuses the field", async () => {
    await start(grants(['General', 'invoicing'], ['Read', 'Save']));
    const harness = await open('/17/settings/invoicing');
    await edit(harness);
    await (await field(harness, 'acme.invoicing.prefix')).setText('SI-');
    rig.api.respond('settings/save', () => {
      throw invalid({ path: 'entries.acme.invoicing.prefix', code: 'Acme_PrefixTaken', message: 'This prefix is taken' });
    });

    await (await harness.getDetailsPage())!.click('save');
    await tmSettleUntil(() => document.querySelector('tm-details-summary') !== null, 'the summary opens');
    const summary = (await (await harness.getDetailsPage())!.getErrorSummary())!;
    expect(await summary.getItemTexts()).toEqual(['Prefix: This prefix is taken']);
    const prefix = document.querySelector<HTMLElement>('[data-tm-setting="acme.invoicing.prefix"]')!;
    expect(prefix.textContent).toContain('This prefix is taken');

    await (await summary.getItems())[0]!.activate();
    await tmSettleUntil(() => document.activeElement?.closest('[data-tm-setting="acme.invoicing.prefix"]') != null, 'the field takes focus');
    expect(context()!.details.mode()).toBe('edit');
    expect(savedEvents()).toEqual([{ categories: '1', typed: false, languages: false, outcome: 'invalid' }]);
  });

  it("reports a server failure and a step-up refusal as the save's error outcome", async () => {
    await start(grants(['General', 'invoicing'], ['Read', 'Save']));
    // The presenter stands in, so no dialog outlives the test.
    const { TmErrorPresenter } = await import('@tellma/core/errors');
    const present = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined);
    const harness = await open('/17/settings/invoicing');
    await edit(harness);
    await (await field(harness, 'acme.invoicing.prefix')).setText('SI-');
    // --- A 500, then a 401 that asks for a stronger sign-in ---
    for (const failure of [
      new TmApiError({ kind: 'server', status: 500, code: 'server' }),
      new TmApiError({ kind: 'step-up', status: 401, code: 'step-up-required' }),
    ]) {
      rig.api.respond('settings/save', () => {
        throw failure;
      });
      const before = present.mock.calls.length;
      await (await harness.getDetailsPage())!.click('save');
      await tmSettleUntil(() => present.mock.calls.length > before, 'the presenter shows the failure');
    }

    expect(savedEvents().map((event) => event['outcome'])).toEqual(['error', 'error']);
    expect(context()!.details.mode()).toBe('edit');
  });

  it("adopts the save's client view under its tag, syncing nothing for the header that reports it, and reading nothing again", async () => {
    await start(grants(['General', 'invoicing'], ['Read', 'Save']));
    const harness = await open('/17/settings/invoicing');
    await edit(harness);
    await (await field(harness, 'acme.invoicing.prefix')).setText('SI-');
    const refresher = TestBed.inject(TmCacheRefresher);
    const syncs = (): number => rig.api.calls().filter((call) => call.route === 'client/sync').length;
    const before = syncs();
    rig.api.respond('settings/save', () => {
      // The save's response header reports the tag its own result carries.
      refresher.observe(17, { settings: 'S2' }, 'header');
      return saved(details({ values: { 'acme.invoicing.prefix': 'SI-' }, setKeys: ['acme.invoicing.prefix'] }), { 'acme.invoicing.prefix': 'SI-' }, 'S2');
    });
    await save(harness);
    await tmSettle();
    await tmSettle();

    const partition = refresher.ɵpartition()!;
    expect(TestBed.inject(TmClientStore).doc<TmTenantSettingsForClient>(partition, 'settings')()?.tag).toBe('S2');
    expect(TestBed.inject(TmLaunchCache).docs.settings()?.entries).toEqual({ 'acme.invoicing.prefix': 'SI-' });
    expect(syncs()).toBe(before);
    expect(reads()).toHaveLength(1);
  });

  it("makes a content language's name editable once the save that added it lands, though the server sends no empty name", async () => {
    await start(grants(['General'], ['Read', 'Save']), { languages: 2 });
    // The server leaves a null member out of the wire, as it does for the third name before the third language exists.
    const bare = Object.fromEntries(Object.entries(GENERAL).filter(([member]) => member !== 'name3'));
    const twoLanguages: TmJsonObject = { ...bare, name2: 'أكمي', secondaryLanguage: 'ar' };
    rig.api.respond('settings/details', () => ({ ...details(), general: twoLanguages }));
    const harness = await open('/17/settings/general');
    await edit(harness);
    expect(form()['name3']).toBeUndefined();
    form()['tertiaryLanguage']!().value.set('fr');
    await tmSettle();

    // --- The save adds French: the client view moves to three languages, and the read-back has no third name ---
    const french = { code: 'fr', nativeName: 'Français', symbol: 'Fr', isRightToLeft: false };
    const client: TmTenantSettingsForClient = { ...rig.docs.settings, entries: {}, languages: [...rig.docs.settings.languages, french] };
    rig.api.respond('settings/save', () => ({
      details: { ...details(), general: { ...twoLanguages, tertiaryLanguage: 'fr', modifiedAt: LATER_STAMP } },
      client: client as unknown as TmJsonObject,
      settingsTag: 'S2',
    }));
    await save(harness);
    await tmSettleUntil(() => form()['name3'] !== undefined, 'the record follows the new languages');
    // The typed row's language: General alone, a typed member and a content language.
    expect(savedEvents()).toEqual([{ categories: '1', typed: true, languages: true, outcome: 'ok' }]);

    // --- Edit: the new language's name is a field the user can fill ---
    await edit(harness);
    expect(form()['name3']!().readonly()).toBe(false);
    form()['name3']!().value.set('Acmé');
    expect(context()!.details.model()['name3']).toBe('Acmé');
  });

  it('reads the settings again in view mode when the stored settings move under another tag', async () => {
    await start(grants(['General', 'invoicing'], ['Read', 'Save']));
    const harness = await open('/17/settings/invoicing');
    expect(reads()).toHaveLength(1);
    rig.api.respond('settings/details', () => details({ values: { 'acme.invoicing.prefix': 'XY-' }, setKeys: ['acme.invoicing.prefix'] }));

    TestBed.inject(TmCacheRefresher).adopt(17, { settings: { data: { ...rig.docs.settings, entries: { 'acme.invoicing.prefix': 'XY-' } }, tag: 'S3' } });
    await tmSettleUntil(() => reads().length === 2, 'the settings are read again');
    await tmSettle();

    expect(await (await field(harness, 'acme.invoicing.prefix')).getValueText()).toBe('XY-');
  });

  it('reads the settings again once a read that was in flight when the stored settings moved lands', async () => {
    await start(grants(['General', 'invoicing'], ['Read', 'Save']));
    let answer!: (view: TmJsonObject) => void;
    rig.api.respond('settings/details', () => new Promise<TmJsonObject>((resolve) => (answer = resolve)));
    await rig.router.navigateByUrl('/17/settings/invoicing');
    await tmSettleUntil(() => reads().length === 1, 'the read leaves');

    // Another tab saves while the read is out; the server had answered the read before that save.
    TestBed.inject(TmCacheRefresher).adopt(17, { settings: { data: { ...rig.docs.settings, entries: { 'acme.invoicing.prefix': 'XY-' } }, tag: 'S3' } });
    await tmSettle();
    rig.api.respond('settings/details', () => details({ values: { 'acme.invoicing.prefix': 'XY-' }, setKeys: ['acme.invoicing.prefix'] }));
    answer(details());
    await tmSettleUntil(() => reads().length === 2, 'the settings are read again');
    await tmSettleUntil(() => context()?.details.model().entries['acme.invoicing.prefix'] === 'XY-', 'the new read lands');

    const harness = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmSettingsPageHarness);
    expect(await (await field(harness, 'acme.invoicing.prefix')).getValueText()).toBe('XY-');
  });

  it('keeps an edit and reads nothing when the stored settings move in edit mode, and reads them once Cancel returns to view mode', async () => {
    await start(grants(['General', 'invoicing'], ['Read', 'Save']));
    const harness = await open('/17/settings/invoicing');
    await edit(harness);
    await (await field(harness, 'acme.invoicing.prefix')).setText('SI-');

    TestBed.inject(TmCacheRefresher).adopt(17, { settings: { data: { ...rig.docs.settings, entries: { 'acme.invoicing.prefix': 'XY-' } }, tag: 'S3' } });
    await tmSettle();
    await tmSettle();

    expect(reads()).toHaveLength(1);
    expect([context()!.details.mode(), context()!.details.model().entries['acme.invoicing.prefix']]).toEqual(['edit', 'SI-']);

    // Cancel returns to view mode, which reads the moved settings once.
    rig.api.respond('settings/details', () => details({ values: { 'acme.invoicing.prefix': 'XY-' }, setKeys: ['acme.invoicing.prefix'] }));
    await (await harness.getDetailsPage())!.click('cancel');
    await tmSettleUntil(() => document.querySelector('tm-confirm-content') !== null, 'the question opens');
    await choose('Discard changes');
    await tmSettleUntil(() => reads().length === 2, 'the settings are read again');
    await tmSettle();
    await tmSettle();
    expect(reads()).toHaveLength(2);
    expect(await (await field(harness, 'acme.invoicing.prefix')).getValueText()).toBe('XY-');
  });

  it("resumes a draft with only its own changes, so a colleague's save of another key since neither conflicts nor is reverted", async () => {
    await start(grants(['General', 'invoicing'], ['Read', 'Save']));
    rig.api.respond('settings/details', () => details({ values: { 'acme.invoicing.padding': 7 }, setKeys: ['acme.invoicing.padding'], entryStamps: { 'acme.invoicing.padding': ROW_STAMP } }));
    const harness = await open('/17/settings/invoicing');
    await edit(harness);
    await (await field(harness, 'acme.invoicing.prefix')).setText('SI-');
    const drafts = TestBed.inject(TmDrafts);
    const draftKey = context()!.details.source.draftKey()!;
    await tmSettleUntil(() => (drafts.load(draftKey) as TmJsonObject | null)?.['model'] !== undefined, 'the draft is written');
    const draft = drafts.load(draftKey) as TmJsonObject;
    // The draft keeps the changed entry alone, with no stamp: the key had no stored row.
    expect((draft['model'] as TmJsonObject)['entries']).toEqual({ 'acme.invoicing.prefix': 'SI-' });
    expect((draft['model'] as TmJsonObject)['entryStamps']).toEqual({});

    // --- A reload, after a colleague changed the padding ---
    TestBed.resetTestingModule();
    await start(grants(['General', 'invoicing'], ['Read', 'Save']));
    rig.api.respond('settings/details', () => details({ values: { 'acme.invoicing.padding': 9 }, setKeys: ['acme.invoicing.padding'], entryStamps: { 'acme.invoicing.padding': LATER_STAMP } }));
    TestBed.inject(TmDrafts).save(draftKey, draft);
    await rig.router.navigateByUrl('/17/settings/invoicing');
    await tmSettleUntil(() => context()?.details.mode() === 'edit' && context()?.details.model().entries['acme.invoicing.prefix'] === 'SI-', 'the draft resumes');
    const resumed = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmSettingsPageHarness);
    await tmSettleUntil(() => document.querySelector('tm-details-notice')?.textContent?.includes('restored') === true, 'the draft resumes');
    expect(await (await resumed.getDetailsPage())!.getNotice()).toBe('Your unsaved changes were restored.');
    expect(context()!.details.model().entries['acme.invoicing.padding']).toBe(9);

    rig.api.respond('settings/save', () => saved(details({ values: { 'acme.invoicing.prefix': 'SI-', 'acme.invoicing.padding': 9 }, setKeys: ['acme.invoicing.prefix', 'acme.invoicing.padding'] }), {}, 'S2'));
    await save(resumed);
    expect(writes().map((call) => call.body)).toEqual([
      { fields: ['entries.acme.invoicing.prefix'], entries: { 'acme.invoicing.prefix': 'SI-' }, expectedEntryStamps: { 'acme.invoicing.prefix': null }, concurrency: 'Check' },
    ]);
  });

  it("says a resumed draft's key changed on the server since, and saves it against the draft's stamp", async () => {
    await start(grants(['General', 'invoicing'], ['Read', 'Save']));
    rig.api.respond('settings/details', () => details({ values: { 'acme.invoicing.padding': 7 }, setKeys: ['acme.invoicing.padding'], entryStamps: { 'acme.invoicing.padding': ROW_STAMP } }));
    const harness = await open('/17/settings/invoicing');
    await edit(harness);
    await (await field(harness, 'acme.invoicing.padding')).setText('8');
    const drafts = TestBed.inject(TmDrafts);
    const draftKey = context()!.details.source.draftKey()!;
    await tmSettleUntil(() => ((drafts.load(draftKey) as TmJsonObject | null)?.['model'] as TmJsonObject | undefined)?.['entries'] !== undefined, 'the draft is written');
    await tmSettle();
    const draft = drafts.load(draftKey) as TmJsonObject;

    TestBed.resetTestingModule();
    await start(grants(['General', 'invoicing'], ['Read', 'Save']));
    rig.api.respond('settings/details', () => details({ values: { 'acme.invoicing.padding': 9 }, setKeys: ['acme.invoicing.padding'], entryStamps: { 'acme.invoicing.padding': LATER_STAMP } }));
    TestBed.inject(TmDrafts).save(draftKey, draft);
    await rig.router.navigateByUrl('/17/settings/invoicing');
    await tmSettleUntil(() => context()?.details.mode() === 'edit', 'the draft resumes');
    await tmSettle();
    const resumed = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmSettingsPageHarness);

    await tmSettleUntil(() => document.querySelector('tm-details-notice')?.textContent?.includes('changed since') === true, 'the draft resumes');
    expect(await (await resumed.getDetailsPage())!.getNotice()).toBe('This record changed since you started editing. Saving will ask how to resolve it.');
    expect(context()!.details.model().entries['acme.invoicing.padding']).toBe(8);
    expect(context()!.details.model().entryStamps['acme.invoicing.padding']).toBe(ROW_STAMP);
  });

  /**
   * Edits the Invoicing prefix as a user with grants, and returns the draft the edit wrote and its key.
   *
   * @param granted - The user's grants.
   * @returns The draft and its key.
   */
  async function draftOfPrefix(granted: ReturnType<typeof grants>): Promise<{ readonly draft: TmJsonObject; readonly draftKey: string }> {
    await start(granted);
    const harness = await open('/17/settings/invoicing');
    await edit(harness);
    await (await field(harness, 'acme.invoicing.prefix')).setText('SI-');
    const drafts = TestBed.inject(TmDrafts);
    const draftKey = context()!.details.source.draftKey()!;
    await tmSettleUntil(() => ((drafts.load(draftKey) as TmJsonObject | null)?.['model'] as TmJsonObject | undefined)?.['entries'] !== undefined, 'the draft is written');
    await tmSettle();
    return { draft: drafts.load(draftKey) as TmJsonObject, draftKey };
  }

  /**
   * Reloads the app with a draft in the tab's storage and a colleague's rename since, and waits for the draft to resume.
   *
   * @param granted - The user's grants.
   * @param stored - The draft and its key.
   * @returns The page's harness.
   */
  async function resumeOverRename(granted: ReturnType<typeof grants>, stored: { readonly draft: TmJsonObject; readonly draftKey: string }): Promise<TmSettingsPageHarness> {
    TestBed.resetTestingModule();
    await start(granted);
    rig.api.respond('settings/details', () => ({ ...details(), general: { ...GENERAL, name1: 'Acme Holdings', modifiedAt: LATER_STAMP } }));
    TestBed.inject(TmDrafts).save(stored.draftKey, stored.draft);
    await rig.router.navigateByUrl('/17/settings/invoicing');
    await tmSettleUntil(() => context()?.details.mode() === 'edit' && context()?.details.model().entries['acme.invoicing.prefix'] === 'SI-', 'the draft resumes');
    await tmSettle();
    return TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmSettingsPageHarness);
  }

  it("resumes a draft of one key over a colleague's rename, keeping the new name and saving the key alone with no typed row's stamp", async () => {
    const granted = grants(['General', 'invoicing'], ['Read', 'Save']);
    const stored = await draftOfPrefix(granted);
    // The draft keeps neither the typed members nor the typed row's stamp: the edit changed none.
    expect(Object.keys(stored.draft['model'] as TmJsonObject).sort()).toEqual(['entries', 'entryStamps']);

    const resumed = await resumeOverRename(granted, stored);
    expect(context()!.details.model()['name1']).toBe('Acme Holdings');
    expect(form()['name1']!().value()).toBe('Acme Holdings');
    await tmSettleUntil(() => document.querySelector('tm-details-notice')?.textContent?.includes('restored') === true, 'the draft resumes');
    expect(await (await resumed.getDetailsPage())!.getNotice()).toBe('Your unsaved changes were restored.');
    expect(context()!.details.source.saveSecurable!()).toBeNull();

    rig.api.respond('settings/save', () => saved(details({ values: { 'acme.invoicing.prefix': 'SI-' }, setKeys: ['acme.invoicing.prefix'] }), {}, 'S2'));
    await save(resumed);
    expect(writes().map((call) => call.body)).toEqual([
      { fields: ['entries.acme.invoicing.prefix'], entries: { 'acme.invoicing.prefix': 'SI-' }, expectedEntryStamps: { 'acme.invoicing.prefix': null }, concurrency: 'Check' },
    ]);
  });

  it("saves a resumed draft of a user who may save Invoicing alone, after a colleague's rename", async () => {
    const granted = [...grants(['General']), ...grants(['invoicing'], ['Read', 'Save'])];
    const resumed = await resumeOverRename(granted, await draftOfPrefix(granted));
    expect(form()['name1']!().readonly()).toBe(true);
    expect(context()!.details.model()['name1']).toBe('Acme Holdings');

    rig.api.respond('settings/save', () => saved(details({ values: { 'acme.invoicing.prefix': 'SI-' }, setKeys: ['acme.invoicing.prefix'] }), {}, 'S2'));
    await save(resumed);
    expect(writes().map((call) => (call.body as TmJsonObject)['fields'])).toEqual([['entries.acme.invoicing.prefix']]);
    expect(context()!.details.mode()).toBe('view');
  });

  it("says a resumed draft's typed member changed on the server since, and saves it against the draft's stamp", async () => {
    const granted = grants(['General', 'invoicing'], ['Read', 'Save']);
    await start(granted);
    const harness = await open('/17/settings/invoicing');
    await edit(harness);
    form()['name1']!().value.set('Acme Trading Co');
    const drafts = TestBed.inject(TmDrafts);
    const draftKey = context()!.details.source.draftKey()!;
    await tmSettleUntil(() => ((drafts.load(draftKey) as TmJsonObject | null)?.['model'] as TmJsonObject | undefined)?.['name1'] !== undefined, 'the draft is written');
    await tmSettle();
    const draft = drafts.load(draftKey) as TmJsonObject;
    expect(draft['model']).toEqual({ name1: 'Acme Trading Co', modifiedAt: STAMP, entries: {}, entryStamps: {} });

    // A colleague changed the region since: the typed row's stamp moved.
    TestBed.resetTestingModule();
    await start(granted);
    rig.api.respond('settings/details', () => ({ ...details(), general: { ...GENERAL, region: 'GB', modifiedAt: LATER_STAMP } }));
    TestBed.inject(TmDrafts).save(draftKey, draft);
    await rig.router.navigateByUrl('/17/settings/invoicing');
    await tmSettleUntil(() => context()?.details.mode() === 'edit', 'the draft resumes');
    await tmSettle();
    const resumed = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmSettingsPageHarness);
    await tmSettleUntil(() => document.querySelector('tm-details-notice')?.textContent?.includes('changed since') === true, 'the draft resumes');
    expect(await (await resumed.getDetailsPage())!.getNotice()).toBe('This record changed since you started editing. Saving will ask how to resolve it.');
    expect([context()!.details.model()['name1'], context()!.details.model()['region']]).toEqual(['Acme Trading Co', 'GB']);

    rig.api.respond('settings/save', () => {
      throw conflict();
    });
    await (await resumed.getDetailsPage())!.click('save');
    await tmSettleUntil(() => writes().length === 1, 'the save leaves');
    expect(writes()[0]!.body).toEqual({ fields: ['Name1'], name1: 'Acme Trading Co', expectedModifiedAt: STAMP, concurrency: 'Check' });
  });

  // --- General ---

  it('asks before a content language changes from a filled value or is removed, and Cancel restores it', async () => {
    await start(grants(['General'], ['Read', 'Save']));
    const harness = await open('/17/settings');
    await edit(harness);

    form()['primaryLanguage']!().value.set('ar');
    await tmSettleUntil(() => modals().length === 1, 'the confirmation opens');
    expect(modals()[0]!.textContent).toContain('Change the primary language from');
    expect(choices()).toEqual(['Cancel', 'Change languages']);
    await choose('Cancel');
    await tmSettleUntil(() => modals().length === 0, 'the confirmation closes');
    expect(context()!.details.model().primaryLanguage).toBe('en');

    // A language added to an empty position asks nothing; removing it asks.
    form()['secondaryLanguage']!().value.set('ar');
    await tmSettle();
    expect(modals()).toHaveLength(0);
    form()['secondaryLanguage']!().value.set(null);
    await tmSettleUntil(() => modals().length === 1, 'the removal confirmation opens');
    expect(modals()[0]!.textContent).toContain('Remove ');
    await choose('Change languages');
    await tmSettleUntil(() => modals().length === 0, 'the confirmation closes');
    expect(context()!.details.model().secondaryLanguage).toBeNull();
  });

  it("offers the language's formats and the region's digits as the Formats card's first options", async () => {
    await start(grants(['General'], ['Read', 'Save']));
    await edit(await open('/17/settings'));
    const loader = TestbedHarnessEnvironment.loader(rig.router.fixture);

    const first = async (selector: string): Promise<string> => {
      const select = await (await loader.getChildLoader(selector)).getHarness(TmSelectHarness);
      const options = await select.getOptions();
      const text = await options[0]!.getText();
      await select.close();
      return text;
    };
    expect(await first('tm-region-field')).toBe('Language default');
    expect(await first('tm-digits-field')).toBe('Region default');
  });

  // --- Secrets ---

  it('replaces a stored secret, sending the new value under its key, and keeps it off the screen, the page context and the draft', async () => {
    const secret = 'acme.integration.marminApiKey';
    await start(grants(['General', 'integration'], ['Read', 'Save']));
    rig.api.respond('settings/details', () => details({ setKeys: [secret], entryStamps: { [secret]: ROW_STAMP } }));
    const harness = await open('/17/settings/integration');
    expect(await (await field(harness, secret)).isDefault()).toBe(false);
    await edit(harness);

    const key = await field(harness, secret);
    await key.clickSecret('Replace');
    await key.setText('sk-new');
    await tmSettle();
    expect(context()!.details.model().entries[secret]).toBe('sk-new');
    // The replacement reaches neither the page context nor the tab's storage, where the draft lives.
    const contexts = TestBed.inject(TmPageContexts);
    expect(JSON.stringify(contexts.current()?.state?.() ?? null)).not.toContain('sk-new');
    const drafts = TestBed.inject(TmDrafts);
    const draftKey = context()!.details.source.draftKey()!;
    await tmSettleUntil(() => drafts.load(draftKey) !== undefined, 'the draft is written');
    expect(JSON.stringify(drafts.load(draftKey))).not.toContain('sk-new');
    rig.api.respond('settings/save', () => saved(details({ setKeys: [secret], entryStamps: { [secret]: ROW_STAMP } }), {}, 'S2'));
    await save(harness);

    expect(writes().map((call) => call.body)).toEqual([
      { fields: [`entries.${secret}`], entries: { [secret]: 'sk-new' }, expectedEntryStamps: { [secret]: ROW_STAMP }, concurrency: 'Check' },
    ]);
    expect(document.querySelector('tm-settings-page')!.textContent).not.toContain('sk-new');
  });

  it("keeps a replaced secret out of the draft after its section has left the screen", async () => {
    const secret = 'acme.integration.marminApiKey';
    await start(grants(['General', 'integration'], ['Read', 'Save']));
    rig.api.respond('settings/details', () => details({ setKeys: [secret], entryStamps: { [secret]: ROW_STAMP } }));
    const harness = await open('/17/settings/integration');
    await edit(harness);
    const key = await field(harness, secret);
    await key.clickSecret('Replace');
    await key.setText('sk-new');
    await tmSettle();

    // A category the user may not read shows the unknown card in place of every section; then General.
    await rig.router.navigateByUrl('/17/settings/payroll');
    await tmSettleUntil(() => document.querySelector('[data-tm-setting="acme.integration.marminApiKey"]')?.checkVisibility() === false, 'the fields leave the screen');
    await rig.router.navigateByUrl('/17/settings/general');
    await tmSettle();
    form()['name1']!().value.set('Acme Holdings');
    const drafts = TestBed.inject(TmDrafts);
    const draftKey = context()!.details.source.draftKey()!;
    await tmSettleUntil(() => ((drafts.load(draftKey) as TmJsonObject | null)?.['model'] as TmJsonObject | undefined)?.['name1'] === 'Acme Holdings', 'the draft is written');

    expect(context()!.details.model().entries[secret]).toBe('sk-new');
    expect(JSON.stringify(drafts.load(draftKey))).not.toContain('sk-new');
    // The draft says a secret was withheld, though its field is off screen.
    expect((drafts.load(draftKey) as TmJsonObject)['withheld']).toBe(true);
  });

  it('says on a resumed draft that a replaced secret was not kept and must be entered again', async () => {
    const secret = 'acme.integration.marminApiKey';
    const granted = grants(['General', 'integration'], ['Read', 'Save']);
    await start(granted);
    rig.api.respond('settings/details', () => details({ setKeys: [secret], entryStamps: { [secret]: ROW_STAMP } }));
    const harness = await open('/17/settings/integration');
    await edit(harness);
    const key = await field(harness, secret);
    await key.clickSecret('Replace');
    await key.setText('sk-new');
    const drafts = TestBed.inject(TmDrafts);
    const draftKey = context()!.details.source.draftKey()!;
    await tmSettleUntil(() => (drafts.load(draftKey) as TmJsonObject | null)?.['withheld'] === true, 'the draft is written');
    const draft = drafts.load(draftKey) as TmJsonObject;
    expect(JSON.stringify(draft)).not.toContain('sk-new');

    // --- A reload: the edit resumes without the secret, and the notice says so ---
    TestBed.resetTestingModule();
    await start(granted);
    rig.api.respond('settings/details', () => details({ setKeys: [secret], entryStamps: { [secret]: ROW_STAMP } }));
    TestBed.inject(TmDrafts).save(draftKey, draft);
    await rig.router.navigateByUrl('/17/settings/integration');
    await tmSettleUntil(() => context()?.details.mode() === 'edit', 'the draft resumes');
    await tmSettle();
    const resumed = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmSettingsPageHarness);
    await tmSettleUntil(() => document.querySelector('tm-details-notice')?.textContent?.includes('restored') === true, 'the draft resumes');
    expect(await (await resumed.getDetailsPage())!.getNotice()).toBe("Your unsaved changes were restored. Secret values weren't kept. Enter them again before saving.");
    expect(context()!.details.model().entries[secret]).toBeUndefined();
  });

  // --- The entities' metadata ---

  it("shows the offline view when the entities' metadata fails to load, and loads it again in place on Try again", async () => {
    const browserPage = new TmFakeSessionHost();
    await start(grants(['General']), { load: false, providers: [tmFakeSessionHostProvider(browserPage)] });
    const entities = TestBed.inject(TmEntities);
    const load = vi.spyOn(entities, 'load').mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await rig.router.navigateByUrl('/17/settings');
    await tmSettleUntil(() => document.querySelector('tm-settings-page tm-route-error button') !== null, 'the offline view shows');
    expect(document.querySelector('tm-settings-page tm-route-error')!.textContent).toContain("You're offline");

    document.querySelector<HTMLButtonElement>('tm-settings-page tm-route-error button')!.click();
    await tmSettleUntil(() => context()?.details.status() === 'ready', 'the settings land');
    expect([load.mock.calls.length, browserPage.reloads]).toEqual([2, 0]);
  });

  it("hands the entities' lost model module to the recovery reload, then loads the document again on Try again, loading nothing more in place", async () => {
    const browserPage = new TmFakeSessionHost();
    await start(grants(['General']), { load: false, providers: [tmFakeSessionHostProvider(browserPage)] });
    // The test providers' recovery declines; the spy records what it was asked.
    const reload = vi.spyOn(TestBed.inject(ɵTmChunkRecovery), 'reload');
    const lost = new TypeError('Failed to fetch dynamically imported module');
    const load = vi.spyOn(TestBed.inject(TmEntities), 'load').mockRejectedValue(lost);
    await rig.router.navigateByUrl('/17/settings');
    await tmSettleUntil(() => document.querySelector('tm-settings-page tm-route-error button') !== null, 'the offline view shows');
    await tmSettleUntil(() => reload.mock.calls.length > 0, 'the recovery is asked');
    expect(reload).toHaveBeenCalledExactlyOnceWith(lost, 'lazy');
    const calls = load.mock.calls.length;

    document.querySelector<HTMLButtonElement>('tm-settings-page tm-route-error button')!.click();
    await tmSettle();
    expect([load.mock.calls.length, browserPage.reloads]).toEqual([calls, 1]);
    expect(document.querySelector('tm-settings-page tm-route-error')).not.toBeNull();
  });

  // --- The save's chunk ---

  it("says the page is offline when the save's code cannot load, keeping the edit and sending nothing", async () => {
    await start(grants(['General', 'invoicing'], ['Read', 'Save']));
    const { TmErrorPresenter } = await import('@tellma/core/errors');
    const present = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined);
    const harness = await open('/17/settings/invoicing');
    await edit(harness);
    await (await field(harness, 'acme.invoicing.prefix')).setText('SI-');
    const load = ɵtmSettingsSaveLoader.load;
    ɵtmSettingsSaveLoader.load = () => Promise.reject(new Error('The chunk failed to load.'));
    try {
      await (await harness.getDetailsPage())!.click('save');
      await tmSettleUntil(() => present.mock.calls.length === 1, 'the presenter shows the failure');
    } finally {
      ɵtmSettingsSaveLoader.load = load;
    }

    const [shown] = present.mock.calls[0]!;
    expect([shown.kind, shown.code]).toEqual(['offline', 'network']);
    expect([writes(), context()!.details.mode(), context()!.details.model().entries['acme.invoicing.prefix']]).toEqual([[], 'edit', 'SI-']);
  });

  it("holds the page under the overlay while Save waits for the save's code, so the copy it checks is the one it sends", async () => {
    await start(grants(['General', 'invoicing'], ['Read', 'Save']));
    const harness = await open('/17/settings/invoicing');
    await edit(harness);
    await (await field(harness, 'acme.invoicing.prefix')).setText('SI-');
    const load = ɵtmSettingsSaveLoader.load;
    let land!: () => void;
    const held = new Promise<void>((resolve) => (land = resolve));
    ɵtmSettingsSaveLoader.load = () => held.then(load);
    rig.api.respond('settings/save', () => saved(details({ values: { 'acme.invoicing.prefix': 'SI-' }, setKeys: ['acme.invoicing.prefix'] }), {}, 'S2'));
    try {
      const page = (await harness.getDetailsPage())!;
      await page.click('save');
      await tmSettle();
      // The checks wait for the chunk: the page is busy, and nothing has been sent.
      expect([context()!.details.busy(), writes().length]).toEqual([true, 0]);
      land();
      await tmSettleUntil(() => context()?.details.mode() === 'view', 'the save lands');
    } finally {
      ɵtmSettingsSaveLoader.load = load;
    }
    expect(writes()).toHaveLength(1);
  });

  // --- A feature's own body ---

  it("renders a feature's own body for its category, and the generic one once a later feature hides it", async () => {
    const tab = { category: 'invoicing', component: () => Promise.resolve(TmTestInvoicingTab) };
    await start(grants(['General', 'invoicing']), { settingsTabs: [tab] });
    let harness = await open('/17/settings/invoicing');
    await tmSettleUntil(() => document.querySelector('.tm-test-invoicing-tab') !== null, 'the feature body loads');
    expect(document.querySelector('.tm-test-invoicing-tab')!.textContent).toBe('Next: INV-00042');
    expect(await harness.getField('acme.invoicing.prefix')).toBeNull();

    TestBed.resetTestingModule();
    await start(grants(['General', 'invoicing']), { settingsTabs: [tab], features: [tmFeature({ key: 'gl', hide: ['settingsTab:invoicing'] })] });
    harness = await open('/17/settings/invoicing');
    expect(document.querySelector('.tm-test-invoicing-tab')).toBeNull();
    expect(await harness.getField('acme.invoicing.prefix')).not.toBeNull();
  });

  // --- Refresh caches ---

  it('refreshes the caches from the menu once confirmed, and says so', async () => {
    await start(grants(['General'], ['Read', 'Save']));
    const harness = await open('/17/settings');
    rig.api.respond('settings/refresh-caches', () => ({}));

    const menu = await (await harness.getDetailsPage())!.openActions();
    expect(await menu.getDisabledReason('Refresh caches')).toBeNull();
    await menu.clickItem('Refresh caches');
    await tmSettleUntil(() => modals().length === 1, 'the confirmation opens');
    expect(modals()[0]!.textContent).toContain('Refresh caches?');
    await choose('Refresh caches');
    await tmSettleUntil(() => rig.api.calls().some((call) => call.route === 'settings/refresh-caches'), 'the refresh is sent');
    await tmSettleUntil(() => document.body.textContent!.includes('Caches refreshed.'), 'the toast shows');
  });

  it('says why Refresh caches is disabled without General\'s Save', async () => {
    await start([...grants(['General']), ...grants(['invoicing'], ['Read', 'Save'])]);
    const harness = await open('/17/settings');

    const menu = await (await harness.getDetailsPage())!.openActions();
    expect(await menu.getDisabledReason('Refresh caches')).toContain('General');
  });

  it('renders the nav, the cards and the fields with their labels and skeletons while the read is held', async () => {
    await start(grants(['General', 'invoicing'], ['Read', 'Save']));
    rig.api.respond('settings/details', () => new Promise<TmJsonObject>(() => undefined));

    // The held read keeps the page unstable, so the harnesses must not wait for it.
    await manualChangeDetection(async () => {
      void rig.router.navigateByUrl('/17/settings/invoicing');
      await tmSettleUntil(() => document.querySelector('tm-setting-field tm-skeleton') !== null, 'the fields draw');
      const harness = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmSettingsPageHarness);

      expect([await harness.getSections(), await harness.getCurrentSection()]).toEqual([['General', 'Invoicing'], 'Invoicing']);
      expect(await (await field(harness, 'acme.invoicing.prefix')).getLabel()).toBe('Prefix');
      expect(document.querySelectorAll('tm-setting-field tm-skeleton')).toHaveLength(2);
      expect([context()!.details.status(), reads().length]).toEqual(['loading', 1]);
    });
  });

  it("re-formats the page's numbers in place once a save changes the region", async () => {
    // English offers a region whose numbers group with dots.
    const languages = tmTestMetadata().languages.map((language) => (language.code === 'en' ? { ...language, regions: [...language.regions, 'DE'] } : language));
    await start(grants(['General', 'invoicing'], ['Read', 'Save']), { metadata: { languages } });
    rig.api.respond('settings/details', () => details({ values: { 'acme.invoicing.padding': 12345 }, setKeys: ['acme.invoicing.padding'] }));
    const harness = await open('/17/settings/invoicing');
    const padding = await field(harness, 'acme.invoicing.padding');
    expect(await padding.getValueText()).toBe('12,345');
    const page = document.querySelector('tm-settings-page');

    await edit(harness);
    form()['region']!().value.set('DE');
    const view = { ...details({ values: { 'acme.invoicing.padding': 12345 }, setKeys: ['acme.invoicing.padding'] }), general: { ...GENERAL, region: 'DE', modifiedAt: LATER_STAMP } };
    rig.api.respond('settings/save', () => ({ details: view, client: { ...rig.docs.settings, region: 'DE' } as unknown as TmJsonObject, settingsTag: 'S2' }));
    await save(harness);
    await tmSettle();

    expect(await (await field(harness, 'acme.invoicing.padding')).getValueText()).toBe('12.345');
    expect([document.querySelector('tm-settings-page'), reads().length]).toEqual([page, 1]);
  });
});
