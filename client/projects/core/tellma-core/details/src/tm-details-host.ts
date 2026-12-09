// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  Injector,
  input,
  type InputSignal,
  runInInjectionContext,
  type Signal,
  type Type,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import {
  TmApiError,
  type TmDetailsDeclaration,
  type TmEntityDescriptor,
  TmEntities,
  type TmId,
  type TmJsonObject,
  type TmLazyComponent,
} from '@tellma/core';

import { TmDetailsController } from './tm-details-controller';
import { TmDetailsFrame } from './tm-details-frame';
import { tmDetailsRouteId } from './tm-details-model';
import { type TmDetailsSource, tmEntitySource } from './tm-details-source';

// The routed details page (spec 0031 §3.1): the route host renders it on
// `/{t}/{segment}/{id}` and `/{t}/{segment}/new`, with the entity, the id,
// a create's `clone` query and a record's `child` query (spec 0031 §14.1)
// as inputs. A step to another id changes the input in place, which
// re-keys the record and keeps the header; the layout comes from the
// entity's `details` declaration, whose page hatch (spec 0031 §3.7) also
// decides the header's form, whether the page edits and refreshes itself,
// and takes the route's query as its inputs.

/**
 * The layout an entity's `details` declaration names for a mode: the
 * layout itself, or the hatch's `page`, or its `create` in create mode.
 * Internal: the routed host and the picker's page read it.
 *
 * @param descriptor - The entity's descriptor.
 * @param create - Whether the record is new.
 * @returns The layout's loader.
 */
export function tmDetailsLayoutOf(descriptor: TmEntityDescriptor, create: boolean): TmLazyComponent {
  const details = descriptor.declaration['details'] as TmLazyComponent | { readonly page: TmLazyComponent; readonly create?: TmLazyComponent } | undefined;
  if (typeof details === 'function') {
    return details;
  }
  const layout = details === undefined ? undefined : create ? (details.create ?? details.page) : details.page;
  // The route table opens no details page without a layout; a load that cannot succeed shows the error state.
  return layout ?? (() => Promise.reject(new Error(`The entity '${descriptor.name}' declares no details page.`)));
}

/**
 * An entity's `details` declaration when it is a hatch, `{ page }`, rather
 * than a layout of the kit. Internal: the routed host and the picker's page
 * read it.
 *
 * @param descriptor - The entity's descriptor.
 * @returns The hatch's declaration, or `null` for a layout of the kit.
 */
export function tmDetailsHatchOf(descriptor: TmEntityDescriptor): TmDetailsDeclaration<string> | null {
  const details = descriptor.declaration['details'];
  return details !== undefined && details !== null && typeof details === 'object' ? (details as TmDetailsDeclaration<string>) : null;
}

/**
 * Loads the entity picker's Create and Edit page, the details page in the
 * picker's modal, from a chunk of its own. Internal: the picker page loads
 * it through the details entry point.
 *
 * @returns The page's component.
 */
export function ɵtmDetailsPickerPage(): Promise<Type<unknown>> {
  return import('./tm-details-picker-page').then((chunk) => chunk.TmDetailsPickerPage);
}

/**
 * The routed details page of an entity's record, in view, edit and create
 * mode. Internal: the route table renders it; a distribution names the
 * layout with the entity's `details` declaration.
 */
@Component({
  selector: 'tm-details-host',
  imports: [TmDetailsFrame],
  providers: [TmDetailsController],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<tm-details-frame />`,
  styles: `
    /* The page fills the shell's main: the frame splits it into the header and the band. */
    :host {
      display: block;
      block-size: 100%;
    }
  `,
})
export class TmDetailsHost {
  /** The routed entity's name, such as `acme.Customer`. */
  readonly entity: InputSignal<string> = input.required<string>();

  /** The route's record id; absent on the create route. */
  readonly id: InputSignal<string | undefined> = input<string>();

  /** The create route's `clone` query: the id of the record a new one copies. */
  readonly clone: InputSignal<string | undefined> = input<string>();

  /** The view route's `child` query: the child row to show, as `{Collection}:{id}`. */
  readonly child: InputSignal<string | undefined> = input<string>();

  /** Sets the page up over the routed entity's source and layout. */
  constructor() {
    const injector = inject(Injector);
    const entities = inject(TmEntities);
    const descriptor = computed(() => entities.get(this.entity()));
    const keyType = computed(() => descriptor().key.type);
    // An id the route matched that no record of the key's type can have, such
    // as an int key's past the safe integers, stays as its text (a digit
    // string, which is a decimal's own form): it shows the not-found state,
    // never create mode.
    const routeId = (text: string | undefined): TmId | null =>
      text === undefined ? null : (tmDetailsRouteId(text, keyType()) ?? (text as TmId));
    const unreadable = (text: string | undefined): boolean => text !== undefined && tmDetailsRouteId(text, keyType()) === null;
    const id = computed(() => routeId(this.id()));
    const cloneId = computed(() => (this.id() === undefined ? routeId(this.clone()) : null));

    // --- One source per entity, whose id follows the route; the copied record's has a fixed id ---
    // The sources follow the entity's name, not its descriptor, which a change
    // of the tenant's shape replaces: a new source would read the record again.
    const sourceOf = (name: string, recordId: Signal<TmId | null>, missing: boolean): TmDetailsSource<TmJsonObject> =>
      untracked(() => {
        const of = runInInjectionContext(injector, () => tmEntitySource<TmJsonObject>(entities.get(name), recordId));
        return missing ? { ...of, read: () => Promise.reject(new TmApiError({ kind: 'not-found' })) } : of;
      });
    const source = computed(() => sourceOf(this.entity(), id, unreadable(this.id())));
    const cloneSource = computed(() => {
      const copied = cloneId();
      const missing = unreadable(this.clone());
      return copied === null ? null : sourceOf(this.entity(), computed(() => copied), missing);
    });

    inject<TmDetailsController<TmJsonObject>>(TmDetailsController).ɵsetup({
      source,
      cloneSource,
      layout: computed(() => tmDetailsLayoutOf(descriptor(), id() === null)),
      routed: true,
      child: this.child,
      hatch: computed(() => tmDetailsHatchOf(descriptor()) !== null),
      declaration: computed(() => tmDetailsHatchOf(descriptor())),
      query: toSignal(inject(ActivatedRoute).queryParams, { requireSync: true }) as Signal<Readonly<Record<string, string>>>,
    });
  }
}
