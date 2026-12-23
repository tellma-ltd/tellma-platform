// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringTree } from '@tellma/core';

// The Arabic of the search page, which it reads under `tm.search`, its
// Filters popup under `tm.searchFilters`, its column editor under
// `tm.searchColumns`, its tiles under `tm.searchTiles`, its selection bar
// and bulk actions under `tm.searchBulk`, a tree entity's parts under
// `tm.searchTree`, its picker page under `tm.searchPicker`, a drill-through
// list's chips under `tm.searchDrill`, its Export and
// Import controls under `tm.searchTransfer`, its import dialog under
// `tm.searchImport` and `tm.searchImportCheck`, and the import result view
// under `tm.importResult`. It is a table of its own beside the platform's
// main one and the Queryex tools', so each table's ceiling holds;
// `tmArabic()` merges them under `tm` on the first switch to Arabic. Code stays left to right; only the words around it are
// Arabic.

/**
 * The Arabic of the search page, under `tm`: its toolbar, result count, the
 * states of its results and its row menu; its Filters popup; its tiles'
 * badges; its column editor; its selection bar and bulk actions; a tree
 * entity's toggle, notice and context rows; its picker page's Done; a
 * drill-through list's chips; its Export and Import controls, its import dialog and the import result
 * view. The same shape as their English.
 */
