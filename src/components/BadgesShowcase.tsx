import React from 'react';
import { Award, Lock, Sparkles, X } from 'lucide-react';
import type { StudentBadgeItem } from '../types';

const THEME_CLASSES: Record<
  StudentBadgeItem['colorTheme'],
  { unlockedBg: string; border: string; bar: string; text: string; pill: string }
> = {
  amber: {
    unlockedBg: 'bg-gradient-to-br from-amber-50 via-yellow-50 to-orange-50',
    border: 'border-amber-300',
    bar: 'bg-gradient-to-l from-amber-500 to-orange-400',
    text: 'text-amber-900',
    pill: 'bg-amber-200/80 text-amber-950',
  },
  emerald: {
    unlockedBg: 'bg-gradient-to-br from-emerald-50 via-teal-50 to-green-50',
    border: 'border-emerald-300',
    bar: 'bg-gradient-to-l from-emerald-500 to-teal-400',
    text: 'text-emerald-900',
    pill: 'bg-emerald-200/80 text-emerald-950',
  },
  sky: {
    unlockedBg: 'bg-gradient-to-br from-sky-50 via-blue-50 to-cyan-50',
    border: 'border-sky-300',
    bar: 'bg-gradient-to-l from-sky-500 to-blue-400',
    text: 'text-sky-900',
    pill: 'bg-sky-200/80 text-sky-950',
  },
  violet: {
    unlockedBg: 'bg-gradient-to-br from-violet-50 via-purple-50 to-fuchsia-50',
    border: 'border-violet-300',
    bar: 'bg-gradient-to-l from-violet-500 to-purple-400',
    text: 'text-violet-900',
    pill: 'bg-violet-200/80 text-violet-950',
  },
  rose: {
    unlockedBg: 'bg-gradient-to-br from-rose-50 via-pink-50 to-amber-50',
    border: 'border-rose-300',
    bar: 'bg-gradient-to-l from-rose-500 to-pink-400',
    text: 'text-rose-900',
    pill: 'bg-rose-200/80 text-rose-950',
  },
};

interface BadgesShowcaseProps {
  badges: StudentBadgeItem[];
  currentStreak?: number;
  bestStreak?: number;
}

export const BadgesShowcase: React.FC<BadgesShowcaseProps> = ({
  badges,
  currentStreak = 0,
  bestStreak = 0,
}) => {
  const unlockedCount = badges.filter((b) => b.unlocked).length;

  return (
    <div className="rounded-3xl border border-amber-200/90 bg-white p-4 sm:p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-white shadow-sm">
            <Award className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
              خزانة الأوسمة
            </h3>
            <p className="text-[11px] font-semibold text-slate-500">
              حصلت على{' '}
              <span className="font-mono-num font-extrabold text-amber-700">
                {unlockedCount}
              </span>{' '}
              من {badges.length} أوسمة مميزة
            </p>
          </div>
        </div>
        {(currentStreak > 0 || bestStreak > 0) && (
          <div className="flex items-center gap-1.5 rounded-full bg-orange-50 border border-orange-200 px-3 py-1 text-[11px] font-extrabold text-orange-800">
            <span>🔥</span>
            <span>ملتزم: {currentStreak}</span>
            {bestStreak > currentStreak && (
              <span className="text-orange-600/80">· أفضل: {bestStreak}</span>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {badges.map((badge) => {
          const theme = THEME_CLASSES[badge.colorTheme] || THEME_CLASSES.amber;
          const pct = Math.min(
            100,
            Math.round((Math.min(badge.progress, badge.target) / Math.max(1, badge.target)) * 100)
          );

          return (
            <div
              key={badge.key}
              className={`relative rounded-2xl border-2 p-3.5 transition ${
                badge.unlocked
                  ? `${theme.unlockedBg} ${theme.border} shadow-sm`
                  : 'border-dashed border-slate-200 bg-slate-50/70'
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl shadow-xs ${
                    badge.unlocked
                      ? 'bg-white ring-2 ring-white animate-bounce-gentle'
                      : 'bg-slate-200/80 grayscale opacity-60'
                  }`}
                >
                  {badge.unlocked ? badge.emoji : <Lock className="h-5 w-5 text-slate-500" />}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <h4
                      className={`text-xs sm:text-sm font-extrabold truncate ${
                        badge.unlocked ? theme.text : 'text-slate-600'
                      }`}
                    >
                      {badge.titleAr}
                    </h4>
                    {badge.unlocked && (
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${theme.pill}`}>
                        مفتوح ✓
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] font-semibold text-slate-600 leading-relaxed">
                    {badge.unlocked ? badge.descriptionAr : badge.hintAr}
                  </p>
                </div>
              </div>

              {!badge.unlocked && badge.target > 1 && (
                <div className="mt-3 space-y-1">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className={`h-full rounded-full ${theme.bar} transition-all duration-500`}
                      style={{ width: `${Math.max(4, pct)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[10px] font-bold text-slate-500 font-mono-num">
                    <span>التقدم</span>
                    <span>
                      {badge.progress} / {badge.target}
                    </span>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

interface BadgeUnlockPopupProps {
  badges: StudentBadgeItem[];
  onClose: () => void;
}

export const BadgeUnlockPopup: React.FC<BadgeUnlockPopupProps> = ({ badges, onClose }) => {
  if (badges.length === 0) return null;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-3xl border-4 border-amber-300 bg-gradient-to-b from-amber-50 via-white to-orange-50 p-6 text-center shadow-2xl space-y-4 animate-pop-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-end -mt-2 -ml-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-amber-300 via-yellow-400 to-orange-400 text-5xl shadow-lg animate-bounce-gentle">
          {badges[0].emoji}
        </div>
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-900">
            <Sparkles className="h-3.5 w-3.5" />
            مبارك يا بطل! وسام جديد
          </div>
          <h3 className="text-xl font-extrabold text-slate-900">
            {badges.length === 1 ? badges[0].titleAr : `فتحت ${badges.length} أوسمة جديدة!`}
          </h3>
          <p className="text-xs sm:text-sm font-semibold text-slate-600">
            {badges.map((b) => `${b.emoji} ${b.titleAr}`).join(' · ')}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[46px] rounded-2xl bg-gradient-to-l from-amber-500 to-orange-500 px-5 py-2.5 text-sm font-extrabold text-white shadow-md hover:from-amber-600 hover:to-orange-600 cursor-pointer"
        >
          الحمد لله! استمر يا بطل 🌟
        </button>
      </div>
    </div>
  );
};
