// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TmEntities, type TmEntityType } from '@tellma/core';
import { TmAttentionText } from '@tellma/core/attention-rows';
import { TmIcon, TmIconRegistry } from '@tellma/core-ui/icon';
import FileText from 'lucide/dist/esm/icons/file-text.mjs';

import { TmAttentionCell } from './tm-attention-cell';

// The Assignments page's target cell (spec 0028 §10.4): the target entity's
// icon, the caption's "{entity} {code}" with the code in its own isolate,
// and the caption's detail (§11.3), on the row's one line. Its column is the
// assignment's resource; the caption and the target's id are selected beside
// it.

/**
 * The Assignments page's target cell: the target entity's icon, its caption
 * and its detail.
 */
@Component({
  selector: 'tm-assignment-target-cell',
  imports: [TmIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The entity's declared icon when the app registered it, else a document. -->
    @if (iconName(); as name) {
      <tm-icon class="tm-assignment-target-cell__icon" size="sm" [name]="name" />
    } @else {
      <tm-icon class="tm-assignment-target-cell__icon" size="sm" [svg]="fallbackIcon" />
    }
    <span class="tm-assignment-target-cell__title">
      @for (segment of caption().titleSegments; track $index) {
        @if (segment.arg) {
          <bdi>{{ segment.text }}</bdi>
        } @else {
          {{ segment.text }}
        }
      }
    </span>
    @if (caption().detail; as detail) {
      <span class="tm-assignment-target-cell__detail">{{ detail }}</span>
    }
  `,
  host: { class: 'tm-assignment-target-cell' },
  styles: `
    /* One line at the row's height: the caption and detail share what is left after the icon. */
    :host {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-inline-size: 0;
      white-space: nowrap;
    }

    .tm-assignment-target-cell__icon {
      flex: none;
      color: var(--text-secondary);
    }

    .tm-assignment-target-cell__title,
    .tm-assignment-target-cell__detail {
      min-inline-size: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .tm-assignment-target-cell__title {
      flex: 0 1 auto;
    }

    .tm-assignment-target-cell__detail {
      flex: 1 1 0;
      color: var(--text-secondary);
    }
  `,
})
export class TmAssignmentTargetCell extends TmAttentionCell<string> {
  /** The app's entities, whose declarations name their icons. */
  readonly #entities = inject(TmEntities);

  /** The app's icon names. */
  readonly #icons = inject(TmIconRegistry);

  /** The attention surfaces' server text. */
  readonly #text = inject(TmAttentionText);

  /** The icon drawn when the entity's own is not registered. */
  protected readonly fallbackIcon = FileText;

  /** The target entity's declared icon, when the app registered it; `null` otherwise. */
  protected readonly iconName = computed(() => {
    const name = this.#entities.declaration(this.value())?.['icon'];
    // An unregistered name would draw an empty box; the registry read re-runs on a later registration.
    return typeof name === 'string' && this.#icons.get(name) !== undefined ? name : null;
  });

  /** The caption's text, rebuilt when the row changes. */
  readonly #caption = computed(() => {
    const row = this.row();
    // The caption reads the assignment's members by their entity names.
    const assignment = { resource: this.value(), targetId: row.get('TargetId'), captionJson: row.get('CaptionJson') };
    return this.#text.caption(assignment as TmEntityType<'core.Assignment'>);
  });

  /** The caption, which follows the language. */
  protected readonly caption = computed(() => this.#caption()());
}
