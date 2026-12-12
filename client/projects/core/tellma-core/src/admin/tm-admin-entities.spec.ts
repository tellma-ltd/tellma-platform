// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Injector, reflectComponentType, signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type FieldTree, form } from '@angular/forms/signals';

import type { TmLazyComponent } from '../declarations/tm-declaration-types';
import type { TmEntityActionDeclaration, TmEntityDeclaration, TmEntityRules } from '../entity/tm-entity-declaration';
import { TmLocalization } from '../l10n/tm-localization';
import { TM_CORE_FEATURE } from '../declarations/tm-core-feature';
import {
  tmAccessPage,
  tmExports,
  tmImports,
  tmJsonTextSchema,
  tmOutgoingEmails,
  tmRoles,
  tmSchedules,
  tmUsers,
} from './tm-admin-entities';

// The core feature's stock declarations as data: their launcher places,
// each promoted action's visibility over the record's facts, the access
// page and the Preferences dialog, each loaded from the admin entry point,
// and the schedules' JSON check, which loads in a chunk of its own.

/** The signed-in user the predicates compare a schedule's run-as user with. */
const CONTEXT = { userId: 42 };

/**
 * The selector of the component a lazy declaration loads.
 *
 * @param load - The loader.
 * @returns The selector.
 */
async function selectorOf(load: TmLazyComponent | undefined): Promise<string | undefined> {
  const loaded = await load!();
  const type: Type<unknown> = typeof loaded === 'function' ? loaded : loaded.default;
  return reflectComponentType(type)?.selector;
}

/**
 * Whether an entity's action shows for a record.
 *
 * @param declaration - The entity's declaration.
 * @param name - The action's name.
 * @param record - The record's facts.
 * @returns Whether it shows.
 */
function visible(declaration: TmEntityDeclaration, name: string, record: Readonly<Record<string, unknown>>): boolean {
  const actions = declaration['actions'] as readonly TmEntityActionDeclaration<string>[];
  const action = actions.find((candidate) => candidate.name === name)!;
  return action.visible!(record as never, CONTEXT);
}

