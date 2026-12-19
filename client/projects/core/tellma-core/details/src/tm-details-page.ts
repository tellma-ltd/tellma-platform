// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type InputSignal,
  type InputSignalWithTransform,
  signal,
  type Type,
} from '@angular/core';
import type { TmJsonObject, TmLazyComponent } from '@tellma/core';

import type { TmDetailsCrumb } from './tm-details-context';
import { TmDetailsController } from './tm-details-controller';
import { TmDetailsFrame } from './tm-details-frame';
import type { TmDetailsSource } from './tm-details-source';

// The source page (spec 0031 §3.1): the details host over a source and a
// layout the page gives, such as a settings page over its own endpoints.
// It has the host's lifecycle, header and band, but no New, pager or clone:
// it is not an entity's routed page. It draws a crumb only when the page
// gives one, and its layout may fill the band as a page hatch does, as the
// report studio's edit page has both (spec 0034 §12.1); a page that edits a
// record apart from the record's own page sends Cancel back there. Its header may be
// the compact one (spec 0031 §5.4), which a routed page takes from its
// declaration.

/**
 * A details page over a given source and layout: the record's header,
 * modes, loading and errors, with the layout in the band.
 *
 * @example
 * ```html
 * <tm-details-page [source]="source" [layout]="layout" />
 * <tm-details-page [source]="source" [layout]="studio" hatch header="compact" [crumb]="{ url: reportsUrl, label: reports }" [cancelUrl]="reportUrl" />
 * ```
 */
@Component({
  selector: 'tm-details-page',
  imports: [TmDetailsFrame],
  providers: [TmDetailsController],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<tm-details-frame />`,
  styles: `
    /* The page fills its container: the frame splits it into the header and the band. */
    :host {
      display: block;
      block-size: 100%;
    }
  `,
})
export class TmDetailsPage {
  /** Where the page reads and writes its record. */
  readonly source: InputSignal<TmDetailsSource<unknown>> = input.required<TmDetailsSource<unknown>>();

  /** The layout the band renders: a component, or its loader. */
  readonly layout: InputSignal<TmLazyComponent | Type<unknown>> = input.required<TmLazyComponent | Type<unknown>>();

  /** Whether the layout fills the band as the whole body region, with its own scroll, as a page hatch does; it does not when omitted. */
  readonly hatch: InputSignalWithTransform<boolean, unknown> = input(false, { transform: booleanAttribute });

  /**
   * The header's form: `compact` is one title row ending in the page's
   * action bar, which shows the page's primary actions in every mode, as a
   * hatch's compact header does; the standard header when omitted.
   */
  readonly header: InputSignal<'standard' | 'compact'> = input<'standard' | 'compact'>('standard');

  /** The link above the title, such as back to the record's own page; none when omitted. */
  readonly crumb: InputSignal<TmDetailsCrumb | null> = input<TmDetailsCrumb | null>(null);

  /** What the page says when a create's save lands on it, such as "Report saved."; the host's "Saved" when omitted. */
  readonly savedAnnouncement: InputSignal<string | null> = input<string | null>(null);

  /**
   * Where Cancel leads once it has discarded an edit, such as the record's
   * own page that the edit opened from, through Back when the page opened
   * from there; the page stays, in view mode, when omitted or refused.
   */
  readonly cancelUrl: InputSignal<string | null> = input<string | null>(null);

  /** Sets the page up over its inputs. */
  constructor() {
    inject<TmDetailsController<TmJsonObject>>(TmDetailsController).ɵsetup({
      source: computed(() => this.source() as TmDetailsSource<TmJsonObject>),
      cloneSource: signal(null).asReadonly(),
      layout: this.layout,
      routed: false,
      hatch: this.hatch,
      header: this.header,
      crumb: this.crumb,
      cancelUrl: this.cancelUrl,
      saved: this.savedAnnouncement,
    });
  }
}
