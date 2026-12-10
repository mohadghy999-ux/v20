import React, { useEffect, useState } from 'react';
import { ArrowRight, ChevronsLeft, ChevronLeft, ChevronRight, Gift, Trophy, X, ZoomIn } from 'lucide-react';
import type { PreviousChallengeSummary } from '../types';
import { formatArabicDateTime } from '../lib/api';

interface PreviousChallengeCtaButtonProps {
  onClick: () => void;
  count?: number;
  label?: string;
}

export const PreviousChallengeCtaButton: React.FC<PreviousChallengeCtaButtonProps> = ({
  onClick,
  count,
  label = 'إظهار الفائزين في التحدي السابق',
}) => (
  <button
    type="button"
    onClick={onClick}
    className="el-btn-press group relative w-full flex items-center justify-center gap-3 rounded-full bg-gradient-to-l from-[#1E40AF] via-[#1D4ED8] to-[#2563EB] px-6 py-4 text-sm sm:text-base font-extrabold text-white shadow-[0_14px_32px_-10px_rgba(29,78,216,0.58)] hover:brightness-110 cursor-pointer"
  >
    <span className="whitespace-nowrap">{label}</span>
    {typeof count === 'number' && count > 1 && (
      <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-mono-num text-sky-100">
        {count} تحديات
      </span>
    )}
    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-300 to-teal-400 text-[#1E3A8A] shadow-xs transition-transform duration-200 group-hover:-translate-x-1">
      <ChevronsLeft className="h-4 w-4 stroke-[2.75]" />
    </span>
  </button>
);

interface PreviousChallengeWinnersViewProps {
  previousChallenges: PreviousChallengeSummary[];
  onBack: () => void;
  onPreviewImages?: (payload: { title: string; images: string[]; index: number }) => void;
}

export const PreviousChallengeWinnersView: React.FC<PreviousChallengeWinnersViewProps> = ({
  previousChallenges,
  onBack,
  onPreviewImages,
}) => {
  const [selectedId, setSelectedId] = useState<number | null>(
    previousChallenges[0]?.id ?? null
  );
  const [localLightbox, setLocalLightbox] = useState<{
    title: string;
    images: string[];
    index: number;
  } | null>(null);

  useEffect(() => {
    if (previousChallenges.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !previousChallenges.some((c) => c.id === selectedId)) {
      setSelectedId(previousChallenges[0].id);
    }
  }, [previousChallenges, selectedId]);

  const selectedChallenge =
    previousChallenges.find((c) => c.id === selectedId) || previousChallenges[0] || null;

  const openGallery = (title: string, images: string[]) => {
    if (images.length === 0) return;
    if (onPreviewImages) {
      onPreviewImages({ title, images, index: 0 });
    } else {
      setLocalLightbox({ title, images, index: 0 });
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-10 animate-fade-slide-up">
      {/* Top Bar: Back Button + Challenge Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="el-btn-press inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-5 py-2 text-xs sm:text-sm font-extrabold text-slate-800 shadow-sm hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
        >
          <ArrowRight className="h-4 w-4 text-slate-700" />
          <span>رجوع</span>
        </button>

        {previousChallenges.length > 1 && (
          <div className="flex flex-wrap items-center gap-2">
            {previousChallenges.map((ch) => {
              const active = selectedChallenge?.id === ch.id;
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setSelectedId(ch.id)}
                  className={`el-btn-press rounded-full px-3.5 py-1.5 text-xs font-extrabold transition cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#242C7A] text-white shadow-sm'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {ch.title}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Main Deep Navy / Indigo Card */}
      <div className="rounded-[28px] bg-gradient-to-b from-[#242C7A] via-[#273287] to-[#1A2161] text-white shadow-[0_24px_60px_-20px_rgba(26,33,97,0.58)] border border-indigo-400/20 overflow-hidden">
        {/* Card Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/15 px-6 py-6 sm:px-8">
          <div className="flex items-center gap-4">
            <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-300 via-amber-400 to-orange-500 text-[#1A2161] shadow-[0_10px_25px_-6px_rgba(245,158,11,0.6)]">
              <Trophy className="h-8 w-8 stroke-[2.2]" />
            </div>
            <div>
              <h2 className="text-lg sm:text-2xl font-extrabold text-white tracking-tight">
                الفائزين في التحديات اللي فاتت
              </h2>
              <p className="mt-1 text-xs sm:text-sm font-medium text-indigo-100/90">
                مبروك لكل اللي كسبوا .. وكل تحدي قادم فرصة جديدة
              </p>
              {selectedChallenge && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-bold text-indigo-200">
                  <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-white">
                    {selectedChallenge.title}
                  </span>
                  {(selectedChallenge.drawn_at || selectedChallenge.ends_at) && (
                    <span>
                      بتاريخ: {formatArabicDateTime(selectedChallenge.drawn_at || selectedChallenge.ends_at!)}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {selectedChallenge && (
            <div className="flex items-center gap-2.5" dir="ltr">
              <div className="flex min-w-[74px] flex-col items-center justify-center rounded-2xl border border-white/15 bg-white/10 px-3.5 py-2.5 backdrop-blur-xs">
                <span className="font-mono-num text-xl sm:text-2xl font-extrabold leading-none text-white">
                  {selectedChallenge.totalWinners}
                </span>
                <span className="mt-1 text-[11px] font-bold text-indigo-100">فايز</span>
              </div>
              <div className="flex min-w-[74px] flex-col items-center justify-center rounded-2xl border border-white/15 bg-white/10 px-3.5 py-2.5 backdrop-blur-xs">
                <span className="font-mono-num text-xl sm:text-2xl font-extrabold leading-none text-white">
                  {selectedChallenge.totalPrizes}
                </span>
                <span className="mt-1 text-[11px] font-bold text-indigo-100">جوائز</span>
              </div>
            </div>
          )}
        </div>

        {/* Body */}
        {!selectedChallenge ? (
          <div className="px-6 py-16 text-center space-y-3">
            <Trophy className="mx-auto h-12 w-12 text-amber-300/70" />
            <p className="text-base font-extrabold text-white">لا توجد تحديات منتهية بعد</p>
            <p className="text-xs text-indigo-200 max-w-md mx-auto leading-relaxed">
              ستظهر هنا نتائج كل تحدٍ وأسماء الفائزين وجوائزهم تلقائياً فور انتهاء مدته وإجراء السحب العشوائي.
            </p>
          </div>
        ) : selectedChallenge.rewards.length === 0 ? (
          <div className="px-6 py-14 text-center text-sm text-indigo-100">
            لم تُسجل جوائز في هذا التحدي.
          </div>
        ) : (
          <div className="divide-y divide-white/15">
            {selectedChallenge.rewards.map((rw) => {
              const gallery = rw.images && rw.images.length > 0 ? rw.images : rw.image_url ? [rw.image_url] : [];
              const thumb = gallery[0] || null;

              return (
                <div
                  key={rw.id}
                  className="flex flex-col md:flex-row items-center md:items-center justify-between gap-5 px-5 py-6 sm:px-8"
                >
                  {/* Right Side (RTL first): Prize Image + Title Card */}
                  <div className="w-44 shrink-0 rounded-2xl bg-white p-3 text-center shadow-[0_12px_28px_-10px_rgba(15,23,42,0.35)] flex flex-col items-center gap-2">
                    <div className="relative h-24 w-full overflow-hidden rounded-xl bg-[#F4F8FB] flex items-center justify-center">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={rw.title}
                          referrerPolicy="no-referrer"
                          onClick={() => openGallery(rw.title, gallery)}
                          className="h-full w-full object-contain p-1.5 cursor-pointer transition-transform duration-200 hover:scale-105"
                        />
                      ) : (
                        <Gift className="h-10 w-10 text-sky-500" />
                      )}

                      {gallery.length > 0 && (
                        <button
                          type="button"
                          onClick={() => openGallery(rw.title, gallery)}
                          title="معاينة صورة الهدية"
                          className="el-btn-press absolute bottom-1.5 left-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-white text-[#1E40AF] shadow-md border border-slate-100 hover:bg-sky-50 cursor-pointer"
                        >
                          <ZoomIn className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="text-xs sm:text-sm font-extrabold text-slate-900 leading-snug line-clamp-2">
                      {rw.title}
                    </div>
                  </div>

                  {/* Left Side (RTL second): Winners Grid / Wrap */}
                  <div className="flex flex-1 flex-wrap items-center justify-center md:justify-end gap-3 w-full">
                    {rw.winners.length === 0 ? (
                      <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-2.5 text-xs font-bold text-indigo-100">
                        لم يشارك أحد على هذه الجائزة في هذا التحدي
                      </div>
                    ) : (
                      rw.winners.map((w, idx) => (
                        <div
                          key={`${rw.id}-${w.studentId}-${idx}`}
                          className={`min-w-[155px] max-w-[220px] rounded-2xl bg-white px-4 py-3 text-center shadow-[0_10px_24px_-10px_rgba(15,23,42,0.35)] transition-transform hover:-translate-y-0.5 ${
                            w.isSelf ? 'ring-2 ring-amber-400' : ''
                          }`}
                        >
                          <div className="flex items-center justify-center gap-1 text-xs sm:text-sm font-extrabold text-slate-900">
                            <span className="truncate">{w.studentName}</span>
                            {w.isSelf && (
                              <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-800">
                                أنت
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] font-semibold text-slate-500 truncate">
                            {w.groupName || 'طالب بالمنصة'}
                          </div>
                          <div className="mt-1 font-mono-num text-[10px] font-medium text-slate-400">
                            {w.studentCode || `${w.chancesCount}/${w.totalPoolChances}`}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Fallback Local Lightbox (when parent doesn't supply onPreviewImages) */}
      {localLightbox && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xs"
          onClick={() => setLocalLightbox(null)}
        >
          <div
            className="relative w-full max-w-xl rounded-3xl bg-white p-4 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-slate-900">{localLightbox.title}</h3>
              <button
                type="button"
                onClick={() => setLocalLightbox(null)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="relative h-72 sm:h-80 w-full overflow-hidden rounded-2xl bg-slate-50 flex items-center justify-center">
              <img
                src={localLightbox.images[localLightbox.index]}
                alt={localLightbox.title}
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain"
              />
              {localLightbox.images.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setLocalLightbox((prev) =>
                        prev
                          ? {
                              ...prev,
                              index: (prev.index - 1 + prev.images.length) % prev.images.length,
                            }
                          : null
                      )
                    }
                    className="absolute right-2 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-slate-800 shadow-md cursor-pointer"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setLocalLightbox((prev) =>
                        prev ? { ...prev, index: (prev.index + 1) % prev.images.length } : null
                      )
                    }
                    className="absolute left-2 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-slate-800 shadow-md cursor-pointer"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
