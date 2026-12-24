// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmAppConfigOf } from '@tellma/core';
import { tmGlCenters } from '@tellma/module-gl';

import { appConfig } from './app.config';
import { acmeFeature } from './app/acme.feature';
import { acmeCentersPart, acmeCustomersPart, acmeSalesInvoicesPart } from './app/acme.parts';

// The app configuration as the build's config check reads it back out of
// the providers.
describe('Acme app configuration', () => {
  it('offers English first, then Arabic, in their text directions', () => {
    const config = tmAppConfigOf(appConfig);

    expect(config?.languages.map(({ code, dir }) => ({ code, dir }))).toEqual([
      { code: 'en', dir: 'ltr' },
      { code: 'ar', dir: 'rtl' },
    ]);
  });

  it("ships the platform's and the library's strings for both languages", async () => {
    const [english, arabic] = (await Promise.all(tmAppConfigOf(appConfig)!.languages.map((language) => language.strings!()))).map(
      (table) => table.tm['errors'] as Readonly<Record<string, unknown>>,
    );

    expect(english['retry']).toBe('Try again');
    expect((arabic['forbidden'] as Readonly<Record<string, string>>)['title']).toBe('ليست لديك صلاحية لذلك');
  });

  it("declares the customers' details page, whose layout loads on demand", async () => {
    const customer = acmeFeature.entities?.find((entity) => entity.name === 'acme.Customer');
    const load = customer?.['details'] as (() => Promise<{ readonly default: unknown }>) | undefined;

    expect(typeof load).toBe('function');
    expect(typeof (await load!()).default).toBe('function');
  });

  it('keeps what the first frame never reads in lazy parts, which load in one chunk', async () => {
    const declarations = [...(acmeFeature.entities ?? []), ...(acmeFeature.overrides ?? [])] as readonly Readonly<Record<string, unknown>>[];
    const parts = await Promise.all(declarations.map((declaration) => (declaration['lazy'] as () => Promise<unknown>)()));

    expect(parts).toEqual([acmeCustomersPart, acmeSalesInvoicesPart, acmeCentersPart]);
    expect(declarations.map((declaration) => declaration['columns'] ?? declaration['tabs'])).toEqual([undefined, undefined, undefined]);
  });

  it("composes the GL module's feature, whose centers sit under Administration in the launcher", () => {
    const gl = tmAppConfigOf(appConfig)?.features.find((feature) => feature.key === 'gl');

    expect(gl?.entities).toEqual([tmGlCenters]);
    expect([tmGlCenters['section'], tmGlCenters['order']]).toEqual(['administration', 30]);
    expect(gl?.sections?.map((section) => section.id)).toEqual(['financials']);
  });

  it("composes Acme's own feature last, under the server feature's name", () => {
    const config = tmAppConfigOf(appConfig);

    expect(config?.features.map((feature) => feature.key)).toEqual(['gl', 'acme']);
    expect(config?.features.at(-1)).toBe(acmeFeature);
    expect(acmeFeature.key).toBe('acme');
  });
});
