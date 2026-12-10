// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringTree } from '@tellma/core';

// The Arabic of the report host and its parameter bar, which they read under
// `tm.report`, and of a report's drill-through and export, under
// `tm.reportOutput`. It is a table of its own beside the dashboards' one, so each
// one's ceiling holds; `tmArabic()` merges it under `tm` on the first switch
// to Arabic. Every string reads the same to either gender: the remedies are
// stated as what can be done, not as commands, and the bar's buttons are
// nouns.

/**
 * The Arabic of the report host, under `tm`: its states, calculation
 * errors, footer and notice strip, and the parameter bar's title, Reset,
 * Apply, select options, hints and summary; and a refused drill-through,
 * the drill's "Measure" chip and an export's progress. The same shape as
 * their English.
 */
export const TM_REPORTS_STRINGS_AR: TmStringTree = {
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
  reportOutput: {
    tooLong: 'هذا التحديد مفصّل أكثر من أن يُفتح كقائمة. يمكن تضييق نطاق التقرير أولًا.',
    measure: 'المقياس',
    received: 'تم استلام {size}',
  },
};
