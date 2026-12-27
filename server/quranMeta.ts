export interface ReciterOption {
  id: string;
  label: string;
  shortLabel: string;
}

export const RECITER_OPTIONS: ReciterOption[] = [
  {
    id: 'ar.husarymuallim',
    label: 'الشيخ محمود خليل الحصري (المعلم)',
    shortLabel: 'الحصري (المعلم)',
  },
  {
    id: 'ar.husary',
    label: 'الشيخ محمود خليل الحصري (مرتل)',
    shortLabel: 'الحصري (مرتل)',
  },
  {
    id: 'ar.minshawi',
    label: 'الشيخ محمد صديق المنشاوي (مرتل)',
    shortLabel: 'المنشاوي',
  },
  {
    id: 'ar.abdulbasitmurattal',
    label: 'الشيخ عبد الباسط عبد الصمد (مرتل)',
    shortLabel: 'عبد الباسط',
  },
  {
    id: 'ar.alafasy',
    label: 'الشيخ مشاري راشد العفاسي',
    shortLabel: 'العفاسي',
  },
  {
    id: 'ar.mahermuaiqly',
    label: 'الشيخ ماهر المعيقلي',
    shortLabel: 'ماهر المعيقلي',
  },
];

export const DEFAULT_RECITER_ID = 'ar.husarymuallim';
export const DEFAULT_REQUIRED_LAWH_LISTENS = 10;

export function normalizeReciterId(raw: unknown): string {
  const s = String(raw || '').trim();
  return RECITER_OPTIONS.some((r) => r.id === s) ? s : DEFAULT_RECITER_ID;
}

export function getReciterLabel(reciterId: string): string {
  return RECITER_OPTIONS.find((r) => r.id === reciterId)?.label || RECITER_OPTIONS[0].label;
}

export interface SurahMeta {
  number: number;
  nameAr: string;
  ayahCount: number;
  startPage: number;
  endPage: number;
}

