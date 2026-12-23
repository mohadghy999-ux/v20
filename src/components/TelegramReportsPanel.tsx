import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  FileText,
  KeyRound,
  Link2,
  Loader2,
  MessageCircle,
  QrCode,
  RefreshCw,
  Send,
  Server,
  Users,
} from 'lucide-react';
import {
  apiRequest,
  formatArabicDateTime,
  formatCairo12HourTime,
  to12HourParts,
  to24Hour,
} from '../lib/api';
import type {
  DailyAbsencePreview,
  WhatsappBridgeStatusPayload,
  WhatsappGroupItem,
} from '../types';

interface TelegramReportsPanelProps {
  students: Array<{
    id: number;
    full_name: string;
    student_code: string;
    status: string;
    phone?: string | null;
    group_name?: string | null;
    points_balance?: number;
  }>;
  initialStatus?: WhatsappBridgeStatusPayload | null;
  onChanged?: () => void;
}

const WEEK_DAYS = [
  { value: 0, label: 'الأحد' },
  { value: 1, label: 'الإثنين' },
  { value: 2, label: 'الثلاثاء' },
  { value: 3, label: 'الأربعاء' },
  { value: 4, label: 'الخميس' },
  { value: 5, label: 'الجمعة' },
  { value: 6, label: 'السبت' },
];

