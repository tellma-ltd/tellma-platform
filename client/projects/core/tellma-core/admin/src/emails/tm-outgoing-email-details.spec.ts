// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, Injector, input, type Type } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { type TmJsonObject, TmUrls } from '@tellma/core';
import { type TmFakeDetails, tmFakeDetails } from '@tellma/core-testing';
import { TmCardHarness } from '@tellma/core-ui-testing';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../../src/routes/tm-app.testing.util';
import { TmOutgoingEmailDetails } from './tm-outgoing-email-details';

// The outgoing email page's layout over a fake details record: its four
// cards; the record the email is about, labelled and linked to its page
// while the user may read it, as stored for an entity the app does not
// know; the error's code in the reader's language; and the body in the
// sandboxed viewer, its inline image resolved from the attachments. Then the whole page routed into tenant 17
// over the fake API, whose frame shows the title row: the state's and the
// delivery status's badges; and the body's place held while the email is
// read, its first view reported once it lands.

/** The server's strings the page reads. */
const LABELS: Readonly<Record<string, string>> = {
  Core_OutgoingEmailState_Sent: 'Sent',
  Core_OutgoingEmailState_Failed: 'Failed',
  Core_EmailDeliveryStatus_Bounced: 'Bounced',
  Email_Rejected: 'The email provider refused this email.',
};

/** A 1 × 1 PNG. */
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

/**
 * An outgoing email, as `outgoing-emails/get` returns it.
 *
 * @param patch - What differs from a sent invoice email about customer 5 that bounced.
 * @returns The email.
 */
function email(patch: TmJsonObject = {}): TmJsonObject {
  return {
    id: 12,
    jobId: 40,
    state: 'Sent',
    audience: 'External',
    from: 'Acme <billing@acme.example>',
    replyTo: null,
    to: 'buyer@example.com',
    cc: null,
    bcc: null,
    subject: 'Your invoice',
    textBody: 'Your invoice is attached.',
    htmlBody: '<p>Your invoice is attached.</p><img src="cid:logo@acme" alt="Acme">',
    recipientUserId: null,
    regardingEntity: 'acme.Customer',
    regardingId: 5,
    sendAfter: null,
    attemptCount: 1,
    sentAt: '2026-12-09T08:00:00.000Z',
    providerMessageId: 'msg-1',
    errorCode: null,
    errorDetail: null,
    deliveryStatus: 'Bounced',
    deliveryAt: '2026-12-09T08:01:00.000Z',
    deliveryRecipient: 'buyer@example.com',
    deliveryReason: 'Mailbox full',
    outgoingEmailAttachments: [
      { id: 1, outgoingEmailId: 12, contentId: 'logo@acme', fileId: 51 },
      { id: 2, outgoingEmailId: 12, contentId: null, fileId: 52 },
    ],
    createdAt: '2026-12-09T07:59:00.000Z',
    createdById: 1,
    modifiedAt: '2026-12-09T08:01:00.000Z',
    modifiedById: 1,
    ...patch,
  };
}