// Complete 114 Surahs: [number, Arabic name, ayah count, Madinah Mushaf start page, end page]
const RAW_SURAHS: Array<[number, string, number, number, number]> = [
  [1, 'الفاتحة', 7, 1, 1],
  [2, 'البقرة', 286, 2, 49],
  [3, 'آل عمران', 200, 50, 76],
  [4, 'النساء', 176, 77, 106],
  [5, 'المائدة', 120, 106, 127],
  [6, 'الأنعام', 165, 128, 150],
  [7, 'الأعراف', 206, 151, 176],
  [8, 'الأنفال', 75, 177, 186],
  [9, 'التوبة', 129, 187, 207],
  [10, 'يونس', 109, 208, 221],
  [11, 'هود', 123, 221, 235],
  [12, 'يوسف', 111, 235, 248],
  [13, 'الرعد', 43, 249, 255],
  [14, 'إبراهيم', 52, 255, 261],
  [15, 'الحجر', 99, 262, 267],
  [16, 'النحل', 128, 267, 281],
  [17, 'الإسراء', 111, 282, 293],
  [18, 'الكهف', 110, 293, 304],
  [19, 'مريم', 98, 305, 312],
  [20, 'طه', 135, 312, 321],
  [21, 'الأنبياء', 112, 322, 331],
  [22, 'الحج', 78, 332, 341],
  [23, 'المؤمنون', 118, 342, 349],
  [24, 'النور', 64, 350, 359],
  [25, 'الفرقان', 77, 359, 366],
  [26, 'الشعراء', 227, 367, 376],
  [27, 'النمل', 93, 377, 385],
  [28, 'القصص', 88, 385, 396],
  [29, 'العنكبوت', 69, 396, 404],
  [30, 'الروم', 60, 404, 410],
  [31, 'لقمان', 34, 411, 414],
  [32, 'السجدة', 30, 415, 417],
  [33, 'الأحزاب', 73, 418, 427],
  [34, 'سبأ', 54, 428, 434],
  [35, 'فاطر', 45, 434, 440],
  [36, 'يس', 83, 440, 445],
  [37, 'الصافات', 182, 446, 452],
  [38, 'ص', 88, 453, 458],
  [39, 'الزمر', 75, 458, 467],
  [40, 'غافر', 85, 467, 476],
  [41, 'فصلت', 54, 477, 482],
  [42, 'الشورى', 53, 483, 489],
  [43, 'الزخرف', 89, 489, 495],
  [44, 'الدخان', 59, 496, 498],
  [45, 'الجاثية', 37, 499, 502],
  [46, 'الأحقاف', 35, 502, 506],
  [47, 'محمد', 38, 507, 510],
  [48, 'الفتح', 29, 511, 515],
  [49, 'الحجرات', 18, 515, 517],
  [50, 'ق', 45, 518, 520],
  [51, 'الذاريات', 60, 520, 523],
  [52, 'الطور', 49, 523, 525],
  [53, 'النجم', 62, 526, 528],
  [54, 'القمر', 55, 528, 531],
  [55, 'الرحمن', 78, 531, 534],
  [56, 'الواقعة', 96, 534, 537],
  [57, 'الحديد', 29, 537, 541],
  [58, 'المجادلة', 22, 542, 545],
  [59, 'الحشر', 24, 545, 548],
  [60, 'الممتحنة', 13, 549, 551],
  [61, 'الصف', 14, 551, 552],
  [62, 'الجمعة', 11, 553, 554],
  [63, 'المنافقون', 11, 554, 555],
  [64, 'التغابن', 18, 556, 557],
  [65, 'الطلاق', 12, 558, 559],
  [66, 'التحريم', 12, 560, 561],
  [67, 'الملك', 30, 562, 564],
  [68, 'القلم', 52, 564, 566],
  [69, 'الحاقة', 52, 566, 568],
  [70, 'المعارج', 44, 568, 570],
  [71, 'نوح', 28, 570, 571],
  [72, 'الجن', 28, 572, 573],
  [73, 'المزمل', 20, 574, 575],
  [74, 'المدثر', 56, 575, 577],
  [75, 'القيامة', 40, 577, 578],
  [76, 'الإنسان', 31, 578, 580],
  [77, 'المرسلات', 50, 580, 581],
  [78, 'النبأ', 40, 582, 583],
  [79, 'النازعات', 46, 583, 584],
  [80, 'عبس', 42, 585, 585],
  [81, 'التكوير', 29, 586, 586],
  [82, 'الانفطار', 19, 587, 587],
  [83, 'المطففين', 36, 587, 589],
  [84, 'الانشقاق', 25, 589, 589],
  [85, 'البروج', 22, 590, 590],
  [86, 'الطارق', 17, 591, 591],
  [87, 'الأعلى', 19, 591, 592],
  [88, 'الغاشية', 26, 592, 592],
  [89, 'الفجر', 30, 593, 594],
  [90, 'البلد', 20, 594, 594],
  [91, 'الشمس', 15, 595, 595],
  [92, 'الليل', 21, 595, 596],
  [93, 'الضحى', 11, 596, 596],
  [94, 'الشرح', 8, 596, 596],
  [95, 'التين', 8, 597, 597],
  [96, 'العلق', 19, 597, 597],
  [97, 'القدر', 5, 598, 598],
  [98, 'البينة', 8, 598, 599],
  [99, 'الزلزلة', 8, 599, 599],
  [100, 'العاديات', 11, 599, 600],
  [101, 'القارعة', 11, 600, 600],
  [102, 'التكاثر', 8, 600, 600],
  [103, 'العصر', 3, 601, 601],
  [104, 'الهمزة', 9, 601, 601],
  [105, 'الفيل', 5, 601, 601],
  [106, 'قريش', 4, 602, 602],
  [107, 'الماعون', 7, 602, 602],
  [108, 'الكوثر', 3, 602, 602],
  [109, 'الكافرون', 6, 603, 603],
  [110, 'النصر', 3, 603, 603],
  [111, 'المسد', 5, 603, 603],
  [112, 'الإخلاص', 4, 604, 604],
  [113, 'الفلق', 5, 604, 604],
  [114, 'الناس', 6, 604, 604],
];

