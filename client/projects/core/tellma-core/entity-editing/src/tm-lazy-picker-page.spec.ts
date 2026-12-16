// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, inject, type Provider, signal, type Type } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { type HarnessLoader, HarnessPredicate } from '@angular/cdk/testing';
import type { TmId } from '@tellma/core';
import { TmEntityFieldHarness } from '@tellma/core-testing';
import type { TmEntityPickerPageData } from '@tellma/core-ui/entity-picker';
import { TM_MODAL_DATA, TmModalRef } from '@tellma/core-ui/modal';
import { TmButtonHarness, TmEmptyStateHarness, TmModalHarness, type TmEntityPickerHarness } from '@tellma/core-ui-testing';
import { ɵTM_PICKER_DEPTH, ɵTM_PICKER_PAGES, type TmEntityPickerContext, type ɵTmPickerPages } from '@tellma/core/entity';

import { tmEntityRig, type TmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { tmFakeSessionHostProvider, TmFakeSessionHost } from '../../src/session/tm-session.testing.util';
import { TmEntityField } from './tm-entity-field';

// The page an entity picker opens: the built-in search page while no page
// family provides one, a loaded page rendered in the modal with the picker's data,
// the family each kind loads, each family providing its own half, the
// page's depth in nested picker modals, a retry after a failed load (in
// place, or the document again after a module that failed to load, unless
// the browser is offline), and one report per page shown.

/** A page family's search page, as the test provides it: it shows its context and picks a customer. */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p class="stub-page">{{ context.entity }} {{ context.kind }} {{ context.filter }}</p>
    <p class="stub-depth">{{ depth }}</p>
    <button type="button" class="stub-pick" (click)="pick()">Pick</button>
  `,
})
class TmStubPage {
  readonly #ref = inject<TmModalRef<unknown>>(TmModalRef);

  /** The picker's context. */
  readonly context = (inject(TM_MODAL_DATA) as TmEntityPickerPageData).context as TmEntityPickerContext;

  /** The page's depth in nested picker modals. */
  readonly depth = inject(ɵTM_PICKER_DEPTH);

  /** Closes with a pick, as a search page does. */
  pick(): void {
    this.#ref.close({ id: 7, label: '1101 - Cash', item: { id: 7, code: '1101', name: 'Cash' } });
  }
}

/** A page family's search page that holds a customer field of its own, whose picker opens a nested modal. */
@Component({
  imports: [TmEntityField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p class="stub-depth">{{ depth }}</p>
    <tm-entity-field class="stub-nested" entity="acme.Customer" aria-label="Nested customer" />
  `,
})
class TmNestingPage {
  /** The page's depth in nested picker modals. */
  readonly depth = inject(ɵTM_PICKER_DEPTH);
}

/** One customer field with a filter. */
@Component({
  imports: [TmEntityField],
  template: `<tm-entity-field entity="acme.Customer" aria-label="Customer" filter="IsActive = true" [(value)]="customerId" />`,
})
class TmPageHost {
  /** The field's value. */
  readonly customerId = signal<TmId | null>(null);
}

/** A started host. */
interface TmPageTest {
  /** The rig. */
  readonly rig: TmEntityRig;
  /** The fixture. */
  readonly fixture: ComponentFixture<TmPageHost>;
  /** The field. */
  readonly field: TmEntityFieldHarness;
  /** A loader at the document's root, where the modal renders. */
  readonly root: HarnessLoader;
}

/**
 * Starts the host with the page families' halves, none when omitted, and
 * opens the field's advanced search.
 *
 * @param families - Each family's half, provided in order.
 * @param more - Providers beside the families', such as a test's own browser.
 * @returns The test.
 */
async function openSearch(families: readonly ɵTmPickerPages[] = [], more: readonly Provider[] = []): Promise<TmPageTest> {
  const providers = [...families.map((pages) => ({ provide: ɵTM_PICKER_PAGES, multi: true, useValue: pages })), ...more];
  const rig = await tmEntityRig({ access: { isSystem: true }, providers });
  rig.api.respond('customers/query', { rows: { columns: [], rows: [] } });
  const fixture = TestBed.createComponent(TmPageHost);
  await fixture.whenStable();
  const field = await TestbedHarnessEnvironment.loader(fixture).getHarness(TmEntityFieldHarness);
  await (await field.getPicker()).clickMagnifier();
  await settle(fixture);
  return { rig, fixture, field, root: TestbedHarnessEnvironment.documentRootLoader(fixture) };
}

