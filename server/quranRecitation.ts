import crypto from 'node:crypto';

export interface QuranSurahMeta {
  number: number;
  name: string;
  ayahCount: number;
}

export type QuranReciterSource = 'everyayah' | 'mp3quran' | 'islamic_network';

export interface QuranReciterMeta {
  id: string;
  name: string;
  source?: QuranReciterSource;
  folder: string;
  mp3quranReadId?: number;
  folderUrl?: string;
  editionId?: string;
  bitrate?: number;
  region?: string;
  aliases: string[];
}

export interface QuranRecitationTrack {
  surahNumber: number;
  surahName: string;
  ayahNumber: number;
  reciterId: string;
  reciterName: string;
  audioUrl: string;
  startTimeMs?: number | null;
  endTimeMs?: number | null;
  ayahText: string | null;
}

export type RecitationPauseMode = 'none' | 'fixed' | 'auto_ayah';
export type ReciterAssignmentMode =
  | 'single'
  | 'custom_per_ayah'
  | 'cycle_list'
  | 'random_per_ayah'
  | 'all_reciters';

export interface AyahReciterRule {
  ayahNumber?: number;
  fromAyah?: number;
  toAyah?: number;
  reciter: string;
}

export interface QuranRecitationPayload {
  reciterId: string;
  reciterName: string;
  isMultiReciter?: boolean;
  isRandomSelection?: boolean;
  surahNumber: number;
  surahName: string;
  fromAyah: number;
  toAyah: number;
  pauseMode: RecitationPauseMode;
  pauseSeconds: number | null;
  tracks: QuranRecitationTrack[];
}

// Primary EveryAyah reciters (fast direct per-ayah MP3s with zero seeking needed)
export const EVERYAYAH_RECITERS: QuranReciterMeta[] = [
  {
    id: 'nasser_alqatami',
    name: 'الشيخ ناصر القطامي',
    source: 'everyayah',
    folder: 'Nasser_Alqatami_128kbps',
    aliases: ['ناصر القطامي', 'القطامي', 'ناصر بن علي القطامي', 'الشيخ ناصر', 'nasser alqatami', 'qatami'],
  },
  {
    id: 'yasser_aldosari',
    name: 'الشيخ ياسر الدوسري',
    source: 'everyayah',
    folder: 'Yasser_Ad-Dussary_128kbps',
    aliases: ['ياسر الدوسري', 'الدوسري', 'ياسر بن راشد الدوسري', 'الشيخ ياسر', 'yasser al dosari', 'dussary'],
  },
  {
    id: 'alafasy',
    name: 'الشيخ مشاري راشد العفاسي',
    source: 'everyayah',
    folder: 'Alafasy_128kbps',
    aliases: ['مشاري العفاسي', 'مشاري راشد العفاسي', 'العفاسي', 'مشاري راشد', 'مشاري', 'alafasy', 'mishary'],
  },
  {
    id: 'maher_almuaiqly',
    name: 'الشيخ ماهر المعيقلي',
    source: 'everyayah',
    folder: 'MaherAlMuaiqly128kbps',
    aliases: ['ماهر المعيقلي', 'المعيقلي', 'ماهر بن حمد المعيقلي', 'ماهر', 'maher al muaiqly', 'muaiqly'],
  },
  {
    id: 'abdurrahman_assudais',
    name: 'الشيخ عبدالرحمن السديس',
    source: 'everyayah',
    folder: 'Abdurrahmaan_As-Sudais_192kbps',
    aliases: ['عبدالرحمن السديس', 'عبد الرحمن السديس', 'السديس', 'الشيخ السديس', 'sudais'],
  },
  {
    id: 'saood_ash_shuraym',
    name: 'الشيخ سعود الشريم',
    source: 'everyayah',
    folder: 'Saood_ash-Shuraym_128kbps',
    aliases: ['سعود الشريم', 'الشريم', 'سعود بن إبراهيم الشريم', 'shuraym', 'shuraim'],
  },
  {
    id: 'abdulbasit_murattal',
    name: 'الشيخ عبدالباسط عبدالصمد (مرتل)',
    source: 'everyayah',
    folder: 'Abdul_Basit_Murattal_192kbps',
    aliases: ['عبدالباسط عبدالصمد', 'عبد الباسط عبد الصمد', 'عبدالباسط', 'عبد الباسط', 'عبدالباسط مرتل', 'abdul basit'],
  },
  {
    id: 'abdulbasit_mujawwad',
    name: 'الشيخ عبدالباسط عبدالصمد (مجود)',
    source: 'everyayah',
    folder: 'Abdul_Basit_Mujawwad_128kbps',
    aliases: ['عبدالباسط مجود', 'عبد الباسط مجود', 'عبدالباسط عبدالصمد مجود', 'عبدالباسط تجويد', 'abdul basit mujawwad'],
  },
  {
    id: 'husary_murattal',
    name: 'الشيخ محمود خليل الحصري',
    source: 'everyayah',
    folder: 'Husary_128kbps',
    aliases: ['محمود خليل الحصري', 'الحصري', 'الشيخ الحصري', 'الحصري مرتل', 'husary'],
  },
  {
    id: 'husary_mujawwad',
    name: 'الشيخ محمود خليل الحصري (مجود)',
    source: 'everyayah',
    folder: 'Husary_128kbps_Mujawwad',
    aliases: ['الحصري مجود', 'محمود خليل الحصري مجود', 'الحصري تجويد', 'husary mujawwad'],
  },
  {
    id: 'husary_muallim',
    name: 'الشيخ محمود خليل الحصري (المصحف المعلم)',
    source: 'everyayah',
    folder: 'Husary_Muallim_128kbps',
    aliases: ['الحصري المعلم', 'الحصري معلم', 'المصحف المعلم الحصري', 'husary muallim'],
  },
  {
    id: 'minshawy_murattal',
    name: 'الشيخ محمد صديق المنشاوي',
    source: 'everyayah',
    folder: 'Minshawy_Murattal_128kbps',
    aliases: ['محمد صديق المنشاوي', 'المنشاوي', 'الشيخ المنشاوي', 'المنشاوي مرتل', 'minshawy', 'minshawi'],
  },
  {
    id: 'minshawy_mujawwad',
    name: 'الشيخ محمد صديق المنشاوي (مجود)',
    source: 'everyayah',
    folder: 'Minshawy_Mujawwad_192kbps',
    aliases: ['المنشاوي مجود', 'محمد صديق المنشاوي مجود', 'المنشاوي تجويد', 'minshawy mujawwad'],
  },
  {
    id: 'minshawy_teacher',
    name: 'الشيخ محمد صديق المنشاوي (المصحف المعلم)',
    source: 'everyayah',
    folder: 'Minshawy_Teacher_128kbps',
    aliases: ['المنشاوي المعلم', 'المنشاوي معلم', 'المصحف المعلم المنشاوي', 'المنشاوي مع الاطفال', 'minshawy teacher'],
  },
  {
    id: 'saad_alghamdi',
    name: 'الشيخ سعد الغامدي',
    source: 'everyayah',
    folder: 'Ghamadi_40kbps',
    aliases: ['سعد الغامدي', 'الغامدي', 'سعد بن سعيد الغامدي', 'ghamdi', 'ghamadi'],
  },
  {
    id: 'ahmed_alajamy',
    name: 'الشيخ أحمد بن علي العجمي',
    source: 'everyayah',
    folder: 'ahmed_ibn_ali_al_ajamy_128kbps',
    aliases: ['أحمد العجمي', 'احمد العجمي', 'أحمد بن علي العجمي', 'العجمي', 'ajamy', 'ajmi'],
  },
  {
    id: 'fares_abbad',
    name: 'الشيخ فارس عباد',
    source: 'everyayah',
    folder: 'Fares_Abbad_64kbps',
    aliases: ['فارس عباد', 'فارس عبدربه عباد', 'fares abbad'],
  },
  {
    id: 'abu_bakr_ash_shaatree',
    name: 'الشيخ أبو بكر الشاطري',
    source: 'everyayah',
    folder: 'Abu_Bakr_Ash-Shaatree_128kbps',
    aliases: ['أبو بكر الشاطري', 'ابو بكر الشاطري', 'شيخ أبو بكر الشاطري', 'الشاطري', 'shaatree', 'shatri'],
  },
  {
    id: 'hani_rifai',
    name: 'الشيخ هاني الرفاعي',
    source: 'everyayah',
    folder: 'Hani_Rifai_192kbps',
    aliases: ['هاني الرفاعي', 'هاني عبد الرحيم الرفاعي', 'الشيخ هاني الرفاعي', 'hani rifai'],
  },
  {
    id: 'hudhaify',
    name: 'الشيخ علي بن عبدالرحمن الحذيفي',
    source: 'everyayah',
    folder: 'Hudhaify_128kbps',
    aliases: ['علي الحذيفي', 'الحذيفي', 'علي بن عبدالرحمن الحذيفي', 'hudhaify'],
  },
  {
    id: 'muhammad_ayyoub',
    name: 'الشيخ محمد أيوب',
    source: 'everyayah',
    folder: 'Muhammad_Ayyoub_128kbps',
    aliases: ['محمد أيوب', 'محمد ايوب', 'الشيخ محمد أيوب', 'ayyoub', 'ayyub'],
  },
  {
    id: 'muhammad_jibreel',
    name: 'الشيخ محمد جبريل',
    source: 'everyayah',
    folder: 'Muhammad_Jibreel_128kbps',
    aliases: ['محمد جبريل', 'الشيخ محمد جبريل', 'جبريل', 'jibreel', 'jibril'],
  },
  {
    id: 'abdullah_aljuhaynee',
    name: 'الشيخ عبدالله عواد الجهني',
    source: 'everyayah',
    folder: 'Abdullaah_3awwaad_Al-Juhaynee_128kbps',
    aliases: ['عبدالله عواد الجهني', 'عبدالله الجهني', 'عبد الله الجهني', 'الجهني', 'juhaynee', 'juhany'],
  },
  {
    id: 'abdullah_basfar',
    name: 'الشيخ عبدالله بصفر',
    source: 'everyayah',
    folder: 'Abdullah_Basfar_192kbps',
    aliases: ['عبدالله بصفر', 'عبد الله بصفر', 'بصفر', 'basfar'],
  },
  {
    id: 'abdullah_matroud',
    name: 'الشيخ عبدالله المطرود',
    source: 'everyayah',
    folder: 'Abdullah_Matroud_128kbps',
    aliases: ['عبدالله المطرود', 'عبد الله المطرود', 'المطرود', 'matroud'],
  },
  {
    id: 'khalid_alqahtani',
    name: 'الشيخ خالد القحطاني',
    source: 'everyayah',
    folder: 'Khaalid_Abdullaah_al-Qahtaanee_192kbps',
    aliases: ['خالد القحطاني', 'خالد عبدالله القحطاني', 'القحطاني', 'qahtani', 'qahtaanee'],
  },
  {
    id: 'salah_bukhatir',
    name: 'الشيخ صلاح بو خاطر',
    source: 'everyayah',
    folder: 'Salaah_AbdulRahman_Bukhatir_128kbps',
    aliases: ['صلاح بو خاطر', 'صلاح بوخاطر', 'بوخاطر', 'بو خاطر', 'bukhatir'],
  },
  {
    id: 'salah_albudair',
    name: 'الشيخ صلاح البدير',
    source: 'everyayah',
    folder: 'Salah_Al_Budair_128kbps',
    aliases: ['صلاح البدير', 'البدير', 'budair'],
  },
  {
    id: 'muhsin_alqasim',
    name: 'الشيخ عبدالمحسن القاسم',
    source: 'everyayah',
    folder: 'Muhsin_Al_Qasim_192kbps',
    aliases: ['عبدالمحسن القاسم', 'عبد المحسن القاسم', 'محسن القاسم', 'القاسم', 'muhsin al qasim'],
  },
  {
    id: 'mohammad_altablaway',
    name: 'الشيخ محمد محمود الطبلاوي',
    source: 'everyayah',
    folder: 'Mohammad_al_Tablaway_128kbps',
    aliases: ['محمد محمود الطبلاوي', 'محمد الطبلاوي', 'الطبلاوي', 'tablaway', 'tablawi'],
  },
  {
    id: 'mustafa_ismail',
    name: 'الشيخ مصطفى إسماعيل',
    source: 'everyayah',
    folder: 'Mustafa_Ismail_48kbps',
    aliases: ['مصطفى إسماعيل', 'مصطفى اسماعيل', 'mustafa ismail'],
  },
  {
    id: 'mahmoud_albanna',
    name: 'الشيخ محمود علي البنا',
    source: 'everyayah',
    folder: 'mahmoud_ali_al_banna_32kbps',
    aliases: ['محمود علي البنا', 'البنا', 'محمود البنا', 'banna'],
  },
  {
    id: 'ali_jaber',
    name: 'الشيخ علي جابر',
    source: 'everyayah',
    folder: 'Ali_Jaber_64kbps',
    aliases: ['علي جابر', 'علي عبدالله جابر', 'ali jaber'],
  },
  {
    id: 'ahmed_neana',
    name: 'الشيخ أحمد نعينع',
    source: 'everyayah',
    folder: 'Ahmed_Neana_128kbps',
    aliases: ['أحمد نعينع', 'احمد نعينع', 'نعينع', 'neana'],
  },
  {
    id: 'muhammad_abdulkareem',
    name: 'الشيخ محمد عبدالكريم',
    source: 'everyayah',
    folder: 'Muhammad_AbdulKareem_128kbps',
    aliases: ['محمد عبدالكريم', 'محمد عبد الكريم', 'عبدالكريم', 'abdulkareem'],
  },
  {
    id: 'ibrahim_akhdar',
    name: 'الشيخ إبراهيم الأخضر',
    source: 'everyayah',
    folder: 'Ibrahim_Akhdar_32kbps',
    aliases: ['إبراهيم الأخضر', 'ابراهيم الاخضر', 'الأخضر', 'akhdar'],
  },
  {
    id: 'yaser_salamah',
    name: 'الشيخ ياسر سلامة',
    source: 'everyayah',
    folder: 'Yaser_Salamah_128kbps',
    aliases: ['ياسر سلامة', 'ياسر سلامه', 'سلامة', 'salamah'],
  },
  {
    id: 'ayman_sowaid',
    name: 'الشيخ أيمن سويد',
    source: 'everyayah',
    folder: 'Ayman_Sowaid_64kbps',
    aliases: ['أيمن سويد', 'ايمن سويد', 'أيمن رشدي سويد', 'الدكتور أيمن سويد', 'ayman sowaid'],
  },
  {
    id: 'khalefa_altunaiji',
    name: 'الشيخ خليفة الطنيجي',
    source: 'everyayah',
    folder: 'khalefa_al_tunaiji_64kbps',
    aliases: ['خليفة الطنيجي', 'خليفه الطنيجي', 'الطنيجي', 'tunaiji'],
  },
  {
    id: 'sahl_yassin',
    name: 'الشيخ سهل ياسين',
    source: 'everyayah',
    folder: 'Sahl_Yassin_128kbps',
    aliases: ['سهل ياسين', 'سهل زين ياسين', 'sahl yassin'],
  },
  {
    id: 'akram_alalaqimy',
    name: 'الشيخ أكرم العلاقمي',
    source: 'everyayah',
    folder: 'Akram_AlAlaqimy_128kbps',
    aliases: ['أكرم العلاقمي', 'اكرم العلاقمي', 'العلاقمي', 'alaqimy'],
  },
  {
    id: 'nabil_rifai',
    name: 'الشيخ نبيل الرفاعي',
    source: 'everyayah',
    folder: 'Nabil_Rifa3i_48kbps',
    aliases: ['نبيل الرفاعي', 'نبيل عبدالرحيم الرفاعي', 'nabil rifai'],
  },
  {
    id: 'ali_alsuesy',
    name: 'الشيخ علي حجاج السويسي',
    source: 'everyayah',
    folder: 'Ali_Hajjaj_AlSuesy_128kbps',
    aliases: ['علي حجاج السويسي', 'السويسي', 'علي حجاج', 'alsuesy'],
  },
  {
    id: 'aziz_alili',
    name: 'الشيخ عزيز عليلي',
    source: 'everyayah',
    folder: 'aziz_alili_128kbps',
    aliases: ['عزيز عليلي', 'aziz alili'],
  },
  {
    id: 'karim_mansoori',
    name: 'الشيخ كريم منصوري',
    source: 'everyayah',
    folder: 'Karim_Mansoori_40kbps',
    aliases: ['كريم منصوري', 'منصوري', 'mansoori'],
  },
  {
    id: 'parhizgar',
    name: 'الشيخ شهريار برهيزكار',
    source: 'everyayah',
    folder: 'Parhizgar_48kbps',
    aliases: ['شهريار برهيزكار', 'برهيزكار', 'شهريار', 'parhizgar'],
  },
  {
    id: 'warsh_ibrahim_aldosary',
    name: 'الشيخ إبراهيم الدوسري (برواية ورش)',
    source: 'everyayah',
    folder: 'warsh/warsh_ibrahim_aldosary_128kbps',
    aliases: ['إبراهيم الدوسري ورش', 'ابراهيم الدوسري ورش', 'ورش إبراهيم الدوسري', 'الدوسري ورش'],
  },
  {
    id: 'warsh_yassin_aljazaery',
    name: 'الشيخ ياسين الجزائري (برواية ورش)',
    source: 'everyayah',
    folder: 'warsh/warsh_yassin_al_jazaery_64kbps',
    aliases: ['ياسين الجزائري', 'الجزائري', 'القارئ ياسين الجزائري', 'ورش ياسين الجزائري', 'yassin al jazaery'],
  },
  {
    id: 'warsh_abdulbasit',
    name: 'الشيخ عبدالباسط عبدالصمد (برواية ورش)',
    source: 'everyayah',
    folder: 'warsh/warsh_Abdul_Basit_128kbps',
    aliases: ['عبدالباسط ورش', 'عبد الباسط ورش', 'ورش عبدالباسط'],
  },
  {
    id: 'ibrahim_walk_en',
    name: 'إبراهيم ووك (الترجمة الإنجليزية)',
    source: 'everyayah',
    folder: 'English/Sahih_Intnl_Ibrahim_Walk_192kbps',
    aliases: ['إبراهيم ووك', 'ابراهيم ووك', 'ibrahim walk', 'english translation', 'ترجمة انجليزية'],
  },
  {
    id: 'besim_korkut_bs',
    name: 'بسيم كوركوت (الترجمة البوسنية)',
    source: 'everyayah',
    folder: 'translations/besim_korkut_ajet_po_ajet',
    aliases: ['بسيم كوركوت', 'besim korkut', 'bosnian'],
  },
];

