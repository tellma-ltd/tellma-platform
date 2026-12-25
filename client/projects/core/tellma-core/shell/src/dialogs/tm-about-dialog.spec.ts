// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { Component, Injectable, input, type Type } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TmAppVersion, type TmDistributionInfo, TmLocalization, TmTelemetry, ɵTmChunkRecovery } from '@tellma/core';
import { TmFakeTelemetry } from '@tellma/core-testing';
import { TmTheme } from '@tellma/core-ui';
import { TmAlertHarness, TmCopyButtonHarness, TmTabGroupHarness } from '@tellma/core-ui-testing';

import { TM_TEST_SUB, tmAppRig, tmSettle, tmSettleUntil, type TmAppRig, type TmAppRigOptions } from '../../../src/routes/tm-app.testing.util';
import { TM_SHELL_BRAND_RATIOS, TmShellBrandWriter } from '../frame/tm-shell-frame';
import { tmRegisterShellOverlaysStrings } from '../session/tm-shell-overlays-strings';
import type { TmShellSupport } from '../tm-shell-support';
import { TM_ABOUT_ERROR_VIEWS, TmAboutDialog } from './tm-about-dialog';

// The About dialog in the test app: the wordmark, in its theme's file's
// box, the distribution's own description only when its server text has
// one, the versions, the alert and Reload while the server runs a newer
// build and none while it runs an older one, Reload's failure and Reload
// anyway (which tries the error views again when they cannot load), and the
// legal lines; all in an About tab beside a Diagnostics tab, which loads the
// Diagnostics panel on its first selection and shows the offline line when
// it cannot.

/** The Diagnostics panel, standing in. */
@Component({ selector: 'tm-test-diagnostics', template: `<p class="tm-test-diagnostics">Diagnostics content</p>` })
class TmTestDiagnostics {}

/** The offline line, standing in: it shows its kind. */
@Component({ selector: 'tm-test-offline', template: `<p class="tm-test-offline">{{ kind() }}</p>` })
class TmTestOffline {
  /** Which line it is. */
  readonly kind = input('');
}

/** The support tools, standing in: each load answers from a script, and counts. */
class TmFakeShellSupport implements TmShellSupport {
  /** Whether the panel's chunk loads; otherwise it fails as offline. */
  online = true;
  /** Whether the offline line's chunk loads. */
  offlineLoads = true;
  /** How many times the panel was asked for. */
  panels = 0;
  /** How many times the offline line was asked for. */
  lines = 0;

  /** {@inheritDoc TmShellSupport.open} */
  readonly open = (): void => undefined;

  /** {@inheritDoc TmShellSupport.diagnostics} */
  readonly diagnostics = (): Promise<Type<unknown>> => (
    this.panels++, this.online ? Promise.resolve(TmTestDiagnostics) : Promise.reject(new TypeError('Failed to fetch dynamically imported module'))
  );

  /** {@inheritDoc TmShellSupport.offline} */
  readonly offline = (): Promise<Type<unknown>> => (
    this.lines++, this.offlineLoads ? Promise.resolve(TmTestOffline) : Promise.reject(new TypeError('Failed to fetch dynamically imported module'))
  );
}

/** The error views' update service, answering each update with a scripted result. */
@Injectable()
class TmFakeUpdates {
  /** What each update answers, in order; the last one repeats. */
  results: string[] = ['failed'];

  /** How many times the page was reloaded past the worker. */
  reloads = 0;

  /** Answers the next scripted result. */
  update(): Promise<string> {
    return Promise.resolve(this.results.length > 1 ? this.results.shift()! : this.results[0]);
  }

  /** Counts a reload. */
  reload(): void {
    this.reloads++;
  }
}

