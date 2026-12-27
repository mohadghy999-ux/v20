import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Crown, Medal, RefreshCw, Sparkles, Star, Trophy } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { LeaderboardEntry, LeaderboardPayload } from '../types';

interface LeaderboardPanelProps {
  realtimeTick?: number;
  onSelectStudent?: (studentId: number) => void;
}

export const LeaderboardPanel: React.FC<LeaderboardPanelProps> = ({
  realtimeTick = 0,
  onSelectStudent,
}) => {
  const [payload, setPayload] = useState<LeaderboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadLeaderboard = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    setError(null);
    try {
      const data = await apiRequest<LeaderboardPayload>('/api/leaderboard');
      setPayload(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل لوحة الشرف وترتيب الطلاب.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadLeaderboard(false);
  }, [loadLeaderboard, realtimeTick]);

  const allEntries: LeaderboardEntry[] = useMemo(() => payload?.entries || [], [payload?.entries]);
  const firstPlace = allEntries[0] || null;
  const secondPlace = allEntries[1] || null;
  const thirdPlace = allEntries[2] || null;
  const remainingEntries = useMemo(() => allEntries.slice(3), [allEntries]);

  const currentStudent = useMemo(() => {
    if (!payload?.currentUserId) return null;
    const idx = allEntries.findIndex((e) => e.id === payload.currentUserId);
    if (idx === -1) return null;
    const entry = allEntries[idx];
    const entryAbove =
      idx > 0
        ? allEntries
            .slice(0, idx)
            .reverse()
            .find((e) => e.points_balance > entry.points_balance)
        : null;
    const pointsToNext = entryAbove ? entryAbove.points_balance - entry.points_balance : 0;
    return { entry, pointsToNext, entryAbove };
  }, [payload?.currentUserId, allEntries]);

  const renderAvatar = (entry: LeaderboardEntry, sizeClass: string, ringClass: string, fallbackBg: string) => {
    const initial = entry.full_name.trim().charAt(0) || 'ط';
    if (entry.avatar_url) {
      return (
        <div className={`${sizeClass} ${ringClass} overflow-hidden rounded-full bg-white shadow-md shrink-0`}>
          <img
            src={entry.avatar_url}
            alt={entry.full_name}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
        </div>
      );
    }
    return (
      <div
        className={`${sizeClass} ${ringClass} ${fallbackBg} flex items-center justify-center rounded-full font-display font-extrabold text-white shadow-md shrink-0`}
      >
        {initial}
      </div>
    );
  };

  const renderPodiumSlot = (rank: 1 | 2 | 3, entry: LeaderboardEntry | null) => {
    const isCurrentUser = Boolean(entry && payload?.currentUserId === entry.id);

    const cfg =
      rank === 1
        ? {
            order: 'order-2',
            stepHeight: 'h-28 sm:h-44',
            stepBg:
              'bg-gradient-to-b from-amber-300 via-amber-400 to-yellow-500 border-amber-200 shadow-[0_18px_36px_-10px_rgba(245,158,11,0.55)]',
            stepText: 'text-amber-950',
            avatarSize: 'h-14 w-14 sm:h-24 sm:w-24 text-xl sm:text-4xl',
            avatarRing: 'ring-[3px] sm:ring-4 ring-amber-400 ring-offset-2 sm:ring-offset-4 ring-offset-amber-50',
            avatarBg: 'bg-gradient-to-br from-amber-400 to-orange-500',
            pointsBadge:
              'bg-gradient-to-l from-amber-500 to-yellow-500 text-white shadow-[0_8px_18px_-6px_rgba(245,158,11,0.65)]',
            label: 'الأول',
            desktopLabel: 'المركز الأول',
            placeholderTitle: 'مقعد البطل',
            crown: (
              <div className="mb-1 sm:mb-1.5 flex items-center justify-center">
                <div className="relative flex h-9 w-9 sm:h-12 sm:w-12 items-center justify-center rounded-xl sm:rounded-2xl bg-gradient-to-br from-yellow-300 via-amber-400 to-orange-400 text-white shadow-[0_0_20px_rgba(251,191,36,0.75)] animate-bounce-gentle">
                  <Crown className="h-5 w-5 sm:h-7 sm:w-7 fill-white/30" />
                  <Sparkles className="absolute -top-1.5 -right-1.5 h-3.5 w-3.5 sm:h-4 sm:w-4 text-amber-400 animate-wiggle" />
                </div>
              </div>
            ),
          }
        : rank === 2
        ? {
            order: 'order-1',
            stepHeight: 'h-20 sm:h-32',
            stepBg:
              'bg-gradient-to-b from-slate-200 via-slate-300 to-slate-400 border-slate-200 shadow-[0_14px_28px_-10px_rgba(100,116,139,0.45)]',
            stepText: 'text-slate-800',
            avatarSize: 'h-11 w-11 sm:h-20 sm:w-20 text-base sm:text-3xl',
            avatarRing: 'ring-[3px] sm:ring-4 ring-slate-300 ring-offset-2 sm:ring-offset-3 ring-offset-slate-50',
            avatarBg: 'bg-gradient-to-br from-slate-400 to-slate-600',
            pointsBadge:
              'bg-gradient-to-l from-slate-500 to-slate-600 text-white shadow-[0_6px_14px_-5px_rgba(71,85,105,0.5)]',
            label: 'الثاني',
            desktopLabel: 'المركز الثاني',
            placeholderTitle: 'بانتظار بطل',
            crown: (
              <div className="mb-1 sm:mb-1.5 flex items-center justify-center">
                <div className="flex h-7 w-7 sm:h-9 sm:w-9 items-center justify-center rounded-lg sm:rounded-xl bg-gradient-to-br from-slate-200 to-slate-400 text-slate-700 shadow-sm">
                  <Medal className="h-4 w-4 sm:h-5 sm:w-5" />
                </div>
              </div>
            ),
          }
        : {
            order: 'order-3',
            stepHeight: 'h-16 sm:h-24',
            stepBg:
              'bg-gradient-to-b from-orange-300 via-amber-600/80 to-orange-700 border-orange-200 shadow-[0_14px_28px_-10px_rgba(194,65,12,0.42)]',
            stepText: 'text-orange-50',
            avatarSize: 'h-11 w-11 sm:h-[74px] sm:w-[74px] text-base sm:text-2xl',
            avatarRing: 'ring-[3px] sm:ring-4 ring-orange-400 ring-offset-2 sm:ring-offset-3 ring-offset-orange-50',
            avatarBg: 'bg-gradient-to-br from-orange-400 to-amber-700',
            pointsBadge:
              'bg-gradient-to-l from-orange-500 to-amber-700 text-white shadow-[0_6px_14px_-5px_rgba(194,65,12,0.5)]',
            label: 'الثالث',
            desktopLabel: 'المركز الثالث',
            placeholderTitle: 'بانتظار بطل',
            crown: (
              <div className="mb-1 sm:mb-1.5 flex items-center justify-center">
                <div className="flex h-7 w-7 sm:h-9 sm:w-9 items-center justify-center rounded-lg sm:rounded-xl bg-gradient-to-br from-orange-300 to-amber-600 text-white shadow-sm">
                  <Trophy className="h-4 w-4 sm:h-5 sm:w-5" />
                </div>
              </div>
            ),
          };

    return (
      <div
        key={`podium_slot_${rank}`}
        className={`flex flex-col items-center justify-end w-full min-w-0 ${cfg.order}`}
      >
        {/* Top Competitor Info */}
        <div
          onClick={() => entry && onSelectStudent?.(entry.id)}
          className={`flex flex-col items-center text-center px-0.5 sm:px-2 pb-2 sm:pb-3 w-full min-w-0 ${
            entry && onSelectStudent ? 'cursor-pointer group' : ''
          }`}
        >
          {cfg.crown}

          {entry ? (
            <>
              <div className={`transition-transform duration-200 ${entry && onSelectStudent ? 'group-hover:scale-105' : ''}`}>
                {renderAvatar(entry, cfg.avatarSize, cfg.avatarRing, cfg.avatarBg)}
              </div>

              <div className="mt-2 sm:mt-3 w-full min-w-0 px-0.5">
                <div className="font-display text-[11px] sm:text-base font-extrabold text-slate-900 leading-tight sm:leading-snug line-clamp-2 break-words">
                  {entry.full_name}
                </div>
                {isCurrentUser && (
                  <span className="mt-0.5 inline-block rounded-full bg-sky-100 px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-extrabold text-sky-700">
                    أنت 🌟
                  </span>
                )}
              </div>

              <div
                className={`mt-1.5 sm:mt-2 inline-flex items-center gap-0.5 sm:gap-1 rounded-full px-2 sm:px-3.5 py-0.5 sm:py-1 text-[10px] sm:text-sm font-extrabold font-mono-num whitespace-nowrap ${cfg.pointsBadge}`}
                dir="ltr"
              >
                <Star className="h-2.5 w-2.5 sm:h-3.5 sm:w-3.5 fill-current shrink-0" />
                <span>{entry.points_balance}</span>
                <span className="hidden sm:inline font-sans text-[11px] font-bold mr-0.5">نقطة</span>
              </div>
              {Number(entry.current_streak || 0) > 0 && (
                <div className="mt-1 inline-flex items-center gap-0.5 rounded-full bg-orange-50 border border-orange-200 px-2 py-0.5 text-[9px] sm:text-[10px] font-extrabold text-orange-700 whitespace-nowrap">
                  <span>🔥</span>
                  <span className="font-mono-num">{entry.current_streak}</span>
                </div>
              )}
            </>
          ) : (
            <>
              <div
                className={`${cfg.avatarSize} flex items-center justify-center rounded-full border-2 border-dashed border-slate-300 bg-white/70 text-slate-300`}
              >
                <Star className="h-5 w-5 sm:h-7 sm:w-7" />
              </div>
              <div className="mt-2 sm:mt-3 font-display text-[11px] sm:text-sm font-bold text-slate-400">
                {cfg.placeholderTitle}
              </div>
              <div className="mt-1 sm:mt-1.5 rounded-full bg-slate-100 px-2 sm:px-3 py-0.5 sm:py-1 text-[10px] sm:text-[11px] font-bold text-slate-400">
                —
              </div>
            </>
          )}
        </div>

        {/* Elevated Olympic Step Block */}
        <div
          className={`w-full ${cfg.stepHeight} rounded-t-[18px] sm:rounded-t-[26px] border-t-4 ${cfg.stepBg} flex flex-col items-center justify-center px-1 sm:px-2 relative overflow-hidden`}
        >
          <div className="pointer-events-none absolute inset-x-0 top-0 h-4 sm:h-6 bg-white/25" />
          <div className={`font-display text-2xl sm:text-5xl font-extrabold leading-none drop-shadow-xs ${cfg.stepText}`}>
            {rank}
          </div>
          <div className={`mt-0.5 sm:mt-1 text-[10px] sm:text-xs font-extrabold ${cfg.stepText} opacity-90`}>
            <span className="sm:hidden">{cfg.label}</span>
            <span className="hidden sm:inline">{cfg.desktopLabel}</span>
          </div>
        </div>
      </div>
    );
  };

  if (loading && !payload) {
    return (
      <div className="space-y-5">
        <div className="rounded-3xl border border-slate-100 bg-white p-6 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.05)]">
          <div className="h-6 w-52 animate-pulse rounded-lg bg-slate-100 mx-auto" />
          <div className="mt-8 grid grid-cols-3 gap-4 items-end">
            <div className="h-44 animate-pulse rounded-t-3xl bg-slate-100" />
            <div className="h-56 animate-pulse rounded-t-3xl bg-amber-50" />
            <div className="h-36 animate-pulse rounded-t-3xl bg-orange-50" />
          </div>
        </div>
        <div className="space-y-2.5">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-16 animate-pulse rounded-2xl bg-white border border-slate-100" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="animate-fade-slide-up w-full max-w-full space-y-6">
      {/* Header Banner */}
      <div className="el-card-hover w-full max-w-full rounded-[28px] border border-amber-100 bg-gradient-to-l from-amber-50/80 via-white to-sky-50/70 p-5 sm:p-6 shadow-[0_10px_30px_-12px_rgba(15,23,42,0.08)]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-white shadow-md shrink-0">
              <Trophy className="h-7 w-7 animate-bounce-gentle" />
            </div>
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900">
                لوحة الشرف وأبطال المكتب
              </h1>
              <p className="mt-0.5 text-xs sm:text-sm font-semibold text-slate-500">
                منافسة مباركة في حفظ كتاب الله — نقاطك لا تنقص أبداً عند شراء الهدايا!
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadLeaderboard(true)}
            className="el-btn-press inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-white px-4 py-2 text-xs font-extrabold text-slate-700 shadow-xs hover:bg-amber-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-amber-500 ${refreshing ? 'animate-spin' : ''}`} />
            تحديث الترتيب
          </button>
        </div>

        {/* Personal Rank Banner for logged-in student */}
        {currentStudent && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50/90 px-4 py-3">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#00A8E8] font-mono-num text-base font-extrabold text-white shadow-xs shrink-0">
                #{currentStudent.entry.rank}
              </div>
              <div>
                <div className="font-display text-sm sm:text-base font-extrabold text-slate-900">
                  ترتيبك الحالي: المركز {currentStudent.entry.rank} من {payload?.summary.totalStudents || 0} بطل
                </div>
                <div className="text-xs font-semibold text-slate-600">
                  {currentStudent.entry.rank === 1
                    ? 'ما شاء الله! أنت في القمة الآن، واصل التألق 🌟'
                    : currentStudent.pointsToNext > 0
                    ? `يفصلك ${currentStudent.pointsToNext} نقطة فقط لتسبق ${currentStudent.entryAbove?.full_name}!`
                    : 'نقاطك متساوية مع المركز السابق، كل ورد جديد يصنع الفارق!'}
                </div>
              </div>
            </div>
            <div className="rounded-full bg-white px-3.5 py-1.5 font-mono-num text-sm font-extrabold text-[#0086BA] border border-sky-200">
              {currentStudent.entry.points_balance} نقطة
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          {error}
        </div>
      )}

      {/* OLYMPIC 3-STEP PODIUM (سلم الشرف في القمة) */}
      <div className="rounded-[26px] sm:rounded-[32px] border border-amber-100/90 bg-gradient-to-b from-sky-50/60 via-white to-amber-50/60 px-2 pt-5 pb-0 sm:px-8 sm:pt-10 shadow-[0_18px_44px_-16px_rgba(245,158,11,0.22)] overflow-hidden">
        <div className="mb-4 sm:mb-6 flex items-center justify-center gap-1.5 sm:gap-2 text-center">
          <Sparkles className="h-4 w-4 sm:h-5 sm:w-5 text-amber-400 animate-wiggle shrink-0" />
          <h2 className="font-display text-base sm:text-xl font-extrabold text-slate-900">
            منصة الأبطال الثلاثة الأوائل
          </h2>
          <Sparkles className="h-4 w-4 sm:h-5 sm:w-5 text-amber-400 animate-wiggle shrink-0" />
        </div>

        <div className="mx-auto grid max-w-3xl grid-cols-3 gap-1.5 sm:gap-4 items-end">
          {renderPodiumSlot(2, secondPlace)}
          {renderPodiumSlot(1, firstPlace)}
          {renderPodiumSlot(3, thirdPlace)}
        </div>
      </div>

      {/* CLEAN VERTICAL RANKED LIST BELOW PODIUM (RANK #4 ONWARD ONLY) */}
      {remainingEntries.length > 0 && (
        <div className="space-y-3">
          <div className="px-1 flex items-center gap-2">
            <Star className="h-4 w-4 text-sky-500 fill-sky-100" />
            <h3 className="font-display text-base font-extrabold text-slate-800">
              باقي أبطال المكتب
            </h3>
          </div>

          <div className="space-y-2.5">
            {remainingEntries.map((entry) => {
              const isCurrentUser = payload?.currentUserId === entry.id;
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onSelectStudent?.(entry.id)}
                  className={`el-card-hover flex w-full items-center justify-between gap-2 sm:gap-3 rounded-2xl border px-3 py-2.5 sm:px-4 sm:py-3 text-right transition ${
                    onSelectStudent ? 'cursor-pointer' : 'cursor-default'
                  } ${
                    isCurrentUser
                      ? 'border-[#00A8E8] bg-gradient-to-l from-sky-50 to-white ring-2 ring-[#00A8E8]/30 shadow-sm'
                      : 'border-slate-100 bg-white shadow-[0_6px_18px_-10px_rgba(15,23,42,0.08)] hover:border-sky-200'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                    <span
                      className={`inline-flex h-8 min-w-[36px] sm:h-9 sm:min-w-[42px] items-center justify-center rounded-xl px-1.5 sm:px-2 font-mono-num text-xs sm:text-sm font-extrabold shrink-0 ${
                        isCurrentUser
                          ? 'bg-[#00A8E8] text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      #{entry.rank}
                    </span>

                    {renderAvatar(
                      entry,
                      'h-9 w-9 sm:h-11 sm:w-11 text-sm sm:text-base',
                      isCurrentUser ? 'ring-2 ring-[#00A8E8]' : 'ring-2 ring-slate-100',
                      isCurrentUser
                        ? 'bg-gradient-to-br from-[#00A8E8] to-sky-600'
                        : 'bg-gradient-to-br from-slate-400 to-slate-500'
                    )}

                    <div className="min-w-0">
                      <div className="font-display text-sm sm:text-base font-extrabold text-slate-900 truncate">
                        {entry.full_name}
                        {isCurrentUser && (
                          <span className="mr-1.5 inline-block rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-extrabold text-[#0086BA]">
                            حسابك
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 sm:px-3.5 py-1 sm:py-1.5 font-mono-num text-xs sm:text-sm font-extrabold shrink-0 ${
                      isCurrentUser
                        ? 'bg-[#00A8E8] text-white'
                        : 'bg-sky-50 text-[#0086BA] border border-sky-100'
                    }`}
                    dir="ltr"
                  >
                    <Star className="h-3 w-3 sm:h-3.5 sm:w-3.5 fill-current" />
                    <span>{entry.points_balance}</span>
                    <span className="hidden sm:inline font-sans text-[11px] font-bold mr-0.5">نقطة</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
