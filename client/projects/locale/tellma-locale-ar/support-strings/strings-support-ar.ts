// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringTree } from '@tellma/core';

// The Arabic of the support tools: the support dialog's host, which the
// platform reads under `tm.supportHost` before the support tools load, and
// the Diagnostics panel and the support dialog, under `tm.support`, and the
// support request details page, under `tm.supportRequest`. It is a
// table of its own beside the platform's main one, so each one's ceiling
// holds; `tmArabic()` merges it under `tm` on the first switch to Arabic.
// Labels and button names are verbal nouns, as Arabic interfaces write them;
// the lines that address the user (the offline lines, the dialog's hints,
// warnings and notes) conjugate their imperatives for the addressee.

/**
 * An imperative that conjugates for the addressee's gender, through the
 * ambient `{gender}` message parameter (`other` is the base form).
 *
 * @param male - The base form.
 * @param female - The form addressed to a woman.
 * @returns The ICU select.
 */
function imperative(male: string, female: string): string {
  return `{gender, select, female {${female}} other {${male}}}`;
}

/**
 * The Arabic of the support tools, under `tm`: the support dialog's title,
 * loading label, Close and offline lines, and the Diagnostics panel's
 * header, request grid, outcomes and buttons, the support dialog's form,
 * notices, states and buttons, and the support request page's labels,
 * downloads and diagnostic summary. The same shape as their English.
 */