/**
 * Waits for the views and the loads they started to settle.
 *
 * @param fixture - The fixture.
 */
async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await tmSettle();
  await fixture.whenStable();
}

/**
 * The button with a text.
 *
 * @param root - The loader.
 * @param text - The button's text.
 * @returns The button.
 */
async function button(root: HarnessLoader, text: string): Promise<TmButtonHarness> {
  for (const candidate of await root.getAllHarnesses(TmButtonHarness)) {
    if ((await candidate.getText()).trim() === text) {
      return candidate;
    }
  }
  throw new Error(`No button reads '${text}'.`);
}

/**
 * Clicks the open dropdown's footer row with a caption.
 *
 * @param picker - The picker.
 * @param caption - The row's caption.
 */
async function footerRow(picker: TmEntityPickerHarness, caption: string): Promise<void> {
  for (const option of await picker.getOptions()) {
    if ((await option.isAction()) && (await option.getText()) === caption) {
      return option.click();
    }
  }
  throw new Error(`No footer row reads '${caption}'.`);
}

/**
 * A page family's loader that records each load and gives the stub page.
 *
 * @param loads - The loads, by family.
 * @param family - The family.
 * @returns The loader.
 */
function stubFamily(loads: string[], family: string): () => Promise<Type<unknown>> {
  return () => {
    loads.push(family);
    return Promise.resolve(TmStubPage as Type<unknown>);
  };
}

/** The picker-page events recorded so far. */
function pageEvents(rig: TmEntityRig): unknown[] {
  return rig.telemetry
    .recent()
    .filter((item) => item.name === 'tm.entity.picker-page')
    .map((item) => item.props);
}

