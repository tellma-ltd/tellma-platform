// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TmAttentionText } from '@tellma/core/attention-rows';

import { TmAttentionCell } from './tm-attention-cell';

// The Jobs page's label cell (spec 0028 §10.5): the job's label in the
// reader's language (§11.2), from the job's own label key and arguments,
// else its handler's label. Its column is the handler key; the label key
// and its arguments are selected beside it.

/** The Jobs page's label cell: a job's label in the reader's language. */
@Component({
  selector: 'tm-job-label-cell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `{{ label() }}`,
  host: { class: 'tm-job-label-cell' },
  styles: `
    /* One line at the row's height. */
    :host {
      display: block;
      min-inline-size: 0;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
  `,
})
export class TmJobLabelCell extends TmAttentionCell<string> {
  /** The attention surfaces' server text. */
  readonly #text = inject(TmAttentionText);

  /** The label's text, rebuilt when the row changes. */
  readonly #label = computed(() => {
    const row = this.row();
    const labelKey = row.get('LabelKey');
    const labelArgumentsJson = row.get('LabelArgumentsJson');
    return this.#text.job({
      handlerKey: typeof this.value() === 'string' ? this.value() : '',
      labelKey: typeof labelKey === 'string' ? labelKey : null,
      labelArgumentsJson: typeof labelArgumentsJson === 'string' ? labelArgumentsJson : null,
    });
  });

  /** The label, which follows the language. */
  protected readonly label = computed(() => this.#label()());
}