// Verified international verse-by-verse reciters on cdn.islamic.network
export const INTERNATIONAL_CDN_RECITERS: QuranReciterMeta[] = [
  {
    id: 'fr_leclerc',
    name: 'الشيخ يوسف لوكليرك (فرنسي)',
    source: 'islamic_network',
    folder: 'fr.leclerc',
    editionId: 'fr.leclerc',
    bitrate: 128,
    aliases: ['يوسف لوكليرك', 'youssouf leclerc', 'leclerc', 'فرنسي'],
  },
  {
    id: 'ur_shamshad_khan',
    name: 'الشيخ شمشاد علي خان (أردو)',
    source: 'islamic_network',
    folder: 'ur.khan',
    editionId: 'ur.khan',
    bitrate: 64,
    aliases: ['شمشاد علي خان', 'shamshad ali khan', 'urdu'],
  },
  {
    id: 'ru_kuliev',
    name: 'إلمير كولييف (روسي)',
    source: 'islamic_network',
    folder: 'ru.kuliev-audio',
    editionId: 'ru.kuliev-audio',
    bitrate: 128,
    aliases: ['إلمير كولييف', 'elmir kuliev', 'kuliev'],
  },
  {
    id: 'zh_chinese',
    name: 'القراءة بالترجمة الصينية',
    source: 'islamic_network',
    folder: 'zh.chinese',
    editionId: 'zh.chinese',
    bitrate: 128,
    aliases: ['الترجمة الصينية', 'chinese'],
  },
];

// Helper to create MP3Quran ayah-timed entries cleanly
function mp3r(
  id: string,
  mp3quranReadId: number,
  name: string,
  folderUrl: string,
  aliases: string[] = []
): QuranReciterMeta {
  return {
    id,
    name,
    source: 'mp3quran',
    folder: `mp3quran_${mp3quranReadId}`,
    mp3quranReadId,
    folderUrl,
    aliases,
  };
}

