// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { ChangeDetectionStrategy, Component, computed, inject, type Signal } from '@angular/core';
import { TmLocalization, type TmNotificationSeverity, ɵTmClientMetadataStore } from '@tellma/core';
import { TmAttentionText, type TmNotificationText } from '@tellma/core/attention-rows';
import { ɵTM_BANNER_GLYPHS } from '@tellma/core-ui/banner';
import { TmIcon, type TmIconSource } from '@tellma/core-ui/icon';
import CircleCheck from 'lucide/dist/esm/icons/circle-check.mjs';

import { TmAttentionCell } from './tm-attention-cell';
import { tmRegisterAttentionCellsStrings } from './tm-attention-cells-strings';

// The Notifications page's text cell (spec 0028 §10.2): the severity's icon,
// the title and the detail on the row's one line, as the bell renders them
// (§11.1), bold with a dot while unread. Its column is the notification's
// type, which the cell renders through the reader's strings. The spec asks
// that such a column be neither sortable nor filterable; the column's inputs
// cannot say so yet, so the server still sorts and filters it by the raw
// type key.

/**
 * Each severity's icon, as the bell draws it: those the banner draws come
 * from it, so the cell reuses the modules the first frame already holds.
 */
const SEVERITY_ICONS: Readonly<Record<TmNotificationSeverity, TmIconSource>> = {
  Success: CircleCheck,
  Warning: ɵTM_BANNER_GLYPHS.warning,
  Error: ɵTM_BANNER_GLYPHS.error,
  Info: ɵTM_BANNER_GLYPHS.info,
};

/** A notification as the cell renders it. */
interface NoticeView {
  /** Its severity. */
  readonly severity: TmNotificationSeverity;
  /** Its severity's icon. */
  readonly icon: TmIconSource;
  /** Its severity's colour, such as `var(--success)`. */
  readonly color: string;
  /** Its title and detail, which follow the language. */
  readonly text: Signal<TmNotificationText>;
  /** Whether it is unread. */
  readonly unread: boolean;
}

/**
 * The Notifications page's text cell: a notification's severity icon, title
 * and detail, bold with a dot while unread.
 */
@Component({
  selector: 'tm-notification-text-cell',
  imports: [TmIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let view = notice();
    <tm-icon class="tm-notification-text-cell__icon" size="sm" [attr.data-severity]="view.severity" [style.color]="view.color" [svg]="view.icon" />
    <!-- The unread mark: a dot for the eye, a word for assistive technology. -->
    @if (view.unread) {
      <span class="tm-notification-text-cell__dot" aria-hidden="true"></span>
      <span class="tm-notification-text-cell__hidden">{{ unread() }}</span>
    }
    <span class="tm-notification-text-cell__title">{{ view.text().title }}</span>
    @if (view.text().detail; as detail) {
      <span class="tm-notification-text-cell__detail">{{ detail }}</span>
    }
  `,
  host: {
    class: 'tm-notification-text-cell',
    '[class.tm-notification-text-cell--unread]': 'notice().unread',
  },
  styles: `
    /* One line at the row's height: the title and detail share what is left after the icon. */
    :host {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-inline-size: 0;
      white-space: nowrap;
    }

    .tm-notification-text-cell__icon {
      flex: none;
    }

    .tm-notification-text-cell__dot {
      flex: none;
      inline-size: var(--space-2);
      block-size: var(--space-2);
      border-radius: 50%;
      background: var(--accent);
    }

    .tm-notification-text-cell__title,
    .tm-notification-text-cell__detail {
      min-inline-size: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .tm-notification-text-cell__title {
      flex: 0 1 auto;
    }

    :host(.tm-notification-text-cell--unread) .tm-notification-text-cell__title {
      font-weight: var(--weight-semibold);
    }

    .tm-notification-text-cell__detail {
      flex: 1 1 0;
      color: var(--text-secondary);
    }

    .tm-notification-text-cell__hidden {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
  `,
})
export class TmNotificationTextCell extends TmAttentionCell<string> {
  /** The app's localization. */
  readonly #l10n = inject(TmLocalization);

  /** The attention surfaces' server text. */
  readonly #text = inject(TmAttentionText);

  /** The client metadata, whose notification types declare their severities. */
  readonly #metadata = inject(ɵTmClientMetadataStore);

  /** The notification as the cell renders it, rebuilt when the row changes. */
  protected readonly notice = computed<NoticeView>(() => {
    const row = this.row();
    const type = typeof this.value() === 'string' ? this.value() : '';
    const argumentsJson = row.get('ArgumentsJson');
    // The row's own severity, else its type's declared one, else Info, as the bell does.
    const declared = this.#metadata.current()?.notificationTypes.find((candidate) => candidate.key === type)?.severity;
    const given = (row.get('Severity') as TmNotificationSeverity | null | undefined) ?? declared;
    const severity = given !== undefined && given in SEVERITY_ICONS ? given : 'Info';
    const readAt = row.get('ReadAt');
    return {
      severity,
      icon: SEVERITY_ICONS[severity],
      color: `var(--${severity.toLowerCase()})`,
      text: this.#text.notification(type, typeof argumentsJson === 'string' ? argumentsJson : null),
      unread: readAt === undefined || readAt === null,
    };
  });

  /** The unread mark's word. */
  protected readonly unread = this.#l10n.ɵtext('tm.attentionCells.unread');

  /** Creates the cell, which registers the cells' strings. */
  constructor() {
    super();
    tmRegisterAttentionCellsStrings(this.#l10n);
  }
}
