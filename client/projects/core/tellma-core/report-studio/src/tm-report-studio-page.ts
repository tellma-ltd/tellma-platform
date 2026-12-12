// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, inject, Injector, input, type InputSignal, type Signal } from '@angular/core';
import { TmEntities, type TmJsonObject, TmUrls } from '@tellma/core';
import { type TmDetailsCrumb, TmDetailsPage, type TmDetailsSource, tmEntitySource } from '@tellma/core/details';
import { TmDrafts } from '@tellma/core/drafts';

import { TmReportStudio } from './tm-report-studio';
import { ɵtmStudioStrings } from './tm-report-studio-strings';

// The studio's edit page (spec 0034 §12.1): the details host over the
// stored report, with the studio filling the body as a page hatch does
// and a crumb back to the report's own page. Its draft lives under a key
// apart from the report page's, so a studio edit never resumes on the
// report page. A create's first save lands here with its snapshot
// remembered, so the page reads nothing, and says "Report saved." in the
// host's place (spec 0034 §12.9); the studio takes the create's workspace
// from the handoff. Its header is the compact one, as create mode's is, so
// the studio's primary actions (Preview, Share) show in the action bar in
// edit mode too (spec 0034 §13).

/**
 * The studio's edit page at `/{t}/reports/{id}/studio`: a stored report in
 * the studio, in edit mode whenever the user may edit it.
 *
 * @example
 * ```ts
 * tmPage('reports/:id/studio', { component: () => import('@tellma/core/report-studio').then((m) => m.TmReportStudioPage), titleKey: 'tm.studio.title' });
 * ```
 */
@Component({
  selector: 'tm-report-studio-page',
  imports: [TmDetailsPage],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<tm-details-page [source]="source" [layout]="studio" hatch header="compact" [crumb]="crumb()" [savedAnnouncement]="saved()" />`,
  styles: `
    /* The page fills the shell's body region. */
    :host {
      display: block;
      block-size: 100%;
    }
  `,
})
export class TmReportStudioPage {
  /** The report's id, from the route. */
  readonly id: InputSignal<string> = input.required<string>();

  readonly #urls = inject(TmUrls);

  /** The studio, the page's layout. */
  protected readonly studio = TmReportStudio;

  /** The report's details source, with the studio's own draft key. */
  protected readonly source: TmDetailsSource<TmJsonObject>;

  /** What a create's save says as it lands here. */
  protected readonly saved: Signal<string> = ɵtmStudioStrings(inject(Injector)).ɵtext('tm.studio.saved');

  /** The crumb: the report's title, linking to its own page. */
  protected readonly crumb: Signal<TmDetailsCrumb> = computed(() => ({ url: this.#urls.details('core.Report', this.#id()) }));

  /** The report's id as a number. */
  readonly #id = computed(() => Number(this.id()));

  /** Builds the source over the route's id. */
  constructor() {
    const drafts = inject(TmDrafts);
    const source = tmEntitySource<TmJsonObject>(inject(TmEntities).get('core.Report'), this.#id);
    // Spec 0034 §12.1: TmDrafts.key(t, 'core.Report/studio', id), a key apart from the report page's.
    this.source = {
      ...source,
      draftKey: computed(() => {
        const tenantId = this.#urls.tenantId();
        return tenantId === null ? null : drafts.key(tenantId, 'core.Report/studio', this.#id());
      }),
    };
  }
}
