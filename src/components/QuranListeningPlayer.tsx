import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Headphones,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Volume2,
  BookOpen,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { ListeningStatusColor, StudentWird } from '../types';

const RECITER_LABELS: Record<string, string> = {
  'ar.husarymuallim': 'الشيخ محمود خليل الحصري (المعلم)',
  'ar.husary': 'الشيخ محمود خليل الحصري (مرتل)',
  'ar.minshawi': 'الشيخ محمد صديق المنشاوي (مرتل)',
  'ar.abdulbasitmurattal': 'الشيخ عبد الباسط عبد الصمد (مرتل)',
  'ar.alafasy': 'الشيخ مشاري راشد العفاسي',
  'ar.mahermuaiqly': 'الشيخ ماهر المعيقلي',
};

interface PassageAyah {
  number: number;
  numberInSurah: number;
  text: string;
  audio: string;
  page: number;
  juz: number;
}

interface PassagePayload {
  surahNumber: number;
  surahNameAr: string;
  ayahFrom: number;
  ayahTo: number;
  totalSurahAyahs: number;
  reciterId: string;
  ayahs: PassageAyah[];
}

interface QuranListeningPlayerProps {
  wirds: StudentWird[];
  defaultReciterId: string;
  onListeningProgress: (payload: {
    wirdId: number;
    completedListens: number;
    requiredListens: number;
    listeningStatus: ListeningStatusColor;
    unlockedBadges?: string[];
  }) => void;
}

function getStatusBadge(status: ListeningStatusColor) {
  if (status === 'blue') {
    return {
      dot: 'bg-blue-500 ring-blue-200',
      pill: 'bg-blue-50 text-blue-800 border-blue-200',
      label: 'أتمّ السماع بالكامل',
    };
  }
  if (status === 'green') {
    return {
      dot: 'bg-emerald-500 ring-emerald-200',
      pill: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      label: 'جاري السماع',
    };
  }
  return {
    dot: 'bg-rose-500 ring-rose-200',
    pill: 'bg-rose-50 text-rose-800 border-rose-200',
    label: 'لم يسمع بعد',
  };
}

