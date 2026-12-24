// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, Injector, signal, type Type } from '@angular/core';
import { TmLocalization, TmTelemetry, ɵTM_ROUTE_ERROR_VIEWS, ɵtmChunkFailure, ɵTmRouteError, type ɵTmRouteErrorKind, ɵtmRetryInPlace } from '@tellma/core';
import { TM_MODAL_DATA } from '@tellma/core-ui/modal';
import { TmSkeleton } from '@tellma/core-ui/skeleton';

// The content of a modal the shell opens before the code it shows has loaded
// (spec 0027 §7.2, §11): the About and Shortcuts dialogs and a slot's drawer
// open in the click's frame, with this placeholder in the final geometry,
// and the content replaces it as soon as its chunk lands. A chunk that fails
// to load follows spec 0024 §4.4's rule, as the route host does: it is
// reported, the document loads again once when that loses nothing, and
// otherwise the placeholder's place shows client-outdated (Reload) or
// offline (Try again). The opener says that the modal holds no input while
// this placeholder or view shows, so the modal itself never stops the reload.

/** What a lazily loaded modal shows. */
export interface TmShellLazyContentData {
  /** Loads the component the modal shows. */
  readonly load: () => Promise<Type<unknown>>;
  /** The component's inputs. */
  readonly inputs?: Readonly<Record<string, unknown>>;
  /** The placeholder's height, the content's own, so nothing moves when it arrives. */
  readonly height: string;
}

/** A modal's content that loads on open: a placeholder in the content's geometry, then the content. */
@Component({
  selector: 'tm-shell-lazy-content',
  imports: [NgComponentOutlet, TmSkeleton, ɵTmRouteError],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (component(); as component) {
      <ng-container [ngComponentOutlet]="component" [ngComponentOutletInputs]="data.inputs ?? {}" />
    } @else if (failed(); as kind) {
      <!-- Why the chunk did not load, once the update check says. -->
      <tm-route-error [view]="views[kind]" (retry)="retry()" />
    } @else {
      <!-- The placeholder, as tall as the content, announced as loading. -->
      <div class="tm-shell-lazy-content__placeholder" role="status" [style.block-size]="data.height" [attr.aria-label]="loadingLabel()">
        <tm-skeleton [lines]="4" />
      </div>
    }
  `,
  styles: `
    .tm-shell-lazy-content__placeholder {
      box-sizing: border-box;
    }
  `,
})
export class TmShellLazyContent {
  readonly #telemetry = inject(TmTelemetry);
  readonly #injector = inject(Injector);
  readonly #life = inject(DestroyRef);
  readonly #component = signal<Type<unknown> | null>(null);
  readonly #failed = signal<ɵTmRouteErrorKind | null>(null);
  // What the last load rejected with, which decides what Try again does.
  #error: unknown;

  /** What the modal shows. */
  protected readonly data = inject<TmShellLazyContentData>(TM_MODAL_DATA);

  /** The loaded component, or `null` while it loads. */
  protected readonly component = this.#component.asReadonly();

  /** Why the component failed to load, or `null` while it loads or has loaded. */
  protected readonly failed = this.#failed.asReadonly();

  /** The inline views of a chunk that did not load. */
  protected readonly views = ɵTM_ROUTE_ERROR_VIEWS;

  /** The placeholder's status. */
  protected readonly loadingLabel = inject(TmLocalization).ɵtext('tm.shellOverlays.dialogs.loading');

  /** Creates the content, which starts loading its component. */
  constructor() {
    this.#load();
  }

  /**
   * The offline view's Try again: loads the document again after a module
   * that failed to load, unless that could lose work or the browser is
   * offline; after any other failure, loads the component again in place.
   */
  protected retry(): void {
    if (ɵtmRetryInPlace(this.#injector, this.#error)) {
      this.#failed.set(null);
      this.#load();
    }
  }

  /**
   * Loads the component; a failure is reported, and the update check picks
   * the view when the document does not load again. A modal closed
   * meanwhile asks for no reload, since nobody waits for its content.
   */
  #load(): void {
    this.data.load().then(
      (component) => this.#component.set(component),
      async (error: unknown) => {
        this.#error = error;
        this.#telemetry.error(error, { where: 'tm-shell-lazy-content' });
        if (!this.#life.destroyed) {
          this.#failed.set(await ɵtmChunkFailure(this.#injector, error));
        }
      },
    );
  }
}
