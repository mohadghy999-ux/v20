import React, { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';

interface TopBarClockProps {
  compact?: boolean;
  className?: string;
}

function getCairoClockParts(now: Date) {
  const weekday = new Intl.DateTimeFormat('ar-EG', {
    timeZone: 'Africa/Cairo',
    weekday: 'long',
  }).format(now);

  const dateText = new Intl.DateTimeFormat('ar-EG', {
    timeZone: 'Africa/Cairo',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(now);

  const hmParts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Cairo',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).formatToParts(now);

  const hour = hmParts.find((p) => p.type === 'hour')?.value || '12';
  const minute = hmParts.find((p) => p.type === 'minute')?.value || '00';
  const second = hmParts.find((p) => p.type === 'second')?.value || '00';
  const dayPeriodRaw = (hmParts.find((p) => p.type === 'dayPeriod')?.value || 'AM').toUpperCase();
  const periodAr = dayPeriodRaw === 'PM' ? 'م' : 'ص';

  return {
    weekday,
    dateText,
    timeFull: `${hour}:${minute}:${second} ${periodAr}`,
    timeShort: `${hour}:${minute} ${periodAr}`,
  };
}

export const TopBarClock: React.FC<TopBarClockProps> = ({ compact = false, className = '' }) => {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const { weekday, dateText, timeFull, timeShort } = getCairoClockParts(now);

  if (compact) {
    return (
      <div
        className={`inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-slate-50/90 px-2.5 py-1 text-[10px] sm:text-[11px] font-bold text-slate-700 whitespace-nowrap ${className}`}
        title={`${weekday} — ${dateText} — ${timeFull}`}
      >
        <Clock className="h-3 w-3 text-[#00A8E8] shrink-0" />
        <span className="font-mono-num text-slate-900" dir="ltr">
          {timeShort}
        </span>
        <span className="text-slate-300">·</span>
        <span>{weekday}</span>
        <span className="hidden sm:inline text-slate-400">{dateText}</span>
      </div>
    );
  }

  return (
    <div
      className={`inline-flex items-center gap-2 rounded-full border border-slate-200/80 bg-white/90 px-3 py-1.5 text-[11px] font-bold text-slate-700 shadow-2xs whitespace-nowrap ${className}`}
      title="الوقت واليوم والتاريخ بتوقيت القاهرة"
    >
      <Clock className="h-3.5 w-3.5 text-[#00A8E8] shrink-0" />
      <span className="font-mono-num font-extrabold text-slate-900" dir="ltr">
        {timeFull}
      </span>
      <span className="text-slate-300">|</span>
      <span className="text-[#0086BA] font-extrabold">{weekday}</span>
      <span className="text-slate-500">{dateText}</span>
    </div>
  );
};