// Comprehensive worldwide reciters & Qira'at from MP3Quran Ayah-Timing catalog (not duplicated in EveryAyah)
export const MP3QURAN_WORLD_RECITERS: QuranReciterMeta[] = [
  mp3r('idrees_abkar', 12, 'الشيخ إدريس أبكر', 'https://cdn.mp3quran.net/audio/idrees-abkar/r1/', [
    'إدريس أبكر',
    'ادريس ابكر',
    'أبكر',
    'ابكر',
    'idrees abkar',
    'idris abkar',
  ]),
  mp3r('khalid_aljalil', 20, 'الشيخ خالد الجليل', 'https://cdn.mp3quran.net/audio/khalid-jalil/r1/', [
    'خالد الجليل',
    'الجليل',
    'خالد جليل',
    'khalid al jalil',
    'khaled al jaleel',
  ]),
  mp3r('bandar_baleela', 217, 'الشيخ بندر بليلة', 'https://cdn.mp3quran.net/audio/bandar-baleela/r1/', [
    'بندر بليلة',
    'بندر بليله',
    'بليلة',
    'bandar baleela',
    'baleelah',
  ]),
  mp3r('wadee_alyamani', 219, 'الشيخ وديع اليمني', 'https://cdn.mp3quran.net/audio/wadee-yamani/r1/', [
    'وديع اليمني',
    'اليمني',
    'وديع حمادي اليمني',
    'wadee al yamani',
    'wadih al yamani',
  ]),
  mp3r('raad_alkurdi', 221, 'الشيخ رعد محمد الكردي', 'https://cdn.mp3quran.net/audio/raad-kurdi/r1/', [
    'رعد محمد الكردي',
    'رعد الكردي',
    'الكردي',
    'raad al kurdi',
    'kurdi',
  ]),
  mp3r('mansour_alsalimi', 245, 'الشيخ منصور السالمي', 'https://cdn.mp3quran.net/audio/mansour-salimi/r1/', [
    'منصور السالمي',
    'السالمي',
    'mansour al salimi',
    'salimi',
  ]),
  mp3r('alzain_mohammed', 13, 'الشيخ الزين محمد أحمد (السودان)', 'https://cdn.mp3quran.net/audio/zain-ahmad/r1/', [
    'الزين محمد أحمد',
    'الزين محمد احمد',
    'الزين',
    'الشيخ الزين',
    'al zain mohammed',
  ]),
  mp3r('abdulrahman_aloosi', 225, 'الشيخ عبدالرحمن العوسي', 'https://cdn.mp3quran.net/audio/abdulrahman-oosi/r1/', [
    'عبدالرحمن العوسي',
    'عبد الرحمن العوسي',
    'العوسي',
    'abdulrahman al ossi',
    'al oosi',
  ]),
  mp3r('ahmad_alnufais', 259, 'الشيخ أحمد النفيس', 'https://cdn.mp3quran.net/audio/ahmad-nufais/r1/', [
    'أحمد النفيس',
    'احمد النفيس',
    'النفيس',
    'ahmad al nufais',
  ]),
  mp3r('omar_alkazabri', 80, 'الشيخ عمر القزابري (برواية ورش - المغرب)', 'https://cdn.mp3quran.net/audio/omar-kazabri/r1/', [
    'عمر القزابري',
    'القزابري',
    'omar al kazabri',
  ]),
  mp3r('laayoun_elkouchi', 16, 'الشيخ العيون الكوشي (برواية ورش - المغرب)', 'https://cdn.mp3quran.net/audio/laayoun-kouchi/r1/', [
    'العيون الكوشي',
    'الكوشي',
    'laayoun el kouchi',
  ]),
  mp3r('tawfeeq_assayegh', 17, 'الشيخ توفيق الصايغ', 'https://cdn.mp3quran.net/audio/tawfeeq-sayegh/r1/', [
    'توفيق الصايغ',
    'الصايغ',
    'tawfeeq as sayegh',
  ]),
  mp3r('haitham_aldukhain', 273, 'الشيخ هيثم الدخين', 'https://cdn.mp3quran.net/audio/haitham-dukhain/r1/', [
    'هيثم الدخين',
    'الدخين',
    'haitham al dukhain',
  ]),
  mp3r('abdulwali_alarkani', 72, 'الشيخ عبدالولي الأركاني', 'https://cdn.mp3quran.net/audio/abdulwali-arkani/r1/', [
    'عبدالولي الأركاني',
    'عبد الولي الأركاني',
    'الأركاني',
    'الاركاني',
    'abdulwali al arkani',
  ]),
  mp3r('abdullah_albuaijan', 58, 'الشيخ عبدالله البعيجان', 'https://cdn.mp3quran.net/audio/abdullah-buaijan/r1/', [
    'عبدالله البعيجان',
    'عبد الله البعيجان',
    'البعيجان',
    'abdullah al buaijan',
  ]),
  mp3r('ahmad_talib_humaid', 137, 'الشيخ أحمد طالب بن حميد', 'https://cdn.mp3quran.net/audio/ahmad-humaid/r1/', [
    'أحمد طالب بن حميد',
    'احمد طالب بن حميد',
    'بن حميد',
    'ahmad bin humaid',
  ]),
  mp3r('abdulbari_thubaiti', 49, 'الشيخ عبدالبارئ الثبيتي', 'https://cdn.mp3quran.net/audio/abdulbari-thubaiti/r1/', [
    'عبدالبارئ الثبيتي',
    'عبد البارئ الثبيتي',
    'الثبيتي',
    'thubaiti',
  ]),
  mp3r('abdullah_khayyat', 61, 'الشيخ عبدالله خياط', 'https://cdn.mp3quran.net/audio/abdullah-khayyat/r1/', [
    'عبدالله خياط',
    'عبد الله خياط',
    'خياط',
  ]),
  mp3r('abdulrasheed_sufi_hafs', 258, 'الشيخ عبدالرشيد صوفي (حفص)', 'https://cdn.mp3quran.net/audio/abdulrasheed-sufi/r3/', [
    'عبدالرشيد صوفي',
    'عبد الرشيد صوفي',
    'صوفي',
    'abdulrasheed sufi',
  ]),
  mp3r('abdulrasheed_sufi_susi', 65, 'الشيخ عبدالرشيد صوفي (برواية السوسي)', 'https://cdn.mp3quran.net/audio/abdulrasheed-sufi/r2/', [
    'عبدالرشيد صوفي السوسي',
    'السوسي عبدالرشيد صوفي',
  ]),
  mp3r('dokali_muhammad_alim', 208, 'الشيخ الدوكالي محمد العالم (قالون - ليبيا)', 'https://cdn.mp3quran.net/audio/dokali-alim/r1/', [
    'الدوكالي محمد العالم',
    'الدوكالي',
    'محمد العالم الدوكالي',
    'dokali',
  ]),
  mp3r('khalid_abdulkafi', 22, 'الشيخ خالد عبدالكافي', 'https://cdn.mp3quran.net/audio/khalid-abdulkafi/r1/', [
    'خالد عبدالكافي',
    'عبدالكافي',
  ]),
  mp3r('adel_rayyan', 48, 'الشيخ عادل ريان', 'https://cdn.mp3quran.net/audio/adel-rayyan/r1/', [
    'عادل ريان',
    'ريان',
    'adel rayyan',
  ]),
  mp3r('salah_alhashim', 44, 'الشيخ صلاح الهاشم', 'https://cdn.mp3quran.net/audio/salah-hashim/r1/', [
    'صلاح الهاشم',
    'الهاشم',
    'salah al hashem',
  ]),
  mp3r('abdullah_alkhalaf', 244, 'الشيخ عبدالله الخلف', 'https://cdn.mp3quran.net/audio/abdullah-khalaf/r1/', [
    'عبدالله الخلف',
    'الخلف',
  ]),
  mp3r('abdullah_almousa', 243, 'الشيخ عبدالله الموسى', 'https://cdn.mp3quran.net/audio/abdullah-mousa/r1/', [
    'عبدالله الموسى',
    'الموسى',
  ]),
  mp3r('majed_alzamil', 139, 'الشيخ ماجد الزامل', 'https://cdn.mp3quran.net/audio/majed-zamil/r1/', [
    'ماجد الزامل',
    'الزامل',
  ]),
  mp3r('khalid_almohanna', 159, 'الشيخ خالد المهنا', 'https://cdn.mp3quran.net/audio/khalid-mohanna/r1/', [
    'خالد المهنا',
    'المهنا',
  ]),
  mp3r('abdulrahman_almajed', 236, 'الشيخ عبدالرحمن الماجد', 'https://cdn.mp3quran.net/audio/abdulrahman-majed/r1/', [
    'عبدالرحمن الماجد',
    'الماجد',
  ]),
  mp3r('abdulaziz_alahmad', 55, 'الشيخ عبدالعزيز الأحمد', 'https://cdn.mp3quran.net/audio/abdulaziz-ahmad/r1/', [
    'عبدالعزيز الأحمد',
    'عبد العزيز الأحمد',
  ]),
  mp3r('abdulaziz_alzahrani', 56, 'الشيخ عبدالعزيز الزهراني', 'https://cdn.mp3quran.net/audio/abdulaziz-zahrani/r1/', [
    'عبدالعزيز الزهراني',
    'الزهراني',
  ]),
  mp3r('abdulaziz_alturki', 282, 'الشيخ عبدالعزيز التركي', 'https://cdn.mp3quran.net/audio/abdulaziz-turki/r1/', [
    'عبدالعزيز التركي',
    'التركي',
  ]),
  mp3r('abdulwadood_haneef', 71, 'الشيخ عبدالودود حنيف', 'https://cdn.mp3quran.net/audio/abdulwadood-haneef/r1/', [
    'عبدالودود حنيف',
    'حنيف',
  ]),
  mp3r('abdulhadi_kanakeri', 70, 'الشيخ عبدالهادي أحمد كناكري', 'https://cdn.mp3quran.net/audio/abdulhadi-kanakeri/r1/', [
    'عبدالهادي كناكري',
    'عبدالهادي أحمد كناكري',
    'كناكري',
  ]),
  mp3r('abdulmohsen_alobaikan', 69, 'الشيخ عبدالمحسن العبيكان', 'https://cdn.mp3quran.net/audio/abdulmohsen-obaikan/r1/', [
    'عبدالمحسن العبيكان',
    'العبيكان',
  ]),
  mp3r('abdulmohsen_alharthi', 66, 'الشيخ عبدالمحسن الحارثي', 'https://cdn.mp3quran.net/audio/abdulmohsen-harthi/r1/', [
    'عبدالمحسن الحارثي',
    'الحارثي',
  ]),
  mp3r('abdulbari_muhammad', 50, 'الشيخ عبدالبارئ محمد', 'https://cdn.mp3quran.net/audio/abdulbari-muhammad/r1/', [
    'عبدالبارئ محمد',
  ]),
  mp3r('shirzad_taher', 38, 'الشيخ شيرزاد عبدالرحمن طاهر', 'https://cdn.mp3quran.net/audio/shirzad-taher/r1/', [
    'شيرزاد عبدالرحمن طاهر',
    'شيرزاد طاهر',
    'شيرزاد',
  ]),
  mp3r('peshawa_kurdi', 268, 'الشيخ بيشه وا قادر الكردي', 'https://cdn.mp3quran.net/audio/peshawa-kurdi/r1/', [
    'بيشه وا قادر الكردي',
    'بيشه وا',
    'قادر الكردي',
  ]),
  mp3r('hassan_saleh', 299, 'الشيخ حسن صالح', 'https://cdn.mp3quran.net/audio/hassan-saleh/r1/', [
    'حسن صالح',
    'hassan saleh',
  ]),
  mp3r('ahmad_masarawi', 289, 'الشيخ أحمد عيسى المعصراوي', 'https://cdn.mp3quran.net/audio/ahmad-masarawi/r1/', [
    'أحمد عيسى المعصراوي',
    'المعصراوي',
    'أحمد المعصراوي',
  ]),
  mp3r('ahmad_shaheen', 256, 'الشيخ أحمد خليل شاهين', 'https://cdn.mp3quran.net/audio/ahmad-shaheen/r1/', [
    'أحمد خليل شاهين',
    'أحمد شاهين',
  ]),
  mp3r('ahmad_deeban', 265, 'الشيخ أحمد ديبان', 'https://cdn.mp3quran.net/audio/ahmad-deeban/r1/', [
    'أحمد ديبان',
    'ديبان',
  ]),
  mp3r('ahmad_hawashi', 6, 'الشيخ أحمد الحواشي', 'https://cdn.mp3quran.net/audio/ahmad-hawashi/r1/', [
    'أحمد الحواشي',
    'الحواشي',
  ]),
  mp3r('ahmad_saber', 8, 'الشيخ أحمد صابر', 'https://cdn.mp3quran.net/audio/ahmad-saber/r1/', ['أحمد صابر']),
  mp3r('ahmad_tarabulsi', 201, 'الشيخ أحمد الطرابلسي', 'https://cdn.mp3quran.net/audio/ahmad-tarabulsi/r2/', [
    'أحمد الطرابلسي',
    'الطرابلسي',
  ]),
  mp3r('ahmad_amer', 203, 'الشيخ أحمد عامر', 'https://cdn.mp3quran.net/audio/ahmad-amer/r1/', ['أحمد عامر']),
  mp3r('ibrahim_asiri', 3, 'الشيخ إبراهيم العسيري', 'https://cdn.mp3quran.net/audio/ibrahim-asiri/r1/', [
    'إبراهيم العسيري',
    'العسيري',
  ]),
  mp3r('ibrahim_dosari_hafs', 232, 'الشيخ إبراهيم الدوسري (حفص)', 'https://cdn.mp3quran.net/audio/ibrahim-dosari/r2/', [
    'إبراهيم الدوسري',
    'ابراهيم الدوسري',
  ]),
  mp3r('dawood_hamza', 25, 'الشيخ داود حمزة', 'https://cdn.mp3quran.net/audio/dawood-hamza/r1/', ['داود حمزة']),
  mp3r('zaki_daghistani', 33, 'الشيخ زكي داغستاني', 'https://cdn.mp3quran.net/audio/zaki-daghistani/r1/', [
    'زكي داغستاني',
    'داغستاني',
  ]),
  mp3r('saber_abdulhakam', 39, 'الشيخ صابر عبدالحكم', 'https://cdn.mp3quran.net/audio/saber-abdulhakam/r1/', [
    'صابر عبدالحكم',
    'عبدالحكم',
  ]),
  mp3r('saleh_alsahood', 40, 'الشيخ صالح الصاهود', 'https://cdn.mp3quran.net/audio/saleh-sahood/r1/', [
    'صالح الصاهود',
    'الصاهود',
  ]),
  mp3r('saleh_alhabdan', 42, 'الشيخ صالح الهبدان', 'https://cdn.mp3quran.net/audio/saleh-habdan/r1/', [
    'صالح الهبدان',
    'الهبدان',
  ]),
  mp3r('saleh_alshamrani', 300, 'الشيخ صالح الشمراني', 'https://cdn.mp3quran.net/audio/saleh-shamrani/r1/', [
    'صالح الشمراني',
    'الشمراني',
  ]),
  mp3r('imad_hafez', 78, 'الشيخ عماد زهير حافظ', 'https://cdn.mp3quran.net/audio/imad-hafez/r1/', [
    'عماد زهير حافظ',
    'عماد حافظ',
  ]),
  mp3r('neama_alhassan', 88, 'الشيخ نعمة الحسان', 'https://cdn.mp3quran.net/audio/neama-hassan/r1/', [
    'نعمة الحسان',
    'الحسان',
  ]),
  mp3r('muhammad_salih_shah', 110, 'الشيخ محمد صالح عالم شاه', 'https://cdn.mp3quran.net/audio/muhammad-shah/r1/', [
    'محمد صالح عالم شاه',
    'عالم شاه',
  ]),
  mp3r('muhammad_saayed', 134, 'الشيخ محمد سايد (برواية ورش)', 'https://cdn.mp3quran.net/audio/muhammad-saayed/r1/', [
    'محمد سايد',
  ]),
  mp3r('abdulrahman_suwayid', 135, 'الشيخ عبدالرحمن السويد', 'https://cdn.mp3quran.net/audio/abdulrahman-suwayid/r1/', [
    'عبدالرحمن السويد',
    'السويد',
  ]),
  mp3r('jamaan_alosaimi', 181, 'الشيخ جمعان العصيمي', 'https://cdn.mp3quran.net/audio/jamaan-osaimi/r1/', [
    'جمعان العصيمي',
    'العصيمي',
  ]),
  mp3r('yousef_nooh_ahmad', 193, 'الشيخ يوسف بن نوح أحمد', 'https://cdn.mp3quran.net/audio/yousef-ahmad/r1/', [
    'يوسف بن نوح أحمد',
    'يوسف نوح',
  ]),
  mp3r('muhammad_rashad_shareef', 198, 'الشيخ محمد رشاد الشريف', 'https://cdn.mp3quran.net/audio/muhammad-shareef/r1/', [
    'محمد رشاد الشريف',
    'رشاد الشريف',
  ]),
  mp3r('muhammad_khalil_qari', 229, 'الشيخ محمد خليل القارئ', 'https://cdn.mp3quran.net/audio/muhammad-khalil/r1/', [
    'محمد خليل القارئ',
  ]),
  mp3r('muhammad_albukhait', 250, 'الشيخ محمد البخيت', 'https://cdn.mp3quran.net/audio/muhammad-bukhait/r1/', [
    'محمد البخيت',
    'البخيت',
  ]),
  mp3r('muhammad_burhaji', 340, 'الشيخ محمد برهجي', 'https://cdn.mp3quran.net/audio/muhammad-burhaji/r1/', [
    'محمد برهجي',
    'برهجي',
  ]),
  mp3r('sayed_ahmad_hashemi', 294, 'الشيخ سيد أحمد هاشمي', 'https://cdn.mp3quran.net/audio/sayed-hashemi/r1/', [
    'سيد أحمد هاشمي',
    'هاشمي',
  ]),
  mp3r('khalid_karim_mohammadi', 295, 'الشيخ خالد كريم محمدي', 'https://cdn.mp3quran.net/audio/khalid-mohammadi/r1/', [
    'خالد كريم محمدي',
  ]),
  mp3r('okasha_kameny', 296, 'الشيخ عكاشة كميني (برواية البزي)', 'https://cdn.mp3quran.net/audio/okasha-kameny/r2/', [
    'عكاشة كميني',
    'كميني',
    'okasha kameny',
  ]),
  mp3r('issa_sanankoua', 303, 'الشيخ عيسى عمر سناكو (مالي)', 'https://cdn.mp3quran.net/audio/issa-sanankoua/r1/', [
    'عيسى عمر سناكو',
    'سناكو',
  ]),
  mp3r('anas_alemadi', 314, 'الشيخ أنس العمادي', 'https://cdn.mp3quran.net/audio/anas-emadi/r1/', [
    'أنس العمادي',
    'العمادي',
  ]),
  mp3r('hassan_daghriri', 10905, 'الشيخ حسن الدغريري', 'https://cdn.mp3quran.net/audio/hassan-daghriri/r1/', [
    'حسن الدغريري',
    'الدغريري',
  ]),
  mp3r('husary_warsh', 120, 'الشيخ محمود خليل الحصري (برواية ورش)', 'https://cdn.mp3quran.net/audio/mahmoud-husary/r3/', [
    'الحصري ورش',
    'محمود خليل الحصري ورش',
  ]),
  mp3r('husary_duri', 269, 'الشيخ محمود خليل الحصري (برواية الدوري)', 'https://cdn.mp3quran.net/audio/mahmoud-husary/r4/', [
    'الحصري الدوري',
    'محمود خليل الحصري الدوري',
  ]),
  mp3r('husary_qaloon', 270, 'الشيخ محمود خليل الحصري (برواية قالون)', 'https://cdn.mp3quran.net/audio/mahmoud-husary/r5/', [
    'الحصري قالون',
    'محمود خليل الحصري قالون',
  ]),
  mp3r('hudhaify_qaloon', 75, 'الشيخ علي الحذيفي (برواية قالون)', 'https://cdn.mp3quran.net/audio/ali-hudhaifi/r2/', [
    'الحذيفي قالون',
    'علي الحذيفي قالون',
  ]),
  mp3r('hudhaify_shubah', 305, 'الشيخ علي الحذيفي (برواية شعبة)', 'https://cdn.mp3quran.net/audio/ali-hudhaifi/r3/', [
    'الحذيفي شعبة',
    'علي الحذيفي شعبة',
  ]),
];

