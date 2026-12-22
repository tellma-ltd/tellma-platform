// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/**
 * Arabic translations for the library's built-in strings —
 * same shape as TM_UI_STRINGS_EN; plurals use ICU MessageFormat with the
 * Arabic plural categories.
 */
/**
 * The imperative verb conjugates for the addressee's gender, so it branches
 * on the ambient {gender} context param (TM_UI_MESSAGE_CONTEXT — 'other' is
 * the base form) while the counted noun stays in a single plural block.
 */
const enter = '{gender, select, female {أدخلي} other {أدخل}}';

/** Grid imperatives reused across several strings, same {gender} pattern. */
const copyVerb = '{gender, select, female {انسخي} other {انسخ}}';
const insertVerb = '{gender, select, female {أدرجي} other {أدرج}}';
const pressVerb = '{gender, select, female {اضغطي} other {اضغط}}';
/** "Use", for the reorder handle's instructions, same {gender} pattern. */
const useVerb = '{gender, select, female {استخدمي} other {استخدم}}';

/**
 * Counted rows with the Arabic plural categories (none reads as `other`). `rowsObject` is the
 * direct object of an imperative (accusative: صفا واحدا); `rowsCounted`
 * follows a «تم …» masdar frame (genitive: صف واحد).
 */
const rowsObject =
  '{count, plural, one {صفا واحدا} two {صفين} few {# صفوف} many {# صفا} other {# صف}}';
const rowsCounted =
  '{count, plural, one {صف واحد} two {صفين} few {# صفوف} many {# صفا} other {# صف}}';

/**
 * The Arabic translations of the library's built-in strings — same shape as
 * `TM_UI_STRINGS_EN` with the entry points' own tables beside it (the
 * pivot's `TM_PIVOT_STRINGS_EN` under `pivot`, the tiles tree's
 * `TM_TILES_TREE_STRINGS_EN` under `tilesTree`, the chart's
 * `TM_CHART_STRINGS_EN` under `chart`); registered under the tmUi
 * namespace of the 'ar' language resources by `provideTellmaLocaleAr()`.
 */