describe('the About dialog', () => {
  let rig: TmAppRig;
  let fixture: ComponentFixture<TmAboutDialog>;
  let support: TmFakeShellSupport;

  afterEach(() => TestBed.resetTestingModule());

  /** Starts the app and renders the dialog's content; a test's own providers come last, so they win. */
  async function open(options: TmAppRigOptions = {}): Promise<HTMLElement> {
    rig = await tmAppRig({
      ...options,
      providers: [
        TmFakeUpdates,
        { provide: TM_ABOUT_ERROR_VIEWS, useValue: () => Promise.resolve({ ɵTmErrorUpdates: TmFakeUpdates }) },
        ...(options.providers ?? []),
      ],
    });
    return create();
  }

  /** Renders the dialog's content as the overlays' host opens it: their strings registered and the support tools handed in. */
  async function create(): Promise<HTMLElement> {
    tmRegisterShellOverlaysStrings(TestBed.inject(TmLocalization));
    support = new TmFakeShellSupport();
    fixture = TestBed.createComponent(TmAboutDialog);
    fixture.componentRef.setInput('support', support);
    await tmSettle();
    return fixture.nativeElement as HTMLElement;
  }

  /** The tab group's harness. */
  const tabs = (): Promise<TmTabGroupHarness> => TestbedHarnessEnvironment.loader(fixture).getHarness(TmTabGroupHarness);

  /** The versions' terms and values, in order. */
  const versions = (element: HTMLElement): string[][] =>
    Array.from(element.querySelectorAll('dl > div')).map((row) => [
      row.querySelector('dt')?.textContent?.trim() ?? '',
      row.querySelector('dd span')?.textContent?.trim() ?? '',
    ]);

  it('shows the wordmark and the versions, with a copy button for the UI version, and no description without its server text', async () => {
    const element = await open();
    expect(element.querySelector('img')?.getAttribute('src')).toBe('brand/wordmark-on-light.svg');
    expect(element.querySelector('.tm-about-dialog__description')).toBeNull();
    const version = TestBed.inject(TmAppVersion);
    expect(versions(element)).toEqual([
      ['Acme', version.label],
      ['Server', '–'],
      ['Platform', version.platform],
      ['gl', '1.0.0'],
      ['acme', '1.0.0'],
    ]);
    expect(element.querySelector('.tm-about-dialog__mono')?.getAttribute('dir')).toBe('ltr');
    const copy = await TestbedHarnessEnvironment.loader(fixture).getHarness(TmCopyButtonHarness);
    expect(await copy.getLabel()).toBe('Copy version');
    expect(element.querySelector('tm-alert')).toBeNull();
  });

  it("shows the distribution's own description when its server text has one", async () => {
    const element = await open({ strings: { en: { Distribution_About: 'Acme ERP, by Acme Ltd.' } } });
    expect(element.querySelector('.tm-about-dialog__description')?.textContent).toBe('Acme ERP, by Acme Ltd.');
  });

  it("shows the cached distribution's version and its legal links", async () => {
    rig = await tmAppRig();
    const distribution = { distributionVersion: '1.0.7', links: { terms: 'https://acme.example/terms', privacy: null } } as unknown as TmDistributionInfo;
    await rig.store.put({ kind: 'user', sub: TM_TEST_SUB }, 'distribution', { tag: null, savedAt: Date.now(), data: distribution });
    const element = await create();
    expect(versions(element)[1]).toEqual(['Server', '1.0.7']);
    const links = Array.from(element.querySelectorAll('a')).map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('target')]);
    expect(links).toEqual([['Terms of service', 'https://acme.example/terms', '_blank']]);
  });

  it('offers Reload while the server runs a newer build, says when the update fails, and offers Reload anyway from the second failure', async () => {
    const element = await open();
    TestBed.inject(TmAppVersion).ɵserver('1.1.0');
    await tmSettle();
    const alert = await TestbedHarnessEnvironment.loader(fixture).getHarness(TmAlertHarness);
    expect(await alert.getKind()).toBe('info');
    expect(element.querySelector('.tm-about-dialog__alert-text')?.textContent).toBe('The server runs 1.1.0. Reload to update.');
    const reload = (): void => element.querySelector<HTMLButtonElement>('tm-alert button')!.click();
    reload();
    await tmSettle();
    expect(element.querySelector('.tm-about-dialog__alert-text')?.textContent).toBe("Couldn't download the update. Check your connection and try again.");
    expect(element.querySelectorAll('tm-alert button')).toHaveLength(1);
    reload();
    await tmSettle();
    const buttons = element.querySelectorAll<HTMLButtonElement>('tm-alert button');
    expect(Array.from(buttons).map((button) => button.textContent?.trim())).toEqual(['Reload', 'Reload anyway']);
    buttons[1].click();
    await tmSettle();
    expect(TestBed.inject(TmFakeUpdates).reloads).toBe(1);
  });

  it('tries the error views again on Reload anyway when they cannot load, and says it failed', async () => {
    let loads = 0;
    let offline = true;
    const element = await open({
      providers: [
        {
          provide: TM_ABOUT_ERROR_VIEWS,
          useValue: () => (loads++, offline ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve({ ɵTmErrorUpdates: TmFakeUpdates })),
        },
      ],
    });
    TestBed.inject(TmAppVersion).ɵserver('1.1.0');
    await tmSettle();
    const buttons = (): HTMLButtonElement[] => Array.from(element.querySelectorAll<HTMLButtonElement>('tm-alert button'));
    buttons()[0].click();
    await tmSettle();
    buttons()[0].click();
    await tmSettle();
    expect(buttons().map((button) => button.textContent?.trim())).toEqual(['Reload', 'Reload anyway']);
    // Reload anyway asks for the views again; their failure is caught and shown.
    buttons()[1].click();
    await tmSettle();
    expect(loads).toBe(3);
    expect(element.querySelector('.tm-about-dialog__alert-text')?.textContent).toBe("Couldn't download the update. Check your connection and try again.");
    expect(buttons()[1].getAttribute('aria-label')).toBeNull();
    expect(TestBed.inject(TmFakeUpdates).reloads).toBe(0);
    // Once the views load, the next press reloads.
    offline = false;
    buttons()[1].click();
    await tmSettle();
    expect(loads).toBe(4);
    expect(TestBed.inject(TmFakeUpdates).reloads).toBe(1);
  });

  it('shows no alert while the server runs an older build', async () => {
    const element = await open();
    TestBed.inject(TmAppVersion).ɵserver('0.9.0');
    await tmSettle();
    expect(versions(element)[1]).toEqual(['Server', '0.9.0']);
    expect(element.querySelector('tm-alert')).toBeNull();
  });

  it('puts its content in an About tab beside Diagnostics, which loads the Diagnostics panel on its first selection only', async () => {
    const element = await open();
    const group = await tabs();
    expect(await Promise.all((await group.getTabs()).map((tab) => tab.getLabel()))).toEqual(['About', 'Diagnostics']);
    expect(await (await group.getSelectedTab())?.getLabel()).toBe('About');
    expect(support.panels).toBe(0);
    await group.selectTab('Diagnostics');
    await tmSettleUntil(() => element.querySelector('.tm-test-diagnostics') !== null, 'the panel renders');
    await group.selectTab('About');
    await group.selectTab('Diagnostics');
    await tmSettle();
    expect(support.panels).toBe(1);
    expect(support.lines).toBe(0);
  });

  it("shows the Diagnostics tab's offline line when the panel cannot load, and tries the panel again on the next selection", async () => {
    const element = await open();
    support.online = false;
    // A recovery that declines, recording what it was asked.
    const reload = vi.spyOn(TestBed.inject(ɵTmChunkRecovery), 'reload');
    const group = await tabs();
    await group.selectTab('Diagnostics');
    await tmSettleUntil(() => element.querySelector('.tm-test-offline') !== null, 'the offline line renders');
    expect(reload).toHaveBeenCalledExactlyOnceWith(expect.any(TypeError), 'lazy');
    expect(element.querySelector('.tm-test-offline')?.textContent).toBe('diagnostics');
    const telemetry = TestBed.inject(TmTelemetry) as TmFakeTelemetry;
    expect(telemetry.recent()).toContainEqual(expect.objectContaining({ name: 'tm.error.captured', props: expect.objectContaining({ where: 'tm.about.diagnostics' }) }));
    // Back online: the next selection loads the panel in the line's place.
    support.online = true;
    await group.selectTab('About');
    await group.selectTab('Diagnostics');
    await tmSettleUntil(() => element.querySelector('.tm-test-diagnostics') !== null, 'the panel renders');
    expect(element.querySelector('.tm-test-offline')).toBeNull();
    expect([support.panels, support.lines]).toEqual([2, 1]);
  });

  it('asks for nothing when the dialog closed before the panel was lost', async () => {
    await open();
    const reload = vi.spyOn(TestBed.inject(ɵTmChunkRecovery), 'reload');
    const lost = new TypeError('Failed to fetch dynamically imported module');
    let fail!: (error: unknown) => void;
    Object.assign(support, { diagnostics: () => new Promise((_resolve, reject) => (fail = reject)) });
    await (await tabs()).selectTab('Diagnostics');
    fixture.destroy();
    fail(lost);
    const telemetry = TestBed.inject(TmTelemetry) as TmFakeTelemetry;
    await tmSettleUntil(() => telemetry.errors().includes(lost), 'the failure is reported');
    await tmSettle();
    expect(reload).not.toHaveBeenCalled();
    expect(support.lines).toBe(0);
  });

  it('says the Diagnostics tab could not open when neither the panel nor the offline line can load', async () => {
    const element = await open();
    support.online = false;
    support.offlineLoads = false;
    await (await tabs()).selectTab('Diagnostics');
    await tmSettleUntil(() => element.querySelector('.tm-about-dialog__status[role="alert"]') !== null, 'the failure shows');
    expect(element.querySelector('.tm-about-dialog__status')?.textContent?.trim()).toBe("Couldn't open this. Check your connection and try again.");
  });

  it("gives the wordmark its theme's file's box whether or not the file has loaded", async () => {
    // The unit runner serves no brand file, so the box comes from the ratio alone.
    const element = await open({ providers: [{ provide: TM_SHELL_BRAND_RATIOS, useValue: { 'wordmark-on-light': 4, 'wordmark-on-dark': 3 } }] });
    // No frame renders here, so nothing else has written the ratios.
    TestBed.inject(TmShellBrandWriter);
    const theme = TestBed.inject(TmTheme);
    const setting = theme.setting();
    const box = (): number[] => {
      const { width, height } = element.querySelector('img')!.getBoundingClientRect();
      return [width, height];
    };
    try {
      theme.set('light');
      await tmSettle();
      expect(element.querySelector('img')?.getAttribute('src')).toBe('brand/wordmark-on-light.svg');
      expect(box()).toEqual([80, 20]);
      theme.set('dark');
      await tmSettle();
      expect(element.querySelector('img')?.getAttribute('src')).toBe('brand/wordmark-on-dark.svg');
      expect(box()).toEqual([60, 20]);
    } finally {
      theme.set(setting);
    }
  });
});
