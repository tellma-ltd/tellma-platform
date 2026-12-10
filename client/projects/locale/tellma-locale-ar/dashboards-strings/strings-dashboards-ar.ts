// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringTree } from '@tellma/core';

// The Arabic of the home page, the dashboard grid and the report host, which
// they read under `tm.home`, `tm.dashboard` and `tm.report`. It is a table of
// its own beside the platform's main one, so each one's ceiling holds;
// `tmArabic()` merges them under `tm` on the first switch to Arabic. The
// merge is shallow, so the `home` scope holds the home page's title too,
// which the primary reads before the home page's chunk loads. The report
// host's strings join this table, not one of their own, so `tmArabic()`
// gains no import(). Every string reads the same to either gender: the
// empty state's line is passive, the grid's label a noun, and the report's
// remedies are stated as what can be done, not as commands.

/**
 * The Arabic of the home page, the dashboard grid and the report host,
 * under `tm`: the home page's title, its three greetings and its grid's
 * label; the grid's tile states, header and status line with the built-in
 * widgets' titles, empty and offline states; and the report host's states,
 * calculation errors, footer and notice strip. The same shape as their
 * English.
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
    unavailable: 'هذه الأداة غير متاحة.',
    loadFailed: 'تعذّر تحميل هذه الأداة.',
    options: 'خيارات الأداة {title}',
    refresh: 'تحديث',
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
  },
  report: {
    loading: 'جارٍ تحميل التقرير',
    reloading: 'جارٍ تحديث التقرير',
    stillRunning: 'ما زال قيد التشغيل…',
    cancel: 'إلغاء',
    dismiss: 'إغلاق',
    total: 'المجموع',
    none: '(لا شيء)',
    waiting: {
      title: 'يلزم إدخال المعاملات المطلوبة',
      names: 'المطلوب: {names}',
      widget: 'تحتاج هذه الأداة إلى قيمة للمعامل {label}.',
      fillIn: 'إدخال القيم',
    },
    parameters: {
      title: 'المعاملات',
      reset: 'إعادة تعيين',
      apply: 'تطبيق',
      any: 'الكل',
      yes: 'نعم',
      no: 'لا',
      default: 'افتراضي',
      required: 'مطلوب',
      invalid: 'هذه القيمة غير صالحة.',
      summary: '{label}: {value}',
    },
    notSaved: 'متاح بعد الحفظ',
    noData: 'لا توجد بيانات لهذه المعاملات',
    tooMuch: {
      title: 'يُرجع هذا التقرير بيانات أكثر مما يمكن عرضه',
      hint: 'يمكن إضافة عامل تصفية أو تضييق المعاملات.',
    },
    needsFixing: {
      title: 'لم يعد هذا التقرير يعمل',
      hint: 'تغيّر حقل يستخدمه.',
    },
    measureFailed: {
      title: 'تعذّر حساب أحد المقاييس',
      divideByZero: '{measure}: قسمة على صفر عند {cell}. يمكن حمايتها باستخدام if(…).',
      divideByZeroRows:
        '{measure}: قسمة على صفر في بعض الصفوف. يمكن حماية القسمة باستخدام if(…). وإن كانت داخل دالة تجميع، فمكان if داخلها: sum(if(Qty = 0, 0, Amount / Qty)).',
      overflow: '{measure}: قيمة أكبر من اللازم عند {cell}.',
      overflowRows: '{measure}: قيمة أكبر من اللازم في بعض الصفوف.',
      calculation: 'عملية حسابية',
    },
    cancelled: {
      title: 'تم إيقاف التقرير',
      runAgain: 'التشغيل مجددًا',
    },
    footer: {
      rows: 'الصفوف {first}–{last} من {count}',
      rowsCapped: 'الصفوف {first}–{last} من {count}+',
      count: '{count, plural, zero {لا صفوف} one {صف واحد} two {صفان} few {# صفوف} many {# صفًا} other {# صف}}',
      updated: 'آخر تحديث {time}',
      stale: 'تعذّر التحديث. البيانات المعروضة من {time}.',
      totalsOmitted: 'تظهر المجاميع عندما تتسع الصفوف كلها في صفحة واحدة، ويتضمنها التصدير.',
    },
  },
};