export const SURAH_LIST: SurahMeta[] = RAW_SURAHS.map(
  ([number, nameAr, ayahCount, startPage, endPage]) => ({
    number,
    nameAr,
    ayahCount,
    startPage,
    endPage,
  })
);

export const SURAH_BY_NUMBER = new Map<number, SurahMeta>(
  SURAH_LIST.map((s) => [s.number, s])
);

export interface JuzMeta {
  juz: number;
  labelAr: string;
  startSurah: number;
  startAyah: number;
  endSurah: number;
  endAyah: number;
  startPage: number;
  endPage: number;
}

export const JUZ_LIST: JuzMeta[] = [
  { juz: 1, labelAr: 'الجزء الأول (آلم)', startSurah: 1, startAyah: 1, endSurah: 2, endAyah: 141, startPage: 1, endPage: 21 },
  { juz: 2, labelAr: 'الجزء الثاني (سيقول)', startSurah: 2, startAyah: 142, endSurah: 2, endAyah: 252, startPage: 22, endPage: 41 },
  { juz: 3, labelAr: 'الجزء الثالث (تلك الرسل)', startSurah: 2, startAyah: 253, endSurah: 3, endAyah: 92, startPage: 42, endPage: 61 },
  { juz: 4, labelAr: 'الجزء الرابع (لن تنالوا)', startSurah: 3, startAyah: 93, endSurah: 4, endAyah: 23, startPage: 62, endPage: 81 },
  { juz: 5, labelAr: 'الجزء الخامس (والمحصنات)', startSurah: 4, startAyah: 24, endSurah: 4, endAyah: 147, startPage: 82, endPage: 101 },
  { juz: 6, labelAr: 'الجزء السادس (لا يحب الله)', startSurah: 4, startAyah: 148, endSurah: 5, endAyah: 81, startPage: 102, endPage: 121 },
  { juz: 7, labelAr: 'الجزء السابع (وإذا سمعوا)', startSurah: 5, startAyah: 82, endSurah: 6, endAyah: 110, startPage: 122, endPage: 141 },
  { juz: 8, labelAr: 'الجزء الثامن (ولو أننا)', startSurah: 6, startAyah: 111, endSurah: 7, endAyah: 87, startPage: 142, endPage: 161 },
  { juz: 9, labelAr: 'الجزء التاسع (قال الملأ)', startSurah: 7, startAyah: 88, endSurah: 8, endAyah: 40, startPage: 162, endPage: 181 },
  { juz: 10, labelAr: 'الجزء العاشر (واعلموا)', startSurah: 8, startAyah: 41, endSurah: 9, endAyah: 92, startPage: 182, endPage: 201 },
  { juz: 11, labelAr: 'الجزء الحادي عشر (يعتذرون)', startSurah: 9, startAyah: 93, endSurah: 11, endAyah: 5, startPage: 202, endPage: 221 },
  { juz: 12, labelAr: 'الجزء الثاني عشر (وما من دابة)', startSurah: 11, startAyah: 6, endSurah: 12, endAyah: 52, startPage: 222, endPage: 241 },
  { juz: 13, labelAr: 'الجزء الثالث عشر (وما أبرئ)', startSurah: 12, startAyah: 53, endSurah: 14, endAyah: 52, startPage: 242, endPage: 261 },
  { juz: 14, labelAr: 'الجزء الرابع عشر (ربما)', startSurah: 15, startAyah: 1, endSurah: 16, endAyah: 128, startPage: 262, endPage: 281 },
  { juz: 15, labelAr: 'الجزء الخامس عشر (سبحان الذي)', startSurah: 17, startAyah: 1, endSurah: 18, endAyah: 74, startPage: 282, endPage: 301 },
  { juz: 16, labelAr: 'الجزء السادس عشر (قال ألم)', startSurah: 18, startAyah: 75, endSurah: 20, endAyah: 135, startPage: 302, endPage: 321 },
  { juz: 17, labelAr: 'الجزء السابع عشر (اقترب)', startSurah: 21, startAyah: 1, endSurah: 22, endAyah: 78, startPage: 322, endPage: 341 },
  { juz: 18, labelAr: 'الجزء الثامن عشر (قد أفلح)', startSurah: 23, startAyah: 1, endSurah: 25, endAyah: 20, startPage: 342, endPage: 361 },
  { juz: 19, labelAr: 'الجزء التاسع عشر (وقال الذين)', startSurah: 25, startAyah: 21, endSurah: 27, endAyah: 55, startPage: 362, endPage: 381 },
  { juz: 20, labelAr: 'الجزء العشرون (أمن خلق)', startSurah: 27, startAyah: 56, endSurah: 29, endAyah: 45, startPage: 382, endPage: 401 },
  { juz: 21, labelAr: 'الجزء الحادي والعشرون (اتل ما أوحي)', startSurah: 29, startAyah: 46, endSurah: 33, endAyah: 30, startPage: 402, endPage: 421 },
  { juz: 22, labelAr: 'الجزء الثاني والعشرون (ومن يقنت)', startSurah: 33, startAyah: 31, endSurah: 36, endAyah: 27, startPage: 422, endPage: 441 },
  { juz: 23, labelAr: 'الجزء الثالث والعشرون (وما لي)', startSurah: 36, startAyah: 28, endSurah: 39, endAyah: 31, startPage: 442, endPage: 461 },
  { juz: 24, labelAr: 'الجزء الرابع والعشرون (فمن أظلم)', startSurah: 39, startAyah: 32, endSurah: 41, endAyah: 46, startPage: 462, endPage: 481 },
  { juz: 25, labelAr: 'الجزء الخامس والعشرون (إليه يرد)', startSurah: 41, startAyah: 47, endSurah: 45, endAyah: 37, startPage: 482, endPage: 501 },
  { juz: 26, labelAr: 'الجزء السادس والعشرون (حم)', startSurah: 46, startAyah: 1, endSurah: 51, endAyah: 30, startPage: 502, endPage: 521 },
  { juz: 27, labelAr: 'الجزء السابع والعشرون (قال فما خطبكم)', startSurah: 51, startAyah: 31, endSurah: 57, endAyah: 29, startPage: 522, endPage: 541 },
  { juz: 28, labelAr: 'الجزء الثامن والعشرون (قد سمع)', startSurah: 58, startAyah: 1, endSurah: 66, endAyah: 12, startPage: 542, endPage: 561 },
  { juz: 29, labelAr: 'الجزء التاسع والعشرون (تبارك)', startSurah: 67, startAyah: 1, endSurah: 77, endAyah: 50, startPage: 562, endPage: 581 },
  { juz: 30, labelAr: 'الجزء الثلاثون (عمّ)', startSurah: 78, startAyah: 1, endSurah: 114, endAyah: 6, startPage: 582, endPage: 604 },
];