export const QuranListeningPlayer: React.FC<QuranListeningPlayerProps> = ({
  wirds,
  defaultReciterId,
  onListeningProgress,
}) => {
  const pendingWirds = useMemo(
    () => wirds.filter((w) => w.status === 'pending'),
    [wirds]
  );

  const [selectedWirdId, setSelectedWirdId] = useState<number | null>(
    pendingWirds[0]?.id ?? null
  );

  useEffect(() => {
    if (pendingWirds.length === 0) {
      setSelectedWirdId(null);
      return;
    }
    if (!selectedWirdId || !pendingWirds.some((w) => w.id === selectedWirdId)) {
      setSelectedWirdId(pendingWirds[0].id);
    }
  }, [pendingWirds, selectedWirdId]);

  const activeWird = useMemo(
    () => pendingWirds.find((w) => w.id === selectedWirdId) || null,
    [pendingWirds, selectedWirdId]
  );

  const [passage, setPassage] = useState<PassagePayload | null>(null);
  const [loadingPassage, setLoadingPassage] = useState(false);
  const [passageError, setPassageError] = useState('');

  // Manual fallback surah selector when a wird title couldn't be auto-parsed
  const [manualSurah, setManualSurah] = useState(1);
  const [manualFrom, setManualFrom] = useState(1);
  const [manualTo, setManualTo] = useState(7);

  // Audio playback state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentAyahIdx, setCurrentAyahIdx] = useState(0);
  const [ayahProgressPct, setAyahProgressPct] = useState(0);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [submittingComplete, setSubmittingComplete] = useState(false);
  const maxPlayedTimeRef = useRef(0);
  const skipGuardWarningAtRef = useRef(0);
  const activeRunTokenRef = useRef<string | null>(null);
  const completedAyahsInRunRef = useRef<Set<number>>(new Set());

  const stopAudio = useCallback(() => {
    const a = audioRef.current;
    if (a) {
      a.pause();
      a.currentTime = 0;
    }
    setIsPlaying(false);
    setAyahProgressPct(0);
    maxPlayedTimeRef.current = 0;
  }, []);

  const loadPassage = useCallback(
    async (surahNum: number, fromAyah: number, toAyah: number) => {
      setLoadingPassage(true);
      setPassageError('');
      setSessionError('');
      setSuccessMsg('');
      stopAudio();
      setSessionToken(null);
      activeRunTokenRef.current = null;
      completedAyahsInRunRef.current.clear();
      setCurrentAyahIdx(0);
      try {
        const res = await apiRequest<PassagePayload>(
          `/api/quran/passage?surah=${surahNum}&from=${fromAyah}&to=${toAyah}&reciter=${encodeURIComponent(
            defaultReciterId || 'ar.husarymuallim'
          )}`
        );
        setPassage(res);
      } catch (err) {
        setPassage(null);
        setPassageError(
          err instanceof Error
            ? err.message
            : 'تعذر تحميل آيات الورد الصوتي الآن.'
        );
      } finally {
        setLoadingPassage(false);
      }
    },
    [defaultReciterId, stopAudio]
  );

  useEffect(() => {
    if (!activeWird) {
      setPassage(null);
      return;
    }
    const ref = activeWird.quran_ref;
    if (ref?.surahNumber && ref.ayahFrom && ref.ayahTo) {
      void loadPassage(ref.surahNumber, ref.ayahFrom, ref.ayahTo);
    } else {
      setPassage(null);
      setPassageError('');
      stopAudio();
    }
  }, [activeWird?.id, activeWird?.content_title, loadPassage, stopAudio]);

  const startOrResumePlayback = async () => {
    if (!activeWird || !passage || passage.ayahs.length === 0) return;
    setSessionError('');
    setSuccessMsg('');

    let token = sessionToken;
    if (!token) {
      try {
        const startRes = await apiRequest<{
          ok: boolean;
          sessionToken: string;
          minDurationSec: number;
        }>(`/api/student/wirds/${activeWird.id}/listening/start`, {
          method: 'POST',
          body: JSON.stringify({
            reciterId: defaultReciterId,
            ayahCount: passage.ayahs.length,
          }),
        });
        token = startRes.sessionToken;
        setSessionToken(token);
        activeRunTokenRef.current = token;
        completedAyahsInRunRef.current.clear();
      } catch (err) {
        setSessionError(
          err instanceof Error ? err.message : 'تعذر بدء جلسة الاستماع.'
        );
        return;
      }
    }

    const audio = audioRef.current;
    const currentAyah = passage.ayahs[currentAyahIdx];
    if (!audio || !currentAyah?.audio) return;

    if (audio.src !== currentAyah.audio) {
      audio.src = currentAyah.audio;
      maxPlayedTimeRef.current = 0;
    }
    try {
      await audio.play();
      setIsPlaying(true);
    } catch {
      setSessionError('اضغط زر التشغيل مرة أخرى لبدء الصوت على هاتفك.');
    }
  };

  const pausePlayback = () => {
    audioRef.current?.pause();
    setIsPlaying(false);
  };

  const restartPass = () => {
    stopAudio();
    setCurrentAyahIdx(0);
    setSessionToken(null);
    activeRunTokenRef.current = null;
    completedAyahsInRunRef.current.clear();
    setSessionError('');
    setSuccessMsg('');
  };

  const handleCompleteRun = useCallback(async () => {
    if (!activeWird || !activeRunTokenRef.current) return;
    const tokenToSubmit = activeRunTokenRef.current;
    activeRunTokenRef.current = null;
    setSubmittingComplete(true);
    setSessionError('');
    try {
      const res = await apiRequest<{
        ok: boolean;
        wirdId: number;
        completedListens: number;
        requiredListens: number;
        listeningStatus: ListeningStatusColor;
        unlockedBadges?: string[];
      }>(`/api/student/wirds/${activeWird.id}/listening/complete`, {
        method: 'POST',
        body: JSON.stringify({
          sessionToken: tokenToSubmit,
        }),
      });
      setSessionToken(null);
      setSuccessMsg(
        res.listeningStatus === 'blue'
          ? `أحسنت يا بطل! 🎉 أتممت سماع الورد بالكامل (${res.completedListens}/${res.requiredListens}) وتلوّنت دائرتك بالأزرق!`
          : `ممتاز! 🌟 تم احتساب المرة (${res.completedListens} من ${res.requiredListens}). اضغط تشغيل لإكمال المرة التالية.`
      );
      onListeningProgress({
        wirdId: res.wirdId,
        completedListens: res.completedListens,
        requiredListens: res.requiredListens,
        listeningStatus: res.listeningStatus,
        unlockedBadges: res.unlockedBadges,
      });
    } catch (err) {
      setSessionToken(null);
      setSessionError(
        err instanceof Error
          ? err.message
          : 'تعذر احتساب الاستماع. تأكد من سماع الآيات كاملة دون تقديم.'
      );
    } finally {
      setSubmittingComplete(false);
      setIsPlaying(false);
      setCurrentAyahIdx(0);
      setAyahProgressPct(0);
      maxPlayedTimeRef.current = 0;
    }
  }, [activeWird, onListeningProgress]);

  const handleAudioTimeUpdate = () => {
    const a = audioRef.current;
    if (!a || !a.duration || !Number.isFinite(a.duration)) return;
    if (a.currentTime > maxPlayedTimeRef.current) {
      maxPlayedTimeRef.current = a.currentTime;
    }
    setAyahProgressPct(Math.min(100, Math.round((a.currentTime / a.duration) * 100)));
  };

  // Block forward seeking past max listened position (anti-cheat)
  const handleAudioSeeking = () => {
    const a = audioRef.current;
    if (!a) return;
    if (a.currentTime > maxPlayedTimeRef.current + 1.5) {
      a.currentTime = maxPlayedTimeRef.current;
      const now = Date.now();
      if (now - skipGuardWarningAtRef.current > 2500) {
        skipGuardWarningAtRef.current = now;
        setSessionError(
          'لا يمكن التقديم للأمام — استمع للآية كاملة ليُحتسب لك الورد! 🎧'
        );
      }
    }
  };

  const handleAudioEnded = () => {
    if (!passage) return;
    completedAyahsInRunRef.current.add(currentAyahIdx);
    maxPlayedTimeRef.current = 0;
    setAyahProgressPct(0);

    const nextIdx = currentAyahIdx + 1;
    if (nextIdx < passage.ayahs.length) {
      setCurrentAyahIdx(nextIdx);
      const nextAyah = passage.ayahs[nextIdx];
      const a = audioRef.current;
      if (a && nextAyah?.audio) {
        a.src = nextAyah.audio;
        void a.play().catch(() => setIsPlaying(false));
      }
    } else {
      // Entire passage completed naturally!
      void handleCompleteRun();
    }
  };

  if (pendingWirds.length === 0) {
    return null;
  }

  const completed = Math.max(0, Number(activeWird?.completed_listens || 0));
  const required = Math.max(1, Number(activeWird?.required_listens || 5));
  const statusColor: ListeningStatusColor =
    activeWird?.listening_status ||
    (completed <= 0 ? 'red' : completed >= required ? 'blue' : 'green');
  const statusMeta = getStatusBadge(statusColor);
  const progressPct = Math.min(100, Math.round((completed / required) * 100));
  const reciterName = RECITER_LABELS[defaultReciterId] || RECITER_LABELS['ar.husarymuallim'];
  const currentAyah = passage?.ayahs[currentAyahIdx] || null;

  return (
    <div className="rounded-3xl border-2 border-sky-200/90 bg-gradient-to-br from-sky-50/90 via-white to-emerald-50/60 p-4 sm:p-5 shadow-sm space-y-4">
      <audio
        ref={audioRef}
        preload="metadata"
        onTimeUpdate={handleAudioTimeUpdate}
        onSeeking={handleAudioSeeking}
        onEnded={handleAudioEnded}
        onError={() => {
          setIsPlaying(false);
          setSessionError('تعذر تشغيل ملف الصوت لهذه الآية. تحقق من الإنترنت وحاول مجدداً.');
        }}
      />

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-md">
            <Headphones className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-base sm:text-lg font-extrabold text-slate-900 leading-tight">
              مصحف الاستماع ووردي اليومي
            </h3>
            <p className="text-[11px] sm:text-xs font-semibold text-slate-500 truncate">
              بصوت {reciterName}
            </p>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-extrabold ${statusMeta.pill}`}
        >
          <span className={`h-2.5 w-2.5 rounded-full ring-2 ${statusMeta.dot}`} />
          {statusMeta.label}
        </span>
      </div>

      {/* Wird Selector Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
        {pendingWirds.map((w) => {
          const wComp = Math.max(0, Number(w.completed_listens || 0));
          const wReq = Math.max(1, Number(w.required_listens || 5));
          const wColor: ListeningStatusColor =
            w.listening_status || (wComp <= 0 ? 'red' : wComp >= wReq ? 'blue' : 'green');
          const dotColor =
            wColor === 'blue' ? 'bg-blue-500' : wColor === 'green' ? 'bg-emerald-500' : 'bg-rose-500';
          const isSelected = w.id === activeWird?.id;
          return (
            <button
              key={w.id}
              type="button"
              onClick={() => {
                stopAudio();
                setSelectedWirdId(w.id);
              }}
              className={`shrink-0 flex items-center gap-2 rounded-2xl border-2 px-3 py-2 text-xs font-extrabold transition cursor-pointer ${
                isSelected
                  ? 'border-sky-500 bg-sky-600 text-white shadow-sm'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-sky-300'
              }`}
            >
              <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${isSelected ? 'bg-white' : dotColor}`} />
              <span>{w.wird_type === 'madi' ? 'الماضي' : 'اللوح'}:</span>
              <span className="max-w-[140px] truncate">{w.content_title}</span>
              <span className={`font-mono-num text-[10px] ${isSelected ? 'text-sky-100' : 'text-slate-500'}`}>
                ({wComp}/{wReq})
              </span>
            </button>
          );
        })}
      </div>

      {activeWird && (
        <div className="space-y-3">
          {/* Progress Bar Card */}
          <div className="rounded-2xl bg-white border border-slate-200/80 p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold">
              <span className="text-slate-800 flex items-center gap-1.5">
                <Volume2 className="h-4 w-4 text-sky-600" />
                سمعت <span className="font-mono-num text-sky-700 text-sm">{completed}</span> من{' '}
                <span className="font-mono-num text-slate-900 text-sm">{required}</span> مرات
              </span>
              {Boolean(activeWird.is_repeat_carryover) && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-extrabold text-amber-900">
                  إعادة — مطلوب 5 مرات
                </span>
              )}
              {statusColor === 'blue' && (
                <span className="inline-flex items-center gap-1 text-blue-700">
                  <CheckCircle2 className="h-4 w-4" /> ممتاز!
                </span>
              )}
            </div>
            <div className="h-3.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  statusColor === 'blue'
                    ? 'bg-gradient-to-l from-blue-500 to-sky-400'
                    : statusColor === 'green'
                    ? 'bg-gradient-to-l from-emerald-500 to-teal-400'
                    : 'bg-rose-400'
                }`}
                style={{ width: `${Math.max(4, progressPct)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[10px] font-bold text-slate-400">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                يُحتسب الورد تلقائياً عند سماع الآيات كاملة دون تخطي
              </span>
              <span className="font-mono-num">{progressPct}%</span>
            </div>
          </div>

          {/* Alerts */}
          {successMsg && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-extrabold text-emerald-900 animate-pop-in">
              {successMsg}
            </div>
          )}
          {sessionError && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-bold text-amber-900">
              {sessionError}
            </div>
          )}

          {/* Passage Loading / Manual Fallback / Uthmani Verses */}
          {loadingPassage ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-6 flex items-center justify-center gap-2 text-xs font-bold text-slate-600">
              <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
              جاري تحميل الآيات والتلاوة بالرسم العثماني...
            </div>
          ) : passage ? (
            <div className="rounded-2xl bg-[#FFFDF7] border-2 border-amber-200/80 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-100 pb-2.5">
                <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-amber-950">
                  <BookOpen className="h-4 w-4 text-amber-700" />
                  سورة {passage.surahNameAr} (آية {passage.ayahFrom} إلى {passage.ayahTo})
                </span>
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-mono-num text-[11px] font-bold text-amber-900">
                  آية {currentAyahIdx + 1} / {passage.ayahs.length}
                </span>
              </div>

              {/* Uthmani script verses */}
              <div
                dir="rtl"
                className="max-h-56 overflow-y-auto leading-[2.4] text-right text-lg sm:text-xl font-bold text-slate-900 px-1 space-x-reverse space-x-1"
              >
                {passage.ayahs.map((ay, idx) => {
                  const isCurrent = idx === currentAyahIdx && (isPlaying || sessionToken !== null);
                  const isDone = completedAyahsInRunRef.current.has(idx);
                  return (
                    <span
                      key={ay.number}
                      className={`inline rounded-lg px-1 py-0.5 transition ${
                        isCurrent
                          ? 'bg-sky-200/90 text-sky-950 shadow-xs'
                          : isDone
                          ? 'bg-emerald-100/70 text-emerald-950'
                          : ''
                      }`}
                    >
                      {ay.text}{' '}
                      <span className="inline-flex items-center justify-center rounded-full border border-amber-300 bg-amber-50 px-1.5 text-[11px] font-mono-num font-bold text-amber-900 mx-0.5">
                        {ay.numberInSurah}
                      </span>
                    </span>
                  );
                })}
              </div>

              {/* Current Ayah Track Bar (read-only anti-cheat) */}
              <div className="space-y-1.5">
                <div className="h-2 w-full overflow-hidden rounded-full bg-amber-100">
                  <div
                    className="h-full rounded-full bg-sky-500 transition-all duration-150"
                    style={{ width: `${ayahProgressPct}%` }}
                  />
                </div>
                {currentAyah && (
                  <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
                    <span>الآية الحالية: {currentAyah.numberInSurah}</span>
                    <span>لا يُسمح بتقديم الصوت للأمام</span>
                  </div>
                )}
              </div>

              {/* Player Controls */}
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={submittingComplete}
                  onClick={() => (isPlaying ? pausePlayback() : void startOrResumePlayback())}
                  className="flex-1 min-w-[160px] min-h-[46px] inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-sky-600 to-blue-600 px-5 py-2.5 text-sm font-extrabold text-white shadow-md hover:from-sky-700 hover:to-blue-700 active:scale-[0.98] transition cursor-pointer disabled:opacity-50"
                >
                  {submittingComplete ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin" />
                      جاري احتساب الاستماع...
                    </>
                  ) : isPlaying ? (
                    <>
                      <Pause className="h-5 w-5" />
                      إيقاف مؤقت
                    </>
                  ) : (
                    <>
                      <Play className="h-5 w-5" />
                      {sessionToken ? 'متابعة الاستماع' : 'تشغيل وبدء الحساب'}
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={submittingComplete}
                  onClick={restartPass}
                  className="min-h-[46px] inline-flex items-center justify-center gap-1.5 rounded-2xl border-2 border-slate-200 bg-white px-4 py-2 text-xs font-extrabold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="h-4 w-4" />
                  إعادة المرة
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
              <p className="text-xs font-bold text-slate-600">
                {passageError ||
                  'اختر رقم السورة والآيات لهذا الورد لتشغيل التلاوة بالرسم العثماني:'}
              </p>
              <div className="grid grid-cols-3 gap-2">
                <label className="text-[11px] font-bold text-slate-600">
                  رقم السورة (1-114)
                  <input
                    type="number"
                    min={1}
                    max={114}
                    value={manualSurah}
                    onChange={(e) => setManualSurah(Math.max(1, Math.min(114, Number(e.target.value) || 1)))}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-mono-num"
                  />
                </label>
                <label className="text-[11px] font-bold text-slate-600">
                  من آية
                  <input
                    type="number"
                    min={1}
                    max={286}
                    value={manualFrom}
                    onChange={(e) => setManualFrom(Math.max(1, Number(e.target.value) || 1))}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-mono-num"
                  />
                </label>
                <label className="text-[11px] font-bold text-slate-600">
                  إلى آية
                  <input
                    type="number"
                    min={1}
                    max={286}
                    value={manualTo}
                    onChange={(e) => setManualTo(Math.max(manualFrom, Number(e.target.value) || manualFrom))}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-mono-num"
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={() => void loadPassage(manualSurah, manualFrom, manualTo)}
                className="w-full min-h-[42px] rounded-xl bg-sky-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-sky-700 cursor-pointer"
              >
                تحميل الآيات والتلاوة
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
