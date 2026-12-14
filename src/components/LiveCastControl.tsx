import React, { useEffect, useRef, useState } from 'react';
import { Monitor, Radio, Smartphone, Power, CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react';
import type { LiveCastRole, LiveCastStatus, LiveCastTransport } from '../hooks/useLiveCast';

interface LiveCastControlProps {
  enabled: boolean;
  role: LiveCastRole;
  status: LiveCastStatus;
  transport: LiveCastTransport;
  pusherConfigured: boolean | null;
  lastSyncAt: string | null;
  errorMsg: string | null;
  compact?: boolean;
  onToggleEnabled: () => void;
  onSelectRole: (role: LiveCastRole) => void;
}

export const LiveCastControl: React.FC<LiveCastControlProps> = ({
  enabled,
  role,
  status,
  transport,
  pusherConfigured,
  lastSyncAt,
  errorMsg,
  compact = false,
  onToggleEnabled,
  onSelectRole,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const roleBadgeLabel = role === 'master' ? 'تحكم (Master)' : 'عرض (Viewer)';
  const transportLabel = transport === 'pusher' ? 'Pusher' : transport === 'ws' ? 'WS' : 'مباشر HTTP';

  return (
    <div ref={containerRef} className="relative max-w-full shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={`el-btn-press inline-flex max-w-full items-center gap-1.5 rounded-full border font-bold transition whitespace-nowrap cursor-pointer ${
          compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3.5 py-1.5 text-xs'
        } ${
          enabled
            ? role === 'master'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-800 shadow-[0_4px_12px_-4px_rgba(16,185,129,0.35)] hover:bg-emerald-100'
              : 'border-sky-300 bg-sky-50 text-sky-800 shadow-[0_4px_12px_-4px_rgba(14,165,233,0.35)] hover:bg-sky-100'
            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
        }`}
        title="مزامنة الشاشة المباشرة بين الأجهزة المفتوحة بنفس الحساب"
      >
        <span className="relative flex h-2 w-2 shrink-0">
          {enabled && status !== 'error' && (
            <span
              className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                role === 'master' ? 'bg-emerald-500' : 'bg-sky-500'
              }`}
            />
          )}
          <span
            className={`relative inline-flex rounded-full h-2 w-2 ${
              !enabled
                ? 'bg-slate-300'
                : status === 'error'
                ? 'bg-rose-500'
                : role === 'master'
                ? 'bg-emerald-500'
                : 'bg-sky-500'
            }`}
          />
        </span>
        <span className="truncate">مزامنة الشاشة المباشرة 📡</span>
        {enabled && (
          <span
            className={`hidden sm:inline rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
              role === 'master' ? 'bg-emerald-600 text-white' : 'bg-sky-600 text-white'
            }`}
          >
            {roleBadgeLabel}
          </span>
        )}
      </button>

      {open && (
        <div
          dir="rtl"
          className="fixed inset-x-3 top-16 mx-auto w-auto max-w-[380px] sm:inset-auto sm:top-auto sm:mx-0 sm:absolute sm:left-0 sm:right-auto sm:mt-2 sm:w-[320px] rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl z-50 space-y-3.5 text-right"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                <Radio className="h-4 w-4 text-sky-600 shrink-0" />
                <span>المزامنة التفاعلية المباشرة</span>
              </div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                مرآة فورية بين الأجهزة المفتوحة بنفس الحساب للتنقل والتمرير وتحديث البيانات.
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleEnabled}
              className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                enabled
                  ? 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
                  : 'bg-emerald-600 text-white hover:bg-emerald-700'
              }`}
            >
              <Power className="h-3.5 w-3.5" />
              {enabled ? 'إيقاف' : 'تشغيل'}
            </button>
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-bold text-slate-600">اختر دور هذا الجهاز:</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onSelectRole('master')}
                className={`flex flex-col items-start gap-1 rounded-xl border p-2.5 text-right transition cursor-pointer ${
                  role === 'master'
                    ? 'border-emerald-500 bg-emerald-50/70 text-emerald-900 ring-1 ring-emerald-500/30'
                    : 'border-slate-200 bg-slate-50/50 text-slate-700 hover:bg-slate-100/70'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-extrabold">
                  <Smartphone className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span>جهاز التحكم</span>
                </div>
                <span className="text-[10px] font-bold opacity-80">Master</span>
                <span className="text-[10px] text-slate-500 leading-tight">
                  يرسل التنقل والتمرير لحظياً كل 150ms
                </span>
              </button>

              <button
                type="button"
                onClick={() => onSelectRole('viewer')}
                className={`flex flex-col items-start gap-1 rounded-xl border p-2.5 text-right transition cursor-pointer ${
                  role === 'viewer'
                    ? 'border-sky-500 bg-sky-50/70 text-sky-900 ring-1 ring-sky-500/30'
                    : 'border-slate-200 bg-slate-50/50 text-slate-700 hover:bg-slate-100/70'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-extrabold">
                  <Monitor className="h-3.5 w-3.5 shrink-0 text-sky-600" />
                  <span>شاشة العرض</span>
                </div>
                <span className="text-[10px] font-bold opacity-80">Viewer</span>
                <span className="text-[10px] text-slate-500 leading-tight">
                  يتابع جهاز التحكم بسلاسة تلقائياً
                </span>
              </button>
            </div>
          </div>

          {enabled && (
            <div
              className={`rounded-xl border px-3 py-2 text-[11px] space-y-1 break-words ${
                status === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                  : status === 'connecting'
                  ? 'border-amber-200 bg-amber-50 text-amber-800'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-bold">
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  {status === 'connecting' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                  ) : status === 'error' ? (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="truncate">
                    {status === 'connecting'
                      ? 'جارٍ الاتصال بالمزامنة...'
                      : status === 'error'
                      ? 'تعذر الاتصال'
                      : role === 'master'
                      ? 'البث المباشر نشط من هذا الجهاز'
                      : 'شاشة العرض تستقبل الآن بسلاسة'}
                  </span>
                </span>
                {transport && (
                  <span className="shrink-0 rounded-md bg-white/80 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-700">
                    {transportLabel}
                  </span>
                )}
              </div>
              {errorMsg && (
                <div className="text-[10px] leading-relaxed text-amber-800 bg-amber-50/90 border border-amber-200/80 rounded-lg px-2 py-1">
                  {errorMsg}
                </div>
              )}
              {lastSyncAt && (
                <div className="text-[10px] opacity-80">
                  آخر تحديث: {new Date(lastSyncAt).toLocaleTimeString('ar-EG')}
                </div>
              )}
              {pusherConfigured === false && !errorMsg && (
                <div className="text-[10px] text-amber-700 pt-0.5 leading-relaxed">
                  تعمل المزامنة الآن عبر الخادم مباشرة؛ أضف إعدادات Pusher لتسريع البث أكثر.
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