export function getJuzLabel(juzNumber: number): string {
  return JUZ_LIST.find((j) => j.juz === juzNumber)?.labelAr || `الجزء ${juzNumber}`;
}

export function normalizeArabicText(input: string): string {
  return String(input || '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // diacritics & tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const SURAH_MATCH_INDEX: Array<{ key: string; surah: SurahMeta }> = SURAH_LIST.flatMap((s) => {
  const norm = normalizeArabicText(s.nameAr);
  const items = [{ key: norm, surah: s }];
  if (norm.startsWith('ال')) {
    items.push({ key: norm.slice(2), surah: s });
  }
  return items;
}).sort((a, b) => b.key.length - a.key.length);

// Well-known Juz aliases
const JUZ_NAME_ALIASES: Array<[string, number]> = [
  ['جزء عم', 30],
  ['عم يتساءلون', 30],
  ['جزء تبارك', 29],
  ['تبارك', 29],
  ['جزء قد سمع', 28],
  ['قد سمع', 28],
  ['جزء المجادله', 28],
  ['جزء الذاريات', 27],
  ['جزء الاحقاف', 26],
  ['جزء حم', 26],
  ['جزء الجاثيه', 25],
];

export interface ParsedWirdContent {
  surahNumber: number | null;
  surahNameAr: string | null;
  ayahFrom: number | null;
  ayahTo: number | null;
  juzNumber: number | null;
  pagesCount: number;
  completedJuzNumbers: number[];
  isFullKhatmah: boolean;
}

