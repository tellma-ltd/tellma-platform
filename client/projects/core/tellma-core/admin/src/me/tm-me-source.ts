// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { computed, inject, signal, untracked } from '@angular/core';
import {
  TmApi,
  TmApiError,
  TmCacheRefresher,
  TmLaunchCache,
  TmLocalization,
  type TmMeResult,
  TmTelemetry,
  TmUrls,
  type TmUserProfileView,
} from '@tellma/core';
import type { TmDetailsRecord, TmDetailsResumed, TmDetailsSource } from '@tellma/core/details';
import { TmDrafts } from '@tellma/core/drafts';

// Profile's source (spec 0032 §8.2): a source page over the stored `me`
// document, so the page renders with no request and sends nothing until
// Save. Save sends `users/me/save` the eight members a member may change on
// their own row, the base's stamp and the concurrency choice, and adopts the
// returned `MeResult` as the `me` document, so the whole app shows the new
// profile at once. The stored document is the source's `changes`: a move
// re-reads in view mode, and in edit mode becomes the base, stamp included,
// whenever its eight members equal the base's, so a locale change made
// meanwhile (Language & region, the session menu, the time-zone update), in
// this tab or another, never makes Save conflict. A move that changed one of
// them keeps the base, and Save meets the conflict dialog. A draft follows
// the same rule when it resumes, since a locale change can move the stamp
// while the draft waits behind a reload or a closed tab: the draft keeps the
// eight members with the eight it started from, and resumes over the fresh
// read with the fresh stamp unless the server changed one of the eight. The
// save is self-service, so it declares no permission and needs no recent
// sign-in; a read-only or frozen tenant refuses it.

/** The members `users/me/save` sends, as the wire names them. */
const PROFILE_MEMBERS = ['name1', 'name2', 'name3', 'imageId', 'signatureId', 'gender', 'contactEmail', 'contactMobile'] as const;

/** The save's route. */
const ROUTE = 'users/me/save';

/**
 * Whether two profiles carry the same eight members, an absent member equal
 * to a `null` one.
 *
 * @param a - A profile.
 * @param b - Another.
 * @returns Whether they match.
 */
function sameProfile(a: TmUserProfileView, b: TmUserProfileView): boolean {
  return PROFILE_MEMBERS.every((member) => (a[member] ?? null) === (b[member] ?? null));
}

/** A profile's eight members, by their wire names. */
type TmProfileMembers = Partial<Record<(typeof PROFILE_MEMBERS)[number], TmUserProfileView[(typeof PROFILE_MEMBERS)[number]]>>;

/** What a Profile draft keeps: the eight members and the stamp, with the eight the edit started from. */
type TmProfileDraft = TmUserProfileView & {
  /** The eight members of the copy the edit started from; absent from a draft reconciled under another contract. */
  readonly profileBase?: TmProfileMembers;
};

/**
 * A profile's eight members.
 *
 * @param profile - The profile.
 * @returns Its members, each absent one `null`.
 */
function profileOf(profile: TmUserProfileView): TmProfileMembers {
  return Object.fromEntries(PROFILE_MEMBERS.map((member) => [member, profile[member] ?? null]));
}

/**
 * What an edit's draft keeps: the working copy's eight members and stamp,
 * and the eight members of the copy the edit started from, which tell a
 * resume whether the server changed any of them since.
 *
 * @param model - The working copy.
 * @param base - The copy the edit started from.
 * @returns The draft.
 */
function profileDraftOf(model: TmUserProfileView, base: TmUserProfileView): TmUserProfileView {
  const draft: TmProfileDraft = { ...model, profileBase: profileOf(base) };
  return draft;
}

/**
 * Lays a draft over the fresh read: the members the draft changed over the
 * fresh profile. When the server changed none of the eight since the draft
 * began, as a locale write does, the working copy takes the fresh stamp, so
 * Save meets no conflict; otherwise it keeps the draft's, and Save meets the
 * conflict dialog. A draft without the eight it started from, as a draft
 * reconciled under another contract is, keeps its stamp whenever the stamps
 * differ.
 *
 * @param draft - The draft.
 * @param fresh - The fresh read.
 * @returns The working copy, and whether the server changed what the draft holds.
 */
function profileResume(draft: TmUserProfileView, fresh: TmUserProfileView): TmDetailsResumed<TmUserProfileView> {
  const started = (draft as TmProfileDraft).profileBase;
  const changed =
    started === undefined
      ? (fresh.modifiedAt ?? null) !== (draft.modifiedAt ?? null)
      : PROFILE_MEMBERS.some((member) => (fresh[member] ?? null) !== (started[member] ?? null));
  // The members the draft changed, else every member it kept when it cannot tell.
  const edited = PROFILE_MEMBERS.filter((member) => Object.hasOwn(draft, member) && (started === undefined || (draft[member] ?? null) !== (started[member] ?? null)));
  return {
    model: {
      ...fresh,
      ...Object.fromEntries(edited.map((member) => [member, draft[member] ?? null])),
      modifiedAt: changed ? draft.modifiedAt : fresh.modifiedAt,
    },
    changed,
  };
}