// Unified default catalog (128+ curated verified reciters spanning the entire Muslim world & international editions)
export const QURAN_RECITERS: QuranReciterMeta[] = [
  ...EVERYAYAH_RECITERS,
  ...MP3QURAN_WORLD_RECITERS,
  ...INTERNATIONAL_CDN_RECITERS,
];

let syncedWorldReciters: QuranReciterMeta[] = [];
let lastWorldSyncAt = 0;
let worldSyncPromise: Promise<void> | null = null;

export function getAllQuranReciters(): QuranReciterMeta[] {
  if (syncedWorldReciters.length === 0) return QURAN_RECITERS;
  return [...QURAN_RECITERS, ...syncedWorldReciters];
}

export async function ensureWorldRecitersLoaded(): Promise<void> {
  const now = Date.now();
  if (now - lastWorldSyncAt < 6 * 60 * 60 * 1000 && lastWorldSyncAt > 0) {
    return;
  }
  if (worldSyncPromise) {
    await worldSyncPromise;
    return;
  }
  worldSyncPromise = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetch('https://www.mp3quran.net/api/v3/ayat_timing/reads', {
        signal: controller.signal,
      });
      if (!res.ok) return;
      const list = (await res.json()) as Array<{
        id?: number;
        name?: string;
        rewaya?: string;
        folder_url?: string;
      }>;
      if (!Array.isArray(list)) return;

      const knownReadIds = new Set(
        QURAN_RECITERS.filter((r) => typeof r.mp3quranReadId === 'number').map((r) => r.mp3quranReadId!)
      );
      const knownNormNames = new Set(
        QURAN_RECITERS.map((r) => normalizeReciterText(r.name.replace(/\([^)]*\)/g, '')))
      );

      const extras: QuranReciterMeta[] = [];
      for (const item of list) {
        if (!item?.id || !item?.name || !item?.folder_url) continue;
        if (knownReadIds.has(item.id)) continue;
        const cleanName = item.name.trim();
        const rewaya = (item.rewaya || '').trim();
        const isHafs = !rewaya || rewaya.includes('حفص');
        const normShort = normalizeReciterText(cleanName);
        if (isHafs && knownNormNames.has(normShort)) continue;

        const displayName =
          rewaya && !isHafs
            ? `${cleanName.startsWith('الشيخ') ? cleanName : `الشيخ ${cleanName}`} (${rewaya})`
            : cleanName.startsWith('الشيخ')
            ? cleanName
            : `الشيخ ${cleanName}`;
        extras.push(
          mp3r(`mp3q_${item.id}`, item.id, displayName, item.folder_url, [
            cleanName,
            rewaya ? `${cleanName} ${rewaya}` : cleanName,
          ])
        );
      }
      syncedWorldReciters = extras;
      lastWorldSyncAt = Date.now();
    } catch {
      // Fall back seamlessly to comprehensive static catalog
    } finally {
      clearTimeout(timer);
      worldSyncPromise = null;
    }
  })();
  await worldSyncPromise;
}

