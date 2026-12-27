import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, Volume2, VolumeX, X, Sparkles, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { apiRequest, formatArabicDateTime } from '../lib/api';
import {
  isNotifSoundMuted,
  playNotificationChime,
  setNotifSoundMuted,
  syncUnreadBadges,
} from '../lib/notifications';
import type { AppNotification } from '../types';

interface NotificationCenterProps {
  realtimeTick?: number;
  onNavigate?: (link: string) => void;
  onUnreadCountChange?: (count: number) => void;
  compact?: boolean;
}

export const NotificationCenter: React.FC<NotificationCenterProps> = ({
  realtimeTick = 0,
  onNavigate,
  onUnreadCountChange,
  compact = false,
}) => {
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [muted, setMuted] = useState<boolean>(() => isNotifSoundMuted());
  const [toast, setToast] = useState<AppNotification | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const lastSeenMaxIdRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showArrivalToast = useCallback((item: AppNotification) => {
    setToast(item);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 5500);
  }, []);

  const loadNotifications = useCallback(
    async (isInitial = false) => {
      try {
        const res = await apiRequest<{
          notifications: AppNotification[];
          unreadCount: number;
        }>('/api/notifications?limit=35');

        const list = Array.isArray(res.notifications) ? res.notifications : [];
        const nextUnread = Number(res.unreadCount || 0);
        setNotifications(list);
        setUnreadCount(nextUnread);
        syncUnreadBadges(nextUnread);
        onUnreadCountChange?.(nextUnread);

        const maxId = list.reduce((acc, n) => (n.id > acc ? n.id : acc), 0);
        if (!isInitial && lastSeenMaxIdRef.current !== null && maxId > lastSeenMaxIdRef.current) {
          const newest = list.find((n) => n.id > (lastSeenMaxIdRef.current || 0) && !n.is_read);
          if (newest) {
            playNotificationChime();
            showArrivalToast(newest);
          }
        }
        lastSeenMaxIdRef.current = maxId;
      } catch {
        // Silent background polling
      }
    },
    [onUnreadCountChange, showArrivalToast]
  );

  useEffect(() => {
    void loadNotifications(true);
    const interval = window.setInterval(() => {
      void loadNotifications(false);
    }, 9000);
    return () => {
      window.clearInterval(interval);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, [loadNotifications]);

  useEffect(() => {
    if (realtimeTick > 0) {
      void loadNotifications(false);
    }
  }, [realtimeTick, loadNotifications]);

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

  const handleMarkRead = async (item: AppNotification) => {
    if (!item.is_read) {
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, is_read: 1 } : n))
      );
      setUnreadCount((prev) => {
        const next = Math.max(0, prev - 1);
        syncUnreadBadges(next);
        onUnreadCountChange?.(next);
        return next;
      });
      await apiRequest(`/api/notifications/${item.id}/read`, { method: 'POST' }).catch(() => undefined);
    }
    if (item.link && onNavigate) {
      onNavigate(item.link);
      setOpen(false);
      setToast(null);
    }
  };

  const handleMarkAllRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
    setUnreadCount(0);
    syncUnreadBadges(0);
    onUnreadCountChange?.(0);
    await apiRequest('/api/notifications/read-all', { method: 'POST' }).catch(() => undefined);
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    setNotifSoundMuted(next);
    if (!next) {
      playNotificationChime();
    }
  };

  const renderTypeIcon = (type: string) => {
    if (type === 'success') return <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />;
    if (type === 'warning') return <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />;
    if (type === 'error') return <AlertTriangle className="h-4 w-4 text-rose-500 shrink-0" />;
    return <Info className="h-4 w-4 text-sky-500 shrink-0" />;
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`el-btn-press relative inline-flex items-center justify-center rounded-full border border-slate-200/80 bg-white ${
          compact ? 'h-9 w-9' : 'p-2'
        } text-slate-700 shadow-xs hover:bg-sky-50 hover:text-sky-700 cursor-pointer`}
        title="الإشعارات"
        aria-label="الإشعارات"
      >
        <Bell className={`${compact ? 'h-4 w-4' : 'h-4 w-4'} ${unreadCount > 0 ? 'animate-wiggle text-sky-600' : ''}`} />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -left-1.5 flex min-w-[19px] h-[19px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-extrabold text-white shadow-sm ring-2 ring-white tabular-nums">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-x-3 top-16 z-50 sm:absolute sm:inset-x-auto sm:left-0 sm:top-full sm:mt-2 sm:w-96 rounded-3xl border border-slate-200 bg-white shadow-[0_20px_50px_-12px_rgba(15,23,42,0.22)] overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-gradient-to-l from-sky-50 to-white px-4 py-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-sky-600" />
              <span className="text-sm font-extrabold text-slate-900">الإشعارات</span>
              {unreadCount > 0 && (
                <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-extrabold text-white tabular-nums">
                  {unreadCount} غير مقروء
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={toggleMute}
                className={`rounded-lg p-1.5 text-xs transition cursor-pointer ${
                  muted ? 'bg-slate-100 text-slate-400' : 'bg-sky-100/70 text-sky-700 hover:bg-sky-100'
                }`}
                title={muted ? 'تشغيل صوت الإشعارات' : 'كتم صوت الإشعارات'}
              >
                {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleMarkAllRead()}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                  title="تحديد الكل كمقروء"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  قراءة الكل
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="max-h-[60vh] sm:max-h-96 overflow-y-auto divide-y divide-slate-100">
            {notifications.length === 0 ? (
              <div className="px-5 py-10 text-center space-y-2">
                <Bell className="h-8 w-8 mx-auto text-slate-300" />
                <p className="text-xs font-bold text-slate-500">لا توجد إشعارات حالياً.</p>
              </div>
            ) : (
              notifications.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void handleMarkRead(item)}
                  className={`w-full text-right px-4 py-3 transition flex items-start gap-2.5 cursor-pointer ${
                    item.is_read ? 'bg-white hover:bg-slate-50' : 'bg-sky-50/70 hover:bg-sky-50'
                  }`}
                >
                  <div className="mt-0.5">{renderTypeIcon(item.type)}</div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-xs ${item.is_read ? 'font-bold text-slate-700' : 'font-extrabold text-slate-950'} truncate`}>
                        {item.title}
                      </span>
                      {!item.is_read && <span className="h-2 w-2 rounded-full bg-rose-500 shrink-0" />}
                    </div>
                    <p className="text-[11px] text-slate-600 leading-relaxed line-clamp-2">{item.body}</p>
                    <div className="text-[10px] text-slate-400">{formatArabicDateTime(item.created_at)}</div>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Floating Arrival Toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-24 lg:bottom-4 left-3 right-3 sm:left-4 sm:right-auto sm:w-96 z-50 rounded-2xl border border-sky-200 bg-white p-3.5 shadow-[0_18px_40px_-10px_rgba(15,23,42,0.28)] flex items-start gap-3 animate-fade-up"
        >
          <div className="mt-0.5 rounded-xl bg-sky-50 p-2">{renderTypeIcon(toast.type)}</div>
          <button
            type="button"
            onClick={() => void handleMarkRead(toast)}
            className="min-w-0 flex-1 text-right cursor-pointer"
          >
            <div className="text-xs font-extrabold text-slate-900 truncate">{toast.title}</div>
            <div className="mt-0.5 text-[11px] text-slate-600 line-clamp-2">{toast.body}</div>
          </button>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer shrink-0"
            aria-label="إغلاق التنبيه"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
};
