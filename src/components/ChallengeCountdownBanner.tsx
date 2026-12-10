import React, { useEffect, useRef, useState } from 'react';
import { Hourglass } from 'lucide-react';

interface ChallengeCountdownBannerProps {
  endsAt?: string | null;
  challengeTitle?: string | null;
  challengeStatus?: 'draft' | 'active' | 'ended' | null;
  onExpired?: () => void;
}

export const ChallengeCountdownBanner: React.FC<ChallengeCountdownBannerProps> = ({
  endsAt,
  challengeTitle,
  challengeStatus,
  onExpired,
}) => {
  const endMs = endsAt ? Date.parse(endsAt) : NaN;
  const hasChallengeTimer = Number.isFinite(endMs);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const triggeredExpiryRef = useRef<string | null>(null);
  const onExpiredRef = useRef(onExpired);
  onExpiredRef.current = onExpired;

  const isForceEnded = challengeStatus === 'ended';
  const diffMs = hasChallengeTimer && !isForceEnded ? Math.max(0, endMs - nowMs) : 0;
  const challengeExpired = isForceEnded || (hasChallengeTimer && diffMs <= 0);

  useEffect(() => {
    setNowMs(Date.now());
    if (!hasChallengeTimer || isForceEnded) return;
    if (Date.now() >= endMs) return;

    const timer = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= endMs) {
        window.clearInterval(timer);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [endsAt, endMs, hasChallengeTimer, isForceEnded]);

  useEffect(() => {
    if (!endsAt || !hasChallengeTimer || isForceEnded) return;
    if (diffMs <= 0 && triggeredExpiryRef.current !== endsAt) {
      triggeredExpiryRef.current = endsAt;
      const delayTimer = window.setTimeout(() => {
        onExpiredRef.current?.();
      }, 1500);
      return () => window.clearTimeout(delayTimer);
    }
  }, [endsAt, hasChallengeTimer, isForceEnded, diffMs]);

  const totalSec = Math.floor(diffMs / 1000);
  const cDays = String(Math.floor(totalSec / 86400)).padStart(2, '0');
  const cHours = String(Math.floor((totalSec % 86400) / 3600)).padStart(2, '0');
  const cMins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const cSecs = String(totalSec % 60).padStart(2, '0');

  return (
    <div className="flex flex-col items-center pt-1">
      <div className="flex w-44 justify-between px-4">
        <span className="h-4 w-1 rounded-full bg-gradient-to-b from-amber-300 to-rose-400" />
        <span className="h-4 w-1 rounded-full bg-gradient-to-b from-amber-300 to-rose-400" />
      </div>
      <div
        className={`animate-hanging-sway relative w-full max-w-[420px] rounded-[24px] px-5 py-4 text-white shadow-[0_18px_36px_-12px_rgba(234,88,12,0.48)] ${
          challengeExpired
            ? 'bg-gradient-to-l from-emerald-600 via-teal-600 to-cyan-600'
            : 'bg-gradient-to-l from-[#FB923C] via-[#F97316] to-[#DC2626]'
        }`}
      >
        {challengeTitle && (
          <div className="mb-1.5 text-center">
            <span className="inline-block rounded-full bg-white/15 px-3 py-0.5 text-[11px] font-extrabold text-white/95 backdrop-blur-xs">
              {challengeTitle}
            </span>
          </div>
        )}
        <div className="mb-3 flex items-center justify-center gap-2 text-xs sm:text-sm font-extrabold tracking-wide">
          <Hourglass className="h-4 w-4 animate-float-slow" />
          <span>
            {challengeExpired
              ? 'انتهى التحدي وتم سحب الفائزين عشوائياً'
              : hasChallengeTimer
              ? 'الوقت الباقي لنهاية التحدي'
              : 'تحدي الجوائز والمكافآت'}
          </span>
        </div>
        <div className="flex items-center justify-center gap-2 font-mono-num" dir="ltr">
          {[
            { val: cDays, label: 'يوم' },
            { val: cHours, label: 'ساعة' },
            { val: cMins, label: 'دقيقة' },
            { val: cSecs, label: 'ثانية' },
          ].map((tile, idx) => (
            <React.Fragment key={tile.label}>
              {idx > 0 && <span className="text-base font-extrabold text-white/75 -mt-3">:</span>}
              <div className="flex min-w-[62px] flex-col items-center justify-center rounded-2xl bg-black/15 px-2.5 py-2 backdrop-blur-xs border border-white/15">
                <span className="text-xl sm:text-2xl font-extrabold leading-none">{tile.val}</span>
                <span className="mt-1 text-[10px] font-bold text-white/90">{tile.label}</span>
              </div>
            </React.Fragment>
          ))}
        </div>
      </div>
    </div>
  );
};
