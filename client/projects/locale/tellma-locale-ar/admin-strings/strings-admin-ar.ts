// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringTree } from '@tellma/core';

// The Arabic of the stock admin pages: the titles and labels the platform's
// first frame reads under `tm.admin` (Settings, My settings, the access
// page, the outgoing emails' attention filter and the JSON check), the locale
// fields' names and default option, under `tm.admin.locale`, and the
// numbering systems' names, under `tm.digits`. It is a table of its own
// beside the platform's main one, so each one's ceiling holds, and it holds
// the whole `admin` scope, since `tmArabic()` merges the tables under `tm`
// one scope deep. Labels are nouns, as Arabic interfaces write them; the
// tenant is "الشركة", as the shell's strings name it.

/**
 * The Arabic of the stock admin pages, under `tm`: the `admin` and `digits`
 * scopes.
 */
export const TM_ADMIN_STRINGS_AR: TmStringTree = {
  admin: {
    settings: { title: 'الإعدادات' },
    me: { title: 'إعداداتي' },
    access: { title: 'الوصول' },
    emails: { attention: 'تحتاج إلى متابعة' },
    json: { invalid: 'هذا النص ليس JSON صالحًا.' },
    locale: {
      language: 'اللغة',
      calendar: 'التقويم',
      timeZone: 'المنطقة الزمنية',
      region: 'المنطقة',
      digits: 'الأرقام',
      tenantDefault: 'افتراضي الشركة ({value})',
      tenantDefaultUnknown: 'افتراضي الشركة',
    },
  },
  digits: {
    latn: 'لاتينية',
    arab: 'عربية هندية',
    arabext: 'عربية هندية ممتدة',
    deva: 'ديفاناغارية',
  },
};
