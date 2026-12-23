// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringTree } from '@tellma/core';

// The Arabic of the report host and its parameter bar, which they read under
// `tm.report`, of a report's drill-through and export, under
// `tm.reportOutput`, of the report pages, under `tm.reportPage` and
// `tm.reportList`, and of the sharing dialogs, under `tm.sharing`. It is a table of its own beside the dashboards' one, so each
// one's ceiling holds; `tmArabic()` merges it under `tm` on the first switch
// to Arabic. Every string reads the same to either gender: the remedies are
// stated as what can be done, not as commands, and the bar's buttons are
// nouns.

/**
 * The Arabic of the report host, under `tm`: its states, calculation
 * errors, footer and notice strip, and the parameter bar's title, Reset,
 * Apply, select options, hints and summary; and a refused drill-through,
 * the drill's "Measure" chip and an export's progress; the report pages'
 * About popover, action bar, empty states and launcher line; and the share
 * and Change owner dialogs. The same shape as their English.
 */
export const TM_REPORTS_STRINGS_AR: TmStringTree = {
  report: {
    loading: 'جارٍ تحميل التقرير',
    reloading: 'جارٍ تحديث التقرير',
    stillRunning: 'ما زال قيد التشغيل…',
    cancel: 'إلغاء',
    dismiss: 'إغلاق',
    edit: 'تعديل',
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
  reportPage: {
    about: 'حول هذا التقرير',
    kind: {
      List: 'قائمة',
      Summary: 'ملخص',
      Pivot: 'جدول محوري',
      Chart: 'مخطط',
    },
    standard: 'قياسي',
    builtIn: 'مدمج',
    roles: 'يُمنح الوصول إليه من خلال الأدوار.',
    securable: 'الصلاحية: {name}',
    whoHasThis: 'من لديه هذه الصلاحية',
    share: 'مشاركة',
    refresh: 'تحديث',
    export: 'تصدير',
    showAsTable: 'العرض كجدول',
    edit: 'تعديل',
    expandAll: 'توسيع الكل',
    collapseAll: 'طي الكل',
    copyLink: 'نسخ الرابط',
    linkCopied: 'تم نسخ الرابط',
    linkCopyFailed: 'تعذّر نسخ الرابط',
  },
  reportList: {
    standard: 'قياسي',
    empty: {
      all: 'لا توجد تقارير بعد',
      mine: 'لا توجد تقارير من إنشائك بعد',
      shared: 'لم تتم مشاركة أي تقرير بعد',
      newReport: 'تقرير جديد',
    },
    launcher: 'التقارير المدمجة موجودة في المشغّل',
  },
  sharing: {
    tabs: {
      sharing: 'المشاركة',
      audience: 'من يمكنه رؤيته',
    },
    people: 'الأشخاص',
    roles: 'الأدوار',
    owner: 'المالك',
    inactive: 'غير نشط',
    canView: 'عرض فقط',
    canEdit: 'عرض وتعديل',
    accessOf: 'صلاحية {name}',
    remove: 'إزالة {name}',
    addPeople: 'إضافة أشخاص',
    addRoles: 'إضافة أدوار',
    everyone: 'الجميع في {tenant}',
    loading: 'جارٍ تحميل من لديه حق الوصول',
    failed: 'تعذّر تحميل المشاركة.',
    retry: 'إعادة المحاولة',
    save: 'حفظ',
    close: 'إغلاق',
    discard: {
      title: 'تجاهل التغييرات؟',
      message: 'لم تُحفظ تغييرات المشاركة.',
      confirm: 'تجاهل',
    },
    saved: 'تم تحديث المشاركة.',
    warning: {
      user: 'لا يمكن لـ {name} قراءة {data}، وسيظهر التقرير فارغًا.',
      role: '{n} من {total} من أعضاء {role} لا يمكنهم قراءة {data}.',
      everyone: '{n} من {total} أشخاص لا يمكنهم قراءة {data}.',
      tileUser: 'لا يمكن لـ {name} رؤية {data}.',
      tileRole: '{n} من {total} من أعضاء {role} لا يمكنهم رؤية {data}.',
      tileEveryone: '{n} من {total} أشخاص لا يمكنهم رؤية {data}.',
      builtIn: '{title} (مدمج؛ الوصول عبر الأدوار)',
      someData: 'بعض بياناته',
      someTiles: 'بعض الأدوات',
      showWho: 'عرض الأسماء',
    },
    audience: {
      people: '{total, plural, zero {لا أحد} one {شخص واحد} two {شخصان} few {# أشخاص} many {# شخصًا} other {# شخص}}{lacking}',
      confirmed:
        '{total, plural, zero {لا مشاهدين مؤكدين} one {مشاهد مؤكد واحد} two {مشاهدان مؤكدان} few {# مشاهدين مؤكدين} many {# مشاهدًا مؤكدًا} other {# مشاهد مؤكد}}{lacking}. وقد يكون لمستخدمين آخرين حق الوصول تبعًا لصلاحياتهم الفردية.',
      cannotReadOf: '{n} منهم لا يمكنهم قراءة {data}',
      search: 'البحث عن الأشخاص',
      cannotReadChip: 'لا يمكنهم قراءة البيانات ({n})',
      cannotRead: 'لا صلاحية لقراءة {data}',
      tileCannotSeeOf: '{n} منهم لا يمكنهم رؤية {data}',
      tileCannotSeeChip: 'لا يمكنهم رؤية بعض الأدوات ({n})',
      tileCannotSee: 'لا صلاحية لرؤية {data}',
      dataSeparator: '؛ ',
      emptyReport: 'سيظهر لهم التقرير فارغًا',
      lockedTile: 'ستظهر لهم الأداة مقفلة',
      service: 'حساب خدمة',
      capped: 'عرض {shown} من {total} شخص',
      hidden: 'لا يرى أسماء هؤلاء الأشخاص إلا من يمكنه قراءة الأدوار.',
      noMatch: 'لا توجد نتائج مطابقة',
      owner: 'المالك',
      edit: 'عرض وتعديل',
      view: 'عرض فقط',
    },
    reason: {
      owner: 'المالك',
      user: 'مشاركة من {name} في {date}',
      role: 'عضو في {role}',
      roleEdit: 'عضو في {role} (عرض وتعديل)',
      everyone: 'الجميع',
      permission: 'صلاحية الدور {role}',
      through: 'من خلال {entity} {title}',
    },
    transfer: {
      owner: 'المالك الجديد',
      hint: 'يمكن للمالك الجديد المشاركة والتعديل والحذف.',
    },
  },
};
