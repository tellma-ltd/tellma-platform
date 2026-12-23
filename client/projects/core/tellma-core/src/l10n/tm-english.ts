// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TM_UI_STRINGS_EN } from '@tellma/core-ui';

import type { TmLanguageDefinition, TmStringTree } from '../app/tm-app-config';

// English, the platform's default language (spec 0024 §7.3): the platform's
// own `tm` table and the component library's English. Every other language
// falls back to these strings key by key. The route error views are worded
// as spec 0024 §11's table words them; the launcher's core sections and
// entries as spec 0027 §3.2 names them. Their search synonyms are the
// launcher's own strings, which it registers when it loads.

/** The platform's English strings, under `tm`. */
export const TM_STRINGS_EN = {
  home: { title: 'Home' },
  admin: {
    settings: { title: 'Settings' },
    me: { title: 'My settings' },
    // The access page's title and launcher entry, the outgoing emails' attention filter and the schedules' JSON check.
    access: { title: 'Access' },
    emails: { attention: 'Needs attention' },
    json: { invalid: "This isn't valid JSON." },
  },
  errors: {
    clientOutdated: {
      title: '{displayName} was updated',
      message: 'Reload to continue. Your unsaved changes come back after the reload.',
    },
    offline: {
      title: "You're offline",
      // Where nothing retries on its own: a load that failed, and most requests.
      // The message of a page that reads again by itself is the error presenter's own.
      retry: 'Check your connection, then try again.',
    },
    forbidden: {
      title: "You don't have permission for this",
      message: 'It needs “{permission}”. Ask your administrator to grant it.',
    },
    notFound: {
      title: 'Page not found',
      message: 'Check the address, or go back to the start.',
    },
    reload: 'Reload',
    retry: 'Try again',
    reloadBlocked: 'This needs a reload, which could lose unsaved work. Save your changes and close any open dialogs, then try again.',
  },
  nav: {
    analysis: 'Analysis',
    administration: 'Administration',
    me: {
      profile: 'My profile',
      region: 'Language & region',
      display: 'Display',
      notifications: 'Notifications',
    },
  },
  shell: {
    signedOut: { signIn: 'Sign in' },
  },
  entity: {
    permission: '{resource}: {action}',
    tenantReadOnly: '{tenant} is read-only.',
    tenantFrozen: '{tenant} is under maintenance.',
    permissionNeeded: 'Needs “{permission}”. Ask your administrator to grant it.',
  },
  attention: {
    banners: { offline: 'Connection lost. Reconnecting…' },
  },
  // The report studio's edit page's title, and Preview, which a new report's toolbar shows before the
  // studio loads; the studio's own strings load with it.
  studio: { title: 'Report studio', preview: 'Preview' },
  // Copy diagnostics: the shortcut's row in the keyboard shortcuts dialog and the copy's two toasts.
  diagnostics: {
    copy: 'Copy diagnostics',
    copied: 'Diagnostics copied.',
    copyFailed: "Couldn't copy. Open About, then Diagnostics, to see the details.",
  },
} as const satisfies TmStringTree;

/**
 * English, with the platform's and the component library's strings.
 *
 * @returns The language's definition, for `TmAppConfig.languages`.
 *
 * @example
 * ```ts
 * provideTellma({ metadata: tellmaMetadata, languages: [tmEnglish(), tmArabic()], features: [] });
 * ```
 */
export function tmEnglish(): TmLanguageDefinition {
  return { code: 'en', dir: 'ltr', strings: async () => ({ tm: TM_STRINGS_EN, tmUi: TM_UI_STRINGS_EN }) };
}