describe('TmLazyPickerPage', () => {
  // The built-in search page loads with the search entry point, whose chunk is warmed so its first load settles.
  beforeAll(async () => {
    await import('@tellma/core/search' as string);
  });

  it('loads the built-in search page while no page family provides one, and reports a dismissed page', async () => {
    const { rig, root, fixture } = await openSearch();
    await tmSettleUntil(() => document.querySelector('tm-search-picker-page') !== null, 'the built-in search page loads');
    expect(document.querySelector('tm-search-picker-page tm-search-host')).not.toBeNull();

    await (await root.getHarness(TmModalHarness)).close();
    await settle(fixture);
    expect(await root.getAllHarnesses(TmModalHarness)).toEqual([]);
    expect(pageEvents(rig)).toEqual([{ page: 'search', outcome: 'dismissed' }]);
  });

  it('renders the loaded page with the picker’s context, whose pick the field takes, reported once', async () => {
    const loads: string[] = [];
    const { rig, root, fixture } = await openSearch([{ search: stubFamily(loads, 'search') }]);
    expect(loads).toEqual(['search']);
    expect(await (await root.getHarness(TmModalHarness)).getBodyText()).toContain('acme.Customer search IsActive = true');

    (document.querySelector('.stub-pick') as HTMLButtonElement).click();
    await settle(fixture);
    expect(fixture.componentInstance.customerId()).toBe(7);
    expect(pageEvents(rig)).toEqual([{ page: 'search', outcome: 'picked' }]);
  });

  it('loads the details family’s page for Create and Edit, each family providing its own half', async () => {
    const loads: string[] = [];
    const { rig, root, fixture, field } = await openSearch([{ search: stubFamily(loads, 'search') }, { details: stubFamily(loads, 'details') }]);
    const closeModal = async (): Promise<void> => {
      await (await root.getHarness(TmModalHarness)).close();
      await settle(fixture);
    };
    await closeModal();

    // Create, from the footer row the binding labels.
    const picker = await field.getPicker();
    await picker.open();
    await settle(fixture);
    await footerRow(picker, 'New customer…');
    await settle(fixture);
    expect(await (await root.getHarness(TmModalHarness)).getBodyText()).toContain('acme.Customer create');
    await closeModal();

    // Edit, offered once a value is chosen.
    rig.names.remember('acme.Customer', [{ id: 7, code: '1101', name: 'Cash' }]);
    fixture.componentInstance.customerId.set(7);
    await settle(fixture);
    await picker.open();
    await settle(fixture);
    await footerRow(picker, 'Edit…');
    await settle(fixture);
    expect(await (await root.getHarness(TmModalHarness)).getBodyText()).toContain('acme.Customer edit');
    await closeModal();

    expect(loads).toEqual(['search', 'details', 'details']);
  });

  it('loads the later provider’s half where two provide the same one, the other half kept', async () => {
    const loads: string[] = [];
    const { root } = await openSearch([
      { search: stubFamily(loads, 'first search'), details: stubFamily(loads, 'details') },
      { search: stubFamily(loads, 'second search') },
    ]);
    expect(loads).toEqual(['second search']);
    expect(await (await root.getHarness(TmModalHarness)).getBodyText()).toContain('acme.Customer search');
  });

  it('gives the page its depth: one in a first picker modal, and again in the next one', async () => {
    const { root, fixture } = await openSearch([{ search: stubFamily([], 'search') }]);
    expect(document.querySelector('.stub-depth')?.textContent).toBe('1');

    // A page closed leaves no depth behind: the next modal is a first one again.
    await (await root.getHarness(TmModalHarness)).close();
    await settle(fixture);
    const picker = await (await TestbedHarnessEnvironment.loader(fixture).getHarness(TmEntityFieldHarness)).getPicker();
    await picker.clickMagnifier();
    await settle(fixture);
    expect(document.querySelector('.stub-depth')?.textContent).toBe('1');
  });

  it('gives a picker page opened from inside another one the next depth', async () => {
    const { root, fixture } = await openSearch([{ search: () => Promise.resolve(TmNestingPage as Type<unknown>) }]);
    const nested = await root.getHarness(new HarnessPredicate(TmEntityFieldHarness, { selector: '.stub-nested' }));
    await (await nested.getPicker()).clickMagnifier();
    await settle(fixture);
    expect([...document.querySelectorAll('.stub-depth')].map((depth) => depth.textContent)).toEqual(['1', '2']);
  });

  it('offers a retry when the page fails to load, and reports a dismissed page', async () => {
    let attempts = 0;
    const { rig, root, fixture } = await openSearch([
      { search: () => (++attempts === 1 ? Promise.reject(new Error('offline')) : Promise.resolve(TmStubPage as Type<unknown>)) },
    ]);
    const failed = await root.getHarness(TmEmptyStateHarness);
    expect([await failed.getHeading(), await failed.getTone()]).toEqual(["This page couldn't be loaded.", 'error']);

    await (await button(root, 'Try again')).click();
    await settle(fixture);
    expect(document.querySelector('.stub-page')).not.toBeNull();

    await (await root.getHarness(TmModalHarness)).close();
    await settle(fixture);
    expect(fixture.componentInstance.customerId()).toBeNull();
    expect(pageEvents(rig)).toEqual([{ page: 'search', outcome: 'dismissed' }]);
  });

  it("loads the document again on Try again after the page's module failed to load, importing nothing more in place", async () => {
    const page = new TmFakeSessionHost();
    let attempts = 0;
    const { root, fixture } = await openSearch(
      [
        {
          search: () => {
            attempts++;
            return Promise.reject(new TypeError('Failed to fetch dynamically imported module'));
          },
        },
      ],
      [tmFakeSessionHostProvider(page)],
    );
    await root.getHarness(TmEmptyStateHarness);

    await (await button(root, 'Try again')).click();
    await settle(fixture);
    expect(page.reloads).toBe(1);
    expect(attempts).toBe(1);
  });

  it("keeps the failure on Try again after the page's module failed to load while the browser is offline", async () => {
    const page = new TmFakeSessionHost();
    let attempts = 0;
    const { root, fixture } = await openSearch(
      [
        {
          search: () => {
            attempts++;
            return Promise.reject(new TypeError('Failed to fetch dynamically imported module'));
          },
        },
      ],
      [tmFakeSessionHostProvider(page)],
    );
    await root.getHarness(TmEmptyStateHarness);

    const offline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    try {
      await (await button(root, 'Try again')).click();
      await settle(fixture);
    } finally {
      offline.mockRestore();
    }
    expect([page.reloads, attempts]).toEqual([0, 1]);
    expect(await (await root.getHarness(TmEmptyStateHarness)).getHeading()).toBe("This page couldn't be loaded.");
  });
});