function estimatePagesFromArabicTerms(norm: string): number | null {
  if (/(\b| )(جزئين|جزءان|جزان|2\s*جزء)(\b| )/.test(norm)) return 40;
  if (/(\b| )(ثلاثه اجزاء|3\s*اجزاء)(\b| )/.test(norm)) return 60;
  if (/(\b| )(نصف جزء|نص جزء)(\b| )/.test(norm)) return 10;
  if (/(\b| )(ربع جزء|ربع)(\b| )/.test(norm)) return 5;
  if (/(\b| )(ثمن جزء|ثمن)(\b| )/.test(norm)) return 2.5;
  if (/(\b| )(حزبين|حزبان)(\b| )/.test(norm)) return 20;
  if (/(\b| )(حزب)(\b| )/.test(norm)) return 10;
  if (/(\b| )(وجه واحد|صفحه واحده|وجه|صفحه)(\b| )/.test(norm)) return 1;
  if (/(\b| )(وجهين|وجهان|صفحتين|صفحتان)(\b| )/.test(norm)) return 2;

  const numPages = norm.match(/(\d+(?:\.\d+)?)\s*(صفحه|صفحات|اوجه|وجه|ورقه|ورقات)/);
  if (numPages) {
    const val = Number(numPages[1]);
    if (Number.isFinite(val) && val > 0) return Math.min(604, val);
  }
  const numJuz = norm.match(/(\d+(?:\.\d+)?)\s*(جزء|اجزاء)/);
  if (numJuz) {
    const val = Number(numJuz[1]);
    if (Number.isFinite(val) && val > 0) return Math.min(604, val * 20);
  }
  return null;
}

function compareSurahAyah(sA: number, aA: number, sB: number, aB: number): number {
  if (sA !== sB) return sA - sB;
  return aA - aB;
}

