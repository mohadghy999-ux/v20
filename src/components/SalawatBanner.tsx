import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';

const SALAWAT_STORAGE_KEY = 'dar_salawat_last_idx_v1';

const SALAWAT_PHRASES: Array<{
  main: string;
  sub: string;
}> = [
  {
    main: 'اللَّهُمَّ صَلِّ وَسَلِّمْ عَلَى نَبِيِّنَا مُحَمَّدٍ ﷺ',
    sub: 'عَطِّرْ لسانك بالصلاة على الحبيب المصطفى ﷺ قبل التسميع وفي كل حين.',
  },
  {
    main: 'قال رسول الله ﷺ: «مَنْ صَلَّى عَلَيَّ صَلَاةً صَلَّى اللَّهُ عَلَيْهِ بِهَا عَشْرًا»',
    sub: 'صلِّ على النبي ﷺ الآن لتنال عشر صلواتٍ من الله وبركةً في حفظك.',
  },
  {
    main: 'اللَّهُمَّ صَلِّ عَلَى مُحَمَّدٍ وَعَلَى آلِ مُحَمَّدٍ كَمَا صَلَّيْتَ عَلَى إِبْرَاهِيمَ ﷺ',
    sub: 'الإكثار من الصلاة على النبي ﷺ يفتح أبواب الفهم ويثبّت القرآن في الصدر.',
  },
  {
    main: 'قال النبي ﷺ: «أَوْلَى النَّاسِ بِي يَوْمَ الْقِيَامَةِ أَكْثَرُهُمْ عَلَيَّ صَلَاةً»',
    sub: 'اجعل لك نصيباً يومياً من الصلاة والسلام على خير الأنام ﷺ.',
  },
  {
    main: 'اللَّهُمَّ صَلِّ وَسَلِّمْ وَبَارِكْ عَلَى سَيِّدِنَا مُحَمَّدٍ النَّبِيِّ الْأُمِّيِّ ﷺ',
    sub: 'من قرأها وأكثر منها شرح الله صدره ويسّر له حفظ كتابه الكريم.',
  },
  {
    main: 'قال رسول الله ﷺ: «الْبَخِيلُ مَنْ ذُكِرْتُ عِنْدَهُ فَلَمْ يُصَلِّ عَلَيَّ»',
    sub: 'لا تمرَّ من هنا حتى تقول: اللهم صلِّ وسلم على نبينا محمد ﷺ.',
  },
  {
    main: 'اللَّهُمَّ صَلِّ عَلَى مُحَمَّدٍ عَدَدَ مَا ذَكَرَهُ الذَّاكِرُونَ وَغَفَلَ عَنْ ذِكْرِهِ الْغَافِلُونَ ﷺ',
    sub: 'نَسأَلُ اللهَ أَنْ يَرْزُقَنَا شَفَاعَتَهُ وَصُحْبَتَهُ فِي الْفِرْدَوْسِ الْأَعْلَى.',
  },
  {
    main: 'صَلُّوا عَلَى مَنْ عَلَّمَنَا الْقُرْآنَ وَأَخْرَجَنَا مِنَ الظُّلُمَاتِ إِلَى النُّورِ ﷺ',
    sub: 'اللَّهُمَّ صَلِّ وَسَلِّمْ عَلَى سَيِّدِنَا مُحَمَّدٍ عَدَدَ آيَاتِ الْقُرْآنِ وَحُرُوفِهِ.',
  },
  {
    main: 'اللَّهُمَّ صَلِّ عَلَى مُحَمَّدٍ نَبِيِّ الرَّحْمَةِ وَشَفِيعِ الْأُمَّةِ ﷺ',
    sub: 'كُلُّ تَعَبٍ فِي حِفْظِ الْقُرْآنِ يَهُونُ إِذَا اسْتَعَنْتَ بِذِكْرِ اللهِ وَالصَّلَاةِ عَلَى رَسُولِهِ.',
  },
  {
    main: 'صَلَّى اللهُ عَلَيْكَ يَا رَسُولَ اللهِ ﷺ فِي الْأَوَّلِينَ وَالْآخِرِينَ',
    sub: 'تذكيرٌ مُتجدد: ردِّد الآن «اللهم صلِّ وسلم على نبينا محمد» بنية التوفيق والثبات.',
  },
];

function pickNextPhraseIndex(): number {
  const total = SALAWAT_PHRASES.length;
  if (total <= 1) return 0;

  let prevIdx = -1;
  try {
    const raw = window.localStorage.getItem(SALAWAT_STORAGE_KEY);
    if (raw !== null) {
      const parsed = Number.parseInt(raw, 10);
      if (Number.isInteger(parsed) && parsed >= 0 && parsed < total) {
        prevIdx = parsed;
      }
    }
  } catch {
    // Ignore storage read failure
  }

  let nextIdx: number;
  if (prevIdx >= 0) {
    const step = 1 + Math.floor(Math.random() * (total - 1));
    nextIdx = (prevIdx + step) % total;
  } else {
    nextIdx = Math.floor(Math.random() * total);
  }

  try {
    window.localStorage.setItem(SALAWAT_STORAGE_KEY, String(nextIdx));
  } catch {
    // Ignore storage write failure
  }

  return nextIdx;
}

export const SalawatBanner: React.FC = () => {
  const [phraseIdx] = useState<number>(() => pickNextPhraseIndex());
  const phrase = SALAWAT_PHRASES[phraseIdx] || SALAWAT_PHRASES[0];

  return (
    <div className="rounded-2xl border border-emerald-200/80 bg-gradient-to-l from-emerald-50/90 via-white to-amber-50/70 px-4 py-3 shadow-[0_6px_20px_-10px_rgba(16,185,129,0.22)]">
      <div className="flex items-start sm:items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
          <Sparkles className="h-4.5 w-4.5" />
        </div>
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="text-xs sm:text-sm font-extrabold text-emerald-950 leading-snug">
            {phrase.main}
          </div>
          <div className="text-[11px] sm:text-xs font-medium text-emerald-800/85 leading-relaxed">
            {phrase.sub}
          </div>
        </div>
      </div>
    </div>
  );
};