/**
 * The model's segments of a `users/me/save` error path, which carries no row
 * index: one of the eight members, by its wire name.
 *
 * @param path - The error's path, such as `contactEmail`.
 * @returns The segments, or `null` for any other path.
 */
function profileSegments(path: string): readonly string[] | null {
  const member = path.charAt(0).toLowerCase() + path.slice(1);
  return (PROFILE_MEMBERS as readonly string[]).includes(member) ? [member] : null;
}

/**
 * The details source of My settings' Profile section: the signed-in user's
 * own row in the routed tenant, read from the stored `me` document and
 * saved through `users/me/save`. Edit follows the tenant's state alone.
 * Call it in an injection context.
 *
 * @returns The source.
 *
 * @example
 * ```ts
 * protected readonly source = tmMeSource();
 * ```
 * ```html
 * <tm-details-page [source]="source" [layout]="layout" />
 * ```
 */
export function tmMeSource(): TmDetailsSource<TmUserProfileView> {
  const api = inject(TmApi);
  const drafts = inject(TmDrafts);
  const urls = inject(TmUrls);
  const refresher = inject(TmCacheRefresher);
  const telemetry = inject(TmTelemetry);
  const l10n = inject(TmLocalization);
  const launch = inject(TmLaunchCache);
  const me = launch.docs.me;
  const id = computed(() => me()?.user.id ?? null);
  const refused = signal(false).asReadonly();

  return {
    kind: 'settings',
    entity: 'core.User',
    id,
    titleKey: 'tm.admin.me.profile',
    // Spec 0032 §8.1: "{section} · My settings", before the display name.
    pageTitle: computed(() => `${l10n.ɵtext('tm.admin.me.profile')()} · ${l10n.ɵtext('tm.admin.me.title')()}`),
    // Apart from the draft of the user's own page under Users, which edits the same row with other rules.
    draftKey: computed(() => {
      const tenantId = urls.tenantId();
      const userId = id();
      return tenantId === null || userId === null ? null : drafts.key(tenantId, 'core.User/me', userId);
    }),
    // The stored document, with no request; a tenant entered without one has nothing to show, as offline.
    read: () => {
      const user = untracked(me)?.user;
      return user === undefined ? Promise.reject(new TmApiError({ kind: 'offline' })) : Promise.resolve({ entity: user });
    },
    write: async ({ model, base, concurrency, confirmations }): Promise<TmDetailsRecord<TmUserProfileView>> => {
      const tenantId = untracked(urls.tenantId) ?? undefined;
      const body = {
        ...Object.fromEntries(PROFILE_MEMBERS.map((member) => [member, model[member] ?? null])),
        // Spec 0018 §3.5: the stamp the edit began from, which a rebase moves with the stored document.
        modifiedAt: (base ?? model).modifiedAt,
        concurrency,
      };
      // A sync the save's own hub event starts waits for its result.
      const end = tenantId === undefined ? () => undefined : refresher.ɵwriting(tenantId);
      let result: TmMeResult;
      try {
        result = await api.write<TmMeResult>(ROUTE, body, { ...(tenantId !== undefined && { tenantId }), confirmations });
        // Spec 0025 §5.3: the whole `me` document, so the shell's name and image follow at once.
        if (tenantId !== undefined) {
          refresher.adopt(tenantId, { me: result });
        }
      } catch (error) {
        const kind = error instanceof TmApiError ? error.kind : null;
        telemetry.event('tm.admin.profile.saved', { outcome: kind === 'validation' ? 'invalid' : kind === 'conflict' ? 'conflict' : 'error' });
        throw error;
      } finally {
        end();
      }
      telemetry.event('tm.admin.profile.saved', { outcome: 'ok' });
      return { entity: result.user };
    },
    writeRoute: ROUTE,
    can: {
      // Spec 0032 §8.1: `users/me/save` is refused on a read-only or frozen tenant.
      edit: computed(() => {
        const state = launch.docs.tenant()?.state;
        return state !== 'ReadOnly' && state !== 'Frozen';
      }),
      create: refused,
      delete: refused,
      activate: refused,
    },
    category: signal('profile').asReadonly(),
    errorSegments: profileSegments,
    changes: me,
    rebase: (base) => {
      const moved = untracked(me)?.user;
      return moved !== undefined && moved.id === base.id && sameProfile(moved, base) ? moved : null;
    },
    draftOf: profileDraftOf,
    resume: profileResume,
  };
}
