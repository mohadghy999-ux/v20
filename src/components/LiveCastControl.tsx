import React, { useEffect, useRef, useState } from 'react';
import {
  Radio,
  Power,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  PictureInPicture2,
  ArrowLeftRight,
} from 'lucide-react';
import type { LiveCastStatus, LiveCastTransport } from '../hooks/useLiveCast';

interface LiveCastControlProps {
  enabled: boolean;
  status: LiveCastStatus;
  transport: LiveCastTransport;
  pusherConfigured: boolean | null;
  lastSyncAt: string | null;
  errorMsg: string | null;
  isPiPOpen?: boolean;
  piPSupported?: boolean;
  pipError?: string | null;
  compact?: boolean;
  onToggleEnabled: () => void;
  onTogglePiP?: () => void;
}

export const LiveCastControl: React.FC<LiveCastControlProps> = ({
  enabled,
  status,
  transport,
  pusherConfigured,
  lastSyncAt,
  errorMsg,
  isPiPOpen = false,
  piPSupported = true,
  pipError = null,
  compact = false,
  onToggleEnabled,
  onTogglePiP,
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

  const transportLabel = transport === 'pusher' ? 'Pusher' : transport === 'ws' ? 'WS' : 'مباشر HTTP';

  return (
    <div ref={containerRef} data-sync-ignore="true" className="relative max-w-full shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={`el-btn-press inline-flex max-w-full items-center gap-1.5 rounded-full border font-bold transition whitespace-nowrap cursor-pointer ${
          compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3.5 py-1.5 text-xs'
        } ${
          enabled
            ? 'border-emerald-300 bg-emerald-50 text-emerald-800 shadow-[0_4px_12px_-4px_rgba(16,185,129,0.35)] hover:bg-emerald-100'
            : isPiPOpen
            ? 'border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100'
            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
        }`}
        title="مزامنة الشاشة المباشرة المتبادلة والنافذة العائمة فوق المواقع"
      >
        <span className="relative flex h-2 w-2 shrink-0">
          {enabled && status !== 'error' && (
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 bg-emerald-500" />
          )}
          <span
            className={`relative inline-flex rounded-full h-2 w-2 ${
              !enabled
                ? isPiPOpen
                  ? 'bg-sky-500'
                  : 'bg-slate-300'
                : status === 'error'
                ? 'bg-rose-500'
                : 'bg-emerald-500'
            }`}
          />
        </span>
        <span className="truncate">مزامنة الشاشة المباشرة 📡</span>
        {enabled && (
          <span className="hidden sm:inline rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
            متبادل
          </span>
        )}
      </button>

      {open && (
        <div
          dir="rtl"
          className="fixed inset-x-3 top-16 mx-auto w-auto max-w-[390px] sm:inset-auto sm:top-auto sm:mx-0 sm:absolute sm:left-0 sm:right-auto sm:mt-2 sm:w-[340px] rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl z-50 space-y-3.5 text-right"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                <Radio className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>المزامنة المتبادلة المباشرة</span>
              </div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                الجهازان يعرضان بعضهما في نفس اللحظة: أي ضغطة أو كتابة أو صوت AI على الكمبيوتر تتنفذ فوراً على الموبايل والعكس.
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleEnabled}
              className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                enabled
                  ? 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
                  : 'bg-emerald-600 text-white hover:bg-emerald-700'
              }`}
            >
              <Power className="h-3.5 w-3.5" />
              {enabled ? 'إيقاف' : 'تشغيل'}
            </button>
          </div>

          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/60 px-3 py-2.5 flex items-center gap-2.5">
            <ArrowLeftRight className="h-4 w-4 text-emerald-700 shrink-0" />
            <div className="text-[11px] leading-relaxed text-emerald-950 font-semibold">
              تم توحيد التحكم: بمجرد التشغيل يصبح الكمبيوتر والموبايل مرآة واحدة متبادلة بدون تحديد جهاز إرسال أو عرض.
            </div>
          </div>

          {onTogglePiP && piPSupported && (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={onTogglePiP}
                className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs font-extrabold transition cursor-pointer ${
                  isPiPOpen
                    ? 'border-sky-500 bg-sky-50 text-sky-900'
                    : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-sky-50/70 hover:border-sky-300'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <PictureInPicture2 className="h-4 w-4 text-sky-600 shrink-0" />
                  <span className="truncate">
                    {isPiPOpen ? 'إغلاق النافذة العائمة فوق المواقع' : 'عرض مستمر فوق أي موقع آخر (PiP)'}
                  </span>
                </span>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                    isPiPOpen ? 'bg-sky-600 text-white' : 'bg-white border border-slate-200 text-slate-600'
                  }`}
                >
                  {isPiPOpen ? 'مفتوحة' : 'فتح'}
                </span>
              </button>
              <p className="text-[10px] text-slate-500 leading-relaxed px-0.5">
                تُبقي الشاشة والرد الصوتي ظاهرين في نافذة صغيرة دائمة حتى لو خرجت من المنصة وفتحت أي موقع أو تطبيق آخر.
              </p>
              {pipError && (
                <div className="text-[10px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1">
                  {pipError}
                </div>
              )}
            </div>
          )}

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
                      : 'المزامنة المتبادلة نشطة بين الأجهزة'}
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
                  آخر مزامنة: {new Date(lastSyncAt).toLocaleTimeString('ar-EG')}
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
