// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ɵTM_API_UPDATES } from '@tellma/core';
import { ɵtmModalOpened } from '@tellma/core-ui/overlay';

import { TmFakeApiUpdates, tmFakeUpdatesProviders } from '../../src/api/tm-api.testing.util';
import { tmAppRig, tmSettle } from '../../src/routes/tm-app.testing.util';
import { TM_RELOAD_HOST } from './tm-error-updates';
import { tmUpdateToast } from './tm-update-toast';

// Reload of a press's toast in a whole test app, with the update service and
// the page faked: busy while the version downloads, the failure said, Reload
// anyway from the second one, and never over unsaved work, whether it was
// there at the press or came while the version downloaded.

/** The open toast's text, on one line; empty with none. */
const said = (): string => (document.querySelector('.tm-toast')?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** The toast's action, or `null` with none. */
const action = (): HTMLButtonElement | null => document.querySelector('.tm-toast__action');

/** Presses the toast's action, and lets what it runs draw. */
async function press(): Promise<void> {
  action()!.click();
  await tmSettle();
}

/** Starts the app and runs the toast's Reload over a worker that answers so. */
async function start(answer: TmFakeApiUpdates['answer']): Promise<TmFakeApiUpdates> {
  const updates = new TmFakeApiUpdates();
  updates.answer = answer;
  await tmAppRig({ providers: [...tmFakeUpdatesProviders(updates), { provide: ɵTM_API_UPDATES, useValue: updates }, { provide: TM_RELOAD_HOST, useValue: updates }] });
  void tmUpdateToast(TestBed.inject(Injector));
  await tmSettle();
  return updates;
}

describe("Reload in a press's toast", () => {
  afterEach(() => TestBed.resetTestingModule());

  it('reloads into the version the worker has', async () => {
    expect((await start('ready')).reloads).toBe(1);
  });

  it('says it gets the update, with nothing to press, until it is here', async () => {
    const updates = await start(null);
    expect(said()).toMatch(/^Acme was updated Getting the update…/);
    expect(action()).toBeNull();
    expect(updates.reloads).toBe(0);
  });

  it('says when the download failed, and offers Reload anyway from the second failure', async () => {
    const updates = await start('failed');
    expect(said()).toContain("Couldn't download the update. Check your connection and try again.");
    expect(action()?.textContent?.trim()).toBe('Reload');
    await press();
    expect(action()?.textContent?.trim()).toBe('Reload anyway');
    expect(updates.reloads).toBe(0);
    await press();
    expect([updates.checks, updates.reloads]).toEqual([2, 1]);
  });

  it('keeps the page over unsaved work, there at the press or since, and remembers the failures', async () => {
    const updates = await start('failed');
    await press();
    const close = ɵtmModalOpened(document.createElement('div'), () => true);
    onTestFinished(close);
    await press();
    expect(said()).toMatch(/^Acme was updated This needs a reload, which could lose unsaved work\./);
    expect(action()?.textContent?.trim()).toBe('Reload anyway');
    expect([updates.checks, updates.reloads]).toEqual([2, 0]);
    close();
    await press();
    expect([updates.checks, updates.reloads]).toEqual([2, 1]);
  });

  it('asks again once the version is here, since the user goes on working under the toast', async () => {
    const updates = await start(null);
    let land!: (answer: 'ready') => void;
    vi.spyOn(updates, 'check').mockReturnValue(new Promise((resolve) => (land = resolve)));
    void tmUpdateToast(TestBed.inject(Injector));
    onTestFinished(ɵtmModalOpened(document.createElement('div'), () => true));
    land('ready');
    await tmSettle();
    expect(said()).toContain('This needs a reload');
    expect(updates.reloads).toBe(0);
  });

  it('stays closed when the toast is dismissed while the version downloads, and that fails', async () => {
    const updates = await start(null);
    let land!: (answer: 'failed') => void;
    vi.spyOn(updates, 'check').mockReturnValue(new Promise((resolve) => (land = resolve)));
    void tmUpdateToast(TestBed.inject(Injector));
    await tmSettle();
    document.querySelector<HTMLButtonElement>('.tm-toast__close')!.click();
    await tmSettle();
    land('failed');
    await tmSettle();
    expect(updates.reloads).toBe(0);
    expect(said()).toBe('');
  });
});
