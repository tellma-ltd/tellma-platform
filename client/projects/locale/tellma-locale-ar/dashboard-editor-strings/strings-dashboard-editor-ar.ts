// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringTree } from '@tellma/core';

// The Arabic of the dashboard editor, which it reads under
// `tm.dashboardEditor`. It is a table of its own beside the dashboard
// grid's and page's one, so each one's ceiling holds, and so viewing a
// dashboard in Arabic carries none of it until the first switch loads every
// table. Every string reads the same to either gender: the menu entries
// and buttons are nouns, and the notes are stated as what is so, not as
// commands.

/**
 * The Arabic of the dashboard editor, under `tm`: the tiles' grips and edit
 * menus, the layout announcements, the editor's actions and empty canvas,
 * the gallery, the widget dialog and the settings dialog. The same shape as
 * its English.
 */
export const TM_DASHBOARD_EDITOR_STRINGS_AR: TmStringTree = {
  dashboardEditor: {
    canvas: 'تخطيط {title}',
    grip: 'نقل {title} أو تغيير الحجم',
    editWidget: 'تعديل الأداة…',
    move: 'نقل',
    moveUp: 'لأعلى',
    moveDown: 'لأسفل',
    toStart: 'إلى البداية',
    toEnd: 'إلى النهاية',
    size: 'الحجم',
    quarter: 'ربع',
    third: 'ثلث',
    half: 'نصف',
    twoThirds: 'ثلثان',
    fullWidth: 'العرض الكامل',
    taller: 'أطول',
    shorter: 'أقصر',
    remove: 'إزالة',
    placed:
      '{title}: الصف {row}، العمود {column}، {w, plural, one {عمود واحد} two {عمودان} few {# أعمدة} many {# عمودًا} other {# عمود}} في {h, plural, one {صف واحد} two {صفّان} few {# صفوف} many {# صفًا} other {# صف}}.',
    cantMove: 'لا يمكن النقل أكثر.',
    added: 'تمت إضافة {title}.',
    removed: 'تمت إزالة {title}.',
    addWidget: 'إضافة أداة',
    settings: 'إعدادات لوحة المعلومات',
    first: 'إضافة أول أداة',
    firstLine: 'تظهر هنا التقارير والقوائم والأدوات الأخرى جنبًا إلى جنب.',
    done: 'تم',
    loadFailed: 'تعذّر تحميل هذا الجزء من المحرر.',
    gallery: {
      kinds: 'نوع الأداة',
      reports: 'التقارير',
      other: 'أخرى',
      builtIn: 'مدمجة',
      saved: 'التقارير المحفوظة',
      search: 'البحث في التقارير المحفوظة',
      noBuiltIn: 'لا يتوفر تقرير مدمج',
      noSaved: 'لا يطابق البحث أي تقرير محفوظ',
      noOther: 'لا تتوفر أدوات أخرى',
      failed: 'تعذّر تحميل التقارير المحفوظة.',
    },
    widget: {
      refresh: 'التحديث',
      dashboardDefault: '{n, select, never {افتراضي لوحة المعلومات (أبدًا)} other {افتراضي لوحة المعلومات ({n} د)}}',
      every: 'كل … دقيقة',
      minutes: 'الدقائق',
      parameters: 'المعاملات',
      same: 'مثل معامل لوحة المعلومات {label}',
      parameter: 'معامل من لوحة المعلومات…',
      fixed: 'قيمة ثابتة',
      reportDefault: 'القيمة الافتراضية للتقرير',
      which: 'معامل لوحة المعلومات لـ {label}',
      needsValue: '{label} مطلوب وليس له قيمة افتراضية: يؤخذ من معامل مطلوب في لوحة المعلومات أو من قيمة ثابتة.',
      needsFixed: '{label} مطلوب: يلزم إدخال قيمته الثابتة.',
      noParameter: 'لا يوجد في لوحة المعلومات هذه معامل يغذّي {label}.',
      settingsFailed: 'تعذّر تحميل إعدادات هذه الأداة.',
    },
    parameters: {
      list: 'المعاملات',
      add: 'إضافة معامل',
      none: 'لا توجد معاملات بعد',
      key: 'المفتاح',
      label: 'التسمية',
      labelSlot: 'التسمية ({language})',
      type: 'النوع',
      entity: 'الكيان',
      noEntity: 'لا شيء',
      required: 'مطلوب',
      display: 'العرض',
      decimals: 'المنازل العشرية',
      grouping: 'تجميع الأرقام',
      dateStyle: 'نمط التاريخ',
      calendar: 'التقويم',
      viewerCalendar: 'تقويم المستخدم',
      choices: 'الخيارات',
      addChoice: 'إضافة خيار',
      choiceValue: 'القيمة',
      removeChoice: 'إزالة الخيار {value}',
      remove: 'إزالة {label}',
      bound: '{label} يغذّي {tiles}. عند إزالته تأخذ القيم الافتراضية لتقاريرها.',
      needed: '{label} يغذّي {tiles}، ومعاملاتها المطلوبة ليس لها قيم افتراضية. يلزم تحديد مصدر آخر لها قبل إزالته.',
      stranded: 'لا يمكن لـ {tiles} اتّباع مفتاح فارغ أو مفتاح معامل آخر، فتبقى تأخذ {key}.',
      removeAnyway: 'إزالة على أي حال',
      keep: 'إبقاء',
      types: {
        Numeric: 'رقم',
        String: 'نص',
        Bool: 'نعم أو لا',
        Date: 'تاريخ',
        DateTime: 'تاريخ ووقت',
        DateTimeOffset: 'تاريخ ووقت مع الإزاحة',
        Guid: 'معرّف فريد',
      },
      displays: {
        number: 'رقم',
        integer: 'عدد صحيح',
        percent: 'نسبة مئوية',
        monthName: 'اسم الشهر',
        weekdayName: 'اسم اليوم',
        enum: 'تسميات',
        text: 'نص',
        bool: 'نعم أو لا',
        date: 'تاريخ',
      },
      dateStyles: {
        numeric: 'رقمي',
        medium: 'متوسط',
        long: 'طويل',
      },
      calendars: {
        gc: 'ميلادي',
        uq: 'أم القرى',
        et: 'إثيوبي',
      },
    },
  },
};
