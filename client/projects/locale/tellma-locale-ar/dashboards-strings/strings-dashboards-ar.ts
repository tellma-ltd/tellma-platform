// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringTree } from '@tellma/core';

// The Arabic of the home page and the dashboard grid, which they read under
// `tm.home` and `tm.dashboard`. It is a table of its own beside the
// platform's main one, so each one's ceiling holds; `tmArabic()` merges them
// under `tm` on the first switch to Arabic. The merge is shallow, so the
// `home` scope holds the home page's title too, which the primary reads
// before the home page's chunk loads, and the `dashboard` scope the
// dashboards page's tabs and empty states, which the search page reads
// without loading the dashboards' entry point. The report host's Arabic is a table of
// its own, ./reports-strings. The stored dashboard's page reads its own under
// `tm.dashboardPage`. Every string reads the same to either gender: the
// empty states' lines are passive or impersonal, and the grid's label, the commands and
// the waiting tile's line are nouns.

/**
 * The Arabic of the home page and the dashboard grid, under `tm`: the home
 * page's title, its three greetings and its grid's label; the dashboards
 * page's tabs and their empty states; and the grid's
 * tile states, header and status line with the built-in widgets' titles,
 * empty and offline states, a report tile's menu and waiting state; and
 * the dashboard page's actions, announcements, placeholder and empty state
 * under `dashboardPage`. The same shape as their English.
 */
export const TM_DASHBOARDS_STRINGS_AR: TmStringTree = {
  home: {
    title: 'الرئيسية',
    greeting: {
      morning: 'صباح الخير، {name}',
      afternoon: 'مساء الخير، {name}',
      evening: 'مساء الخير، {name}',
    },
    grid: 'عملك',
  },
  dashboard: {
    // The dashboards page's tabs and their empty states, which English holds in the platform's own table.
    tabAll: 'كل لوحات المعلومات',
    tabMine: 'لوحات معلوماتي',
    tabShared: 'تمت مشاركتها معي',
    emptyAll: 'لا توجد لوحات معلومات بعد.',
    emptyMine: 'لا توجد لوحات معلومات من إنشائك بعد.',
    emptyShared: 'لم تتم مشاركة أي شيء معك بعد.',
    unavailable: 'هذه الأداة غير متاحة.',
    loadFailed: 'تعذّر تحميل هذه الأداة.',
    options: 'خيارات الأداة {title}',
    refresh: 'تحديث',
    openReport: 'فتح التقرير',
    export: 'تصدير إلى Excel',
    waiting: 'يلزم إدخال {label} أعلاه',
    fillIn: 'إدخال القيمة',
    viewAll: 'عرض الكل',
    viewAllOf: 'عرض الكل: {title}',
    updated: 'آخر تحديث {time}',
    stale: 'تعذّر التحديث. البيانات المعروضة من {time}.',
    totalsOmitted: 'المجاميع غير معروضة',
    totalsOmittedHint: 'لا يظهر صف المجاميع لأن الصفوف لا تتسع كلها في الصفحة الأولى.',
    assignmentsOffline: 'أنت غير متصل. تظهر مهامك عند عودة الاتصال.',
    toMe: {
      title: 'مهامي',
      empty: 'لا شيء بانتظارك',
    },
    byMe: {
      title: 'ما أسندتُه',
      empty: 'لا مهام أسندتها ما زالت مفتوحة',
    },
    recents: {
      title: 'الصفحات الأخيرة',
      empty: 'تظهر هنا الصفحات التي تمت زيارتها',
    },
    report: {
      title: 'تقرير',
    },
  },
  dashboardPage: {
    share: 'مشاركة',
    present: 'عرض تقديمي',
    refresh: 'تحديث',
    copyLink: 'نسخ الرابط',
    linkCopied: 'تم نسخ الرابط',
    linkCopyFailed: 'تعذّر نسخ الرابط',
    fullscreen: 'ملء الشاشة',
    exitPresentation: 'إنهاء العرض التقديمي',
    refreshing: 'جارٍ تحديث لوحة المعلومات',
    refreshed: 'تم تحديث لوحة المعلومات',
    reportDefault: 'القيمة الافتراضية للتقرير',
    empty: 'لا تحتوي لوحة المعلومات هذه على أدوات بعد',
    addWidgets: 'إضافة أدوات',
  },
};