function buildSafeQrUrl(rawServerUrl: string): string | null {
  const trimmed = String(rawServerUrl || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath}/qr`;
  } catch {
    return null;
  }
}

export const TelegramReportsPanel: React.FC<TelegramReportsPanelProps> = ({
  students,
  initialStatus = null,
  onChanged,
}) => {
  const [statusData, setStatusData] = useState<WhatsappBridgeStatusPayload | null>(initialStatus);
  const [dailyPreview, setDailyPreview] = useState<DailyAbsencePreview | null>(null);
  const [loading, setLoading] = useState(!initialStatus);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // WhatsApp Bridge Server Setup State
  const [whatsappServerUrl, setWhatsappServerUrl] = useState(
    initialStatus?.settings.whatsapp_server_url || initialStatus?.settings.effective_server_url || ''
  );
  const [whatsappApiSecret, setWhatsappApiSecret] = useState('');
  const [editingApiSecret, setEditingApiSecret] = useState(false);
  const [whatsappGroupId, setWhatsappGroupId] = useState(
    initialStatus?.settings.whatsapp_group_id || initialStatus?.settings.effective_group_id || ''
  );
  const [targetGroupName, setTargetGroupName] = useState(
    initialStatus?.settings.target_group_name || ''
  );
  const [whatsappEnabled, setWhatsappEnabled] = useState(
    initialStatus ? Boolean(initialStatus.settings.whatsapp_enabled) : true
  );
  const [availableGroups, setAvailableGroups] = useState<WhatsappGroupItem[]>(
    initialStatus?.cachedGroups || []
  );
  const [copiedCronUrl, setCopiedCronUrl] = useState(false);

  // Automated Schedule State
  const [dailyEnabled, setDailyEnabled] = useState(
    initialStatus ? Boolean(initialStatus.settings.daily_absence_enabled) : true
  );
  const [dailyHour, setDailyHour] = useState(Number(initialStatus?.settings.daily_absence_hour ?? 8));
  const [dailyMinute, setDailyMinute] = useState(Number(initialStatus?.settings.daily_absence_minute ?? 30));
  const [dailyAbsenceDays, setDailyAbsenceDays] = useState<number[]>(
    Array.isArray(initialStatus?.settings.daily_absence_days)
      ? initialStatus.settings.daily_absence_days
      : [0, 1, 2, 3, 4, 5, 6]
  );
  const [weeklyEnabled, setWeeklyEnabled] = useState(
    initialStatus ? Boolean(initialStatus.settings.weekly_reports_enabled) : true
  );
  const [weeklyDay, setWeeklyDay] = useState(Number(initialStatus?.settings.weekly_reports_day ?? 5));
  const [weeklyHour, setWeeklyHour] = useState(Number(initialStatus?.settings.weekly_reports_hour ?? 18));
  const [cronResultSummary, setCronResultSummary] = useState<string | null>(null);

  // Student Reports & Preview State
  const [studentFilter, setStudentFilter] = useState<'all' | 'with_phone' | 'no_phone'>('all');
  const [sendingStudentId, setSendingStudentId] = useState<number | null>(null);
  const [previewStudentId, setPreviewStudentId] = useState<string>('');
  const [previewText, setPreviewText] = useState<string | null>(null);

  // Direct Test Message State
  const [testGroupId, setTestGroupId] = useState('');
  const [testText, setTestText] = useState(
    'رسالة تجريبية من منصة الشيخ عمارة السعدني رحمه الله.'
  );

  const statusDataRef = useRef<WhatsappBridgeStatusPayload | null>(initialStatus);

  const applySettingsDraft = useCallback((data: WhatsappBridgeStatusPayload) => {
    setWhatsappServerUrl(data.settings.whatsapp_server_url || data.settings.effective_server_url || '');
    setWhatsappGroupId(data.settings.whatsapp_group_id || data.settings.effective_group_id || '');
    setTargetGroupName(data.settings.target_group_name || '');
    setWhatsappEnabled(Boolean(data.settings.whatsapp_enabled));
    setAvailableGroups(Array.isArray(data.cachedGroups) ? data.cachedGroups : []);
    setDailyEnabled(Boolean(data.settings.daily_absence_enabled));
    setDailyHour(Number(data.settings.daily_absence_hour ?? 8));
    setDailyMinute(Number(data.settings.daily_absence_minute ?? 30));
    setDailyAbsenceDays(
      Array.isArray(data.settings.daily_absence_days)
        ? data.settings.daily_absence_days
        : [0, 1, 2, 3, 4, 5, 6]
    );
    setWeeklyEnabled(Boolean(data.settings.weekly_reports_enabled));
    setWeeklyDay(Number(data.settings.weekly_reports_day ?? 5));
    setWeeklyHour(Number(data.settings.weekly_reports_hour ?? 18));
  }, []);

  const loadStatus = useCallback(
    async (syncDraft = false) => {
      try {
        const [res, previewRes] = await Promise.all([
          apiRequest<WhatsappBridgeStatusPayload>('/api/admin/whatsapp/status'),
          apiRequest<DailyAbsencePreview>('/api/admin/whatsapp/daily-absence-preview').catch(() => null),
        ]);
        statusDataRef.current = res;
        setStatusData(res);
        if (previewRes) {
          setDailyPreview(previewRes);
        }
        setError(null);
        if (syncDraft) {
          applySettingsDraft(res);
        }
      } catch (err) {
        if (!statusDataRef.current) {
          setError(err instanceof Error ? err.message : 'تعذر تحميل إعدادات سيرفر الواتساب.');
        }
      } finally {
        setLoading(false);
      }
    },
    [applySettingsDraft]
  );

  useEffect(() => {
    if (initialStatus) {
      statusDataRef.current = initialStatus;
      setStatusData(initialStatus);
      setLoading(false);
    }
  }, [initialStatus]);

  useEffect(() => {
    void loadStatus(true);
  }, [loadStatus]);

  const effectiveServerUrl = useMemo(
    () => whatsappServerUrl.trim() || statusData?.settings.effective_server_url || '',
    [whatsappServerUrl, statusData?.settings.effective_server_url]
  );
  const safeQrUrl = useMemo(
    () => buildSafeQrUrl(effectiveServerUrl) || buildSafeQrUrl(statusData?.settings.qr_page_url || ''),
    [effectiveServerUrl, statusData?.settings.qr_page_url]
  );
  const hasServerUrl = Boolean(statusData?.settings.effective_server_url);
  const hasApiSecret = Boolean(statusData?.settings.hasWhatsappApiSecret);
  const liveWhatsappEnabled = Boolean(statusData?.settings.whatsapp_enabled);
  const effectiveGroupId =
    whatsappGroupId.trim() || statusData?.settings.effective_group_id || '';

  const activeStudents = students.filter((s) => s.status === 'active');
  const studentsWithPhoneCount =
    statusData?.parentStats.studentsWithPhone ??
    activeStudents.filter((s) => String(s.phone || '').replace(/[^\d]/g, '').length >= 10).length;

  const cronEndpointUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/api/cron/run` : '/api/cron/run';

  const handleSaveWhatsappSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionLoading('whatsapp_setup');
    setError(null);
    setNotice(null);
    try {
      const trimmedUrl = whatsappServerUrl.trim();
      if (!trimmedUrl && !hasServerUrl) {
        setError('يرجى إدخال رابط سيرفر الواتساب (WHATSAPP_SERVER_URL) أولاً.');
        return;
      }
      const trimmedSecret = whatsappApiSecret.trim();
      const res = await apiRequest<WhatsappBridgeStatusPayload & { ok: boolean }>(
        '/api/admin/whatsapp/setup',
        {
          method: 'POST',
          body: JSON.stringify({
            whatsapp_server_url: trimmedUrl,
            ...(trimmedSecret ? { whatsapp_api_secret: trimmedSecret } : {}),
            whatsapp_group_id: whatsappGroupId.trim(),
            target_group_name: targetGroupName.trim(),
            whatsapp_enabled: whatsappEnabled,
          }),
        }
      );
      setWhatsappApiSecret('');
      setEditingApiSecret(false);
      statusDataRef.current = res;
      setStatusData(res);
      applySettingsDraft(res);
      setNotice('تم حفظ إعدادات سيرفر الواتساب ومعرف الجروب بنجاح ✓');
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ إعدادات سيرفر الواتساب.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleFetchGroups = async () => {
    setActionLoading('fetch_groups');
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<
        WhatsappBridgeStatusPayload & {
          ok: boolean;
          groups: WhatsappGroupItem[];
          serverUrl: string;
        }
      >('/api/admin/whatsapp/groups', {
        method: 'POST',
        body: JSON.stringify({
          whatsapp_server_url: whatsappServerUrl.trim() || undefined,
          whatsapp_api_secret: whatsappApiSecret.trim() || undefined,
        }),
      });
      statusDataRef.current = res;
      setStatusData(res);
      const list = Array.isArray(res.groups) ? res.groups : [];
      setAvailableGroups(list);
      if (list.length === 0) {
        setNotice('تم الاتصال بسيرفر الواتساب بنجاح، لكن لم يُعثر على جروبات متاحة حالياً.');
      } else {
        setNotice(`تم جلب ${list.length} جروب واتساب متاح ✓ — اختر الجروب المطلوب من القائمة أدناه.`);
      }
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر جلب الجروبات المتاحة من سيرفر الواتساب.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleTestGroupSend = async () => {
    setActionLoading('test_group');
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<
        WhatsappBridgeStatusPayload & {
          ok: boolean;
          groupId: string;
        }
      >('/api/admin/whatsapp/test-group', {
        method: 'POST',
        body: JSON.stringify({
          whatsapp_server_url: whatsappServerUrl.trim() || undefined,
          whatsapp_api_secret: whatsappApiSecret.trim() || undefined,
          whatsapp_group_id: whatsappGroupId.trim() || undefined,
        }),
      });
      statusDataRef.current = res;
      setStatusData(res);
      applySettingsDraft(res);
      setNotice(`تم إرسال رسالة الاختبار إلى جروب الواتساب (${res.groupId}) بنجاح ✓`);
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال رسالة الاختبار إلى جروب الواتساب.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleSaveScheduleSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionLoading('save_schedule');
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<WhatsappBridgeStatusPayload & { ok: boolean }>(
        '/api/admin/whatsapp/settings',
        {
          method: 'PATCH',
          body: JSON.stringify({
            whatsapp_server_url: whatsappServerUrl.trim(),
            whatsapp_group_id: whatsappGroupId.trim(),
            target_group_name: targetGroupName.trim(),
            whatsapp_enabled: whatsappEnabled,
            daily_absence_enabled: dailyEnabled,
            daily_absence_hour: dailyHour,
            daily_absence_minute: dailyMinute,
            daily_absence_days: dailyAbsenceDays,
            weekly_reports_enabled: weeklyEnabled,
            weekly_reports_day: weeklyDay,
            weekly_reports_hour: weeklyHour,
          }),
        }
      );
      statusDataRef.current = res;
      setStatusData(res);
      applySettingsDraft(res);
      setNotice('تم حفظ إعدادات الجدولة والربط مع جروب الواتساب بنجاح.');
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ إعدادات الجدولة.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleRunScheduledCronNow = async () => {
    setActionLoading('cron_tick');
    setError(null);
    setNotice(null);
    setCronResultSummary(null);
    try {
      const res = await apiRequest<
        WhatsappBridgeStatusPayload & {
          ok: boolean;
          whatsapp?: {
            enabled: boolean;
            configured: boolean;
            cairoTime: string;
            skippedReason?: string;
            dailyAbsence?: {
              executed: boolean;
              skippedReason?: string;
              groupSent?: boolean;
              failedCount: number;
              error?: string;
            } | null;
            weeklyReports?: {
              executed: boolean;
              skippedReason?: string;
              sentCount: number;
              failedCount: number;
              errors?: Array<{ studentName: string; error: string }>;
            } | null;
          };
        }
      >('/api/admin/whatsapp/cron-tick', { method: 'POST' });
      if (res.settings) {
        statusDataRef.current = res;
        setStatusData(res);
      }
      const w = res.whatsapp;
      if (!w || !w.enabled || !w.configured) {
        const msg = w?.skippedReason || 'سيرفر الواتساب غير مفعّل أو الرابط غير مضبوط.';
        setCronResultSummary(msg);
        setError(msg);
      } else {
        const waDaily = w.dailyAbsence?.executed
          ? 'الغياب اليومي: تم الإرسال إلى الجروب ✓'
          : `الغياب اليومي: ${w.dailyAbsence?.error || w.dailyAbsence?.skippedReason || 'في انتظار الموعد'}`;
        const firstWeeklyErr = w.weeklyReports?.errors?.[0];
        const waWeekly = w.weeklyReports?.executed
          ? `الأسبوعي: تم إرسال ${w.weeklyReports.sentCount}${
              w.weeklyReports.failedCount ? ` · فشل ${w.weeklyReports.failedCount}` : ''
            }`
          : firstWeeklyErr
          ? `الأسبوعي: ${firstWeeklyErr.studentName}: ${firstWeeklyErr.error}`
          : `الأسبوعي: ${w.weeklyReports?.skippedReason || 'في انتظار الموعد'}`;
        const summary = `توقيت القاهرة: ${w.cairoTime} — ${waDaily} | ${waWeekly}`;
        setCronResultSummary(summary);
        if (w.dailyAbsence?.error || firstWeeklyErr) {
          setError(w.dailyAbsence?.error || `${firstWeeklyErr?.studentName}: ${firstWeeklyErr?.error}`);
        } else {
          setNotice(summary);
        }
      }
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر فحص وتشغيل الجدولة الآن.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleSendDailyAbsenceNow = async () => {
    setActionLoading('wa_daily_now');
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<
        WhatsappBridgeStatusPayload & {
          ok: boolean;
          result: {
            executed: boolean;
            skippedReason?: string;
            groupSent: boolean;
            failedCount: number;
            error?: string;
          };
        }
      >('/api/admin/whatsapp/send-daily-absence', { method: 'POST' });
      statusDataRef.current = res;
      setStatusData(res);
      const r = res.result;
      if (r.groupSent) {
        setNotice('تم إرسال قائمة الغياب اليومي إلى جروب الواتساب بنجاح ✓');
      } else if (r.error || r.skippedReason) {
        setError(r.error || r.skippedReason || 'تعذر إرسال الغياب اليومي إلى جروب الواتساب.');
      }
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال الغياب اليومي عبر واتساب.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleSendWeeklyNow = async (singleStudentId?: number) => {
    setActionLoading(singleStudentId ? 'wa_weekly_single' : 'wa_weekly_all');
    if (singleStudentId) setSendingStudentId(singleStudentId);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<
        WhatsappBridgeStatusPayload & {
          ok: boolean;
          result: {
            executed: boolean;
            skippedReason?: string;
            totalWithPhone: number;
            sentCount: number;
            failedCount: number;
            errors?: Array<{ studentName: string; error: string }>;
          };
        }
      >('/api/admin/whatsapp/send-weekly', {
        method: 'POST',
        body: JSON.stringify(singleStudentId ? { studentId: singleStudentId } : {}),
      });
      statusDataRef.current = res;
      setStatusData(res);
      const r = res.result;
      const firstErr = r.errors?.[0];
      if (r.sentCount === 0) {
        setError(
          firstErr?.error ||
            r.skippedReason ||
            'لا يوجد طلاب مسجل لهم أرقام هواتف أولياء أمور صالحة'
        );
      } else {
        const totalDisplay = r.totalWithPhone || r.sentCount + r.failedCount;
        setNotice(
          `تم إرسال (${r.sentCount}/${totalDisplay}) تقرير أسبوعي عبر واتساب بنجاح` +
            (r.failedCount ? ` · فشل ${r.failedCount}` : '')
        );
        if (r.failedCount > 0 && firstErr) {
          setError(`${firstErr.studentName}: ${firstErr.error}`);
        }
      }
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال التقارير الأسبوعية على واتساب.');
      void loadStatus(false);
    } finally {
      setActionLoading(null);
      setSendingStudentId(null);
    }
  };

  const handlePreviewWeekly = async () => {
    if (!previewStudentId) return;
    setActionLoading('preview');
    setError(null);
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/admin/whatsapp/preview-weekly/${previewStudentId}`
      );
      setPreviewText(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر معاينة التقرير.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleSendTestMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionLoading('test_msg');
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<WhatsappBridgeStatusPayload & { ok: boolean }>(
        '/api/admin/whatsapp/test-message',
        {
          method: 'POST',
          body: JSON.stringify({
            groupId: testGroupId.trim() || undefined,
            message: testText.trim(),
          }),
        }
      );
      statusDataRef.current = res;
      setStatusData(res);
      setNotice('تم إرسال الرسالة التجريبية عبر سيرفر الواتساب بنجاح.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال الرسالة التجريبية.');
    } finally {
      setActionLoading(null);
    }
  };

  if (loading && !statusData) {
    return (
      <div className="rounded-3xl bg-white p-10 text-center text-sm text-slate-500 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.05)]">
        جاري تحميل إعدادات سيرفر الواتساب والتقارير...
      </div>
    );
  }

  const hasPhone = (s: { phone?: string | null }) =>
    String(s.phone || '').replace(/[^\d]/g, '').length >= 10;

  const visibleStudents =
    studentFilter === 'with_phone'
      ? students.filter(hasPhone)
      : studentFilter === 'no_phone'
      ? students.filter((s) => !hasPhone(s))
      : students;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-3xl border border-emerald-200 bg-white p-6 shadow-[0_8px_30px_-10px_rgba(16,185,129,0.1)]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-xs">
              <MessageCircle className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-extrabold text-slate-900">
                  الربط والتقارير — سيرفر الواتساب الخاص
                </h2>
                {hasServerUrl && liveWhatsappEnabled ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-0.5 text-xs font-extrabold text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {effectiveGroupId ? 'مربوط ومفعّل' : 'السيرفر مضبوط — اختر الجروب'}
                  </span>
                ) : (
                  <span className="rounded-full bg-amber-100 px-3 py-0.5 text-xs font-extrabold text-amber-800">
                    {hasServerUrl ? 'الإرسال موقوف مؤقتاً' : 'في انتظار رابط السيرفر'}
                  </span>
                )}
                {statusData?.runtime?.cairoTime && (
                  <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                    القاهرة: {statusData.runtime.cairoTime}
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm text-slate-600 mt-1">
                إرسال قائمة الغياب اليومي تلقائياً إلى جروب الواتساب، وإرسال التقارير الأسبوعية المفصلة لجميع أولياء الأمور دفعة واحدة عبر سيرفر الواتساب الخاص بك.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {safeQrUrl ? (
              <a
                href={safeQrUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-emerald-700"
              >
                <QrCode className="h-3.5 w-3.5" />
                عرض صفحة ربط الواتساب
                <ExternalLink className="h-3 w-3" />
              </a>
            ) : (
              <button
                type="button"
                disabled
                title="أدخل رابط سيرفر الواتساب أولاً"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2 text-xs font-extrabold text-slate-400 cursor-not-allowed"
              >
                <QrCode className="h-3.5 w-3.5" />
                عرض صفحة ربط الواتساب
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadStatus(false)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              تحديث الحالة
            </button>
          </div>
        </div>
      </div>

      {notice && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-xs sm:text-sm font-bold text-emerald-900">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs sm:text-sm font-bold text-rose-800">
          {error}
        </div>
      )}

      {/* Step 1: WhatsApp Bridge Server & Group Settings */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleSaveWhatsappSetup}
          className="rounded-3xl border border-emerald-200 bg-white p-6 shadow-[0_8px_30px_-10px_rgba(16,185,129,0.08)] space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Server className="h-5 w-5 text-emerald-600" />
              <h3 className="text-base font-extrabold text-slate-900">
                1) إعدادات سيرفر الواتساب وجروب الإدارة
              </h3>
            </div>
            {effectiveGroupId && (
              <span
                className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 font-mono-num truncate max-w-[180px]"
                dir="ltr"
              >
                {effectiveGroupId}
              </span>
            )}
          </div>

          {/* WHATSAPP_SERVER_URL */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <label className="block text-xs font-bold text-slate-700">
                رابط سيرفر الواتساب (<span className="font-mono-num" dir="ltr">WHATSAPP_SERVER_URL</span>)
              </label>
              {statusData?.settings.hasEnvServerUrl && !whatsappServerUrl.trim() && (
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 border border-emerald-200">
                  يستخدم قيمة البيئة الافتراضية
                </span>
              )}
            </div>
            <input
              type="url"
              dir="ltr"
              placeholder="https://whatsapp-bridge.example.com"
              value={whatsappServerUrl}
              onChange={(e) => setWhatsappServerUrl(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 text-xs font-mono-num focus:border-emerald-600 focus:bg-white focus:outline-none"
            />
          </div>

          {/* WHATSAPP_API_SECRET */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <label className="block text-xs font-bold text-slate-700">
                مفتاح الأمان (<span className="font-mono-num" dir="ltr">WHATSAPP_API_SECRET</span>)
              </label>
              {statusData?.settings.hasEnvApiSecret && !hasApiSecret && (
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 border border-emerald-200">
                  يستخدم قيمة البيئة الافتراضية
                </span>
              )}
            </div>
            {hasApiSecret && !editingApiSecret ? (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-900">
                  <KeyRound className="h-4 w-4 text-emerald-700 shrink-0" />
                  <span>مفتاح الأمان محفوظ ومشفّر على الخادم ✓</span>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingApiSecret(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                >
                  <Edit3 className="h-3 w-3" />
                  تغيير المفتاح
                </button>
              </div>
            ) : (
              <input
                type="password"
                dir="ltr"
                placeholder="أدخل مفتاح x-api-key السري..."
                value={whatsappApiSecret}
                onChange={(e) => setWhatsappApiSecret(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 text-xs font-mono-num focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            )}
          </div>

          {/* WHATSAPP_GROUP_ID + Fetch Groups + Test Group Button */}
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-extrabold text-emerald-950">
                معرف جروب الواتساب (<span className="font-mono-num" dir="ltr">WHATSAPP_GROUP_ID</span>)
              </label>
              {statusData?.settings.hasEnvGroupId && !whatsappGroupId.trim() && (
                <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-emerald-800 border border-emerald-200">
                  يستخدم قيمة البيئة الافتراضية
                </span>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                dir="ltr"
                placeholder="120363415943050273@g.us"
                value={whatsappGroupId}
                onChange={(e) => setWhatsappGroupId(e.target.value)}
                className="flex-1 min-w-0 max-w-full rounded-xl border border-emerald-200 bg-white px-3.5 py-2.5 text-xs font-mono-num focus:border-emerald-600 focus:outline-none"
              />
              <button
                type="button"
                disabled={actionLoading === 'fetch_groups' || !effectiveServerUrl}
                onClick={() => void handleFetchGroups()}
                className="inline-flex max-w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-4 py-2.5 text-xs font-extrabold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer whitespace-normal sm:whitespace-nowrap text-center"
              >
                {actionLoading === 'fetch_groups' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                )}
                جلب الجروبات المتاحة
              </button>
            </div>

            {availableGroups.length > 0 && (
              <div className="space-y-1.5">
                <label className="block text-[11px] font-extrabold text-emerald-950">
                  اختر جروب الواتساب من القائمة ({availableGroups.length} جروب):
                </label>
                <select
                  value={whatsappGroupId}
                  onChange={(e) => {
                    const selectedId = e.target.value;
                    setWhatsappGroupId(selectedId);
                    const found = availableGroups.find((g) => g.id === selectedId);
                    if (found) setTargetGroupName(found.name);
                  }}
                  className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 focus:border-emerald-600 focus:outline-none"
                >
                  <option value="">-- اختر جروباً لتعبئة المعرف تلقائياً --</option>
                  {availableGroups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                      {typeof g.participantsCount === 'number' ? ` (${g.participantsCount} عضو)` : ''} — {g.id}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
              <button
                type="button"
                disabled={actionLoading === 'test_group' || !effectiveServerUrl || !effectiveGroupId}
                onClick={() => void handleTestGroupSend()}
                className="inline-flex flex-1 max-w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
              >
                {actionLoading === 'test_group' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                ) : (
                  <Send className="h-3.5 w-3.5 shrink-0" />
                )}
                اختبار الإرسال للجروب
              </button>
              {safeQrUrl && (
                <a
                  href={safeQrUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-4 py-2.5 text-xs font-extrabold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
                >
                  <QrCode className="h-3.5 w-3.5 shrink-0" />
                  عرض صفحة ربط الواتساب
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
              )}
            </div>

            <div className="rounded-xl bg-white/90 border border-emerald-100 p-2.5 text-[11px] leading-relaxed text-slate-700 space-y-1">
              <div className="font-bold text-emerald-900">خطوات الربط السريع:</div>
              <div>
                1) أدخل رابط السيرفر ومفتاح الأمان واضغط «عرض صفحة ربط الواتساب» لمسح رمز QR بهاتفك.
              </div>
              <div>
                2) بعد الاتصال اضغط «جلب الجروبات المتاحة» لاختيار الجروب الذي سيستقبل تقارير الغياب اليومية.
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 text-xs font-bold text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={whatsappEnabled}
              onChange={(e) => setWhatsappEnabled(e.target.checked)}
              className="h-4 w-4 accent-emerald-600"
            />
            تفعيل الإرسال التلقائي عبر سيرفر الواتساب (الغياب اليومي والتقارير الأسبوعية)
          </label>

          <button
            type="submit"
            disabled={actionLoading === 'whatsapp_setup'}
            className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-3 px-4 text-xs sm:text-sm font-extrabold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
          >
            {actionLoading === 'whatsapp_setup' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <MessageCircle className="h-4 w-4" />
            )}
            {actionLoading === 'whatsapp_setup'
              ? 'جاري حفظ الإعدادات...'
              : 'حفظ إعدادات سيرفر الواتساب والجروب'}
          </button>
        </form>

        {/* Step 2: Automated Cron & Schedule Settings (Preserved Identically) */}
        <form
          onSubmit={handleSaveScheduleSettings}
          className="rounded-3xl border border-slate-100 bg-white p-6 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.05)] space-y-4 flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <Clock className="h-5 w-5 text-emerald-700" />
              <h3 className="text-base font-extrabold text-slate-900">
                2) جدولة التقارير الآلية بتوقيت القاهرة
              </h3>
            </div>

            {/* Daily Absence Schedule */}
            <div className="rounded-2xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-3">
              <label className="flex items-center justify-between gap-2 text-xs font-extrabold text-slate-800 cursor-pointer">
                <span>إرسال قائمة الغياب اليومي تلقائياً إلى جروب الواتساب فقط</span>
                <input
                  type="checkbox"
                  checked={dailyEnabled}
                  onChange={(e) => setDailyEnabled(e.target.checked)}
                  className="h-4 w-4 accent-emerald-700"
                />
              </label>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">الساعة (12 ساعة)</label>
                  <select
                    value={to12HourParts(dailyHour).hour12}
                    onChange={(e) =>
                      setDailyHour(to24Hour(Number(e.target.value), to12HourParts(dailyHour).period))
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-mono-num"
                  >
                    {[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">الدقيقة</label>
                  <select
                    value={dailyMinute}
                    onChange={(e) => setDailyMinute(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-mono-num"
                  >
                    {[0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55].map((m) => (
                      <option key={m} value={m}>
                        {String(m).padStart(2, '0')}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">الفترة</label>
                  <select
                    value={to12HourParts(dailyHour).period}
                    onChange={(e) =>
                      setDailyHour(
                        to24Hour(to12HourParts(dailyHour).hour12, e.target.value as 'AM' | 'PM')
                      )
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold"
                  >
                    <option value="AM">صباحاً</option>
                    <option value="PM">مساءً</option>
                  </select>
                </div>
              </div>
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-bold text-slate-600">
                    أيام إرسال الغياب اليومي في الأسبوع (اضغط لتحديد الأيام أو إلغائها)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setDailyAbsenceDays(
                        dailyAbsenceDays.length === 7 ? [0, 1, 2, 3, 4] : [0, 1, 2, 3, 4, 5, 6]
                      )
                    }
                    className="text-[10px] font-bold text-[#0086BA] hover:underline cursor-pointer"
                  >
                    {dailyAbsenceDays.length === 7 ? 'تحديد الأحد–الخميس فقط' : 'تحديد كل الأسبوع'}
                  </button>
                </div>
                <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                  {[
                    { value: 6, label: 'السبت' },
                    { value: 0, label: 'الأحد' },
                    { value: 1, label: 'الإثنين' },
                    { value: 2, label: 'الثلاثاء' },
                    { value: 3, label: 'الأربعاء' },
                    { value: 4, label: 'الخميس' },
                    { value: 5, label: 'الجمعة' },
                  ].map((d) => {
                    const selected = dailyAbsenceDays.includes(d.value);
                    return (
                      <button
                        key={d.value}
                        type="button"
                        onClick={() =>
                          setDailyAbsenceDays((prev) =>
                            prev.includes(d.value)
                              ? prev.filter((x) => x !== d.value)
                              : [...prev, d.value].sort((a, b) => a - b)
                          )
                        }
                        className={`rounded-xl border px-2 py-1.5 text-[11px] font-extrabold transition cursor-pointer ${
                          selected
                            ? 'border-emerald-600 bg-emerald-600 text-white shadow-2xs'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>
                {dailyAbsenceDays.length === 0 && (
                  <p className="text-[11px] font-semibold text-amber-700">
                    لم يتم تحديد أي يوم — لن يُرسل الغياب اليومي تلقائياً حتى تحدد يوماً واحداً على الأقل.
                  </p>
                )}
              </div>

              <div className="text-[11px] text-slate-500">
                الموعد المحدد:{' '}
                <strong className="text-slate-800">{formatCairo12HourTime(dailyHour, dailyMinute)}</strong>
                {statusData?.settings.last_daily_absence_sent_date && (
                  <>
                    {' · '}آخر إرسال يومي:{' '}
                    <span className="font-mono-num">
                      {statusData.settings.last_daily_absence_sent_date}
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Weekly Student Reports Schedule */}
            <div className="rounded-2xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-3">
              <label className="flex items-center justify-between gap-2 text-xs font-extrabold text-slate-800 cursor-pointer">
                <span>إرسال التقرير الأسبوعي التفصيلي لأولياء الأمور</span>
                <input
                  type="checkbox"
                  checked={weeklyEnabled}
                  onChange={(e) => setWeeklyEnabled(e.target.checked)}
                  className="h-4 w-4 accent-emerald-700"
                />
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">يوم الإرسال الأسبوعي</label>
                  <select
                    value={weeklyDay}
                    onChange={(e) => setWeeklyDay(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                  >
                    {WEEK_DAYS.map((d) => (
                      <option key={d.value} value={d.value}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    ساعة الإرسال (12 ساعة)
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      value={to12HourParts(weeklyHour).hour12}
                      onChange={(e) =>
                        setWeeklyHour(to24Hour(Number(e.target.value), to12HourParts(weeklyHour).period))
                      }
                      className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono-num"
                    >
                      {[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((h) => (
                        <option key={h} value={h}>
                          {h}:00
                        </option>
                      ))}
                    </select>
                    <select
                      value={to12HourParts(weeklyHour).period}
                      onChange={(e) =>
                        setWeeklyHour(
                          to24Hour(to12HourParts(weeklyHour).hour12, e.target.value as 'AM' | 'PM')
                        )
                      }
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold"
                    >
                      <option value="AM">صباحاً</option>
                      <option value="PM">مساءً</option>
                    </select>
                  </div>
                </div>
              </div>
              {statusData?.settings.last_weekly_report_week_key && (
                <div className="text-[11px] text-slate-500">
                  آخر أسبوع تم إرسال تقاريره:{' '}
                  <span className="font-mono-num">
                    {statusData.settings.last_weekly_report_week_key}
                  </span>
                </div>
              )}
            </div>

            {/* External Cron Endpoint Info */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[11px] text-slate-600 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-800">رابط الجدولة التلقائية (Cron):</span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(cronEndpointUrl);
                    setCopiedCronUrl(true);
                    window.setTimeout(() => setCopiedCronUrl(false), 2000);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  {copiedCronUrl ? <Check className="h-3 w-3 text-emerald-700" /> : <Copy className="h-3 w-3" />}
                  {copiedCronUrl ? 'تم النسخ' : 'نسخ الرابط'}
                </button>
              </div>
              <div className="font-mono-num text-[10px] text-slate-500 truncate" dir="ltr">
                {cronEndpointUrl}
              </div>
            </div>

            {cronResultSummary && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[11px] font-bold text-emerald-950">
                {cronResultSummary}
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <button
              type="submit"
              disabled={actionLoading === 'save_schedule'}
              className="flex-1 rounded-2xl bg-emerald-700 py-3 px-4 text-xs sm:text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
            >
              {actionLoading === 'save_schedule' ? 'جاري الحفظ...' : 'حفظ إعدادات الجدولة'}
            </button>
            <button
              type="button"
              disabled={actionLoading === 'cron_tick'}
              onClick={handleRunScheduledCronNow}
              className="inline-flex max-w-full items-center justify-center gap-1.5 rounded-2xl border border-emerald-200 bg-emerald-50 py-3 px-4 text-xs font-extrabold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer whitespace-normal sm:whitespace-nowrap text-center"
            >
              {actionLoading === 'cron_tick' ? (
                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
              ) : (
                <Clock className="h-4 w-4 shrink-0" />
              )}
              فحص وتنفيذ الجدولة الآن
            </button>
          </div>
        </form>
      </div>

      {/* Step 3: Instant Daily Absence & Weekly Reports + Logs */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-3xl border border-slate-100 bg-white p-6 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.05)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="h-5 w-5 text-emerald-600" />
              <h3 className="text-base font-extrabold text-slate-900">إرسال فوري ومعاينة التقارير</h3>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800">
              <Link2 className="h-3.5 w-3.5" />
              طلاب برقم ولي أمر مسجل: {studentsWithPhoneCount} / {activeStudents.length}
            </span>
          </div>

          {/* Daily Absence Preview & Send to Group */}
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-extrabold text-slate-900">
                  قائمة الغياب اليومي ({dailyPreview?.date || 'اليوم'})
                </div>
                {dailyPreview && (
                  <div className="text-[11px] text-slate-600 mt-0.5">
                    حاضر: {dailyPreview.presentCount} · غائب / لم يحضر:{' '}
                    {dailyPreview.absentCount + dailyPreview.unmarkedCount}
                    {dailyPreview.holidayTitle ? ` · عطلة رسمية: ${dailyPreview.holidayTitle}` : ''}
                    {dailyPreview.isWeeklyOffDay ? ` · إجازة أسبوعية (${dailyPreview.weeklyOffDayLabel})` : ''}
                  </div>
                )}
              </div>
              <button
                type="button"
                disabled={actionLoading === 'wa_daily_now' || !hasServerUrl || !effectiveGroupId}
                onClick={handleSendDailyAbsenceNow}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
              >
                {actionLoading === 'wa_daily_now' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                إرسال الغياب اليومي للجروب
              </button>
            </div>

            {dailyPreview && dailyPreview.absentStudents.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {dailyPreview.absentStudents.slice(0, 8).map((st) => (
                  <span
                    key={st.id}
                    className="rounded-lg border border-rose-200 bg-white px-2 py-0.5 text-[11px] font-bold text-rose-800"
                  >
                    {st.full_name}
                  </span>
                ))}
                {dailyPreview.absentStudents.length > 8 && (
                  <span className="text-[11px] font-bold text-slate-500">
                    +{dailyPreview.absentStudents.length - 8} آخرين
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Bulk Weekly Send */}
          <button
            type="button"
            disabled={actionLoading === 'wa_weekly_all' || !hasServerUrl}
            onClick={() => void handleSendWeeklyNow()}
            className="w-full flex items-center justify-center gap-2 rounded-2xl bg-emerald-700 py-3 px-4 text-xs font-extrabold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
          >
            {actionLoading === 'wa_weekly_all' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileText className="h-4 w-4" />
            )}
            {actionLoading === 'wa_weekly_all'
              ? 'جاري الإرسال الجماعي...'
              : 'إرسال التقارير الأسبوعية لجميع أولياء الأمور دفعة واحدة عبر واتساب'}
          </button>

          {/* Per-student Phone List */}
          <div className="rounded-2xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-extrabold text-slate-800">أرقام أولياء الأمور وإرسال التقرير الفوري</div>
              <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setStudentFilter('all')}
                  className={`rounded-lg px-2.5 py-1 cursor-pointer ${
                    studentFilter === 'all' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  الكل ({students.length})
                </button>
                <button
                  type="button"
                  onClick={() => setStudentFilter('with_phone')}
                  className={`rounded-lg px-2.5 py-1 cursor-pointer ${
                    studentFilter === 'with_phone' ? 'bg-emerald-700 text-white' : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  برقم ({students.filter(hasPhone).length})
                </button>
                <button
                  type="button"
                  onClick={() => setStudentFilter('no_phone')}
                  className={`rounded-lg px-2.5 py-1 cursor-pointer ${
                    studentFilter === 'no_phone' ? 'bg-amber-600 text-white' : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  بدون رقم ({students.filter((s) => !hasPhone(s)).length})
                </button>
              </div>
            </div>

            <div className="max-h-72 overflow-y-auto divide-y divide-slate-200/70 rounded-xl border border-slate-200 bg-white">
              {visibleStudents.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-500">لا يوجد طلاب في هذا التصنيف.</div>
              ) : (
                visibleStudents.map((st) => {
                  const studentHasPhone = hasPhone(st);
                  return (
                    <div key={st.id} className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate flex flex-wrap items-center gap-1.5">
                          <span>{st.full_name}</span>
                          {studentHasPhone ? (
                            <span
                              className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800 font-mono-num"
                              dir="ltr"
                            >
                              {st.phone}
                            </span>
                          ) : (
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">
                              لا يوجد رقم مسجل
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono-num" dir="ltr">
                          {st.student_code}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={!studentHasPhone || !hasServerUrl || sendingStudentId === st.id}
                          onClick={() => void handleSendWeeklyNow(st.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-extrabold text-white hover:bg-emerald-700 disabled:opacity-40 cursor-pointer shrink-0"
                        >
                          {sendingStudentId === st.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Send className="h-3 w-3" />
                          )}
                          إرسال التقرير
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Weekly Report Preview */}
          <div className="rounded-2xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-3">
            <div className="text-xs font-bold text-slate-800">معاينة التقرير الأسبوعي لطالب محدد</div>
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                value={previewStudentId}
                onChange={(e) => setPreviewStudentId(e.target.value)}
                className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="">اختر طالباً للمعاينة...</option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} ({s.student_code}) — {hasPhone(s) ? s.phone : 'بدون رقم'}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!previewStudentId || actionLoading === 'preview'}
                onClick={handlePreviewWeekly}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                معاينة النص
              </button>
              <button
                type="button"
                disabled={!previewStudentId || !hasServerUrl || actionLoading === 'wa_weekly_single'}
                onClick={() => void handleSendWeeklyNow(Number(previewStudentId))}
                className="inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-40 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                إرسال واتساب
              </button>
            </div>
            {previewText && (
              <pre className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-white p-3.5 text-xs leading-relaxed text-slate-800 font-sans">
                {previewText}
              </pre>
            )}
          </div>
        </div>

        {/* Right Column: Quick Test Message + Logs */}
        <div className="space-y-6">
          <form
            onSubmit={handleSendTestMessage}
            className="rounded-3xl border border-slate-100 bg-white p-6 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.05)] space-y-3"
          >
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-emerald-700" />
              <h3 className="text-base font-extrabold text-slate-900">إرسال رسالة مخصصة لجروب الواتساب</h3>
            </div>
            <input
              type="text"
              dir="ltr"
              placeholder={
                effectiveGroupId
                  ? `معرف الجروب (الافتراضي: ${effectiveGroupId})`
                  : 'معرف الجروب (120363415943050273@g.us)'
              }
              value={testGroupId}
              onChange={(e) => setTestGroupId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2 text-xs font-mono-num focus:border-emerald-600 focus:bg-white focus:outline-none"
            />
            <textarea
              rows={2}
              required
              value={testText}
              onChange={(e) => setTestText(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2 text-xs focus:border-emerald-600 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={actionLoading === 'test_msg' || !hasServerUrl}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              {actionLoading === 'test_msg' ? 'جاري الإرسال...' : 'إرسال الرسالة الآن'}
            </button>
          </form>

          <div className="rounded-3xl border border-slate-100 bg-white p-6 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.05)] space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">سجل رسائل الواتساب المرسلة</h3>
              <span className="text-xs font-bold text-slate-500 font-mono-num">
                آخر {statusData?.logs.length || 0} رسالة
              </span>
            </div>

            {(statusData?.logs.length || 0) === 0 ? (
              <div className="rounded-2xl bg-[#F8FAFC] p-6 text-center text-xs text-slate-500">
                لم يتم إرسال رسائل عبر سيرفر الواتساب بعد.
              </div>
            ) : (
              <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 text-xs">
                {statusData?.logs.map((log) => (
                  <div key={log.id} className="py-3 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            log.status === 'sent'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-rose-100 text-rose-700'
                          }`}
                        >
                          {log.status === 'sent' ? 'تم الإرسال' : 'تعذر الإرسال'}
                        </span>
                        <span className="font-bold text-slate-900">
                          {log.job_type === 'whatsapp_daily_absence_group'
                            ? 'غياب يومي (جروب الواتساب)'
                            : log.job_type === 'whatsapp_weekly_parent_report'
                            ? 'تقارير أسبوعية لأولياء الأمور (واتساب)'
                            : log.job_type === 'whatsapp_group_test'
                            ? 'اختبار الإرسال لجروب الواتساب'
                            : 'رسالة اختبار / مخصصة'}
                        </span>
                        {log.recipient_name && <span className="text-slate-600">· {log.recipient_name}</span>}
                      </div>
                      <span className="text-[11px] text-slate-400">{formatArabicDateTime(log.sent_at)}</span>
                    </div>
                    <div className="font-mono-num text-[11px] text-slate-500" dir="ltr">
                      {log.recipient}
                    </div>
                    {log.error_message && <div className="text-[11px] text-rose-600">{log.error_message}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
