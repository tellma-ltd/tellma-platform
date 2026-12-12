// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, effect, inject, type Signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  TmDisplayNames,
  TmEntities,
  type TmEntityType,
  type TmId,
  TmLocalization,
  TmPermissions,
  TmServerText,
  TmUrls,
  type TmValueDescriptor,
} from '@tellma/core';
import { TmBadge, type TmBadgeTone } from '@tellma/core-ui/badge';
import { injectTmDetails, TmDetailsKit } from '@tellma/core/details';
import { TmValue } from '@tellma/core/entity';

import { ɵTmEmailBody, type ɵTmEmailAttachment } from './tm-email-body';
import { tmRegisterEmailStrings } from './tm-email-strings';

// The outgoing email page's layout (spec 0032 §10.1), view-only, since the
// emails' stack never saves: what was sent, to whom, its delivery and its
// exact body. Four cards: Message (the addresses, the subject, when it may
// be sent, its audience, the recipient user and the record it is about);
// Delivery (the state, the attempts, the provider's answer, the job and the
// error, its code in the reader's language and its detail verbatim); Body,
// flush, the sandboxed viewer; and Attachments. The title row shows the
// state's badge, then the delivery status's when the provider reported one.
// Retry and Cancel are the stack's entity actions, which the declaration
// promotes and hides. The layout loads in a chunk of its own when an
// email's page first opens, never with the admin entry point.

/** The email's members the layout reads, as the wire names them. */
interface TmEmailFacts {
  /** Where the email is in its delivery. */
  readonly state?: string | null;
  /** What the provider last reported of its delivery. */
  readonly deliveryStatus?: string | null;
  /** The entity of the record the email is about, such as `acme.SalesInvoice`. */
  readonly regardingEntity?: string | null;
  /** The record's id, a number or decimal text. */
  readonly regardingId?: TmId | null;
  /** The HTML body. */
  readonly htmlBody?: string | null;
  /** The plain-text body. */
  readonly textBody?: string | null;
  /** The attachments. */
  readonly outgoingEmailAttachments?: readonly { readonly contentId?: string | null; readonly fileId?: number | null }[] | null;
}

/** The state badge's tone, by state. */
const STATE_TONES: Readonly<Record<string, TmBadgeTone>> = {
  Pending: 'accent',
  Sending: 'accent',
  Sent: 'success',
  Sandboxed: 'neutral',
  Cancelled: 'neutral',
  Rejected: 'error',
  Failed: 'error',
};

/** The delivery badge's tone, by delivery status: delivered is good, deferred may still arrive, the rest never will. */
const DELIVERY_TONES: Readonly<Record<string, TmBadgeTone>> = {
  Delivered: 'success',
  Deferred: 'warning',
  Dropped: 'error',
  Failed: 'error',
  Bounced: 'error',
  SpamReported: 'error',
};

/**
 * The value descriptor of a field's property, for the empty value's dash.
 *
 * @param property - The field's property.
 * @returns The descriptor, or `null` when the field has none.
 */
function descriptorOf(property: unknown): TmValueDescriptor | null {
  return typeof property === 'object' && property !== null && 'type' in property ? (property as TmValueDescriptor) : null;
}

/**
 * The outgoing email page's layout: the Message, Delivery, Body and
 * Attachments cards, and the state's and the delivery's badges. Internal:
 * the core feature's Outgoing emails declaration loads it.
 */