export function parseWirdContentTitle(
  contentTitle: string,
  wirdType: 'madi' | 'lawh' = 'madi'
): ParsedWirdContent {
  const norm = normalizeArabicText(contentTitle);
  const completedJuzNumbers: number[] = [];
  let isFullKhatmah = false;

  // Detect explicit full khatmah phrasing
  if (norm.includes('ختمه') || norm.includes('ختم القران') || norm.includes('المصحف كامل')) {
    isFullKhatmah = true;
  }

  // Detect explicit Juz reference like "جزء 30", "الجزء 2", "الجزء الأول", "جزء عم"
  let matchedJuz: number | null = null;
  const juzNumMatch = norm.match(/(?:ال)?جزء\s*(?:رقم\s*)?(\d{1,2})\b/);
  if (juzNumMatch) {
    const n = Number(juzNumMatch[1]);
    if (n >= 1 && n <= 30) matchedJuz = n;
  }
  if (!matchedJuz) {
    for (const [alias, jn] of JUZ_NAME_ALIASES) {
      if (norm.includes(alias)) {
        matchedJuz = jn;
        break;
      }
    }
  }
  if (!matchedJuz) {
    const ordinals: Array<[string, number]> = [
      ['الثلاثون', 30], ['الثلاثين', 30],
      ['التاسع والعشرون', 29], ['التاسع والعشرين', 29],
      ['الثامن والعشرون', 28], ['الثامن والعشرين', 28],
      ['السابع والعشرون', 27], ['السابع والعشرين', 27],
      ['السادس والعشرون', 26], ['السادس والعشرين', 26],
      ['الخامس والعشرون', 25], ['الخامس والعشرين', 25],
      ['الرابع والعشرون', 24], ['الرابع والعشرين', 24],
      ['الثالث والعشرون', 23], ['الثالث والعشرين', 23],
      ['الثاني والعشرون', 22], ['الثاني والعشرين', 22],
      ['الحادي والعشرون', 21], ['الحادي والعشرين', 21],
      ['العشرون', 20], ['العشرين', 20],
      ['التاسع عشر', 19], ['الثامن عشر', 18], ['السابع عشر', 17],
      ['السادس عشر', 16], ['الخامس عشر', 15], ['الرابع عشر', 14],
      ['الثالث عشر', 13], ['الثاني عشر', 12], ['الحادي عشر', 11],
      ['العاشر', 10], ['التاسع', 9], ['الثامن', 8], ['السابع', 7],
      ['السادس', 6], ['الخامس', 5], ['الرابع', 4], ['الثالث', 3],
      ['الثاني', 2], ['الاول', 1],
    ];
    if (norm.includes('جزء')) {
      for (const [word, n] of ordinals) {
        if (norm.includes(word)) {
          matchedJuz = n;
          break;
        }
      }
    }
  }

  // Try matching a Surah name cleanly
  let matchedSurah: SurahMeta | null = null;
  // Require word boundary or preceded by سوره / space
  const cleanedForSurah = norm.replace(/سوره\s+/g, ' ');
  for (const entry of SURAH_MATCH_INDEX) {
    // Avoid false positives for 1-letter surah names like ص or ق unless preceded by سورة
    if (entry.key.length <= 2 && !norm.includes(`سوره ${entry.key}`) && norm !== entry.key) {
      continue;
    }
    const re = new RegExp(`(^|\\s)${entry.key}(\\s|$|[:،.\\-/])`);
    if (re.test(cleanedForSurah)) {
      matchedSurah = entry.surah;
      break;
    }
  }

  // Extract ayah range if present (e.g. "من 1 إلى 15", "1-15", "آية 10 إلى 25", "من آية 5 الى 12")
  let ayahFrom: number | null = null;
  let ayahTo: number | null = null;
  if (matchedSurah) {
    const rangeMatch = norm.match(
      /(?:من\s*)?(?:ايه\s*|الايه\s*)?(\d{1,3})\s*(?:الي|إلي|حتى|حتي|-|–|—|:)\s*(?:ايه\s*|الايه\s*)?(\d{1,3})/
    );
    if (rangeMatch) {
      const a = Math.max(1, Number(rangeMatch[1]));
      const b = Math.min(matchedSurah.ayahCount, Number(rangeMatch[2]));
      if (b >= a) {
        ayahFrom = a;
        ayahTo = b;
      }
    } else if (norm.includes('كامله') || norm.includes('كامل') || norm.includes('سوره') || !/\d/.test(norm)) {
      ayahFrom = 1;
      ayahTo = matchedSurah.ayahCount;
    } else {
      const singleAyah = norm.match(/(?:ايه|الايه)\s*(\d{1,3})/);
      if (singleAyah) {
        const a = Math.min(matchedSurah.ayahCount, Math.max(1, Number(singleAyah[1])));
        ayahFrom = a;
        ayahTo = a;
      } else {
        ayahFrom = 1;
        ayahTo = matchedSurah.ayahCount;
      }
    }
  }

  // Determine pagesCount
  let pagesCount = estimatePagesFromArabicTerms(norm) ?? 0;

  if (pagesCount <= 0 && matchedSurah && ayahFrom && ayahTo) {
    const totalSurahPages = Math.max(0.5, matchedSurah.endPage - matchedSurah.startPage + 1);
    const ratio = (ayahTo - ayahFrom + 1) / Math.max(1, matchedSurah.ayahCount);
    pagesCount = Math.max(0.5, Math.round(totalSurahPages * ratio * 10) / 10);
  }

  if (pagesCount <= 0 && matchedJuz) {
    if (norm.includes('نصف')) pagesCount = 10;
    else if (norm.includes('ربع')) pagesCount = 5;
    else pagesCount = 20;
  }

  if (pagesCount <= 0) {
    pagesCount = wirdType === 'lawh' ? 1 : 2;
  }

  // Detect Juz boundary completion & Full Khatmah ONLY on exact Surah/Ayah match
  if (matchedSurah && ayahFrom && ayahTo) {
    for (const j of JUZ_LIST) {
      // Check if the ending ayah of this Juz falls inside [ayahFrom, ayahTo] of matchedSurah
      // (Specifically at or crossing the Juz end boundary)
      if (
        j.endSurah === matchedSurah.number &&
        compareSurahAyah(matchedSurah.number, ayahFrom, j.endSurah, j.endAyah) <= 0 &&
        compareSurahAyah(matchedSurah.number, ayahTo, j.endSurah, j.endAyah) >= 0
      ) {
        // Avoid triggering Juz 1 just for reciting Al-Fatihah; Juz 1 ends at 2:141.
        completedJuzNumbers.push(j.juz);
      }
    }
    if (matchedSurah.number === 114 && ayahTo >= 6) {
      isFullKhatmah = true;
    }
  } else if (matchedJuz && !norm.includes('نصف') && !norm.includes('ربع') && !norm.includes('ثمن')) {
    // Student assigned an entire Juz directly (e.g., "جزء عم" / "الجزء الأول")
    if (wirdType === 'lawh') {
      completedJuzNumbers.push(matchedJuz);
      if (matchedJuz === 30 && norm.includes('عم')) {
        // Note: completing Juz 30 alone isn't automatically a full khatmah unless explicitly marked
      }
    }
  }

  // Fallback playback passage for Juz-only titles (start of the Juz first surah, bounded to 30 ayahs)
  if (!matchedSurah && matchedJuz) {
    const jMeta = JUZ_LIST.find((j) => j.juz === matchedJuz);
    if (jMeta) {
      const sMeta = SURAH_BY_NUMBER.get(jMeta.startSurah);
      if (sMeta) {
        matchedSurah = sMeta;
        ayahFrom = jMeta.startAyah;
        ayahTo = Math.min(sMeta.ayahCount, jMeta.startAyah + 29);
      }
    }
  }

  return {
    surahNumber: matchedSurah ? matchedSurah.number : null,
    surahNameAr: matchedSurah ? matchedSurah.nameAr : null,
    ayahFrom,
    ayahTo,
    juzNumber: matchedJuz,
    pagesCount,
    completedJuzNumbers,
    isFullKhatmah,
  };
}

