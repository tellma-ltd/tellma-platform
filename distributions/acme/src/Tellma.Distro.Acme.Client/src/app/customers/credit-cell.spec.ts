// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { NgComponentOutlet } from '@angular/common';
import { ApplicationInitStatus, ChangeDetectionStrategy, Component, input, signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  provideTellma,
  TmEntities,
  type TmColumnInput,
  type TmColumnPlan,
  tmEnglish,
  TmPermissions,
  type TmPlanRow,
} from '@tellma/core';
import { TmFormats, tmSelectPlan } from '@tellma/core/entity';
import { provideTellmaStateTesting, provideTellmaTesting, tmTestEntities, tmTestMetadata } from '@tellma/core-testing';

import { acmeFeature } from '../acme.feature';
import CreditCell from './credit-cell';

// The customers' credit-limit cell, rendered as the search page renders a
// declared cell: in a component outlet, with the row's value, the row and
// the column of a select plan over the platform's recorded customer model.
// It shows the limit as the grid's own cell of the column would, and a bar
// of the limit's share of a full bar, empty without credit and full past it.

/** Renders a cell component with the three inputs the search page hands it. */
@Component({
  selector: 'acme-test-cell-host',
  imports: [NgComponentOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ng-container *ngComponentOutlet="cell(); inputs: { value: value(), row: row(), column: column() }" />`,
})
class AcmeTestCellHost {
  /** The cell component. */
  readonly cell = input.required<Type<unknown>>();

  /** The cell's value. */
  readonly value = input.required<unknown>();

  /** The cell's row. */
  readonly row = input.required<TmPlanRow>();

  /** The cell's column. */
  readonly column = input.required<TmColumnPlan>();
}

/**
 * A customer row of a credit limit, as a plan's rows read the wire.
 *
 * @param limit - The limit, as decimal text.
 * @returns The row.
 */
function customer(limit: string): TmPlanRow {
  return { id: 5, get: (path) => (path === 'CreditLimit' ? limit : null) };
}

describe("Acme's credit-limit cell", () => {
  let column: TmColumnPlan;

  beforeEach(async () => {
    // --- A user who reads everything, unfiltered: a plan keeps only the columns its user may read ---
    vi.spyOn(TmPermissions.prototype, 'can').mockReturnValue(signal(true));
    vi.spyOn(TmPermissions.prototype, 'filtered').mockReturnValue(signal(false));

    // --- The platform's recorded customer model, with Acme's own feature ---
    const { summaries, chunk } = tmTestEntities();
    TestBed.configureTestingModule({
      providers: [
        provideTellma({
          metadata: {
            core: () => Promise.resolve(tmTestMetadata({ entities: summaries })),
            entities: () => Promise.resolve(chunk),
            contracts: () => Promise.resolve({ fingerprints: {}, long: [], idempotent: [] }),
            strings: { en: () => Promise.resolve({}) },
          },
          languages: [tmEnglish()],
          features: [acmeFeature],
        }),
        provideTellmaTesting(),
        provideTellmaStateTesting(),
      ],
    });
    await TestBed.inject(ApplicationInitStatus).donePromise;
    const entities = TestBed.inject(TmEntities);
    await entities.load();
    column = TestBed.runInInjectionContext(() => tmSelectPlan(entities.get('acme.Customer'), ['CreditLimit'])).columns[0]!;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /**
   * Renders the cell over a row of a limit.
   *
   * @param limit - The limit, as decimal text.
   * @returns The cell's element.
   */
  function render(limit: string): HTMLElement {
    const fixture = TestBed.createComponent(AcmeTestCellHost);
    fixture.componentRef.setInput('cell', CreditCell);
    fixture.componentRef.setInput('value', limit);
    fixture.componentRef.setInput('row', customer(limit));
    fixture.componentRef.setInput('column', column);
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).querySelector('acme-credit-cell')!;
  }

  it('shows the limit as the grid formats the column, beside a bar of its share named by it', () => {
    const cell = render('250000.0000');
    const text = TestBed.inject(TmFormats).cell(column, customer('250000.0000'));
    const bar = cell.querySelector('[role="progressbar"]')!;

    expect(text).toContain('250,000');
    expect(cell.querySelector('.acme-credit-cell__text')?.textContent?.trim()).toBe(text);
    expect(bar.getAttribute('aria-valuenow')).toBe('25');
    expect(bar.getAttribute('aria-label')).toBe(text);
  });

  it('shows an empty bar without credit, never the loading sweep, and a full one past the full limit', () => {
    const none = render('0.0000');
    const past = render('4000000.0000');

    expect(none.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('0');
    expect(none.querySelector('.tm-progress-bar__fill--sweep')).toBeNull();
    expect(past.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('100');
  });

  it("is the cell the customers' declaration loads for the credit limit's column", async () => {
    const declared = acmeFeature.entities?.find((entity) => entity.name === 'acme.Customer')?.['columns'] as readonly TmColumnInput<string>[];
    const credit = declared.find((entry) => typeof entry === 'object' && 'path' in entry && entry.path === 'CreditLimit');
    const load = typeof credit === 'object' && 'display' in credit ? credit.display : undefined;

    expect(load).toBeTypeOf('function');
    expect(((await load!()) as { readonly default: unknown }).default).toBe(CreditCell);
  });
});
