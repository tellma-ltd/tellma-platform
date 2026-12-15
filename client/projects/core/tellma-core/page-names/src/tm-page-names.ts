// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { inject } from '@angular/core';
import { TmLocalization, TmNavigation, TmUrls, ɵTmClientMetadataStore } from '@tellma/core';

// The names pins and recently visited pages take over the title they stored,
// so they follow the active language. A launcher entry names its page, the
// settings and My settings with its sections among them; the two platform
// pages no entry names are named here: the home page by its title, and a
// settings category by its tab's label, as My settings names its sections by
// theirs. A feature's page is left out: its declared title is a default that
// its page may replace with one from its data, such as a center's map. This
// is an entry point of its own: not the primary, whose first-frame weight is
// at its budget; not the shell, which loads recents and so cannot be imported
// by it; and not /private, whose other wiring the shell's first frame would
// then carry. The shell and recents both import it from here.

/**
 * The app's name for a page in the active language, which a pin or a
 * recently visited page shows in place of the title it stored: the label of
 * the launcher entry at the URL; else the home page's title; else a settings
 * category's tab label, or the settings' title when no string has its key.
 * Call it in an injection context; read the names inside a `computed` to
 * follow the language and the metadata.
 *
 * @returns The lookup, which answers `undefined` for a page named by its data, such as a record.
 *
 * @example
 * ```ts
 * readonly #names = ɵtmPageNames();
 * readonly title = computed(() => this.#names('/17/settings/integration') ?? stored); // 'Integration'
 * ```
 */
export function ɵtmPageNames(): (href: string) => string | undefined {
  const navigation = inject(TmNavigation);
  const urls = inject(TmUrls);
  const l10n = inject(TmLocalization);
  const metadata = inject(ɵTmClientMetadataStore);
  return (href) => {
    const entry = navigation.byHref(href)?.label;
    const template = entry === undefined ? urls.describe(href)?.template : undefined;
    if (template === '/:t') {
      return l10n.ɵtext('tm.home.title')();
    }
    if (template !== '/:t/settings/:category') {
      return entry;
    }
    // A category's name is the path's last segment, as `/17/settings/integration` names `integration`.
    const name = href.split(/[?#]/, 1)[0]!.split('/')[3];
    const category = metadata.current()?.settingCategories.find((candidate) => candidate.name === name);
    const settings = l10n.ɵtext('tm.admin.settings.title')();
    return category === undefined ? settings : l10n.ɵtext(category.labelKey, undefined, settings)();
  };
}