/**
 * Dynamic required listening calculation:
 * - Re-do Override (`isRepeat` === true OR previous graded session was 'إعادة'): ALWAYS 5 times.
 * - New lesson (`lawh`): configurable `defaultLawhListens` (default 10).
 * - Revision (`madi`):
 *    - <= 1 page: 5 times
 *    - 2 to 5 pages: 3 times
 *    - > 5 pages: 1 time
 */
export function calculateRequiredListens(params: {
  wirdType: 'madi' | 'lawh';
  pagesCount: number;
  isRepeat: boolean;
  defaultLawhListens: number;
}): number {
  if (params.isRepeat) return 5;
  if (params.wirdType === 'lawh') {
    const n = Math.floor(Number(params.defaultLawhListens));
    return Number.isFinite(n) && n >= 1 && n <= 100 ? n : DEFAULT_REQUIRED_LAWH_LISTENS;
  }
  const pages = Math.max(0.5, Number(params.pagesCount || 1));
  if (pages <= 1.2) return 5;
  if (pages <= 5.2) return 3;
  return 1;
}

export type ListeningStatusColor = 'red' | 'green' | 'blue';

export function computeListeningStatusColor(
  completedListens: number,
  requiredListens: number
): ListeningStatusColor {
  const completed = Math.max(0, Math.floor(Number(completedListens || 0)));
  const required = Math.max(1, Math.floor(Number(requiredListens || 1)));
  if (completed <= 0) return 'red';
  if (completed >= required) return 'blue';
  return 'green';
}