@Component({
  selector: 'tm-outgoing-email-details',
  imports: [RouterLink, TmBadge, TmDetailsKit, TmValue, ɵTmEmailBody],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: contents;
    }

    .tm-outgoing-email-details__badges {
      display: inline-flex;
      gap: var(--space-2);
    }
  `,
  template: `
    <!-- The state, then the delivery status when the provider reported one, in the title row. -->
    <ng-template tmDetailsTitleExtra>
      @if (badges(); as shown) {
        <span class="tm-outgoing-email-details__badges">
          @for (badge of shown; track badge.kind) {
            <tm-badge [tone]="badge.tone" [attr.data-tm-email-badge]="badge.kind">{{ badge.text }}</tm-badge>
          }
        </span>
      }
    </ng-template>

    <!-- What was sent, to whom, and what it is about. -->
    <tm-details-card id="message" titleKey="tm.admin.emails.message">
      <tm-field path="From" />
      <tm-field path="ReplyTo" />
      <tm-field path="To" />
      <tm-field path="Cc" />
      <tm-field path="Bcc" />
      <tm-field path="Subject" [span]="2" />
      <tm-field path="SendAfter" />
      <tm-field path="Audience" />
      <tm-field path="RecipientUser" />
      <tm-field path="RegardingEntity" labelKey="tm.admin.emails.regarding">
        <ng-template tmFieldView let-property="property">
          @if (regarding(); as about) {
            @if (about.url; as url) {
              <a [routerLink]="url" data-tm-email-regarding>{{ about.text }}</a>
            } @else {
              <span dir="auto" data-tm-email-regarding>{{ about.text }}</span>
            }
          } @else if (descriptor(property); as known) {
            <tm-value [property]="known" [value]="null" />
          }
        </ng-template>
      </tm-field>
    </tm-details-card>

    <!-- How its delivery went. -->
    <tm-details-card id="delivery" titleKey="tm.admin.emails.delivery">
      <tm-field path="State" />
      <tm-field path="AttemptCount" />
      <tm-field path="SentAt" />
      <tm-field path="DeliveryStatus" />
      <tm-field path="DeliveryAt" />
      <tm-field path="DeliveryRecipient" />
      <tm-field path="DeliveryReason" />
      <tm-field path="ProviderMessageId" />
      <tm-field path="Job" />
      <!-- The error's code in the reader's language, else as stored. -->
      <tm-field path="ErrorCode">
        <ng-template tmFieldView let-property="property">
          @if (errorText(); as text) {
            <span data-tm-email-error>{{ text }}</span>
          } @else if (descriptor(property); as known) {
            <tm-value [property]="known" [value]="null" />
          }
        </ng-template>
      </tm-field>
      <tm-field path="ErrorDetail" [span]="2" />
    </tm-details-card>

    <!-- The exact body, in the sandboxed viewer, which holds its place until the email lands. -->
    <tm-details-card id="body" titleKey="tm.admin.emails.body" flush>
      <tm-email-body [ready]="landed()" [html]="htmlBody()" [text]="textBody()" [attachments]="attachments()" />
    </tm-details-card>

    <!-- The files it carried. -->
    <tm-details-card id="attachments" titleKey="tm.admin.emails.attachments">
      <tm-child-files collection="OutgoingEmailAttachments" file="File" />
    </tm-details-card>
  `,
})
export class TmOutgoingEmailDetails {
  readonly #l10n = inject(TmLocalization);
  readonly #entities = inject(TmEntities);
  readonly #names = inject(TmDisplayNames);
  readonly #permissions = inject(TmPermissions);
  readonly #serverText = inject(TmServerText);
  readonly #urls = inject(TmUrls);

  /** The record. */
  readonly #details = injectTmDetails<TmEntityType<'core.OutgoingEmail'>>();

  /** The stored email, by the members the layout reads. */
  readonly #email = computed(() => this.#details.entity() as TmEmailFacts | undefined);

  /** The value descriptor of a field's property. */
  protected readonly descriptor = descriptorOf;

  /** The title row's badges: the state's, then the delivery status's when set. */
  protected readonly badges = computed(() => {
    const email = this.#email();
    const badges: { readonly kind: string; readonly tone: TmBadgeTone; readonly text: string }[] = [];
    for (const [kind, value, tones, set] of [
      ['state', email?.state, STATE_TONES, 'core.OutgoingEmailState'],
      ['delivery', email?.deliveryStatus, DELIVERY_TONES, 'core.EmailDeliveryStatus'],
    ] as const) {
      if (typeof value === 'string' && value !== '') {
        badges.push({ kind, tone: tones[value] ?? 'neutral', text: this.#entities.enum(set)?.label(value)() ?? value });
      }
    }
    return badges.length > 0 ? badges : null;
  });

  /** Whether the email has landed: the page renders the layout before its read does. */
  protected readonly landed: Signal<boolean> = computed(() => this.#email() !== undefined);

  /** The HTML body; `null` for a plain-text email. */
  protected readonly htmlBody: Signal<string | null> = computed(() => this.#email()?.htmlBody ?? null);

  /** The plain-text body. */
  protected readonly textBody: Signal<string> = computed(() => this.#email()?.textBody ?? '');

  /** The attachments, as the viewer resolves inline images by them. */
  protected readonly attachments: Signal<readonly ɵTmEmailAttachment[]> = computed(() =>
    (this.#email()?.outgoingEmailAttachments ?? []).map((attachment) => ({ contentId: attachment.contentId ?? null, fileId: attachment.fileId ?? null })),
  );

  /** The record the email is about: its entity's label and its display name, linked to its page when the user may read it; else the stored values. */
  protected readonly regarding = computed(() => {
    const email = this.#email();
    const entity = email?.regardingEntity;
    const id = email?.regardingId;
    if (typeof entity !== 'string' || entity === '' || id === null || id === undefined) {
      return null;
    }
    // An entity the app does not know shows as stored.
    if (this.#entities.summary(entity) === undefined) {
      return { text: `${entity} ${String(id)}`, url: null };
    }
    const name = this.#names.label(entity, id)() ?? String(id);
    const url = this.#permissions.can(entity, 'Read')() ? this.#urls.target(entity, id) : null;
    return { text: `${this.#entities.label(entity)()} ${name}`, url };
  });

  /**
   * The error's code in the reader's language: its resource, the code with
   * `.` as `_`, such as `Email_Rejected` for `Email.Rejected`; the code
   * itself when no strings hold it; `null` without an error.
   */
  protected readonly errorText = computed(() => {
    const code = (this.#details.entity() as Readonly<Record<string, unknown>> | undefined)?.['errorCode'];
    if (typeof code !== 'string' || code === '') {
      return null;
    }
    const key = code.replaceAll('.', '_');
    return this.#serverText.has(key) ? this.#serverText.message(key)() : code;
  });

  /** Registers the strings, and reads the display name of the record the email is about. */
  constructor() {
    tmRegisterEmailStrings(this.#l10n);
    effect(() => {
      const email = this.#email();
      const entity = email?.regardingEntity;
      const id = email?.regardingId;
      if (typeof entity === 'string' && entity !== '' && id !== null && id !== undefined) {
        this.#names.resolve(entity, [id]);
      }
    });
  }
}