export const QURAN_SURAHS: QuranSurahMeta[] = [
  { number: 1, name: 'الفاتحة', ayahCount: 7 },
  { number: 2, name: 'البقرة', ayahCount: 286 },
  { number: 3, name: 'آل عمران', ayahCount: 200 },
  { number: 4, name: 'النساء', ayahCount: 176 },
  { number: 5, name: 'المائدة', ayahCount: 120 },
  { number: 6, name: 'الأنعام', ayahCount: 165 },
  { number: 7, name: 'الأعراف', ayahCount: 206 },
  { number: 8, name: 'الأنفال', ayahCount: 75 },
  { number: 9, name: 'التوبة', ayahCount: 129 },
  { number: 10, name: 'يونس', ayahCount: 109 },
  { number: 11, name: 'هود', ayahCount: 123 },
  { number: 12, name: 'يوسف', ayahCount: 111 },
  { number: 13, name: 'الرعد', ayahCount: 43 },
  { number: 14, name: 'إبراهيم', ayahCount: 52 },
  { number: 15, name: 'الحجر', ayahCount: 99 },
  { number: 16, name: 'النحل', ayahCount: 128 },
  { number: 17, name: 'الإسراء', ayahCount: 111 },
  { number: 18, name: 'الكهف', ayahCount: 110 },
  { number: 19, name: 'مريم', ayahCount: 98 },
  { number: 20, name: 'طه', ayahCount: 135 },
  { number: 21, name: 'الأنبياء', ayahCount: 112 },
  { number: 22, name: 'الحج', ayahCount: 78 },
  { number: 23, name: 'المؤمنون', ayahCount: 118 },
  { number: 24, name: 'النور', ayahCount: 64 },
  { number: 25, name: 'الفرقان', ayahCount: 77 },
  { number: 26, name: 'الشعراء', ayahCount: 227 },
  { number: 27, name: 'النمل', ayahCount: 93 },
  { number: 28, name: 'القصص', ayahCount: 88 },
  { number: 29, name: 'العنكبوت', ayahCount: 69 },
  { number: 30, name: 'الروم', ayahCount: 60 },
  { number: 31, name: 'لقمان', ayahCount: 34 },
  { number: 32, name: 'السجدة', ayahCount: 30 },
  { number: 33, name: 'الأحزاب', ayahCount: 73 },
  { number: 34, name: 'سبأ', ayahCount: 54 },
  { number: 35, name: 'فاطر', ayahCount: 45 },
  { number: 36, name: 'يس', ayahCount: 83 },
  { number: 37, name: 'الصافات', ayahCount: 182 },
  { number: 38, name: 'ص', ayahCount: 88 },
  { number: 39, name: 'الزمر', ayahCount: 75 },
  { number: 40, name: 'غافر', ayahCount: 85 },
  { number: 41, name: 'فصلت', ayahCount: 54 },
  { number: 42, name: 'الشورى', ayahCount: 53 },
  { number: 43, name: 'الزخرف', ayahCount: 89 },
  { number: 44, name: 'الدخان', ayahCount: 59 },
  { number: 45, name: 'الجاثية', ayahCount: 37 },
  { number: 46, name: 'الأحقاف', ayahCount: 35 },
  { number: 47, name: 'محمد', ayahCount: 38 },
  { number: 48, name: 'الفتح', ayahCount: 29 },
  { number: 49, name: 'الحجرات', ayahCount: 18 },
  { number: 50, name: 'ق', ayahCount: 45 },
  { number: 51, name: 'الذاريات', ayahCount: 60 },
  { number: 52, name: 'الطور', ayahCount: 49 },
  { number: 53, name: 'النجم', ayahCount: 62 },
  { number: 54, name: 'القمر', ayahCount: 55 },
  { number: 55, name: 'الرحمن', ayahCount: 78 },
  { number: 56, name: 'الواقعة', ayahCount: 96 },
  { number: 57, name: 'الحديد', ayahCount: 29 },
  { number: 58, name: 'المجادلة', ayahCount: 22 },
  { number: 59, name: 'الحشر', ayahCount: 24 },
  { number: 60, name: 'الممتحنة', ayahCount: 13 },
  { number: 61, name: 'الصف', ayahCount: 14 },
  { number: 62, name: 'الجمعة', ayahCount: 11 },
  { number: 63, name: 'المنافقون', ayahCount: 11 },
  { number: 64, name: 'التغابن', ayahCount: 18 },
  { number: 65, name: 'الطلاق', ayahCount: 12 },
  { number: 66, name: 'التحريم', ayahCount: 12 },
  { number: 67, name: 'الملك', ayahCount: 30 },
  { number: 68, name: 'القلم', ayahCount: 52 },
  { number: 69, name: 'الحاقة', ayahCount: 52 },
  { number: 70, name: 'المعارج', ayahCount: 44 },
  { number: 71, name: 'نوح', ayahCount: 28 },
  { number: 72, name: 'الجن', ayahCount: 28 },
  { number: 73, name: 'المزمل', ayahCount: 20 },
  { number: 74, name: 'المدثر', ayahCount: 56 },
  { number: 75, name: 'القيامة', ayahCount: 40 },
  { number: 76, name: 'الإنسان', ayahCount: 31 },
  { number: 77, name: 'المرسلات', ayahCount: 50 },
  { number: 78, name: 'النبأ', ayahCount: 40 },
  { number: 79, name: 'النازعات', ayahCount: 46 },
  { number: 80, name: 'عبس', ayahCount: 42 },
  { number: 81, name: 'التكوير', ayahCount: 29 },
  { number: 82, name: 'الانفطار', ayahCount: 19 },
  { number: 83, name: 'المطففين', ayahCount: 36 },
  { number: 84, name: 'الانشقاق', ayahCount: 25 },
  { number: 85, name: 'البروج', ayahCount: 22 },
  { number: 86, name: 'الطارق', ayahCount: 17 },
  { number: 87, name: 'الأعلى', ayahCount: 19 },
  { number: 88, name: 'الغاشية', ayahCount: 26 },
  { number: 89, name: 'الفجر', ayahCount: 30 },
  { number: 90, name: 'البلد', ayahCount: 20 },
  { number: 91, name: 'الشمس', ayahCount: 15 },
  { number: 92, name: 'الليل', ayahCount: 21 },
  { number: 93, name: 'الضحى', ayahCount: 11 },
  { number: 94, name: 'الشرح', ayahCount: 8 },
  { number: 95, name: 'التين', ayahCount: 8 },
  { number: 96, name: 'العلق', ayahCount: 19 },
  { number: 97, name: 'القدر', ayahCount: 5 },
  { number: 98, name: 'البينة', ayahCount: 8 },
  { number: 99, name: 'الزلزلة', ayahCount: 8 },
  { number: 100, name: 'العاديات', ayahCount: 11 },
  { number: 101, name: 'القارعة', ayahCount: 11 },
  { number: 102, name: 'التكاثر', ayahCount: 8 },
  { number: 103, name: 'العصر', ayahCount: 3 },
  { number: 104, name: 'الهمزة', ayahCount: 9 },
  { number: 105, name: 'الفيل', ayahCount: 5 },
  { number: 106, name: 'قريش', ayahCount: 4 },
  { number: 107, name: 'الماعون', ayahCount: 7 },
  { number: 108, name: 'الكوثر', ayahCount: 3 },
  { number: 109, name: 'الكافرون', ayahCount: 6 },
  { number: 110, name: 'النصر', ayahCount: 3 },
  { number: 111, name: 'المسد', ayahCount: 5 },
  { number: 112, name: 'الإخلاص', ayahCount: 4 },
  { number: 113, name: 'الفلق', ayahCount: 5 },
  { number: 114, name: 'الناس', ayahCount: 6 },
];

const SURAH_START_GLOBAL_AYAH: number[] = (() => {
  const starts: number[] = [];
  let acc = 1;
  for (const s of QURAN_SURAHS) {
    starts[s.number] = acc;
    acc += s.ayahCount;
  }
  return starts;
})();

export function toGlobalAyahNumber(surahNumber: number, ayahNumber: number): number {
  const base = SURAH_START_GLOBAL_AYAH[surahNumber] || 1;
  return base + Math.max(0, ayahNumber - 1);
}

const surahTextCache = new Map<number, string[]>();
const mp3QuranTimingCache = new Map<string, Map<number, { startTimeMs: number; endTimeMs: number }>>();

