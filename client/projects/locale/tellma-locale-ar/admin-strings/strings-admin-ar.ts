// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringTree } from '@tellma/core';

// The Arabic of the stock admin pages: the titles and labels the platform's
// first frame reads under `tm.admin` (Settings, My settings, the access
// page, the outgoing emails' attention filter and the JSON check), the locale
// fields' names and default option, under `tm.admin.locale`, the user page,
// its memberships' Period and its Invite and Issue credentials dialogs,
// under `tm.admin.users`, `tm.admin.memberships`, `tm.admin.invite` and
// `tm.admin.credentials`, and the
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
    users: {
      stateNew: 'لم تتم دعوته',
      stateInvited: 'مدعو',
      stateJoined: 'منضم',
      emailHint: 'بريد تسجيل الدخول. لا يمكن تغييره بعد إرسال الدعوة.',
      roleHint: 'الأدوار العامة تنطبق على الجميع ولا تحتاج إلى أعضاء.',
      signature: 'التوقيع',
      signIn: 'تسجيل الدخول',
      access: 'الصلاحيات',
      notInvited: 'لم تُرسل إليه دعوة بعد.',
      invited: 'دُعي {relative}',
      joined: 'انضم {relative}',
      lastActive: 'آخر نشاط {relative}',
      neverActive: 'لم ينشط قط',
      clientId: 'معرّف العميل',
      noCredentials: 'لا توجد بيانات اعتماد بعد.',
      deactivation: 'إلغاء تنشيط هذا الحساب يحذف بيانات اعتماده. أصدر بيانات جديدة بعد تنشيطه.',
      checkDelivery: 'تحقق من التسليم',
      deliveryPending: 'بانتظار الإرسال',
      deliverySent: 'أُرسلت',
      deliveryUntracked: 'التسليم غير متتبَّع',
      deliveryDelivered: 'سُلّمت {relative}',
      deliveryFailed: '{state}: {reason}',
      deliveryNotFound: 'أرسلها تطبيق آخر',
      deliveryError: 'تعذّر التحقق من التسليم',
      deliveryRetry: 'إعادة المحاولة',
      deliveryStates: {
        Bounced: 'مرتدّة',
        Rejected: 'مرفوضة',
        Complained: 'مُبلَّغ عنها',
        Abandoned: 'متروكة',
      },
    },
    memberships: {
      period: 'المدة',
      permanent: 'دائمة',
      scheduled: 'مجدولة · {start}–{end} ({zone})',
      scheduledFrom: 'مجدولة من {start} ({zone})',
      activeUntil: 'سارية حتى {end}',
      activeSince: 'سارية منذ {start}',
      expired: 'منتهية',
      timeLimited: 'محددة المدة',
      starts: 'تبدأ',
      now: 'الآن',
      at: 'تاريخ ووقت',
      startDate: 'تاريخ البدء',
      startTime: 'وقت البدء',
      ends: 'تنتهي',
      endDate: 'تاريخ الانتهاء',
      endTime: 'وقت الانتهاء',
      hour1: 'ساعة',
      hours4: '4 ساعات',
      hours8: '8 ساعات',
      day1: 'يوم',
      week1: 'أسبوع',
      custom: 'مخصص',
    },
    invite: {
      one: 'دعوة {name}؟',
      many: 'دعوة {n} من المستخدمين؟',
      normal: 'يتلقى كل شخص بريدًا من خادم الهوية لإعداد تسجيل دخوله، وبريد ترحيب فيه رابط إلى {tenant}.',
      sandbox: 'هذه بيئة تجريبية. يُضاف فقط من لديهم حساب بالفعل، ولا يتلقى أحد بريد دعوة.',
      sensitive: 'سيُطلب منك تأكيد هويتك.',
      results: 'النتائج',
      invited: 'أُرسلت الدعوة',
      reinvited: 'أُرسلت الدعوة مرة أخرى',
      active: 'أُضيف: لديه حساب بالفعل',
      notAttempted: 'لم تتم محاولة {n} لأن خادم الهوية توقف عن الاستجابة.',
      retry: 'أعد المحاولة لهؤلاء',
      close: 'إغلاق',
    },
    credentials: {
      confirm: 'إصدار بيانات اعتماد لـ {name}؟',
      rotation: 'يتوقف السر الحالي عن العمل فورًا. حدّث كل نظام يستخدمه.',
      title: 'بيانات اعتماد {name}',
      clientId: 'معرّف العميل',
      clientSecret: 'سر العميل',
      copyBoth: 'نسخ الاثنين',
      both: 'معرّف العميل: {clientId}\nسر العميل: {clientSecret}',
      warning: 'يُعرض هذا السر مرة واحدة فقط. انسخه الآن واحفظه في مكان آمن.',
      done: 'تم',
      closeUncopied: 'الإغلاق دون نسخ السر؟',
      close: 'إغلاق',
      keepOpen: 'إبقاء مفتوح',
    },
  },
  digits: {
    latn: 'لاتينية',
    arab: 'عربية هندية',
    arabext: 'عربية هندية ممتدة',
    deva: 'ديفاناغارية',
  },
};
