import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, MessageCircle, Volume2, VolumeX, X } from 'lucide-react';
import { apiRequest, formatArabicDateTime, getImpersonationId, getMemoryToken } from '../lib/api';
import type { AppNotification, AuthSession } from '../types';

const MUTE_STORAGE_KEY = 'omara_notif_muted_v1';
const POLL_INTERVAL_MS = 8000;

interface NotificationCenterProps {
  session: AuthSession;
  onNavigate?: (link: string) => void;
  onUnreadChange?: (count: number) => void;
  /** Render the floating toast stack and play audio chime (enable on only 1 instance per page) */
  isPrimary?: boolean;
  /** External trigger counter when a WebSocket event arrives */
  realtimeTick?: number;
}

function playNotificationChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const tone = (freq: number, start: number, dur: number, gainVal: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + start);
      gain.gain.setValueAtTime(0.0001, now + start);
      gain.gain.exponentialRampToValueAtTime(gainVal, now + start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + dur + 0.02);
    };

    // Subtle WhatsApp-inspired gentle two-note chime
    tone(660, 0, 0.14, 0.09);
    tone(880, 0.11, 0.22, 0.08);
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 600);
  } catch {
    // Browser autoplay policy or unavailable AudioContext — silently ignore
  }
}

export const NotificationCenter: React.FC<NotificationCenterProps> = ({
  session,
  onNavigate,
  onUnreadChange,
  isPrimary = true,
  realtimeTick = 0,
}) => {
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [toasts, setToasts] = useState<AppNotification[]>([]);
  const [muted, setMuted] = useState<boolean>(() => {
    try {
      return localStorage.getItem(MUTE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const panelRef = useRef<HTMLDivElement | null>(null);
  const initializedRef = useRef(false);
  const seenIdsRef = useRef<Set<number>>(new Set());
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const toggleMute = () => {
    setMuted((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(MUTE_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const pushIncomingToast = useCallback(
    (item: AppNotification) => {
      if (!isPrimary) return;
      setToasts((prev) => {
        if (prev.some((t) => t.id === item.id)) return prev;
        return [item, ...prev].slice(0, 3);
      });
      if (!mutedRef.current) {
        playNotificationChime();
      }
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== item.id));
      }, 6500);
    },
    [isPrimary]
  );

  const fetchNotifications = useCallback(async () => {
    try {
      const res = await apiRequest<{ notifications: AppNotification[]; unreadCount: number }>(
        '/api/notifications',
        { timeoutMs: 8000 }
      );
      const list = Array.isArray(res.notifications) ? res.notifications : [];
      const count = typeof res.unreadCount === 'number' ? res.unreadCount : list.filter((n) => !n.is_read).length;

      if (!initializedRef.current) {
        initializedRef.current = true;
        seenIdsRef.current = new Set(list.map((n) => n.id));
      } else {
        const freshUnread = list.filter((n) => !n.is_read && !seenIdsRef.current.has(n.id));
        for (const item of list) {
          seenIdsRef.current.add(item.id);
        }
        if (freshUnread.length > 0 && isPrimary) {
          pushIncomingToast(freshUnread[0]);
        }
      }

      setNotifications(list);
      setUnreadCount(count);
      onUnreadChange?.(count);
    } catch {
      // Silently ignore transient polling errors
    }
  }, [isPrimary, onUnreadChange, pushIncomingToast]);

  // Initial fetch + 8-second polling
  useEffect(() => {
    initializedRef.current = false;
    seenIdsRef.current.clear();
    void fetchNotifications();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void fetchNotifications();
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [session.role, session.user?.id, fetchNotifications]);

  // Refresh whenever parent realtimeTick increments
  useEffect(() => {
    if (realtimeTick > 0) {
      void fetchNotifications();
    }
  }, [realtimeTick, fetchNotifications]);

  // Direct WebSocket listener for instant WhatsApp-style push (primary instance only)
  useEffect(() => {
    if (!isPrimary) return;
    const token = getMemoryToken();
    if (!token) return;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    let ws: WebSocket | null = null;
    let closed = false;

    try {
      ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      ws.onopen = () => {
        ws?.send(
          JSON.stringify({
            type: 'auth',
            token,
            kind: session.kind,
            impersonateId: getImpersonationId(),
          })
        );
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as { type?: string; payload?: AppNotification };
          if (msg.type === 'notification:new' && msg.payload && typeof msg.payload.id === 'number') {
            const incoming = msg.payload;
            if (!seenIdsRef.current.has(incoming.id)) {
              seenIdsRef.current.add(incoming.id);
              setNotifications((prev) => {
                if (prev.some((n) => n.id === incoming.id)) return prev;
                const next = [incoming, ...prev].slice(0, 40);
                const nextUnread = next.filter((n) => !n.is_read).length;
                setUnreadCount(nextUnread);
                onUnreadChange?.(nextUnread);
                return next;
              });
              pushIncomingToast(incoming);
            }
          }
        } catch {
          // Ignore malformed WS payloads
        }
      };
    } catch {
      // Polling fallback handles everything cleanly
    }

    return () => {
      closed = true;
      if (ws && !closed) ws.close();
      ws?.close();
    };
  }, [isPrimary, session.kind, session.user?.id, onUnreadChange, pushIncomingToast]);

  // Close dropdown on outside click
  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const handleMarkOneRead = async (item: AppNotification) => {
    setNotifications((prev) => {
      const next = prev.map((n) => (n.id === item.id ? { ...n, is_read: 1 } : n));
      const nextUnread = next.filter((n) => !n.is_read).length;
      setUnreadCount(nextUnread);
      onUnreadChange?.(nextUnread);
      return next;
    });
    setToasts((prev) => prev.filter((t) => t.id !== item.id));
    await apiRequest(`/api/notifications/${item.id}/read`, { method: 'POST' }).catch(() => undefined);
    setOpen(false);
    if (item.link) {
      onNavigate?.(item.link);
    } else if (session.role === 'student') {
      onNavigate?.('notifications');
    }
  };

  const handleMarkAllRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
    setUnreadCount(0);
    onUnreadChange?.(0);
    await apiRequest('/api/notifications/read-all', { method: 'POST' }).catch(() => undefined);
  };

  return (
    <>
      <div className="relative" ref={panelRef}>
        <button
          type="button"
          onClick={() => {
            setOpen((prev) => !prev);
            if (!open) void fetchNotifications();
          }}
          className="el-btn-press relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200/90 bg-white text-slate-700 shadow-xs hover:bg-emerald-50 hover:text-emerald-700 cursor-pointer"
          aria-label="الإشعارات"
          title="الإشعارات والتنبيهات الفورية"
        >
          <Bell className="h-4 w-4" />
          {unreadCount > 0 && (
            <span className="absolute -top-1 -right-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-extrabold text-white shadow-sm ring-2 ring-white">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </button>

        {open && (
          <div
            className="fixed sm:absolute left-3 right-3 sm:left-0 sm:right-auto top-16 sm:top-11 z-50 sm:w-96 rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
            dir="rtl"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-emerald-50/60 px-4 py-3">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-emerald-700" />
                <span className="text-sm font-extrabold text-slate-900">الإشعارات</span>
                {unreadCount > 0 && (
                  <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                    {unreadCount} جديد
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={toggleMute}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  title={muted ? 'تشغيل صوت الإشعارات' : 'كتم صوت الإشعارات'}
                >
                  {muted ? <VolumeX className="h-3.5 w-3.5 text-rose-500" /> : <Volume2 className="h-3.5 w-3.5 text-emerald-600" />}
                  <span className="hidden sm:inline">{muted ? 'صامت' : 'الصوت'}</span>
                </button>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleMarkAllRead()}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 cursor-pointer"
                  >
                    <CheckCheck className="h-3.5 w-3.5" />
                    الكل مقروء
                  </button>
                )}
              </div>
            </div>

            <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
              {notifications.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-slate-500">
                  لا توجد إشعارات حالياً. ستظهر هنا جميع التنبيهات وردود أولياء الأمور فوراً.
                </div>
              ) : (
                notifications.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => void handleMarkOneRead(n)}
                    className={`w-full text-right px-4 py-3 transition hover:bg-emerald-50/50 cursor-pointer ${
                      !n.is_read ? 'bg-emerald-50/35' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {!n.is_read && <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />}
                        <span className={`text-xs font-extrabold truncate ${!n.is_read ? 'text-slate-900' : 'text-slate-700'}`}>
                          {n.title}
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-400 shrink-0">
                        {formatArabicDateTime(n.created_at)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600 line-clamp-2">{n.body}</p>
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* WhatsApp-Style Floating Toast Banner */}
      {isPrimary && toasts.length > 0 && (
        <div
          className="fixed bottom-4 left-4 z-[70] flex w-[min(92vw,360px)] flex-col gap-2.5 pointer-events-none"
          dir="rtl"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-emerald-200 bg-white p-3.5 shadow-[0_14px_38px_-10px_rgba(16,185,129,0.35)] border-r-4 border-r-emerald-500 animate-in fade-in slide-in-from-left-4"
            >
              <button
                type="button"
                onClick={() => void handleMarkOneRead(toast)}
                className="flex flex-1 items-start gap-2.5 text-right min-w-0 cursor-pointer"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white shadow-xs">
                  <MessageCircle className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-extrabold text-slate-900 truncate">{toast.title}</div>
                  <div className="mt-0.5 text-xs text-slate-600 line-clamp-2 leading-relaxed">
                    {toast.body}
                  </div>
                  <div className="mt-1 text-[10px] font-bold text-emerald-700">اضغط للفتح الآن</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
};
