import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCheck,
  CheckCircle2,
  Clock,
  MessageSquareText,
  Phone,
  RefreshCw,
  Search,
  User,
} from 'lucide-react';
import { apiRequest, formatArabicDateTime } from '../lib/api';
import type { AbsenceExcuse } from '../types';

interface AbsenceExcusesPanelProps {
  realtimeTick?: number;
  onUnreadChange?: (count: number) => void;
}

export const AbsenceExcusesPanel: React.FC<AbsenceExcusesPanelProps> = ({
  realtimeTick = 0,
  onUnreadChange,
}) => {
  const [excuses, setExcuses] = useState<AbsenceExcuse[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'unread' | 'read'>('all');
  const [search, setSearch] = useState('');
  const [markingId, setMarkingId] = useState<number | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const loadExcuses = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      setError(null);
      try {
        const res = await apiRequest<{ excuses: AbsenceExcuse[]; unreadCount: number }>(
          '/api/admin/absence-excuses'
        );
        const list = Array.isArray(res.excuses) ? res.excuses : [];
        setExcuses(list);
        onUnreadChange?.(res.unreadCount ?? list.filter((e) => !e.is_read).length);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذر تحميل أعذار الغياب.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onUnreadChange]
  );

  useEffect(() => {
    void loadExcuses(false);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void loadExcuses(true);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [loadExcuses]);

  useEffect(() => {
    if (realtimeTick > 0) {
      void loadExcuses(true);
    }
  }, [realtimeTick, loadExcuses]);

  const handleMarkRead = async (id: number) => {
    setMarkingId(id);
    setExcuses((prev) => {
      const next = prev.map((e) => (e.id === id ? { ...e, is_read: 1 } : e));
      onUnreadChange?.(next.filter((e) => !e.is_read).length);
      return next;
    });
    try {
      await apiRequest(`/api/admin/absence-excuses/${id}/read`, { method: 'POST' });
    } catch {
      void loadExcuses(true);
    } finally {
      setMarkingId(null);
    }
  };

  const handleMarkAllRead = async () => {
    setMarkingAll(true);
    setExcuses((prev) => prev.map((e) => ({ ...e, is_read: 1 })));
    onUnreadChange?.(0);
    try {
      await apiRequest('/api/admin/absence-excuses/read-all', { method: 'POST' });
    } catch {
      void loadExcuses(true);
    } finally {
      setMarkingAll(false);
    }
  };

  const unreadCount = useMemo(() => excuses.filter((e) => !e.is_read).length, [excuses]);

  const todayIso = useMemo(() => {
    const shifted = new Date(Date.now() - 3 * 60 * 60 * 1000);
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Cairo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(shifted);
  }, []);

  const todayCount = useMemo(
    () => excuses.filter((e) => e.absence_date === todayIso).length,
    [excuses, todayIso]
  );

  const filteredExcuses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return excuses.filter((e) => {
      if (filter === 'unread' && e.is_read) return false;
      if (filter === 'read' && !e.is_read) return false;
      if (!q) return true;
      return (
        String(e.student_name || '').toLowerCase().includes(q) ||
        String(e.parent_phone || '').toLowerCase().includes(q) ||
        String(e.group_name || '').toLowerCase().includes(q) ||
        String(e.excuse_text || '').toLowerCase().includes(q)
      );
    });
  }, [excuses, filter, search]);

  return (
    <div className="space-y-5">
      {/* Header Card */}
      <div className="rounded-3xl border border-emerald-100 bg-white p-5 sm:p-6 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.05)]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200">
              <MessageSquareText className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">أعذار الغياب (ردود أولياء الأمور)</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                تصل هنا تلقائياً جميع ردود أولياء الأمور الواردة مباشرة من واتساب على تنبيهات الغياب اليومية.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {unreadCount > 0 && (
              <button
                type="button"
                disabled={markingAll}
                onClick={() => void handleMarkAllRead()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
              >
                <CheckCheck className="h-4 w-4" />
                تم الاطلاع على الكل ({unreadCount})
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadExcuses(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              تحديث
            </button>
          </div>
        </div>

        {/* Summary Stats */}
        <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-bold text-slate-500">إجمالي الأعذار المستلمة</div>
            <div className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">{excuses.length}</div>
          </div>
          <div className="rounded-2xl border border-rose-100 bg-rose-50/60 p-3.5">
            <div className="text-[11px] font-bold text-rose-700">غير مقروءة (بانتظار الاطلاع)</div>
            <div className="mt-1 text-2xl font-extrabold text-rose-700 tabular-nums">{unreadCount}</div>
          </div>
          <div className="rounded-2xl border border-emerald-100 bg-emerald-50/60 p-3.5">
            <div className="text-[11px] font-bold text-emerald-700">ردود اليوم ({todayIso})</div>
            <div className="mt-1 text-2xl font-extrabold text-emerald-700 tabular-nums">{todayCount}</div>
          </div>
        </div>

        {/* Search & Filter */}
        <div className="mt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute right-3.5 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="ابحث باسم الطالب أو رقم ولي الأمر أو نص العذر..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 pr-10 pl-3.5 py-2 text-xs sm:text-sm focus:border-emerald-500 focus:bg-white focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-1.5 rounded-xl bg-slate-100 p-1">
            {(
              [
                { id: 'all', label: `الكل (${excuses.length})` },
                { id: 'unread', label: `غير مقروء (${unreadCount})` },
                { id: 'read', label: `مقروء (${excuses.length - unreadCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  filter === tab.id ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-700">
          {error}
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="rounded-3xl bg-white p-10 text-center text-sm text-slate-500 shadow-xs">
          جاري تحميل أعذار الغياب...
        </div>
      ) : filteredExcuses.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-200 bg-white p-10 text-center space-y-2">
          <MessageSquareText className="h-8 w-8 text-slate-300 mx-auto" />
          <div className="text-sm font-bold text-slate-700">لا توجد أعذار غياب مطابقة حالياً</div>
          <p className="text-xs text-slate-500">
            عندما يرد ولي أمر على رسالة الغياب في واتساب ستظهر رسالته هنا فوراً مع تنبيه بالصوت والجرس.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredExcuses.map((excuse) => {
            const isMother = excuse.parent_role === 'أم';
            return (
              <div
                key={excuse.id}
                className={`rounded-3xl border bg-white p-4 sm:p-5 shadow-[0_8px_24px_-14px_rgba(15,23,42,0.08)] transition ${
                  !excuse.is_read ? 'border-emerald-300 ring-1 ring-emerald-100' : 'border-slate-200/80'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-sm sm:text-base font-extrabold text-slate-900">
                        <User className="h-4 w-4 text-emerald-700 shrink-0" />
                        {excuse.student_name}
                      </span>
                      {excuse.group_name && (
                        <span className="rounded-lg bg-sky-50 border border-sky-200 px-2 py-0.5 text-[11px] font-bold text-sky-800">
                          {excuse.group_name}
                        </span>
                      )}
                      <span
                        className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold ${
                          isMother
                            ? 'bg-rose-50 text-rose-800 border-rose-200'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        }`}
                      >
                        المرسل: {isMother ? 'الأم' : 'الأب'}
                      </span>
                      {!excuse.is_read && (
                        <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                          جديد
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1 font-mono-num" dir="ltr">
                        <Phone className="h-3.5 w-3.5 text-slate-400" />
                        {excuse.parent_phone}
                      </span>
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-600">
                        <Calendar className="h-3.5 w-3.5 text-emerald-600" />
                        {excuse.absence_day} · {excuse.absence_date}
                      </span>
                      <span className="inline-flex items-center gap-1 text-slate-400">
                        <Clock className="h-3.5 w-3.5" />
                        {formatArabicDateTime(excuse.created_at)}
                      </span>
                    </div>
                  </div>

                  {!excuse.is_read ? (
                    <button
                      type="button"
                      disabled={markingId === excuse.id}
                      onClick={() => void handleMarkRead(excuse.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 shrink-0 cursor-pointer"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      تم الاطلاع
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-600 shrink-0">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      تم الاطلاع
                    </span>
                  )}
                </div>

                {/* WhatsApp-style Message Bubble */}
                <div className="mt-3.5 rounded-2xl rounded-tr-sm border border-emerald-100 bg-[#E7FCEB]/75 px-4 py-3 text-sm leading-relaxed text-slate-800 whitespace-pre-wrap break-words">
                  {excuse.excuse_text}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
