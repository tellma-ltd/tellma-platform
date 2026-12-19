// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmSecurableMetadata } from '@tellma/core';

import { tmPermissionFilterRoot, tmPermissionSensitive, tmResourceActions, tmResourceHasAction } from './tm-role-securables';

// The securables section as the permissions editor reads it: a pair's
// filter root, the root every action of a resource shares, the wildcards'
// sensitivity, and a resource's actions in the registry's order.

/**
 * A securable as the section lists it.
 *
 * @param resource - The resource.
 * @param action - The action.
 * @param patch - What differs from a filterless, insensitive securable of `acme`.
 * @returns The securable.
 */
function securable(resource: string, action: string, patch: Partial<TmSecurableMetadata> = {}): TmSecurableMetadata {
  return {
    resource,
    action,
    isSensitive: false,
    feature: 'acme',
    resourceLabelKey: `Securable_${resource}`,
    actionLabelKey: `Action_${action}`,
    featureLabelKey: 'Feature_acme',
    ...patch,
  };
}

/** A section: customers filter on themselves; invoices on two roots; a report takes no filter. */
const SECTION: readonly TmSecurableMetadata[] = [
  securable('acme.Customer', 'Read', { filterRoot: 'acme.Customer' }),
  securable('acme.Customer', 'Save', { filterRoot: 'acme.Customer' }),
  securable('acme.Customer', 'SetCreditLimit', { isSensitive: true }),
  securable('acme.Invoice', 'Read', { filterRoot: 'acme.Invoice' }),
  securable('acme.Invoice', 'Post', { filterRoot: 'acme.Journal' }),
  securable('acme.Invoice', 'Print'),
  securable('acme.CreditExposureReport', 'Read'),
  securable('core.Settings.General', 'Read'),
  securable('core.Settings.General', 'Save', { isSensitive: true }),
];

describe('the securables on the client', () => {
  describe('the filter root', () => {
    it("is the pair's own securable's root", () => {
      expect(tmPermissionFilterRoot(SECTION, 'acme.Customer', 'Read')).toBe('acme.Customer');
      expect(tmPermissionFilterRoot(SECTION, 'acme.Invoice', 'Post')).toBe('acme.Journal');
    });

    it('is none for a securable that takes no filter, and for a pair the section does not list', () => {
      expect(tmPermissionFilterRoot(SECTION, 'acme.Customer', 'SetCreditLimit')).toBeNull();
      expect(tmPermissionFilterRoot(SECTION, 'acme.Customer', 'Fly')).toBeNull();
      expect(tmPermissionFilterRoot(SECTION, 'acme.Gone', 'Read')).toBeNull();
    });

    it('for every action of a resource, is the one root its filterable securables share', () => {
      // SetCreditLimit takes no filter, so it neither shares nor breaks the customers' root.
      expect(tmPermissionFilterRoot(SECTION, 'acme.Customer', '*')).toBe('acme.Customer');
    });

    it('for every action of a resource, is none when its filterable securables name two roots', () => {
      expect(tmPermissionFilterRoot(SECTION, 'acme.Invoice', '*')).toBeNull();
    });

    it('for every action of a resource, is none when no securable of it takes a filter', () => {
      expect(tmPermissionFilterRoot(SECTION, 'acme.CreditExposureReport', '*')).toBeNull();
      expect(tmPermissionFilterRoot(SECTION, 'acme.Gone', '*')).toBeNull();
    });

    it('is none for the wildcard resource, whatever the action', () => {
      expect(tmPermissionFilterRoot(SECTION, '*', 'Read')).toBeNull();
      expect(tmPermissionFilterRoot(SECTION, '*', '*')).toBeNull();
    });

    it('compares the names without case, as the registry does', () => {
      expect(tmPermissionFilterRoot(SECTION, 'ACME.customer', 'read')).toBe('acme.Customer');
      expect(tmPermissionFilterRoot([...SECTION, securable('acme.Customer', 'Export', { filterRoot: 'ACME.CUSTOMER' })], 'acme.Customer', '*')).toBe('acme.Customer');
    });
  });

  describe('sensitivity', () => {
    it("is the pair's own", () => {
      expect(tmPermissionSensitive(SECTION, 'acme.Customer', 'SetCreditLimit')).toBe(true);
      expect(tmPermissionSensitive(SECTION, 'acme.Customer', 'Read')).toBe(false);
    });

    it('covers every pair a wildcard names', () => {
      expect(tmPermissionSensitive(SECTION, 'acme.Customer', '*')).toBe(true);
      expect(tmPermissionSensitive(SECTION, 'acme.Invoice', '*')).toBe(false);
      expect(tmPermissionSensitive(SECTION, '*', 'Save')).toBe(true);
      expect(tmPermissionSensitive(SECTION, '*', 'Print')).toBe(false);
      expect(tmPermissionSensitive(SECTION, '*', '*')).toBe(true);
    });
  });

  describe('the actions', () => {
    it("of a resource follow the registry's order", () => {
      expect(tmResourceActions(SECTION, 'acme.Invoice').map((item) => item.action)).toEqual(['Read', 'Post', 'Print']);
    });

    it('of the wildcard resource are every action name, once each, in the order first registered', () => {
      expect(tmResourceActions(SECTION, '*').map((item) => item.action)).toEqual(['Read', 'Save', 'SetCreditLimit', 'Post', 'Print']);
    });

    it('name the wildcard for any resource, and only their own otherwise', () => {
      expect(tmResourceHasAction(SECTION, 'acme.CreditExposureReport', '*')).toBe(true);
      expect(tmResourceHasAction(SECTION, 'acme.CreditExposureReport', 'Read')).toBe(true);
      expect(tmResourceHasAction(SECTION, 'acme.CreditExposureReport', 'Save')).toBe(false);
      expect(tmResourceHasAction(SECTION, '*', 'Post')).toBe(true);
    });
  });
});