export const TM_SUPPORT_STRINGS_AR: TmStringTree = {
  supportHost: {
    title: 'الإبلاغ عن مشكلة',
    loading: 'جارٍ التحميل',
    close: 'إغلاق',
    dialog: `هذا غير متاح دون اتصال. ${imperative('اضغط', 'اضغطي')} {keys} لنسخ بيانات التشخيص.`,
    diagnostics: `بيانات التشخيص غير متاحة دون اتصال. ${imperative('اضغط', 'اضغطي')} {keys} لنسخها.`,
  },
  support: {
    header: {
      label: 'هذا التطبيق',
      ui: 'إصدار الواجهة',
      server: 'إصدار الخادم',
      worker: 'الإصدار دون اتصال',
      tenant: 'الشركة',
      tab: 'علامة التبويب',
      connection: 'الاتصال',
      leader: 'العلامة الرئيسية',
      hub: 'التحديثات المباشرة',
    },
    value: {
      unknown: 'غير معروف',
      none: 'لا يوجد',
      online: 'متصل',
      offline: 'غير متصل',
      thisTab: 'هذه العلامة',
      otherTab: 'علامة أخرى',
    },
    hub: {
      connecting: 'جارٍ الاتصال',
      connected: 'متصل',
      reconnecting: 'جارٍ إعادة الاتصال',
      offline: 'غير متصل',
      disabled: 'متوقف',
    },
    requests: {
      label: 'الطلبات الأخيرة',
      slowFailed: 'البطيئة والفاشلة فقط',
      time: 'الوقت',
      duration: 'المدة',
      outcome: 'النتيجة',
      request: 'الطلب',
      reference: 'المرجع',
      empty: 'لا توجد طلبات بعد.',
      emptyFiltered: 'لا توجد طلبات بطيئة أو فاشلة.',
      copied: 'تم نسخ الطلب.',
      copyFailed: 'تعذّر نسخ الطلب.',
    },
    outcome: {
      pending: 'قيد الانتظار',
      ok: 'تم',
      slow: 'بطيء',
      cancelled: 'أُلغي',
      error: 'فشل',
    },
    seconds: '{value} ث',
    copy: 'نسخ بيانات التشخيص',
    download: 'تنزيل ملف التشخيص',
    report: 'الإبلاغ عن مشكلة',
    dialog: {
      message: 'ماذا حدث؟',
      counter: '{count} / {max}',
      included: 'ما يتضمنه الطلب',
      diagnostics: 'بيانات التشخيص',
      view: 'عرض',
      hide: 'إخفاء',
      download: 'تنزيل',
      json: 'بيانات التشخيص كما تُرسَل',
      screenshot: 'لقطة الشاشة',
      take: 'التقاط لقطة شاشة',
      attach: 'إرفاق صورة',
      attachHint: `${imperative('استخدم', 'استخدمي')} مفاتيح لقطة الشاشة في جهازك لالتقاط الشاشة كاملة.`,
      remove: 'إزالة',
      retake: 'إعادة الالتقاط',
      otherWindows: `${imperative('راجع', 'راجعي')} لقطة الشاشة، فقد تُظهر نوافذ أخرى.`,
      capturing: 'جارٍ التقاط لقطة الشاشة',
      taken: 'أُضيفت لقطة الشاشة.',
      removed: 'أُزيلت لقطة الشاشة.',
      captureFailed: `تعذّر التقاط لقطة الشاشة. ${imperative('أرفق', 'أرفقي')} صورة بدلًا منها.`,
      attachFailed: `تعذّر إرفاق هذه الصورة. ${imperative('اختر', 'اختاري')} صورة PNG أو JPEG أو WebP.`,
      pageData: 'تضمين البيانات المعروضة في الصفحة',
      rowsLeftOut: 'الصفوف المعروضة في الصفحة أكبر من أن تُرسَل، لذا استُبعدت.',
      dataLeftOut: 'البيانات المعروضة في الصفحة أكبر من أن تُرسَل، لذا استُبعدت.',
      warning: {
        providerWithData: `سيطّلع مسؤولو النظام وفريق دعم {displayName} على ما يُرسَل، بما في ذلك البيانات المعروضة في الصفحة وأي لقطة شاشة. إذا كانت الصفحة تعرض ما لا يجوز مشاركته، ${imperative('ألغِ', 'ألغي')} تحديد «تضمين البيانات المعروضة في الصفحة» أو ${imperative('لا ترسل', 'لا ترسلي')} الطلب.`,
        providerWithoutData: `سيطّلع مسؤولو النظام وفريق دعم {displayName} على ما يُرسَل، بما في ذلك أي لقطة شاشة. إذا كانت لقطة الشاشة تعرض ما لا يجوز مشاركته، ${imperative('أزلها', 'أزيليها')} أو ${imperative('لا ترسل', 'لا ترسلي')} الطلب.`,
        adminsWithData: `سيطّلع مسؤولو النظام على ما يُرسَل، بما في ذلك البيانات المعروضة في الصفحة وأي لقطة شاشة. إذا كانت الصفحة تعرض ما لا يجوز مشاركته، ${imperative('ألغِ', 'ألغي')} تحديد «تضمين البيانات المعروضة في الصفحة» أو ${imperative('لا ترسل', 'لا ترسلي')} الطلب.`,
        adminsWithoutData: `سيطّلع مسؤولو النظام على ما يُرسَل، بما في ذلك أي لقطة شاشة. إذا كانت لقطة الشاشة تعرض ما لا يجوز مشاركته، ${imperative('أزلها', 'أزيليها')} أو ${imperative('لا ترسل', 'لا ترسلي')} الطلب.`,
      },
      downloadOnly: `${imperative('نزّل', 'نزّلي')} ملف التشخيص ولقطة الشاشة، ثم ${imperative('أرسلهما', 'أرسليهما')} إلى جهة الدعم.`,
      offline: 'لا يوجد اتصال.',
      readOnly: '{tenant} للقراءة فقط.',
      frozen: 'هذه الشركة قيد الصيانة.',
      uploading: 'جارٍ رفع لقطة الشاشة',
      sentNumber: 'رقم الطلب {id}.',
      notifiedBoth: 'تم إبلاغ مسؤولي النظام وفريق دعم {displayName}.',
      notifiedAdmins: 'تم إبلاغ مسؤولي النظام.',
      notifiedProvider: 'تم إبلاغ فريق دعم {displayName}.',
      notifiedNone: `${imperative('اذكره', 'اذكريه')} عند التواصل مع الدعم.`,
      request: 'الطلب',
      requestReference: 'طلب الدعم {id} لدى {displayName}، الشركة {tenant}',
      failed: 'تعذّر إرسال الطلب',
      unconfirmed: {
        title: 'تعذّر التأكد من إرسال الطلب',
        message: 'انقطع الاتصال قبل وصول الرد، فربما وصل الطلب.',
      },
      dropped: 'انقطع الاتصال قبل إرسال الطلب.',
      downloadInstead: 'التنزيل بدلًا من ذلك',
      cancel: 'إلغاء',
      send: 'إرسال',
      retry: 'إعادة المحاولة',
      close: 'إغلاق',
    },
  },
  supportRequest: {
    number: 'الرقم',
    sent: 'تاريخ الإرسال',
    from: 'المُرسِل',
    differs: 'مختلف',
    noMessage: 'لا توجد رسالة.',
    downloadDump: 'تنزيل ملف التشخيص',
    downloadScreenshot: 'تنزيل لقطة الشاشة',
    downloadFailed: 'تعذّر تنزيل الملف.',
    summary: 'ملخص التشخيص',
    unreadable: 'تعذّرت قراءة ملف التشخيص.',
    openScreenshot: 'فتح لقطة الشاشة',
    noScreenshot: 'لا توجد لقطة شاشة.',
    errors: 'الأخطاء',
    noErrors: 'لم تُسجَّل أي أخطاء.',
    slow: 'الطلبات البطيئة',
    noSlow: 'لا توجد طلبات بطيئة.',
    browser: 'المتصفح',
    viewport: '{width} × {height} بدقة {dpr}x',
    locale: 'اللغة والمنطقة',
    calendar: 'التقويم',
    timeZone: 'المنطقة الزمنية',
    theme: 'المظهر',
    seconds: '{value} ث',
  },
};
