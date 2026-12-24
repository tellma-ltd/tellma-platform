// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import tseslint from 'typescript-eslint';
import { describe } from 'vitest';

import { createRuleTester } from '../../../fixtures/rule-tester.js';
import { tmLazyLayouts } from './lazy-layouts.js';

// Each case below runs as a test of its own (see createRuleTester).
const tester = createRuleTester({
  languageOptions: { parser: tseslint.parser as never, ecmaVersion: 2022, sourceType: 'module' },
});

describe('tm/lazy-layouts', () => {
  describe('accepts inline lazy loaders in every layout member', () => {
    tester.run('tm/lazy-layouts', tmLazyLayouts as never, {
      valid: [
        {
          code: `export const customers = tmEntity('acme.Customer', {
            section: 'sales',
            details: () => import('./customer-details'),
            search: () => import('./customer-search').then((m) => m.CustomerSearch),
            create: async () => import('./customer-create'),
            display: () => import(\`./customer-display\`),
            dialog: () => import('./customer-dialog'),
          });`,
        },
        // An entity's lazy part: a module's default export, or one export of a module of parts.
        { code: "tmEntity('acme.Customer', { section: 'sales', lazy: () => import('./customer.lazy') });" },
        { code: "tmEntity('acme.Invoice', { lazy: () => import('./acme.lazy').then((parts) => parts.invoices) });" },
        { code: "tmPage('credit-review', { component: () => import('./credit-review'), titleKey: 'Acme_CreditReview' });" },
        {
          code: `tmFeature({
            key: 'acme',
            home: () => import('./home'),
            settingsTabs: [{ category: 'sales', component: () => import('./sales-settings') }],
            appBar: [{ id: 'acme-approvals', panel: () => import('./approvals') }],
          });`,
        },
        { code: "tmWidget('acme.cash-position', { component: () => import('./cash-position'), settingsEditor: () => import('./settings') });" },
        // The platform's own declarations cast the specifier and the import, so the package build follows neither.
        {
          code: "tmWidget('core.recents', { component: () => (import('@tellma/core/dashboards' as string) as Promise<M>).then((m) => m.Recents) });",
        },
        { code: "tmWidget('core.recents', { component: () => import('@tellma/core/dashboards' as string) as Promise<M> });" },
        // Outside a declaration call the members mean nothing to the rule.
        { code: 'const route = { component: StaticPage };' },
        { code: 'register({ component: StaticPage });' },
        // A spread's members are checked where they are written.
        { code: 'tmPage("x", { ...shared, titleKey: "X" });' },
        // The object form of details: its page and create are the layouts.
        {
          code: `tmEntity('acme.Customer', {
            details: { page: () => import('./d'), create: () => import('./c'), header: 'compact', edit: 'page' },
          });`,
        },
        // Free-key members of a feature are not declaration members.
        { code: "tmFeature({ key: 'acme', icons: { search: searchIcon, home: homeIcon } });" },
        {
          code: "tmFeature({ key: 'acme', providers: [{ provide: T, useValue: { display: 'compact', page: 20 } }] });",
        },
        // Helpers named tm… are not declarations.
        { code: "tmFormatNumber(v, { display: 'short' });" },
        { code: "tmInlineReport('acme.sales', { component: Eager });" },
        // The platform's sharing dialogs, whose loaders import their entry point.
        { code: "tmEntity('core.Report', { actions: [{ name: 'share', dialog: tmShareDialog() }, { name: 'transfer', dialog: tmTransferDialog() }] });" },
        // The platform's stock declarations load a part's strings beside it.
        {
          code: `tmPage('x', {
            component: () => ɵtmWithStrings(() => (import('@tellma/core/search' as string) as Promise<M>).then((m) => m.X), 'search'),
            titleKey: 'X',
          });`,
        },
        { code: "tmEntity('core.User', { details: tmAdminPart((m) => m.TmUserDetails, 'queryex') });" },
      ],
      invalid: [
        // The strings loader and the part loaders are only as lazy as what they are given.
        {
          code: "tmPage('x', { component: () => ɵtmWithStrings(() => Eager, 'search'), titleKey: 'X' });",
          errors: [{ messageId: 'notLazy', data: { member: 'component' } }],
        },
        {
          code: "tmPage('x', { component: () => ɵtmWithStrings(load, 'search'), titleKey: 'X' });",
          errors: [{ messageId: 'notLazy', data: { member: 'component' } }],
        },
        {
          code: "tmEntity('core.User', { details: tmAdminPart(TmUserDetails), search: otherPart((m) => m.X) });",
          errors: [
            { messageId: 'notLazy', data: { member: 'details' } },
            { messageId: 'notLazy', data: { member: 'search' } },
          ],
        },
        {
          code: "import { CustomerDetails } from './customer-details'; tmEntity('acme.Customer', { details: CustomerDetails });",
          errors: [{ messageId: 'notLazy', data: { member: 'details' } }],
        },
        {
          code: "tmPage('credit-review', { component: () => CreditReview, titleKey: 'X' });",
          errors: [{ messageId: 'notLazy', data: { member: 'component' } }],
        },
        {
          code: "tmPage('credit-review', { component, titleKey: 'X' });",
          errors: [{ messageId: 'notLazy', data: { member: 'component' } }],
        },
        {
          code: "tmPage('x', { component: () => import(path), titleKey: 'X' });",
          errors: [{ messageId: 'notLazy' }],
        },
        // Only a dialog may name the sharing loaders, and only with no arguments; any other call is not lazy.
        {
          code: "tmPage('x', { component: tmShareDialog(), titleKey: 'X' });",
          errors: [{ messageId: 'notLazy', data: { member: 'component' } }],
        },
        {
          code: "tmEntity('acme.X', { actions: [{ name: 'share', dialog: tmShareDialog(load) }, { name: 'go', dialog: openDialog() }] });",
          errors: [{ messageId: 'notLazy' }, { messageId: 'notLazy' }],
        },
        {
          code: "tmPage('x', { component: () => import(path as string), titleKey: 'X' });",
          errors: [{ messageId: 'notLazy' }],
        },
        {
          code: "tmPage('x', { component: () => (load() as Promise<M>).then((m) => m.X), titleKey: 'X' });",
          errors: [{ messageId: 'notLazy' }],
        },
        {
          code: "tmPage('x', { component: (name) => import('./x'), titleKey: 'X' });",
          errors: [{ messageId: 'notLazy' }],
        },
        {
          code: "tmPage('x', { component: function () { return import('./x'); }, titleKey: 'X' });",
          errors: [{ messageId: 'notLazy' }],
        },
        {
          code: "tmFeature({ key: 'acme', entries: [{ id: 'acme.x', page: loadPage }] });",
          errors: [{ messageId: 'notLazy', data: { member: 'page' } }],
        },
        {
          code: "tmFeature({ key: 'acme', settingsTabs: [{ category: 'sales', settingsEditor: SalesEditor }] });",
          errors: [{ messageId: 'notLazy', data: { member: 'settingsEditor' } }],
        },
        {
          code: "tmFeature({ key: 'acme', appBar: [{ id: 'acme-approvals', panel: ApprovalsPanel }] });",
          errors: [{ messageId: 'notLazy', data: { member: 'panel' } }],
        },
        {
          code: "import { customerPart } from './customer.lazy'; tmEntity('acme.Customer', { lazy: () => Promise.resolve(customerPart) });",
          errors: [{ messageId: 'notLazy', data: { member: 'lazy' } }],
        },
        {
          code: "tmFeature({ key: 'acme', overrides: [tmEntity('gl.Center', { lazy: centerPart })] });",
          errors: [{ messageId: 'notLazy', data: { member: 'lazy' } }],
        },
        {
          code: "tmFeature({ key: 'acme', home: Home });",
          errors: [{ messageId: 'notLazy', data: { member: 'home' } }],
        },
        {
          code: "tmEntity('acme.Customer', { details: { page: EagerDetails, create: () => import('./c') } });",
          errors: [{ messageId: 'notLazy', data: { member: 'page' } }],
        },
        {
          code: "tmEntity('acme.Customer', { details: { page: () => import('./d'), create: CreateLayout } });",
          errors: [{ messageId: 'notLazy', data: { member: 'create' } }],
        },
        {
          code: "tmFeature({ key: 'acme', entities: [tmEntity('acme.Customer', { search: CustomerSearch })] });",
          errors: [{ messageId: 'notLazy', data: { member: 'search' } }],
        },
        {
          code: "tmPage('x', { component: { page: () => import('./x') }, titleKey: 'X' });",
          errors: [{ messageId: 'notLazy', data: { member: 'component' } }],
        },
      ],
    });
  });
});