export const TM_SEARCH_STRINGS_AR: TmStringTree = {
  search: {
    expressionColumn: 'تعبير',
    refresh: 'تحديث',
    more: 'المزيد',
    moreActions: 'إجراءات أخرى',
    export: 'تصدير',
    import: 'استيراد',
    chooseColumns: 'اختيار الأعمدة',
    loading: 'جارٍ تحميل النتائج',
    search: 'بحث',
    searchHint: 'تنقّل بين النتائج بمفاتيح الأسهم، واضغط Enter لفتح إحداها.',
    openInNewTab: 'فتح في علامة تبويب جديدة',
    copyLink: 'نسخ الرابط',
    linkCopied: 'تم نسخ الرابط',
    linkCopyFailed: 'تعذّر نسخ الرابط',
    results: '{count, plural, one {نتيجة واحدة} two {نتيجتان} few {# نتائج} other {# نتيجة}}',
    resultsAtLeast: '{count}+ نتيجة',
    noData: 'لا يوجد شيء هنا بعد',
    noDataMessage: 'أضف واحدًا للبدء.',
    noMatches: 'لا توجد نتائج مطابقة',
    noMatchesMessage: 'امسح عوامل التصفية أو وسّع البحث.',
    clearFilters: 'مسح عوامل التصفية',
    clearSearch: 'مسح البحث',
    invalidFilter: 'تعبير التصفية هذا غير صالح',
    invalidLink: 'عامل تصفية هذا الرابط غير صالح',
    calculation: 'يتعذّر حساب عمود أو عامل تصفية لبعض الصفوف',
    divideByZero: 'فيه قسمة على صفر.',
    overflow: 'إحدى النتائج كبيرة جدًا.',
    failed: 'تعذّر تحميل النتائج.',
    editFilter: 'تعديل عامل التصفية',
    columns: 'الأعمدة',
    view: 'طريقة العرض',
    viewGrid: 'جدول',
    viewTiles: 'بطاقات',
    tabs: 'علامات التبويب',
    filters: 'عوامل التصفية',
    filtersName: 'عوامل التصفية{count, plural, =0 {} one {، عامل واحد نشط} two {، عاملان نشطان} few {، # عوامل نشطة} many {، # عاملًا نشطًا} other {، # عامل نشط}}',
    filtersInvalid: '{name}، تعبير التصفية غير صالح',
    filterButton: 'تصفية {label}{active, select, true {، نشطة} other {}}',
    query: 'بحث',
    setColumns: 'تعيين الأعمدة',
    open: 'فتح',
  },
  searchPicker: {
    done: 'تم ({n, number})',
  },
  searchColumns: {
    count: '{count, plural, one {عمود واحد معروض} two {عمودان معروضان} few {# أعمدة معروضة} many {# عمودًا معروضًا} other {# عمود معروض}}',
    panes: 'الأعمدة',
    available: 'المتاحة',
    shown: 'المعروضة',
    availableColumns: 'الأعمدة المتاحة',
    shownColumns: 'الأعمدة المعروضة',
    edit: 'تعديل {label}',
    limit: 'يمكنك عرض {max} عمودًا كحد أقصى',
    addExpression: 'إضافة تعبير',
    expression: 'التعبير',
    oneValue: 'يعرض عمود التعبير قيمة واحدة، بلا معاملات.',
    alreadyShown: 'هذا التعبير معروض بالفعل.',
    fieldShown: 'هذا الحقل معروض بالفعل: وهو محدد ضمن المتاحة.',
    shownAsExpression: '{label} معروض بالفعل كعمود تعبير.',
    add: 'إضافة',
    save: 'حفظ',
    cancel: 'إلغاء',
    resetToDefault: 'إعادة التعيين إلى الافتراضي',
    done: 'تم',
  },
  searchFilters: {
    filterExpression: 'تعبير التصفية',
    activeOnly: 'النشطة فقط',
    any: 'الكل',
    appliedFilters: 'عوامل التصفية المطبّقة',
    addColumnFilter: 'إضافة تصفية عمود',
    advanced: 'خيارات متقدمة',
    orderedBy: 'مرتّبة حسب {label}،{direction, select, asc { تصاعديًا} other { تنازليًا}}',
    back: 'رجوع',
    clearAll: 'مسح الكل',
    apply: 'تطبيق',
  },
  searchTiles: {
    active: 'نشط',
    inactive: 'غير نشط',
  },
  searchBulk: {
    selected: '{n, plural, one {عنصر واحد محدد} two {عنصران محددان} few {# عناصر محددة} many {# عنصرًا محددًا} other {# عنصر محدد}}',
    selectedShort: '{n, number} محدد',
    actions: 'الإجراءات',
    clear: 'إلغاء التحديد',
    cancel: 'إلغاء',
    export: 'تصدير',
    exportForImport: 'تصدير للاستيراد',
    activate: 'تنشيط',
    deactivate: 'إلغاء التنشيط',
    delete: 'حذف',
    deleteTree: 'حذف مع الفروع',
    select: 'تحديد الصفوف',
    tooMany: 'حدّد {max, number} عنصر على الأكثر',
    confirmDelete: 'حذف {n, plural, one {عنصر واحد} two {عنصرين} few {# عناصر} many {# عنصرًا} other {# عنصر}}؟',
    confirmDeleteTree: 'حذف {n, plural, one {عنصر واحد} two {عنصرين} few {# عناصر} many {# عنصرًا} other {# عنصر}} مع الفروع؟',
    cannotUndo: 'لا يمكن التراجع عن ذلك.',
    activated: 'تم تنشيط {n, plural, one {عنصر واحد} two {عنصرين} few {# عناصر} many {# عنصرًا} other {# عنصر}}.',
    deactivated: 'تم إلغاء تنشيط {n, plural, one {عنصر واحد} two {عنصرين} few {# عناصر} many {# عنصرًا} other {# عنصر}}.',
    deleted: 'تم حذف {n, plural, one {عنصر واحد} two {عنصرين} few {# عناصر} many {# عنصرًا} other {# عنصر}}.',
    ran: 'تم تنفيذ {action} على {n, plural, one {عنصر واحد} two {عنصرين} few {# عناصر} many {# عنصرًا} other {# عنصر}}.',
    notFound: '{n, plural, one {عنصر واحد لم يعد موجودًا} two {عنصران لم يعودا موجودين} few {# عناصر لم تعد موجودة} many {# عنصرًا لم يعد موجودًا} other {# عنصر لم يعد موجودًا}}',
    notFoundMessage: 'حُذفت، أو لم يعد بإمكانك رؤيتها. لم يتغيّر شيء.',
    inUse: '{n, plural, one {عنصر واحد} two {عنصران} few {# عناصر} many {# عنصرًا} other {# عنصر}} قيد الاستخدام',
    inUseMessage: 'تستخدمها سجلات أخرى، لذا لم يُحذف شيء.',
  },
  searchTree: {
    treeOrList: 'شجرة أو قائمة',
    tree: 'شجرة',
    list: 'قائمة',
    treeTooLarge: 'هذه الشجرة أكبر من أن تُعرض دفعة واحدة، لذا تُعرض قائمةً.',
    ancestorOfMatch: '(أصل لنتيجة مطابقة)',
    contextLegend: 'الصفوف الرمادية أصول للنتائج المطابقة.',
    inactive: '(غير نشط)',
    inactiveLegend: 'الصفوف الرمادية غير نشطة، وتظهر لأجل الصفوف النشطة تحتها.',
    noRoots: 'لا توجد عناصر ظاهرة في هذه الشجرة.',
    noRootsMessage: 'جرّب التبديل إلى القائمة لرؤية السجلات المتاحة لك.',
    switchToList: 'التبديل إلى القائمة',
  },
  // Excel export and import: the Export and Import controls, the import
  // dialog with its check step, and the import result view, which the
  // dialog and the Imports page share. Sheet names, column letters and
  // property paths stay as the file and the model write them.
  searchTransfer: {
    grid: 'تصدير الجدول',
    forImport: 'تصدير للاستيراد',
    received: 'تم استلام {size}',
  },
  searchDrill: {
    openIn: 'فتح في {plural}',
    filteredBy: 'التصفية حسب',
    andBelow: '{name} وما يتفرّع منه',
    none: '(لا شيء)',
  },
  searchImport: {
    title: 'استيراد {plural}',
    choose: 'اختر مصنف Excel بصيغة xlsx لاستيراده.',
    template: 'تنزيل القالب',
    uploading: 'جارٍ رفع {name}…',
    sensitive: 'سيُطلب منك تأكيد هويتك.',
    checking: 'جارٍ فحص الملف…',
    cancel: 'إلغاء',
    importAnyway: 'الاستيراد على أي حال',
    back: 'رجوع',
    another: 'اختيار ملف آخر',
    done: 'تم',
  },
  searchImportCheck: {
    rows: '{n, plural, one {صف واحد} two {صفان} few {# صفوف} many {# صفًا} other {# صف}} للاستيراد',
    sheetRows: '{n, plural, one {صف واحد} two {صفان} few {# صفوف} many {# صفًا} other {# صف}}',
    sheetParent: 'الورقة الرئيسية',
    sheetChild: 'صفوف فرعية',
    sheetManifest: 'تفاصيل الاستيراد',
    sheetIgnored: 'لا تُستورد',
    sheetDuplicate: 'ورقة مكررة، لا تُستورد',
    columns: 'الأعمدة',
    column: 'العمود',
    importsInto: 'يُستورد إلى',
    columnIgnored: 'لا يُستورد',
    columnDuplicate: 'عمود مكرر، لا يُستورد',
    columnServerOwned: 'يعيّنه النظام، لا يُستورد',
    columnChoice: 'محتوى العمود {column}',
    ignore: 'تجاهل',
    ignoreUnmapped: 'تجاهل كل عمود غير مطابق',
    unresolved: 'اختر محتوى كل عمود غير مطابق، أو تجاهله.',
    warnings: 'تحذيرات',
    at: '{sheet}، الصف {row}: {message}',
    mode: 'الإجراء',
    insert: 'إضافة صفوف جديدة',
    update: 'تحديث الصفوف الموجودة',
    upsert: 'إضافة وتحديث',
    rowKey: 'مطابقة الصفوف حسب',
    background: 'هذا الملف كبير، لذا يُستورد في الخلفية.',
    parts: 'هذا الملف كبير، لذا لم يُستورد شيء بعد. يحفظ «استيراد» صفوفه على أجزاء في الخلفية.',
    split: 'هذا الملف كبير جدًا. قسّمه إلى ملفات أصغر واستوردها هنا.',
    atomic: 'الكل أو لا شيء',
    atomicHint: 'لا يُحفظ أي صف ما لم يمكن حفظ كل الصفوف.',
    import: 'استيراد',
  },
  importResult: {
    running: 'جارٍ الاستيراد…',
    counts: 'أُضيف {inserted, number}، وحُدّث {updated, number}',
    children: 'الصفوف الفرعية: أُضيف {inserted, number}، وحُدّث {updated, number}، وحُذف {deleted, number}',
    errors: '{n, plural, one {خطأ واحد} two {خطآن} few {# أخطاء} many {# خطأً} other {# خطأ}}',
    more: 'و{n, number} أخرى',
    warnings: 'تحذيرات',
    sheet: 'الورقة',
    row: 'الصف',
    column: 'العمود',
    message: 'الرسالة',
    copy: 'نسخ الأخطاء',
    committed: 'حُفظت الصفوف {from}–{to} قبل أن يتوقف الاستيراد.',
  },
};