export const TM_LOCALE_AR_STRINGS = {
  errors: {
    required: 'هذا الحقل مطلوب',
    email: `${enter} عنوان بريد إلكتروني صحيحا`,
    minLength: `${enter} {minLength, plural, one {حرفا واحدا على الأقل} two {حرفين على الأقل} few {# أحرف على الأقل} many {# حرفا على الأقل} other {# حرف على الأقل}}`,
    maxLength: `${enter} {maxLength, plural, one {حرفا واحدا كحد أقصى} two {حرفين كحد أقصى} few {# أحرف كحد أقصى} many {# حرفا كحد أقصى} other {# حرف كحد أقصى}}`,
    min: `${enter} قيمة لا تقل عن {min, number}`,
    max: `${enter} قيمة لا تزيد عن {max, number}`,
    pattern: 'القيمة لا تطابق التنسيق المطلوب',
    minDate: `${enter} تاريخا لا يسبق {minDate}`,
    maxDate: `${enter} تاريخا لا يتجاوز {maxDate}`,
    parse: `${enter} رقما صالحا، مثل {example}`,
    numberPrecision: `${enter} رقما لا يتجاوز {maxDigits, plural, one {خانة واحدة} two {خانتين} few {# خانات} many {# خانة} other {# خانة}}`,
    precision: `${enter} رقما لا يتجاوز {maxDigits, plural, one {خانة واحدة} two {خانتين} few {# خانات} many {# خانة} other {# خانة}} قبل الفاصلة العشرية`,
    parseDate: `${enter} تاريخا مثل {example}`,
    parseTime: `${enter} وقتا مثل {example}`,
    dateRangeOrder: 'يجب أن يكون تاريخ النهاية في تاريخ البداية أو بعده',
    dateTimeIncomplete: `${enter} التاريخ والوقت معا`,
  },
  datePicker: {
    chooseDate: 'اختيار التاريخ',
    dialogLabel: 'اختيار التاريخ',
    previous:
      '{view, select, day {الشهر السابق} month {السنة السابقة} other {السنوات السابقة}}',
    next: '{view, select, day {الشهر التالي} month {السنة التالية} other {السنوات التالية}}',
    switchView:
      '{view, select, day {اختيار الشهر} month {اختيار السنة} other {العودة إلى عرض الأيام}}',
    today: 'اليوم',
    clear: 'مسح',
  },
  select: {
    placeholder: '{gender, select, female {حددي خيارا} other {حدد خيارا}}',
  },
  multiSelect: {
    placeholder: '{gender, select, female {حددي خيارات} other {حدد خيارات}}',
  },
  l10n: {
    quarter: 'الربع {quarter} {year}',
  },
  entityPicker: {
    advancedSearch: 'بحث متقدم…',
    create: 'إنشاء…',
    edit: 'تعديل…',
    advancedTitle: 'بحث متقدم',
    createTitle: 'إنشاء',
    editTitle: 'تعديل',
    magnifier: 'بحث متقدم',
    noResults: 'لا توجد نتائج',
    searchFailed: 'فشل البحث',
    moreResults:
      'يتم عرض {count, plural, one {نتيجة} two {نتيجتين} few {# نتائج} many {# نتيجة} other {# نتيجة}}. {gender, select, female {اكتبي} other {اكتب}} للتصفية.',
    maxItems:
      'يمكنك اختيار {max, plural, one {عنصر واحد} two {عنصرين} few {# عناصر} many {# عنصرا} other {# عنصر}} كحد أقصى',
    selectedSummary:
      '{count, plural, one {عنصر واحد محدد} two {عنصران محددان} few {# عناصر محددة} many {# عنصرا محددا} other {# عنصر محدد}}: {labels}',
    announce: {
      results:
        '{count, plural, zero {لا توجد نتائج} one {نتيجة واحدة} two {نتيجتان} few {# نتائج} many {# نتيجة} other {# نتيجة}}',
      resultsMore:
        'أكثر من {count, plural, one {نتيجة واحدة} two {نتيجتين} few {# نتائج} many {# نتيجة} other {# نتيجة}} — هناك المزيد',
      noResults: 'لا توجد نتائج',
      searchFailed: 'فشل البحث',
      picked: 'تم اختيار {label}',
      added: 'تمت إضافة {label}',
      removed: 'تمت إزالة {label}',
    },
    errors: {
      unresolved: '{gender, select, female {حددي} other {حدد}} عنصرا من القائمة',
      noMatch: 'لا يوجد تطابق مع «{text}»',
      ambiguous: '«{text}» يطابق أكثر من عنصر واحد',
      searchFailed: 'فشل البحث',
    },
  },
  grid: {
    loading: 'جار التحميل…',
    empty: 'لا توجد سجلات للعرض',
    newRow: 'صف جديد',
    selectAll: 'تحديد كل الصفوف',
    selectRow: 'تحديد الصف',
    rowActivationHint: `${pressVerb} Enter لفتح صف. ${pressVerb} F2 للوصول إلى رابط في خلية.`,
    headerNavHint:
      '{filter, select, true {Enter للفرز. {filterKeys} للتصفية.} other {Enter للفرز.}}',
    headerActionHint: `${pressVerb} Enter للفتح.`,
    headerActionActive: 'مفعّل',
    menu: {
      cut: '{gender, select, female {قصي} other {قص}}',
      copy: copyVerb,
      copyWithHeaders: `${copyVerb} مع العناوين`,
      paste: '{gender, select, female {الصقي} other {الصق}}',
      pasteHint: '{gender, select, female {اضغطي} other {اضغط}} على {shortcut} للصق',
      insertAbove: `${insertVerb} ${rowsObject} أعلاه`,
      insertBelow: `${insertVerb} ${rowsObject} أدناه`,
      insertChild: `${insertVerb} صفا فرعيا`,
      deleteRows: `{gender, select, female {احذفي} other {احذف}} ${rowsObject}`,
    },
    op: {
      cellEdit: 'تحرير خلية',
      clear: 'المسح',
      paste: 'اللصق',
      fillDown: 'التعبئة لأسفل',
      cutMove: 'النقل',
      rowInsert: 'إدراج صفوف',
      rowDelete: 'حذف صفوف',
      rowMove: 'نقل صفوف',
      transaction: 'التغيير',
    },
    announce: {
      selection: 'تم تحديد {rows, number} × {cols, number}',
      selectionAll: 'تم تحديد كل الخلايا',
      copied:
        'تم نسخ {cells, plural, one {خلية واحدة} two {خليتين} few {# خلايا} many {# خلية} other {# خلية}}',
      copyRefused: 'يتعذر نسخ تحديد متعدد النطاقات بهذا الشكل',
      copyFailed: `فشل النسخ — {gender, select, female {حددي} other {حدد}} الخلايا و${copyVerb} مرة أخرى`,
      cutCancelled: 'تم إلغاء القص',
      marqueeCleared: 'تم مسح التحديد',
      pasted:
        '{cells, plural, =0 {لم يتم لصق أي شيء} one {تم لصق خلية واحدة} two {تم لصق خليتين} few {تم لصق # خلايا} many {تم لصق # خلية} other {تم لصق # خلية}}{errors, plural, =0 {} one {، خطأ واحد} two {، خطآن} few {، # أخطاء} many {، # خطأ} other {، # خطأ}}{pending, plural, =0 {} one {، خلية واحدة قيد المطابقة} two {، خليتان قيد المطابقة} few {، # خلايا قيد المطابقة} many {، # خلية قيد المطابقة} other {، # خلية قيد المطابقة}}',
      pasteRowsDropped: `تعذرت إضافة ${rowsCounted} — الجدول لا ينشئ صفوفا`,
      undone:
        '{skipped, plural, =0 {تم التراجع عن {action}} one {تم التراجع عن {action} — صف واحد لم يعد موجودا} two {تم التراجع عن {action} — صفان لم يعودا موجودين} few {تم التراجع عن {action} — # صفوف لم تعد موجودة} many {تم التراجع عن {action} — # صفا لم تعد موجودة} other {تم التراجع عن {action} — # صف لم تعد موجودة}}',
      redone:
        '{skipped, plural, =0 {تمت إعادة {action}} one {تمت إعادة {action} — صف واحد لم يعد موجودا} two {تمت إعادة {action} — صفان لم يعودا موجودين} few {تمت إعادة {action} — # صفوف لم تعد موجودة} many {تمت إعادة {action} — # صفا لم تعد موجودة} other {تمت إعادة {action} — # صف لم تعد موجودة}}',
      undoSkipped: 'تم تخطي التراجع — الصفوف المتأثرة لم تعد موجودة',
      redoSkipped: 'تم تخطي الإعادة — الصفوف المتأثرة لم تعد موجودة',
      rowsInserted: `تم إدراج ${rowsCounted}`,
      rowsDeleted: `تم حذف ${rowsCounted}{kept, plural, =0 {} one {؛ تعذر حذف صف واحد} two {؛ تعذر حذف صفين} few {؛ تعذر حذف # صفوف} many {؛ تعذر حذف # صفا} other {؛ تعذر حذف # صف}}`,
      rowsMoved: `تم نقل ${rowsCounted}`,
      moveRejected: 'يتعذر نقل الصف إلى داخل شجرته الفرعية',
      editorCancelled: 'تم إلغاء التحرير — تمت إزالة {removed, select, row {الصف} other {العمود}}',
      resolved:
        'تمت مطابقة {count, plural, one {تسمية واحدة} two {تسميتين} few {# تسميات} many {# تسمية} other {# تسمية}}{errors, plural, =0 {} one {، واحدة لم تتطابق} two {، اثنتان لم تتطابقا} few {، # لم تتطابق} many {، # لم تتطابق} other {، # لم تتطابق}}',
      lazyLoadFailed: 'تعذر تحميل الصفوف الفرعية',
      errorJump: 'الخطأ {index, number} من {count, number}',
      checkedCount: 'تم تحديد {selected, number} من {total, number}',
      checkedCountAcross:
        'تم تحديد {onPage, number} من {total, number} هنا، و{selected, number} في المجموع',
      sorted: 'تم الفرز حسب {column}، {direction, select, asc {تصاعديا} other {تنازليا}}',
      sortCleared: 'تم إلغاء الفرز',
      loaded:
        '{count, plural, =0 {لا توجد سجلات} one {تم تحميل سجل واحد} two {تم تحميل سجلين} few {تم تحميل # سجلات} many {تم تحميل # سجلا} other {تم تحميل # سجل}}',
      loading: 'جار التحميل',
    },
    cellErrors: {
      invalidInput: '«{text}» ليست قيمة {column} صالحة.',
      precision: `«{text}» يحتوي على خانات أكثر من اللازم — ${enter} رقما لا يتجاوز {maxDigits, plural, one {خانة واحدة} two {خانتين} few {# خانات} many {# خانة} other {# خانة}}.`,
      notFound: 'لا يوجد {collection} باسم «{label}»',
      ambiguous: '«{label}» يطابق أكثر من {collection}',
      resolutionFailed: 'تعذر التحقق من «{label}» في {collection} — الصقها مجددا لإعادة المحاولة',
      tally:
        '{count, plural, one {خطأ واحد} two {خطآن} few {# أخطاء} many {# خطأ} other {# خطأ}}',
      pending:
        '{count, plural, one {خلية واحدة} two {خليتان} few {# خلايا} many {# خلية} other {# خلية}} قيد المطابقة',
      next: 'الخطأ التالي',
      previous: 'الخطأ السابق',
    },
    find: {
      label: 'البحث في الجدول',
      counter: '{index, number} من {count, number}',
      noMatches: 'لا توجد تطابقات',
      next: 'التطابق التالي',
      previous: 'التطابق السابق',
      close: 'إغلاق البحث',
    },
    // Verbal nouns, so the help rows need no gender select.
    keys: {
      move: 'الانتقال إلى الخلية المجاورة',
      jump: 'الانتقال إلى طرف البيانات',
      page: 'الانتقال صفحة لأعلى أو لأسفل',
      rowEdge: 'الانتقال إلى بداية الصف أو نهايته',
      gridEdge: 'الانتقال إلى الخلية الأولى أو الأخيرة',
      extend: 'توسيع التحديد',
      selectRows: 'تحديد الصفوف بأكملها',
      selectColumns: 'تحديد الأعمدة بأكملها',
      selectAll: 'تحديد كل الخلايا',
      checkRow: 'تحديد خانة اختيار الصف أو إلغاء تحديدها',
      checkAll: 'تحديد خانات اختيار كل الصفوف أو إلغاء تحديدها',
      tab: 'الانتقال إلى الخلية التالية أو السابقة',
      enter: 'فتح الصف، أو تحرير الخلية، أو الانتقال لأسفل',
      openRowNewTab: 'فتح الصف في علامة تبويب جديدة',
      moveUp: 'الانتقال لأعلى',
      edit: 'تحرير الخلية، أو الوصول إلى الرابط فيها',
      openDropdown: 'فتح القائمة المنسدلة للخلية',
      clear: 'مسح الخلايا المحددة',
      escape: 'إلغاء القص أو النسخ، أو مغادرة الجدول',
      menu: 'فتح قائمة السياق',
      find: 'البحث في الجدول',
      copy: 'النسخ',
      cut: 'القص',
      paste: 'اللصق',
      fillDown: 'التعبئة لأسفل',
      undo: 'التراجع',
      redo: 'الإعادة',
      insertRows: 'إدراج صفوف أعلاه',
      deleteRows: 'حذف الصفوف المحددة',
      expand: 'توسيع الصف',
      collapse: 'طي الصف',
      headerAction: 'فتح إجراء عنوان العمود، مثل التصفية',
    },
  },
  menu: {
    opensInNewTab: '(يفتح في تبويب جديد)',
  },
  alert: {
    info: 'معلومة:',
    success: 'نجاح:',
    warning: 'تحذير:',
    error: 'خطأ:',
  },
  modal: {
    close: 'إغلاق',
  },
  preview: {
    download: 'تنزيل',
    print: 'طباعة',
    unsupported: 'المعاينة غير متاحة',
    unsupportedHint: 'نزّل الملف لعرضه',
    loadError: 'تعذر تحميل الملف',
    truncated: 'يعرض أول 1 ميغابايت — نزّل الملف للباقي',
  },
  filePicker: {
    hint: 'اسحب الملفات وأفلتها هنا، أو الصق، أو',
    browse: 'تصفح',
    acceptedTypes: 'الأنواع المقبولة: {types}',
    maxSize: 'حتى {maxMb, number} ميغابايت لكل ملف',
    maxSizeSingle: 'حتى {maxMb, number} ميغابايت',
    announce:
      '{accepted, plural, =0 {لم تتم إضافة ملفات} one {تمت إضافة ملف واحد} two {تمت إضافة ملفين} few {تمت إضافة # ملفات} many {تمت إضافة # ملفًا} other {تمت إضافة # ملف}}{rejectedCount, plural, =0 {} one {، ورُفض ملف واحد} two {، ورُفض ملفان} few {، ورُفضت # ملفات} many {، ورُفض # ملفًا} other {، ورُفض # ملف}}',
    rejected: {
      size: '{name} أكبر من {maxMb, number} ميغابايت',
      type: '{name} ليس نوع ملف مقبولًا',
      count: 'يمكن إضافة {maxFiles, plural, one {ملف واحد فقط} two {ملفين فقط} few {# ملفات فقط} many {# ملفًا فقط} other {# ملف فقط}}',
      folder: 'لا يمكن إفلات المجلدات — أفلت الملفات فقط',
    },
  },
  image: {
    add: 'إضافة صورة',
    replace: 'استبدال الصورة',
    adjust: 'ضبط الاقتصاص',
    remove: 'إزالة الصورة',
    error: 'تعذر تحميل الصورة',
    cropSurface: 'منطقة الاقتصاص — مفاتيح الأسهم للتحريك، و+ و- للتكبير',
    zoom: 'التكبير',
    done: 'تم',
    tooLarge: 'حجم الملف أكبر من {maxMb, number} ميغابايت',
    unsupported: 'الملف ليس صورة مدعومة',
  },
  copy: {
    copy: copyVerb,
    copied: 'تم النسخ',
    manual: '{gender, select, female {اضغطي} other {اضغط}} على {keys} للنسخ',
  },
  reference: {
    label: 'المرجع',
    copy: `${copyVerb} المرجع`,
  },
  counter: {
    overflow: '{max}+',
  },
  chip: {
    remove: 'إزالة {label}',
    more: 'المزيد ({count, number}): {labels}',
  },
  toast: {
    region: 'الرسائل الأخيرة',
    close: 'إغلاق',
    more: 'المزيد ({count, number})',
  },
  banner: {
    dismiss: 'إخفاء',
    previous: 'الرسالة السابقة',
    next: 'الرسالة التالية',
    position: '{index, number} من {count, number}',
  },
  busyOverlay: {
    label: 'يرجى الانتظار',
  },
  confirm: {
    ok: 'موافق',
    cancel: 'إلغاء',
  },
  errorDialog: {
    close: 'إغلاق',
    details: 'التفاصيل',
    more: 'و{count, number} أخرى',
  },
  card: {
    hasErrors: '{heading}، يحتوي على أخطاء',
  },
  splitter: {
    label: 'تغيير حجم اللوحتين',
  },
  searchField: {
    placeholder: 'بحث',
    clear: 'مسح البحث',
  },
  dateRange: {
    from: 'من',
    to: 'إلى',
  },
  dateTime: {
    date: 'التاريخ',
    time: 'الوقت',
  },
  pager: {
    // The status stays a left-to-right fraction, as in English.
    range: '{from, number}–{to, number} / {total, number}',
    rangeAtLeast: '{from, number}–{to, number} / {total, number}+',
    item: '{index, number} / {total, number}',
    itemAtLeast: '{index, number} / {total, number}+',
    rangeSentence: 'العناصر من {from, number} إلى {to, number} من أصل {total, number}',
    rangeSentenceAtLeast:
      'العناصر من {from, number} إلى {to, number} من أصل {total, number} أو أكثر',
    itemSentence: 'العنصر {index, number} من أصل {total, number}',
    itemSentenceAtLeast: 'العنصر {index, number} من أصل {total, number} أو أكثر',
    previousPage: 'الصفحة السابقة',
    nextPage: 'الصفحة التالية',
    previousItem: 'العنصر السابق',
    nextItem: 'العنصر التالي',
    pageSize: 'حجم الصفحة',
    perPage: '{size, number} لكل صفحة',
  },
  tree: {
    loading: 'جار التحميل',
    loadFailed: 'تعذر تحميل {label}',
  },
  reorderList: {
    handle: 'إعادة ترتيب {label}',
    instructions: `${pressVerb} مفتاح المسافة للالتقاط. ${useVerb} مفاتيح الأسهم للنقل، والمسافة للإفلات، وEscape للإلغاء.`,
    grabbed: 'تم التقاط {label}. الموضع {index, number} من {count, number}.',
    position: 'الموضع {index, number} من {count, number}',
    dropped: 'تم إفلات {label} في الموضع {index, number} من {count, number}.',
    cancelled: 'ألغي النقل. عاد {label} إلى الموضع {index, number}.',
    moveMenu: 'نقل {label}',
    moveUp: 'نقل لأعلى',
    moveDown: 'نقل لأسفل',
    moveToTop: 'نقل إلى البداية',
    moveToBottom: 'نقل إلى النهاية',
  },
  tiles: {
    empty: 'لا توجد عناصر للعرض',
    select: 'تحديد {label}',
    selected: 'تم تحديد {count, number} من {total, number}',
  },
  gridRecovery: {
    failed:
      'لم يتم تحميل المحرر، ولم تتم مطابقة {count, plural, one {خلية واحدة} two {خليتين} few {# خلايا} many {# خلية} other {# خلية}} بعد.',
    retry: 'إعادة المحاولة',
    discard: 'تجاهل',
    discarded:
      'تم تجاهل {count, plural, one {نص واحد} two {نصين} few {# نصوص} many {# نصا} other {# نص}}',
  },
  pivot: {
    subtotal: 'إجمالي {label}',
    direct: '(مباشر)',
    notActivatable: 'في هذا التقرير، تفتح الخلايا الأكثر تفصيلا فقط صفوفها.',
    rowExpanded: `تم توسيع {label}، ${rowsCounted}`,
    columnExpanded:
      'تم توسيع {label}، {count, plural, one {عمود واحد} two {عمودين} few {# أعمدة} many {# عمودا} other {# عمود}}',
    collapsed: 'تم طي {label}',
  },
  tilesTree: {
    loadFailed: 'تعذر تحميل {label}',
  },
  chart: {
    name: {
      column: '{title}، مخطط أعمدة',
      bar: '{title}، مخطط أشرطة',
      line: '{title}، مخطط خطي',
      area: '{title}، مخطط مساحي',
      pie: '{title}، مخطط دائري',
      doughnut: '{title}، مخطط حلقي',
    },
    description:
      '{count, plural, one {نقطة واحدة} two {نقطتان} few {# نقاط} many {# نقطة} other {# نقطة}}' +
      `، من {min} إلى {max}. ${useVerb} «عرض كجدول» لقراءة كل القيم.`,
    share: '{share} ({value})',
    point: '{label}: {value}',
  },
} as const;