describe('the core feature’s stock declarations', () => {
  it('registers the six entities and the access page in the core feature, under Administration at their orders', () => {
    const entries = (TM_CORE_FEATURE.entities ?? [])
      .filter((declaration) => declaration['section'] === 'administration')
      .map((declaration) => [declaration.name, declaration['order']]);

    expect(TM_CORE_FEATURE.entities).toEqual(expect.arrayContaining([tmUsers, tmRoles, tmSchedules, tmOutgoingEmails, tmExports, tmImports]));
    expect(TM_CORE_FEATURE.pages).toContain(tmAccessPage);
    expect(entries).toEqual(
      expect.arrayContaining([
        ['core.User', 10],
        ['core.Role', 20],
        ['core.Schedule', 50],
        ['core.Export', 70],
        ['core.Import', 80],
        ['core.OutgoingEmail', 90],
      ]),
    );
    expect(tmAccessPage['order']).toBe(25);
    expect(tmAccessPage['securable']).toEqual(['core.Role', 'Read']);
  });

  it('loads the access page from the admin entry point', async () => {
    expect(await selectorOf(tmAccessPage.component)).toBe('tm-access-page');
  });

  it("loads the exports' and imports' layouts, each in a chunk of its own, and shows their Resource as the entity's label", async () => {
    const columnOf = (declaration: TmEntityDeclaration) =>
      (declaration['columns'] as readonly (string | { readonly path: string; readonly display?: TmLazyComponent })[]).find(
        (column) => typeof column === 'object' && column.path === 'Resource',
      ) as { readonly display?: TmLazyComponent } | undefined;

    expect(await selectorOf(tmExports['details'] as TmLazyComponent)).toBe('tm-export-details');
    expect(await selectorOf(tmImports['details'] as TmLazyComponent)).toBe('tm-import-details');
    expect(await selectorOf(columnOf(tmExports)?.display)).toBe('tm-entity-name-cell');
    expect(await selectorOf(columnOf(tmImports)?.display)).toBe('tm-entity-name-cell');
    expect(tmImports['columns']).toContain('Job.Status');
  });

  it("loads the schedules' and outgoing emails' layouts, each in a chunk of its own, and shows a schedule's job as its handler's label", async () => {
    const handler = (tmSchedules['columns'] as readonly (string | { readonly path: string; readonly display?: TmLazyComponent })[]).find(
      (column) => typeof column === 'object' && column.path === 'HandlerKey',
    ) as { readonly display?: TmLazyComponent } | undefined;

    expect(await selectorOf(tmSchedules['details'] as TmLazyComponent)).toBe('tm-schedule-details');
    expect(await selectorOf(tmOutgoingEmails['details'] as TmLazyComponent)).toBe('tm-outgoing-email-details');
    expect(await selectorOf(handler?.display)).toBe('tm-job-handler-cell');
  });

  it("says where the exports' and imports' rows come from while they have none, in the server's words", () => {
    // Server resources, which travel with the label pack, so no bundle carries the copy.
    expect(tmExports['emptyKey']).toBe('Core_Export_Empty');
    expect(tmImports['emptyKey']).toBe('Core_Import_Empty');
  });

  it('declares the entities whose rows server workers move volatile, so a return to their pages reads them again', () => {
    // Export jobs add exports, import jobs move imports and the outbox moves emails.
    expect([tmExports, tmImports, tmOutgoingEmails].map((declaration) => declaration['volatile'])).toEqual([true, true, true]);
  });

  describe("users' actions", () => {
    it('offers Invite to an active person who has not joined', () => {
      expect(visible(tmUsers, 'invite', { kind: 'Individual', state: 'Invited', isActive: true })).toBe(true);
      expect(visible(tmUsers, 'invite', { kind: 'Individual', state: 'New', isActive: true })).toBe(true);
      expect(visible(tmUsers, 'invite', { kind: 'Individual', state: 'Joined', isActive: true })).toBe(false);
      expect(visible(tmUsers, 'invite', { kind: 'Individual', state: 'Invited', isActive: false })).toBe(false);
      expect(visible(tmUsers, 'invite', { kind: 'Service', state: 'New', isActive: true })).toBe(false);
    });

    it('offers Issue credentials to an active service account only', () => {
      expect(visible(tmUsers, 'issue-credentials', { kind: 'Service', isActive: true })).toBe(true);
      expect(visible(tmUsers, 'issue-credentials', { kind: 'Service', isActive: false })).toBe(false);
      expect(visible(tmUsers, 'issue-credentials', { kind: 'Individual', isActive: true })).toBe(false);
    });

    it('offers Preferences to a person only', () => {
      expect(visible(tmUsers, 'notification-preferences/save', { kind: 'Individual' })).toBe(true);
      expect(visible(tmUsers, 'notification-preferences/save', { kind: 'Service' })).toBe(false);
      expect(visible(tmUsers, 'notification-preferences/save', { kind: 'System' })).toBe(false);
    });

    it("opens another user's Preferences dialog from the admin entry point", async () => {
      const actions = tmUsers['actions'] as readonly TmEntityActionDeclaration<string>[];
      const preferences = actions.find((action) => action.name === 'notification-preferences/save');

      expect(await selectorOf(preferences?.dialog)).toBe('tm-user-preferences-dialog');
    });

    it("never offers the preferences dialog's own writes as commands", () => {
      expect(visible(tmUsers, 'preferences/set', { kind: 'Individual' })).toBe(false);
      expect(visible(tmUsers, 'preferences/delete', { kind: 'Individual' })).toBe(false);
    });
  });

  describe("schedules' actions", () => {
    it("offers Take over on a distribution's schedule that runs as someone else", () => {
      expect(visible(tmSchedules, 'take-over', { id: 1000, runAsUserId: 7 })).toBe(true);
      expect(visible(tmSchedules, 'take-over', { id: 1000, runAsUserId: null })).toBe(true);
      expect(visible(tmSchedules, 'take-over', { id: 1000, runAsUserId: CONTEXT.userId })).toBe(false);
      expect(visible(tmSchedules, 'take-over', { id: 999, runAsUserId: 7 })).toBe(false);
    });

    it('offers Deactivate on a schedule outside the built-in band only', () => {
      expect(visible(tmSchedules, 'deactivate', { id: 1000 })).toBe(true);
      expect(visible(tmSchedules, 'deactivate', { id: 999 })).toBe(false);
      expect(visible(tmSchedules, 'deactivate', { id: 1 })).toBe(false);
    });

    it('offers Run now on every schedule', () => {
      const actions = tmSchedules['actions'] as readonly TmEntityActionDeclaration<string>[];

      expect(actions.find((action) => action.name === 'run-now')?.visible).toBeUndefined();
    });
  });

  describe("outgoing emails' actions", () => {
    it('offers Retry on an email still on its way or failed', () => {
      for (const state of ['Pending', 'Sending', 'Failed']) {
        expect(visible(tmOutgoingEmails, 'retry', { state })).toBe(true);
      }
      for (const state of ['Sent', 'Rejected', 'Cancelled']) {
        expect(visible(tmOutgoingEmails, 'retry', { state })).toBe(false);
      }
    });

    it('offers Cancel on a pending email only', () => {
      expect(visible(tmOutgoingEmails, 'cancel', { state: 'Pending' })).toBe(true);
      expect(visible(tmOutgoingEmails, 'cancel', { state: 'Sending' })).toBe(false);
      expect(visible(tmOutgoingEmails, 'cancel', { state: 'Failed' })).toBe(false);
    });
  });

  describe('tmJsonTextSchema', () => {
    beforeEach(() => {
      TestBed.configureTestingModule({
        providers: [{ provide: TmLocalization, useValue: { ɵtext: () => signal("This isn't valid JSON.") } }],
      });
    });

    /**
     * The errors the loaded rules give a text.
     *
     * @param text - The member's value.
     * @returns The errors' kinds and messages.
     */
    async function errorsOf(text: unknown): Promise<{ kind: string; message: string | undefined }[]> {
      const rules = (await tmJsonTextSchema<{ argumentsJson: unknown }>('argumentsJson')()) as TmEntityRules<{ argumentsJson: unknown }>;
      const tree = form(signal({ argumentsJson: text }), rules, { injector: TestBed.inject(Injector) });
      return (tree.argumentsJson as FieldTree<unknown>)().errors().map(({ kind, message }) => ({ kind, message }));
    }

    it("refuses text JSON.parse refuses, in the active language's words", async () => {
      expect(await errorsOf('{ "days": 3')).toEqual([{ kind: 'json', message: "This isn't valid JSON." }]);
    });

    it('accepts JSON text, empty text and a value the read holds parsed', async () => {
      expect(await errorsOf('{ "days": 3 }')).toEqual([]);
      expect(await errorsOf('   ')).toEqual([]);
      expect(await errorsOf(null)).toEqual([]);
      expect(await errorsOf({ days: 3 })).toEqual([]);
    });

    it('declares the check as the schedules’ own rules', () => {
      expect(typeof tmSchedules['validate']).toBe('function');
    });
  });
});