/** Renders a layout in a details record's injector, as the page's frame does. */
@Component({
  selector: 'tm-test-email-host',
  imports: [NgComponentOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ng-container *ngComponentOutlet="layout(); injector: injector()" />`,
})
class TmTestEmailHost {
  /** The layout. */
  readonly layout = input.required<Type<unknown>>();

  /** The record's injector. */
  readonly injector = input.required<Injector>();
}

/** What a spec drives. */
interface TmTestRendered {
  /** The rig. */
  readonly rig: TmEntityRig;
  /** The fake details context. */
  readonly details: TmFakeDetails<TmJsonObject>;
  /** The host's fixture. */
  readonly fixture: ComponentFixture<TmTestEmailHost>;
  /** The host's harness loader. */
  readonly loader: HarnessLoader;
}

/**
 * Starts the app and renders the layout over an email.
 *
 * @param row - The email.
 * @param options - The rig's options, beside the system user's.
 * @returns What the spec drives.
 */
async function render(row: TmJsonObject, options: TmEntityRigOptions = {}): Promise<TmTestRendered> {
  const rig = await tmEntityRig({ access: { isSystem: true }, labels: { en: LABELS }, ...options });
  rig.names.remember('acme.Customer', [{ id: 5, name1: 'Acme Trading' }]);
  rig.api.respond(TestBed.inject(TmUrls).blob('email-attachment', 51), { status: 200, blob: new Blob([PNG], { type: 'image/png' }), etag: null });
  const details = TestBed.runInInjectionContext(() =>
    tmFakeDetails<TmJsonObject>({
      entity: 'core.OutgoingEmail',
      record: {
        entity: row,
        related: {
          'core.Blob': [
            { id: 51, kind: 'email-attachment', contentType: 'image/png', fileName: 'logo.png', size: 68 },
            { id: 52, kind: 'email-attachment', contentType: 'application/pdf', fileName: 'Invoice.pdf', size: 20_480 },
          ],
        },
        extras: { permissions: [] },
      },
    }),
  );
  const injector = Injector.create({ providers: details.providers, parent: TestBed.inject(Injector) });
  const fixture = TestBed.createComponent(TmTestEmailHost);
  fixture.componentRef.setInput('layout', TmOutgoingEmailDetails);
  fixture.componentRef.setInput('injector', injector);
  await tmSettleUntil(() => (fixture.nativeElement as HTMLElement).querySelector('tm-email-body') !== null, 'the layout renders');
  await tmSettle();
  return { rig, details, fixture, loader: TestbedHarnessEnvironment.loader(fixture) };
}

/**
 * The text of the element a selector finds in the layout, trimmed.
 *
 * @param rendered - The rendering.
 * @param selector - The selector.
 * @returns The text, or `null` without the element.
 */
function textOf(rendered: TmTestRendered, selector: string): string | null {
  return (rendered.fixture.nativeElement as HTMLElement).querySelector(selector)?.textContent?.trim() ?? null;
}

describe('tm-outgoing-email-details', () => {
  it('shows the message, its delivery, its body and its attachments, each in a card of its own', async () => {
    const rendered = await render(email());

    const cards = await rendered.loader.getAllHarnesses(TmCardHarness);
    expect(await Promise.all(cards.map((card) => card.getHeading()))).toEqual(['Message', 'Delivery', 'Body', 'Attachments']);
    const element = rendered.fixture.nativeElement as HTMLElement;
    expect(element.querySelector('#attachments tm-child-files')).not.toBeNull();
  });

  it("shows the record the email is about as its entity's label and its name, opening its page", async () => {
    const rendered = await render(email());

    const link = (rendered.fixture.nativeElement as HTMLElement).querySelector<HTMLAnchorElement>('a[data-tm-email-regarding]')!;
    expect(link.textContent?.trim()).toBe('Customer Acme Trading');
    expect(link.getAttribute('href')).toBe(TestBed.inject(TmUrls).target('acme.Customer', 5));
  });

  it('names the record without a link for a user who may not read it, and as stored for an entity the app does not know', async () => {
    const hidden = await render(email(), { access: { isSystem: false, securables: [{ resource: 'core.OutgoingEmail', action: 'Read', hasFilter: false, hasDirectGrant: true }] } });
    expect(textOf(hidden, 'span[data-tm-email-regarding]')).toBe('Customer Acme Trading');
    expect(textOf(hidden, 'a[data-tm-email-regarding]')).toBeNull();

    hidden.details.land({ entity: email({ regardingEntity: 'acme.Gone', regardingId: 9 }), related: {}, extras: {} });
    await tmSettle();
    expect(textOf(hidden, 'span[data-tm-email-regarding]')).toBe('acme.Gone 9');
  });

  it("shows the error's code in the reader's language, else as stored", async () => {
    const rendered = await render(email({ state: 'Failed', errorCode: 'Email.Rejected' }));
    expect(textOf(rendered, '[data-tm-email-error]')).toBe('The email provider refused this email.');

    rendered.details.land({ entity: email({ state: 'Failed', errorCode: 'Email.Unheard' }), related: {}, extras: {} });
    await tmSettle();
    expect(textOf(rendered, '[data-tm-email-error]')).toBe('Email.Unheard');
  });

  it('shows the body in the sandboxed viewer, its inline image fetched from the attachment that carries its Content-ID', async () => {
    const rendered = await render(email());
    const url = TestBed.inject(TmUrls).blob('email-attachment', 51);
    await tmSettleUntil(() => (rendered.fixture.nativeElement as HTMLElement).querySelector('tm-email-body iframe') !== null, 'the frame shows');

    const frame = (rendered.fixture.nativeElement as HTMLElement).querySelector<HTMLIFrameElement>('tm-email-body iframe')!;
    expect(frame.getAttribute('sandbox')).toBe('allow-popups allow-popups-to-escape-sandbox');
    expect(rendered.rig.api.calls().filter((call) => call.route === url)).toHaveLength(1);
    expect(await (await fetch(frame.src)).text()).toContain('<img src="data:image/png;base64,');
  });
});

describe('the outgoing email page', () => {
  /**
   * Opens an email in the app and waits for it to land.
   *
   * @param row - The email.
   * @returns The badges in the title row: kind, text and tone.
   */
  async function badgesOf(row: TmJsonObject): Promise<(string | undefined)[][]> {
    const rig = await tmEntityRig({ access: { isSystem: true }, labels: { en: LABELS } });
    rig.names.remember('acme.Customer', [{ id: 5, name1: 'Acme Trading' }]);
    rig.api.respond(TestBed.inject(TmUrls).blob('email-attachment', 51), { status: 200, blob: new Blob([PNG], { type: 'image/png' }), etag: null });
    rig.api.respond('outgoing-emails/get', { entities: [row], related: {}, extras: { permissions: [] } });
    await rig.router.navigateByUrl('/17/outgoing-emails/12');
    await tmSettleUntil(() => document.querySelector('tm-outgoing-email-details') !== null && document.querySelector('[data-tm-email-badge]') !== null, 'the email lands');
    await tmSettle();
    return [...document.querySelectorAll<HTMLElement>('[data-tm-email-badge]')].map((badge) => [badge.dataset['tmEmailBadge'], badge.textContent?.trim(), badge.dataset['tone']]);
  }

  it('badges the state and the delivery status in the title row, each in its tone', async () => {
    expect(await badgesOf(email())).toEqual([
      ['state', 'Sent', 'success'],
      ['delivery', 'Bounced', 'error'],
    ]);
  });

  it('badges the state alone before the provider reports a delivery', async () => {
    expect(await badgesOf(email({ state: 'Failed', deliveryStatus: null }))).toEqual([['state', 'Failed', 'error']]);
  });

  it("holds the body's place while the email is read, then reports its HTML view once", async () => {
    const rig = await tmEntityRig({ access: { isSystem: true }, labels: { en: LABELS } });
    rig.names.remember('acme.Customer', [{ id: 5, name1: 'Acme Trading' }]);
    rig.api.respond(TestBed.inject(TmUrls).blob('email-attachment', 51), { status: 200, blob: new Blob([PNG], { type: 'image/png' }), etag: null });
    // The read holds until the test lets it land.
    let land: () => void = () => undefined;
    rig.api.respond(
      'outgoing-emails/get',
      () =>
        new Promise((resolve) => {
          land = () => resolve({ entities: [email()], related: {}, extras: { permissions: [] } });
        }),
    );
    await rig.router.navigateByUrl('/17/outgoing-emails/12');
    await tmSettleUntil(() => document.querySelector('tm-outgoing-email-details tm-email-body [data-tm-email-pending]') !== null, 'the layout shows before the read lands');
    await tmSettle();

    expect(document.querySelector('tm-email-body tm-segmented')).toBeNull();
    expect(rig.telemetry.recent().filter((item) => item.name === 'tm.admin.email.body')).toEqual([]);

    land();
    await tmSettleUntil(() => document.querySelector('tm-email-body iframe') !== null, 'the frame shows');
    await tmSettle();

    expect(
      rig.telemetry
        .recent()
        .filter((item) => item.name === 'tm.admin.email.body')
        .map((item) => item.props),
    ).toEqual([{ mode: 'html', inlineImages: '1' }]);
  });
});