async function fetchSurahAyahTexts(surahNumber: number): Promise<string[] | null> {
  const cached = surahTextCache.get(surahNumber);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1600);
  try {
    const res = await fetch(`https://api.alquran.cloud/v1/surah/${surahNumber}/quran-uthmani`, {
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: { ayahs?: Array<{ numberInSurah?: number; text?: string }> };
    };
    const ayahs = json?.data?.ayahs;
    if (!Array.isArray(ayahs) || ayahs.length === 0) return null;
    const arr = ayahs.map((a) => String(a.text || '').trim());
    if (surahTextCache.size >= 50) {
      const oldestKey = surahTextCache.keys().next().value;
      if (oldestKey !== undefined) surahTextCache.delete(oldestKey);
    }
    surahTextCache.set(surahNumber, arr);
    return arr;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchMp3QuranAyahTimings(
  surahNumber: number,
  readId: number
): Promise<Map<number, { startTimeMs: number; endTimeMs: number }> | null> {
  const key = `${readId}:${surahNumber}`;
  const cached = mp3QuranTimingCache.get(key);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2400);
  try {
    const res = await fetch(`https://www.mp3quran.net/api/v3/ayat_timing?surah=${surahNumber}&read=${readId}`, {
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{ ayah?: number; start_time?: number; end_time?: number }>;
    if (!Array.isArray(rows) || rows.length === 0) return null;

    const map = new Map<number, { startTimeMs: number; endTimeMs: number }>();
    for (const row of rows) {
      const ayahNum = Number(row.ayah);
      const startTimeMs = Number(row.start_time);
      const endTimeMs = Number(row.end_time);
      if (
        Number.isInteger(ayahNum) &&
        ayahNum >= 1 &&
        Number.isFinite(startTimeMs) &&
        Number.isFinite(endTimeMs) &&
        endTimeMs > startTimeMs
      ) {
        map.set(ayahNum, { startTimeMs, endTimeMs });
      }
    }
    if (map.size === 0) return null;
    if (mp3QuranTimingCache.size >= 250) {
      const oldestKey = mp3QuranTimingCache.keys().next().value;
      if (oldestKey !== undefined) mp3QuranTimingCache.delete(oldestKey);
    }
    mp3QuranTimingCache.set(key, map);
    return map;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function normalizeReciterText(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // strip tashkeel & tatweel
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[()[\].,_-]/g, ' ')
    .replace(
      /\b(?:فضيله|فضيلة|الشيخ|شيخ|القارئ|قارئ|بصوت|صوت|تلاوه|تلاوة|الدكتور|دكتور|بروايه|برواية|روايه|رواية)\b/g,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
}

export function pickRandomReciter(options?: {
  arabicOnly?: boolean;
  directAyahOnly?: boolean;
  excludeIds?: Set<string>;
}): QuranReciterMeta {
  const all = getAllQuranReciters();
  let pool = all.filter((r) => {
    if (options?.arabicOnly && r.source === 'islamic_network') return false;
    if (options?.arabicOnly && (r.id === 'ibrahim_walk_en' || r.id === 'besim_korkut_bs')) return false;
    if (options?.directAyahOnly && r.source === 'mp3quran') return false;
    if (options?.excludeIds && options.excludeIds.has(r.id)) return false;
    return true;
  });
  if (pool.length === 0) {
    pool = EVERYAYAH_RECITERS;
  }
  return pool[crypto.randomInt(0, pool.length)];
}

export function pickRandomSurahSelection(): {
  surah: QuranSurahMeta;
  fromAyah: number;
  toAyah: number;
} {
  const surah = QURAN_SURAHS[crypto.randomInt(0, QURAN_SURAHS.length)];
  if (surah.ayahCount <= 22) {
    return { surah, fromAyah: 1, toAyah: surah.ayahCount };
  }
  const desiredCount = Math.min(surah.ayahCount, crypto.randomInt(7, 13));
  const maxStart = Math.max(1, surah.ayahCount - desiredCount + 1);
  // Slightly prefer beginning of surah or varied verses across the whole surah
  const fromAyah = crypto.randomInt(0, 3) === 0 ? 1 : crypto.randomInt(1, maxStart + 1);
  const toAyah = Math.min(surah.ayahCount, fromAyah + desiredCount - 1);
  return { surah, fromAyah, toAyah };
}

export function resolveQuranReciter(reciterQuery?: string | null): QuranReciterMeta {
  const allReciters = getAllQuranReciters();
  const defaultReciter = allReciters.find((r) => r.id === 'yasser_aldosari') || allReciters[0];
  const raw = typeof reciterQuery === 'string' ? reciterQuery.trim() : '';
  if (!raw) return defaultReciter;

  const exactById = allReciters.find((r) => r.id.toLowerCase() === raw.toLowerCase());
  if (exactById) return exactById;

  const normQuery = normalizeReciterText(raw);
  if (!normQuery) return defaultReciter;

  if (/^(?:عشوائي|مختلف|راندوم|اي شيخ|اي قارئ|علي ذوقك|على ذوقك|على زوقك|علي زوقك|random)$/.test(normQuery)) {
    return pickRandomReciter({ arabicOnly: true });
  }

  let bestReciter: QuranReciterMeta | null = null;
  let bestScore = 0;

  const queryTokens = normQuery.split(' ').filter((t) => t.length >= 2);

  for (const r of allReciters) {
    const candidates = [r.name, ...r.aliases].map(normalizeReciterText).filter(Boolean);
    for (const cand of candidates) {
      if (cand === normQuery) {
        return r;
      }
      if (cand.includes(normQuery) || normQuery.includes(cand)) {
        const sourceBonus = r.source === 'everyayah' || !r.source ? 8 : 0;
        const score = 100 + Math.min(cand.length, normQuery.length) + sourceBonus;
        if (score > bestScore) {
          bestScore = score;
          bestReciter = r;
        }
      }
    }

    if (queryTokens.length > 0) {
      const combined = candidates.join(' ');
      let matchedTokens = 0;
      for (const tok of queryTokens) {
        if (combined.includes(tok)) matchedTokens++;
      }
      if (matchedTokens > 0) {
        const sourceBonus = r.source === 'everyayah' || !r.source ? 4 : 0;
        const score = matchedTokens * 30 - (queryTokens.length - matchedTokens) * 5 + sourceBonus;
        if (score > bestScore) {
          bestScore = score;
          bestReciter = r;
        }
      }
    }
  }

  return bestReciter || defaultReciter;
}

export function getReciterAyahAudioUrl(folder: string, surahNumber: number, ayahNumber: number): string {
  const s = String(surahNumber).padStart(3, '0');
  const a = String(ayahNumber).padStart(3, '0');
  return `https://everyayah.com/data/${folder}/${s}${a}.mp3`;
}

export function getYasserDosariAyahAudioUrl(surahNumber: number, ayahNumber: number): string {
  return getReciterAyahAudioUrl('Yasser_Ad-Dussary_128kbps', surahNumber, ayahNumber);
}

function buildDirectTrackAudio(
  reciter: QuranReciterMeta,
  surahNumber: number,
  ayahNumber: number
): { audioUrl: string } {
  if (reciter.source === 'islamic_network' && reciter.editionId) {
    const globalNum = toGlobalAyahNumber(surahNumber, ayahNumber);
    const bitrate = reciter.bitrate || 128;
    return {
      audioUrl: `https://cdn.islamic.network/quran/audio/${bitrate}/${reciter.editionId}/${globalNum}.mp3`,
    };
  }
  return {
    audioUrl: getReciterAyahAudioUrl(reciter.folder, surahNumber, ayahNumber),
  };
}

function formatMultiReciterLabel(tracks: QuranRecitationTrack[]): {
  reciterId: string;
  reciterName: string;
  isMultiReciter: boolean;
} {
  const uniqueMap = new Map<string, string>();
  for (const t of tracks) {
    if (!uniqueMap.has(t.reciterId)) {
      uniqueMap.set(t.reciterId, t.reciterName);
    }
  }
  const uniqueEntries = Array.from(uniqueMap.entries());
  if (uniqueEntries.length <= 1) {
    const only = uniqueEntries[0];
    return {
      reciterId: only?.[0] || 'yasser_aldosari',
      reciterName: only?.[1] || 'الشيخ ياسر الدوسري',
      isMultiReciter: false,
    };
  }
  const shortNames = uniqueEntries
    .slice(0, 3)
    .map(([, n]) => n.replace(/^الشيخ\s+/, '').split('(')[0].trim());
  const suffix = uniqueEntries.length > 3 ? ` +${uniqueEntries.length - 3}` : '';
  const unitWord =
    uniqueEntries.length === 2 ? 'قارئين' : uniqueEntries.length <= 10 ? 'قراء' : 'قارئاً';
  return {
    reciterId: 'multi_reciters',
    reciterName: `تلاوة متنوعة (${uniqueEntries.length} ${unitWord}: ${shortNames.join(' · ')}${suffix})`,
    isMultiReciter: true,
  };
}

export async function buildQuranRecitation(params: {
  surahNumber?: number;
  fromAyah?: number;
  toAyah?: number;
  reciter?: string | null;
  reciterMode?: ReciterAssignmentMode | string | null;
  ayahReciters?: AyahReciterRule[];
  reciterList?: string[];
  randomChoice?: boolean;
  pauseMode?: RecitationPauseMode | string | null;
  pauseSeconds?: number | null;
}): Promise<QuranRecitationPayload> {
  await ensureWorldRecitersLoaded();

  const isRandomSelection = Boolean(params.randomChoice);
  let surah: QuranSurahMeta | undefined;
  let defaultStart = 1;
  let defaultEnd: number | undefined;

  if (
    isRandomSelection &&
    (!params.surahNumber || !QURAN_SURAHS.some((s) => s.number === Math.trunc(Number(params.surahNumber))))
  ) {
    const picked = pickRandomSurahSelection();
    surah = picked.surah;
    defaultStart = picked.fromAyah;
    defaultEnd = picked.toAyah;
  } else {
    const sNum = Math.trunc(Number(params.surahNumber));
    surah = QURAN_SURAHS.find((s) => s.number === sNum);
    if (!surah) {
      throw new Error('رقم السورة غير صالح (يجب أن يكون بين 1 و 114).');
    }
  }

  let start =
    params.fromAyah !== undefined && Number.isFinite(Number(params.fromAyah)) && Number(params.fromAyah) > 0
      ? Math.trunc(Number(params.fromAyah))
      : defaultStart;
  if (start < 1) start = 1;
  if (start > surah.ayahCount) start = surah.ayahCount;

  let end =
    params.toAyah !== undefined && Number.isFinite(Number(params.toAyah)) && Number(params.toAyah) > 0
      ? Math.trunc(Number(params.toAyah))
      : defaultEnd !== undefined
      ? defaultEnd
      : start === 1
      ? surah.ayahCount
      : start;
  if (end < start) end = start;
  if (end > surah.ayahCount) end = surah.ayahCount;

  const pauseMode: RecitationPauseMode = 'none';
  const pauseSeconds: number | null = null;

  const rawAssignMode = String(params.reciterMode || '').trim().toLowerCase();
  const hasAyahRules = Array.isArray(params.ayahReciters) && params.ayahReciters.length > 0;
  const hasReciterList = Array.isArray(params.reciterList) && params.reciterList.length > 1;
  const reciterMode: ReciterAssignmentMode =
    rawAssignMode === 'all_reciters'
      ? 'all_reciters'
      : rawAssignMode === 'random_per_ayah'
      ? 'random_per_ayah'
      : rawAssignMode === 'custom_per_ayah' || hasAyahRules
      ? 'custom_per_ayah'
      : rawAssignMode === 'cycle_list' || hasReciterList
      ? 'cycle_list'
      : 'single';

  // Special mode: recite the requested ayah(s) consecutively by EVERY available Arabic Quran reciter
  if (reciterMode === 'all_reciters') {
    const allReciters = getAllQuranReciters().filter(
      (r) => r.source !== 'islamic_network' && r.id !== 'ibrahim_walk_en' && r.id !== 'besim_korkut_bs'
    );

    const normalizeCoreReciterKey = (r: QuranReciterMeta): string => {
      const stripped = r.name
        .replace(/\(.*?(?:المصحف\s+المرتل|مرتل|حفص\s+عن\s+عاصم).*?\)/g, '')
        .trim();
      return normalizeReciterText(stripped) || r.id;
    };

    const dedupedReciters: QuranReciterMeta[] = [];
    const seenKeys = new Set<string>();
    const orderedSources: QuranReciterMeta[] = [
      ...allReciters.filter((r) => !r.source || r.source === 'everyayah'),
      ...allReciters.filter((r) => r.source === 'mp3quran'),
    ];
    for (const r of orderedSources) {
      const k = normalizeCoreReciterKey(r);
      if (seenKeys.has(k)) continue;
      seenKeys.add(k);
      dedupedReciters.push(r);
    }

    const ayahCount = end - start + 1;
    const maxAyahs =
      ayahCount > 1
        ? Math.max(1, Math.min(ayahCount, Math.floor(450 / Math.max(1, dedupedReciters.length))))
        : 1;
    const effectiveEnd = Math.min(end, start + maxAyahs - 1);

    const mp3ReadIds = Array.from(
      new Set(
        dedupedReciters
          .filter((r) => r.source === 'mp3quran' && typeof r.mp3quranReadId === 'number')
          .map((r) => r.mp3quranReadId!)
      )
    );

    const [ayahTexts, ...timingSettled] = await Promise.all([
      fetchSurahAyahTexts(surah.number),
      ...mp3ReadIds.map(async (readId) => ({
        readId,
        map: await fetchMp3QuranAyahTimings(surah.number, readId),
      })),
    ]);

    const timingsByReadId = new Map<number, Map<number, { startTimeMs: number; endTimeMs: number }> | null>();
    for (const res of timingSettled) {
      timingsByReadId.set(res.readId, res.map);
    }

    const tracks: QuranRecitationTrack[] = [];
    for (const reciter of dedupedReciters) {
      if (reciter.source === 'mp3quran' && reciter.mp3quranReadId && reciter.folderUrl) {
        const timingMap = timingsByReadId.get(reciter.mp3quranReadId);
        if (!timingMap) continue;
        let allHaveTiming = true;
        for (let ayah = start; ayah <= effectiveEnd; ayah++) {
          if (!timingMap.get(ayah)) {
            allHaveTiming = false;
            break;
          }
        }
        if (!allHaveTiming) continue;

        const sPad = String(surah.number).padStart(3, '0');
        const base = reciter.folderUrl.endsWith('/') ? reciter.folderUrl : `${reciter.folderUrl}/`;
        const audioUrl = `${base}${sPad}.mp3`;
        for (let ayah = start; ayah <= effectiveEnd; ayah++) {
          const timing = timingMap.get(ayah)!;
          tracks.push({
            surahNumber: surah.number,
            surahName: surah.name,
            ayahNumber: ayah,
            reciterId: reciter.id,
            reciterName: reciter.name,
            audioUrl,
            startTimeMs: timing.startTimeMs,
            endTimeMs: timing.endTimeMs,
            ayahText: ayahTexts && ayahTexts[ayah - 1] ? ayahTexts[ayah - 1] : null,
          });
        }
      } else {
        for (let ayah = start; ayah <= effectiveEnd; ayah++) {
          const { audioUrl } = buildDirectTrackAudio(reciter, surah.number, ayah);
          tracks.push({
            surahNumber: surah.number,
            surahName: surah.name,
            ayahNumber: ayah,
            reciterId: reciter.id,
            reciterName: reciter.name,
            audioUrl,
            startTimeMs: null,
            endTimeMs: null,
            ayahText: ayahTexts && ayahTexts[ayah - 1] ? ayahTexts[ayah - 1] : null,
          });
        }
      }
    }

    const summary = formatMultiReciterLabel(tracks);
    return {
      reciterId: summary.reciterId,
      reciterName: summary.reciterName,
      isMultiReciter: summary.isMultiReciter,
      isRandomSelection,
      surahNumber: surah.number,
      surahName: surah.name,
      fromAyah: start,
      toAyah: effectiveEnd,
      pauseMode,
      pauseSeconds,
      tracks,
    };
  }

  const fallbackDefaultReciter =
    typeof params.reciter === 'string' && params.reciter.trim()
      ? resolveQuranReciter(params.reciter)
      : isRandomSelection
      ? pickRandomReciter({ arabicOnly: true })
      : resolveQuranReciter(null);

  const cyclePool: QuranReciterMeta[] =
    Array.isArray(params.reciterList) && params.reciterList.length > 0
      ? params.reciterList.map((name) => resolveQuranReciter(name))
      : [];

  // Determine reciter assignment per ayah
  const perAyahReciters: Array<{ ayahNumber: number; reciter: QuranReciterMeta }> = [];
  let prevPickedId: string | null = null;

  for (let ayah = start; ayah <= end; ayah++) {
    let chosen: QuranReciterMeta = fallbackDefaultReciter;

    if (reciterMode === 'random_per_ayah') {
      const exclude = prevPickedId ? new Set([prevPickedId]) : undefined;
      // Use direct single-ayah pool for multi-ayah random shuffling so playback is instant with zero external timing calls
      chosen = pickRandomReciter({ arabicOnly: true, directAyahOnly: true, excludeIds: exclude });
      prevPickedId = chosen.id;
    } else if (reciterMode === 'custom_per_ayah' && Array.isArray(params.ayahReciters)) {
      const matchedRule = params.ayahReciters.find((rule) => {
        if (typeof rule.ayahNumber === 'number' && Math.trunc(rule.ayahNumber) === ayah) return true;
        if (
          typeof rule.fromAyah === 'number' &&
          ayah >= Math.trunc(rule.fromAyah) &&
          ayah <= Math.trunc(typeof rule.toAyah === 'number' ? rule.toAyah : rule.fromAyah)
        ) {
          return true;
        }
        return false;
      });
      if (matchedRule?.reciter) {
        chosen = resolveQuranReciter(matchedRule.reciter);
      } else if (cyclePool.length > 0) {
        chosen = cyclePool[(ayah - start) % cyclePool.length];
      }
    } else if (reciterMode === 'cycle_list' && cyclePool.length > 0) {
      chosen = cyclePool[(ayah - start) % cyclePool.length];
    }

    perAyahReciters.push({ ayahNumber: ayah, reciter: chosen });
  }

  // Prefetch ayah texts & any MP3Quran ayah timings needed in parallel
  const neededMp3QuranReadIds = Array.from(
    new Set(
      perAyahReciters
        .map((x) => x.reciter)
        .filter((r) => r.source === 'mp3quran' && typeof r.mp3quranReadId === 'number')
        .map((r) => r.mp3quranReadId!)
    )
  );

  const [ayahTexts, ...timingResults] = await Promise.all([
    fetchSurahAyahTexts(surah.number),
    ...neededMp3QuranReadIds.map(async (readId) => ({
      readId,
      map: await fetchMp3QuranAyahTimings(surah.number, readId),
    })),
  ]);

  const timingsByReadId = new Map<number, Map<number, { startTimeMs: number; endTimeMs: number }> | null>();
  for (const res of timingResults) {
    timingsByReadId.set(res.readId, res.map);
  }

  const everyAyahFallback =
    EVERYAYAH_RECITERS.find((r) => r.id === 'yasser_aldosari') || EVERYAYAH_RECITERS[0];

  const tracks: QuranRecitationTrack[] = [];
  for (const item of perAyahReciters) {
    const { ayahNumber, reciter } = item;
    let finalReciter = reciter;
    let audioUrl = '';
    let startTimeMs: number | null = null;
    let endTimeMs: number | null = null;

    if (reciter.source === 'mp3quran' && reciter.mp3quranReadId && reciter.folderUrl) {
      const timingMap = timingsByReadId.get(reciter.mp3quranReadId);
      const timing = timingMap?.get(ayahNumber);
      if (timing) {
        const sPad = String(surah.number).padStart(3, '0');
        const base = reciter.folderUrl.endsWith('/') ? reciter.folderUrl : `${reciter.folderUrl}/`;
        audioUrl = `${base}${sPad}.mp3`;
        startTimeMs = timing.startTimeMs;
        endTimeMs = timing.endTimeMs;
      } else {
        // Fallback to direct EveryAyah MP3 if timing for this specific surah/ayah is unavailable
        finalReciter = everyAyahFallback;
        audioUrl = buildDirectTrackAudio(everyAyahFallback, surah.number, ayahNumber).audioUrl;
      }
    } else {
      audioUrl = buildDirectTrackAudio(reciter, surah.number, ayahNumber).audioUrl;
    }

    tracks.push({
      surahNumber: surah.number,
      surahName: surah.name,
      ayahNumber,
      reciterId: finalReciter.id,
      reciterName: finalReciter.name,
      audioUrl,
      startTimeMs,
      endTimeMs,
      ayahText: ayahTexts && ayahTexts[ayahNumber - 1] ? ayahTexts[ayahNumber - 1] : null,
    });
  }

  const summary = formatMultiReciterLabel(tracks);

  return {
    reciterId: summary.reciterId,
    reciterName: summary.reciterName,
    isMultiReciter: summary.isMultiReciter,
    isRandomSelection,
    surahNumber: surah.number,
    surahName: surah.name,
    fromAyah: start,
    toAyah: end,
    pauseMode,
    pauseSeconds,
    tracks,
  };
}

export async function buildYasserDosariRecitation(params: {
  surahNumber: number;
  fromAyah: number;
  toAyah?: number;
}): Promise<QuranRecitationPayload> {
  return buildQuranRecitation({ ...params, reciter: 'yasser_aldosari' });
}

function normalizeArabicDigitsAndText(input: string): string {
  return String(input || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const AMBIGUOUS_NAME_SURAHS = new Set<number>([10, 11, 12, 14, 19, 20, 31, 36, 38, 47, 50, 71]);

function parseArabicNumberToken(rawToken: string | undefined, unit: string | undefined): number | null {
  const token = (rawToken || '').trim();
  const u = (unit || '').trim();
  let val: number | null = null;

  if (/^\d+$/.test(token)) {
    val = Number(token);
  } else if (token) {
    const wordsMap: Record<string, number> = {
      واحد: 1,
      واحده: 1,
      ثلاث: 3,
      ثلاثه: 3,
      تلات: 3,
      تلاته: 3,
      اربع: 4,
      اربعه: 4,
      خمس: 5,
      خمسه: 5,
      ست: 6,
      سته: 6,
      سبع: 7,
      سبعه: 7,
      ثمان: 8,
      ثماني: 8,
      ثمانيه: 8,
      تمن: 8,
      تمنيه: 8,
      تسع: 9,
      تسعه: 9,
      عشر: 10,
      عشره: 10,
      احداشر: 11,
      اتناشر: 12,
      خمستاشر: 15,
      عشرين: 20,
      ثلاثين: 30,
      تلاتين: 30,
      اربعين: 40,
      خمسين: 50,
      نصف: 30,
      نص: 30,
    };
    val = wordsMap[token] ?? null;
  }

  if (val === null && /^(?:ثانيه|ثانيه واحده)$/.test(u)) val = 1;
  if (val === null && /^(?:ثانيتين|ثنيتين)$/.test(u)) val = 2;
  if (val === null && /^دقيقه$/.test(u)) val = 60;
  if (val === null && /^دقيقتين$/.test(u)) val = 60;
  if (val === null) return null;

  if (/^(?:دقيقه|دقائق|دقايق)$/.test(u) && token !== 'نصف' && token !== 'نص') {
    val = val * 60;
  }
  return Math.min(60, Math.max(1, Math.round(val)));
}

export function parseArabicPauseInstruction(norm: string): {
  pauseMode: RecitationPauseMode;
  pauseSeconds: number | null;
  cleanedText: string;
} {
  let cleaned = norm;
  let pauseMode: RecitationPauseMode = 'none';
  let pauseSeconds: number | null = null;

  // 1. Check explicit fixed duration between ayahs
  const fixedPatterns: RegExp[] = [
    /(?:^|\s)(?:و\s*)?(?:سيب|اترك|خلي|انتظر|استني|وقف|اعمل|خصص|بفاصل|فاصل)?\s*(?:بين\s+كل\s+ايه(?:\s+(?:والتانيه|والاخري|والتاليه|واللي\s+بعدها|والتي\s+تليها))?\s*)?(?:(\d{1,2}|واحد|واحده|ثلاثه?|تلاته?|اربعه?|خمسه?|سته?|سبعه?|ثمان(?:يه)?|تمن(?:يه)?|تسعه?|عشره?|احداشر|اتناشر|خمستاشر|عشرين|ثلاثين|تلاتين|اربعين|خمسين|نصف|نص)\s+)?(ثانيتين|ثنيتين|ثانيه|ثواني|ثوان|دقيقتين|دقيقه|دقائق|دقايق)(?:\s+بين\s+كل\s+ايه(?:\s+(?:والتانيه|والاخري|والتاليه|واللي\s+بعدها|والتي\s+تليها))?)?(?:\s+(?:عشان|علشان|عشين|كي|حتي|ل)?\s*(?:الطالب\s+)?(?:يرددها|يردده|يردد|ترديد|للترديد))?/i,
    /(?:^|\s)(?:و\s*)?(?:سيب|اترك|خلي|انتظر|استني|وقف|اعمل|خصص)\s+بين\s+كل\s+ايه(?:\s+(?:والتانيه|والاخري|والتاليه|واللي\s+بعدها|والتي\s+تليها))?\s*(\d{1,2})\s*(?:ث|s)?(?:\s|$)/i,
  ];

  for (const re of fixedPatterns) {
    const m = re.exec(cleaned);
    if (m) {
      const unit = m[2] || (m[0].includes('دقيق') ? 'دقيقه' : 'ثواني');
      const sec = parseArabicNumberToken(m[1], unit);
      if (sec !== null) {
        pauseMode = 'fixed';
        pauseSeconds = sec;
        cleaned = `${cleaned.slice(0, m.index)} ${cleaned.slice(m.index + m[0].length)}`.replace(/\s+/g, ' ').trim();
        break;
      }
    }
  }

  // 2. Check auto ayah repetition duration ("سيب الوقت اللي الآية محتجاه عشان الطالب يرددها")
  if (pauseMode === 'none') {
    const betweenAyahOpt =
      '(?:بين\\s+كل\\s+ايه(?:\\s+(?:والتانيه|والاخري|والتاليه|واللي\\s+بعدها|والتي\\s+تليها))?\\s+)?';
    const autoPatterns: RegExp[] = [
      new RegExp(
        `(?:^|\\s)(?:و\\s*)?(?:سيب|اترك|خلي|انتظر|استني|اعمل|خصص)\\s+(?:لها\\s+|له\\s+|للطالب\\s+)?${betweenAyahOpt}(?:الوقت|الزمن|المده|المهله|الفاصل)?(?:\\s+اللي|\\s+الي|\\s+الذي)?(?:\\s+الايه|\\s+ايه)?\\s*(?:محتجاه|محتاجاه|تحتاجه|محتاجه|يحتاجه|المناسب(?:ه)?|علي\\s+قد\\s+(?:طول\\s+)?الايه|علي\\s+حسب\\s+(?:طول\\s+)?الايه|حسب\\s+طول\\s+الايه).*$`,
        'i'
      ),
      new RegExp(
        `(?:^|\\s)(?:و\\s*)?(?:سيب|اترك|خلي|انتظر|استني|اعمل|خصص)?\\s*${betweenAyahOpt}(?:الوقت|وقت|الزمن|زمن|المده|مده|مهله|الفاصل|فاصل)?\\s*${betweenAyahOpt}(?:عشان|علشان|عشين|كي|حتي|ل)?\\s*(?:الطالب\\s+)?(?:يرددها|يردده|يردد|يكررها|يكرر|ترديد|للترديد|تلقين).*$`,
        'i'
      ),
      /(?:^|\s)(?:و\s*)?(?:مع\s+)?(?:ترديد|للترديد|تلقين|الترديد)(?:\s+(?:بعد\s+كل\s+ايه|للطالب))?(?:\s|$)/i,
    ];
    for (const re of autoPatterns) {
      const m = re.exec(cleaned);
      if (m) {
        pauseMode = 'auto_ayah';
        pauseSeconds = null;
        cleaned = `${cleaned.slice(0, m.index)} ${cleaned.slice(m.index + m[0].length)}`.replace(/\s+/g, ' ').trim();
        break;
      }
    }
  }

  // 3. Strip explicit continuous / no-pause phrasing cleanly
  const noPauseRe =
    /(?:^|\s)(?:و\s*)?(?:بدون|من\s+غير)\s+(?:تقطيع|انقطاع|فاصل|فواصل|توقف|انتظار)|(?:^|\s)(?:متواصل|متواصله|متصل|متصله|علي\s+طول|ما\s+يقطعش|مش\s+عايزه\s+يقطع)(?=\s|$)/i;
  const noPauseMatch = noPauseRe.exec(cleaned);
  if (noPauseMatch) {
    if (pauseMode === 'none') {
      cleaned = `${cleaned.slice(0, noPauseMatch.index)} ${cleaned.slice(noPauseMatch.index + noPauseMatch[0].length)}`
        .replace(/\s+/g, ' ')
        .trim();
    }
  }

  return { pauseMode, pauseSeconds, cleanedText: cleaned };
}

export function tryParseDirectRecitationRequest(prompt: string): {
  surahNumber?: number;
  fromAyah?: number;
  toAyah?: number;
  reciter?: string;
  reciterMode?: ReciterAssignmentMode;
  randomChoice?: boolean;
  pauseMode: RecitationPauseMode;
  pauseSeconds: number | null;
} | null {
  const rawNorm = normalizeArabicDigitsAndText(prompt);
  if (!rawNorm || rawNorm.length > 260) return null;

  // Never intercept questions, explanations, tajweed rules, general ChatGPT prompts, or admin commands
  if (
    /[?؟]/.test(rawNorm) ||
    /(?:^|\s)(?:ما|ماذا|ماهو|ماهي|ايه\s+هو|ايه\s+هي|هل|كيف|لماذا|ليه|كم|متي|اين|تفسير|فسر|شرح|اشرح|فضل|فضائل|معني|معاني|سبب|اسباب|نزول|نزل|مكيه|مدنيه|عدد|ترتيب|معلومات|نبذه|فوائد|دروس|عبر|تلخيص|لخص|اختصر|حدثني|احكي|تحدث|تكلم|اعراب|بلاغه|قصه|قصص|تجويد|حكم|احكام|خطه|مراجعه|متشابهات|كود|برمجه|ترجم|ترجمه|اكتب|مقال|رياضيات|فيزياء|كيمياء|تاريخ|معلم|المعلمين|نقاط|حضور|غياب|ماضي|لوح|اضف|سجل|احذف|عدل|غير|اعتمد|اعدادات|تقييم|اعرض|ملخص|القراء|الشيوخ\s+المتاحين)(?:\s|$)/.test(
      rawNorm
    )
  ) {
    return null;
  }

  // If user specifies multiple specific per-ayah reciters (e.g. "آية 1 الحصري وآية 2 المنشاوي"),
  // hand over to Gemini's structured play_quran_recitation tool so it extracts the exact ayah->reciter map.
  const biSawtCount = (rawNorm.match(/(?:بصوت|للقارئ|للشيخ)/g) || []).length;
  const ayahWordCount = (rawNorm.match(/(?:^|\s)(?:الايه|ايه|الآيه)\s*\d+/g) || []).length;
  if (biSawtCount >= 2 || ayahWordCount >= 2) {
    return null;
  }

  const { pauseMode, pauseSeconds, cleanedText: rawCleaned } = parseArabicPauseInstruction(rawNorm);
  if (!rawCleaned) return null;

  if (/(?:^|\s)(?:طالب|الطلاب|الطالب)(?:\s|$)/.test(rawCleaned)) {
    return null;
  }

  // Detect "by all available reciters / all sheikhs" ("بكل الشيوخ الي عندك / بكل القراء / جميع الشيوخ")
  const allRecitersRe =
    /(?:^|\s)(?:ب?كل|جميع|كافه|بجميع)\s+(?:ال)?(?:شيوخ|قراء|مشايخ)(?:\s+(?:اللي|الي|الذي|الذين)\s+عندك|\s+(?:المتاحين|الموجودين|في\s+العالم|العالم))?(?=\s|$)/i;
  const wantsAllReciters = allRecitersRe.test(rawCleaned);
  const norm = wantsAllReciters
    ? rawCleaned.replace(allRecitersRe, ' ').replace(/\s+/g, ' ').trim()
    : rawCleaned;
  if (!norm) return null;

  const hasReciteVerb = /(?:^|\s)(?:اقرا|اقرالي|قراءه|تلاوه|اتل|شغل|شغلي|تشغيل|اسمع|اسمعني|سمعني|سمعنا|اختارلي|اختر)(?:\s|$)/.test(
    norm
  );
  const hasExplicitSurahWord = /(?:^|\s)سوره\s+/.test(norm);
  const hasSingularAyahWord = /(?:^|\s)ايه\s+/.test(norm) && !hasExplicitSurahWord;

  // Detect per-ayah random/different reciter request ("كل اية بصوت شيخ مختلف")
  const wantsRandomPerAyah =
    !wantsAllReciters &&
    (/(?:كل\s+ايه|لكل\s+ايه)\s*(?:بصوت\s+|بـ?\s*)?(?:شيخ|قارئ)\s*(?:مختلف|تاني|اخر|عشوائي|معين)?/.test(norm) ||
      /(?:شيخ|قارئ|شيوخ|قراء)\s*(?:مختلف|مختلفين|عشوائي)/.test(norm));

  // If they ask for a specific reciter per ayah by name ("كل آية بصوت شيخ معين"), let Gemini extract ayah->reciter map
  if (!wantsAllReciters && /(?:كل\s+ايه|لكل\s+ايه)/.test(norm) && !wantsRandomPerAyah) {
    return null;
  }

  // Detect random "on your taste" request ("اقرالي حاجة على ذوقك" / "راندوم" / "عشوائي")
  const wantsRandomChoice =
    /(?:علي\s+(?:ذوقك|زوقك)|من\s+اختيارك|على\s+(?:ذوقك|زوقك)|راندوم|عشوائي|عشوائيه|اي\s+سوره|اي\s+حاجه|تلاوه\s+عشوائيه|حاجه\s+(?:من\s+القران\s+)?علي\s+(?:ذوقك|زوقك)|اختار\s+انت)/.test(
      norm
    );

  // Extract single reciter if requested
  const allReciters = getAllQuranReciters();
  let reciterQuery: string | undefined;
  const biSawtMatch = /(?:بصوت|للقارئ|للشيخ|صوت)\s+(.+)$/.exec(norm);
  if (biSawtMatch?.[1] && !wantsRandomPerAyah && !wantsAllReciters) {
    const candidate = biSawtMatch[1].trim();
    if (!/^(?:شيخ\s+مختلف|قارئ\s+مختلف|عشوائي|علي\s+(?:ذوقك|زوقك))$/.test(candidate)) {
      reciterQuery = candidate;
    }
  } else if (!wantsRandomPerAyah && !wantsAllReciters) {
    for (const r of allReciters) {
      const allAliases = [r.name, ...r.aliases].map(normalizeReciterText).filter((a) => a.length >= 4);
      const found = allAliases.find((alias) => norm.includes(alias));
      if (found) {
        reciterQuery = found;
        break;
      }
    }
  }

  const assignedMode: ReciterAssignmentMode = wantsAllReciters
    ? 'all_reciters'
    : wantsRandomPerAyah
    ? 'random_per_ayah'
    : 'single';

  // Famous verse shortcuts
  if (/ايه الكرسي|الله لا اله الا هو الحي القيوم/.test(norm)) {
    return {
      surahNumber: 2,
      fromAyah: 255,
      toAyah: 255,
      reciter: reciterQuery,
      reciterMode: assignedMode,
      pauseMode,
      pauseSeconds,
    };
  }
  if (/ايه النور|الله نور السماوات والارض/.test(norm)) {
    return {
      surahNumber: 24,
      fromAyah: 35,
      toAyah: 35,
      reciter: reciterQuery,
      reciterMode: assignedMode,
      pauseMode,
      pauseSeconds,
    };
  }
  if (/قل هو الله احد/.test(norm)) {
    return {
      surahNumber: 112,
      fromAyah: 1,
      toAyah: 1,
      reciter: reciterQuery,
      reciterMode: assignedMode,
      pauseMode,
      pauseSeconds,
    };
  }
  if (/الحمد لله رب العالمين/.test(norm)) {
    return {
      surahNumber: 1,
      fromAyah: 2,
      toAyah: 2,
      reciter: reciterQuery,
      reciterMode: assignedMode,
      pauseMode,
      pauseSeconds,
    };
  }
  if (/بسم الله الرحمن الرحيم/.test(norm)) {
    return {
      surahNumber: 1,
      fromAyah: 1,
      toAyah: 1,
      reciter: reciterQuery,
      reciterMode: assignedMode,
      pauseMode,
      pauseSeconds,
    };
  }
  if (/(?:اواخر|خواتيم)\s+(?:سوره\s+)?البقره/.test(norm)) {
    return {
      surahNumber: 2,
      fromAyah: 285,
      toAyah: 286,
      reciter: reciterQuery,
      reciterMode: assignedMode,
      pauseMode,
      pauseSeconds,
    };
  }
  if (/(?:اول|اوائل)\s+(?:سوره\s+)?الكهف/.test(norm)) {
    return {
      surahNumber: 18,
      fromAyah: 1,
      toAyah: 10,
      reciter: reciterQuery,
      reciterMode: assignedMode,
      pauseMode,
      pauseSeconds,
    };
  }

  const surahSorted = [...QURAN_SURAHS]
    .map((s) => ({ meta: s, normName: normalizeArabicDigitsAndText(s.name) }))
    .sort((a, b) => b.normName.length - a.normName.length);

  let matchedSurah: QuranSurahMeta | null = null;
  let matchedViaAyahOpening = false;
  for (const item of surahSorted) {
    const escaped = item.normName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const ayahOpeningRe = new RegExp(`(?:^|\\s)ايه\\s+و?${escaped}(?:\\s|$)`);
    const re = new RegExp(`(?:^|\\s)(?:سوره\\s+)?${escaped}(?:\\s|$)`);
    if (ayahOpeningRe.test(norm)) {
      matchedSurah = item.meta;
      matchedViaAyahOpening = true;
      break;
    }
    if (re.test(norm)) {
      if (AMBIGUOUS_NAME_SURAHS.has(item.meta.number) && !hasExplicitSurahWord && !hasReciteVerb) {
        continue;
      }
      matchedSurah = item.meta;
      break;
    }
  }

  if (!matchedSurah) {
    if (wantsRandomChoice || (hasReciteVerb && wantsRandomPerAyah)) {
      return {
        randomChoice: true,
        reciter: reciterQuery,
        reciterMode: assignedMode,
        pauseMode,
        pauseSeconds,
      };
    }
    return null;
  }

  if (!hasReciteVerb && norm.split(' ').length > 5 && !reciterQuery && !wantsRandomPerAyah && !wantsAllReciters) {
    return null;
  }

  // Strip reciter portion before parsing ayah numbers so numbers never collide
  const beforeReciter = biSawtMatch ? norm.slice(0, biSawtMatch.index).trim() : norm;
  const rangeMatch = /(?:من\s+(?:ايه|الايه)?\s*)?(\d{1,3})\s*(?:الي|ل|حتى|-|–)\s*(?:ايه|الايه)?\s*(\d{1,3})/.exec(
    beforeReciter
  );
  const singleMatch = /(?:ايه|الايه|رقم)\s*(\d{1,3})/.exec(beforeReciter);

  let fromAyah = 1;
  let toAyah: number | undefined = matchedSurah.ayahCount;

  if (rangeMatch) {
    fromAyah = Number(rangeMatch[1]);
    toAyah = Number(rangeMatch[2]);
  } else if (singleMatch) {
    fromAyah = Number(singleMatch[1]);
    toAyah = fromAyah;
  } else if (matchedViaAyahOpening || hasSingularAyahWord) {
    // e.g. "اقرالي اية والفجر بكل الشيوخ" -> Ayah 1 of that surah
    fromAyah = 1;
    toAyah = 1;
  }

  return {
    surahNumber: matchedSurah.number,
    fromAyah,
    toAyah,
    reciter: reciterQuery,
    reciterMode: assignedMode,
    randomChoice: wantsRandomChoice,
    pauseMode,
    pauseSeconds,
  };
}
