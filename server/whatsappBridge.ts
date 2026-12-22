import net from 'node:net';
import { db, isPersistentStorageReady, isServerlessRuntime, logAudit, logTechnical } from './db.ts';
import { getCairoHourMinute } from './security.ts';
import {
  buildAllWeeklyStudentReportsMap,
  buildDailyAbsenceReport,
  getAcademyDayStatus,
  getCairoDayOfWeek,
  getCairoWeekKeyForDate,
  getMessagingSettings,
  invalidateMessagingSettingsCache,
  logMessagingMessage,
  normalizePhoneForMatch,
  parseDayIndicesList,
  type MessagingLogJobType,
  type MessagingSettingsRow,
} from './reports.ts';

export interface WhatsappGroupItem {
  id: string;
  name: string;
  participantsCount?: number;
}

export interface WhatsappBulkReportEntry {
  phone: string;
  message: string;
}

export interface WhatsappStatusPayload {
  runtime: {
    serverless: boolean;
    persistentStorageReady?: boolean;
    cairoTime: string;
  };
  settings: {
    id: number;
    daily_absence_enabled: boolean;
    daily_absence_hour: number;
    daily_absence_minute: number;
    daily_absence_days: number[];
    weekly_reports_enabled: boolean;
    weekly_reports_day: number;
    weekly_reports_hour: number;
    whatsapp_enabled: boolean;
    whatsapp_server_url: string;
    effective_server_url: string;
    hasWhatsappApiSecret: boolean;
    whatsapp_group_id: string;
    effective_group_id: string;
    target_group_name: string | null;
    hasEnvServerUrl: boolean;
    hasEnvApiSecret: boolean;
    hasEnvGroupId: boolean;
    last_daily_absence_sent_date: string | null;
    last_weekly_report_week_key: string | null;
    qr_page_url: string | null;
    updated_at: string;
  };
  cachedGroups: WhatsappGroupItem[];
  parentStats: {
    studentsWithPhone: number;
    totalActiveStudents: number;
  };
  logs: Array<{
    id: number;
    job_type: string;
    recipient: string;
    recipient_name: string | null;
    student_id: number | null;
    message_body: string;
    status: 'sent' | 'failed';
    error_message: string | null;
    sent_at: string;
  }>;
}

function isPrivateOrMetadataIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast/reserved
    return false;
  }
  if (family === 6) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // unique local
    if (lower.startsWith('fe80') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
      return true; // link-local
    }
    if (lower.startsWith('::ffff:')) {
      const mappedV4 = lower.slice('::ffff:'.length);
      if (net.isIP(mappedV4) === 4) {
        return isPrivateOrMetadataIp(mappedV4);
      }
    }
    return false;
  }
  return false;
}

export function normalizeWhatsappServerUrl(raw: string): {
  ok: boolean;
  url: string;
  error?: string;
} {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { ok: true, url: '' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      url: '',
      error: 'رابط سيرفر الواتساب غير صالح. يجب أن يبدأ بـ https:// أو http://.',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      ok: false,
      url: '',
      error: 'يُسمح فقط بروابط http:// أو https:// لسيرفر الواتساب.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      url: '',
      error: 'لا يُسمح بتضمين بيانات دخول داخل رابط سيرفر الواتساب.',
    };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host === 'metadata.google.internal' ||
    host === 'metadata.azure.com' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return {
      ok: false,
      url: '',
      error: 'رابط سيرفر الواتساب يشير إلى عنوان داخلي غير مسموح به. استخدم رابطاً عاماً مثل https://your-bridge.example.com.',
    };
  }

  if (net.isIP(host) && isPrivateOrMetadataIp(host)) {
    return {
      ok: false,
      url: '',
      error: 'لا يُسمح باستخدام عناوين IP داخلية أو محلية لرابط سيرفر الواتساب.',
    };
  }

  if (parsed.search || parsed.hash) {
    return {
      ok: false,
      url: '',
      error: 'يرجى إدخال الرابط الأساسي لسيرفر الواتساب بدون معاملات أو علامة #.',
    };
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return {
    ok: true,
    url: `${parsed.origin}${cleanPath}`,
  };
}

export function isValidWhatsappGroupId(raw: string): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return true;
  if (trimmed.length > 128) return false;
  return /^[a-zA-Z0-9._-]+@(g\.us|newsletter)$/.test(trimmed);
}

export function getEffectiveWhatsappServerUrl(settings?: MessagingSettingsRow): string {
  const dbVal = String(settings?.whatsapp_server_url || '').trim();
  if (dbVal) {
    const check = normalizeWhatsappServerUrl(dbVal);
    if (check.ok && check.url) return check.url;
  }
  const envVal = String(process.env.WHATSAPP_SERVER_URL || '').trim();
  if (envVal) {
    const check = normalizeWhatsappServerUrl(envVal);
    if (check.ok && check.url) return check.url;
  }
  return '';
}

export function getEffectiveWhatsappApiSecret(settings?: MessagingSettingsRow): string {
  const dbVal = String(settings?.whatsapp_api_secret || '').trim();
  if (dbVal) return dbVal;
  return String(process.env.WHATSAPP_API_SECRET || '').trim();
}

export function getEffectiveWhatsappGroupId(settings?: MessagingSettingsRow): string {
  const dbVal = String(settings?.whatsapp_group_id || '').trim();
  if (dbVal) return dbVal;
  const envVal = String(process.env.WHATSAPP_GROUP_ID || '').trim();
  if (envVal) return envVal;
  return String(settings?.target_group_jid || '').trim();
}

function safeParseCachedGroups(raw?: string | null): WhatsappGroupItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      .map((item) => ({
        id: String(item.id || '').trim(),
        name: String(item.name || item.subject || item.id || '').trim(),
        participantsCount:
          typeof item.participantsCount === 'number' ? item.participantsCount : undefined,
      }))
      .filter((g) => g.id.length > 0);
  } catch {
    return [];
  }
}

function buildBridgeHeaders(apiSecret: string, json = false): Record<string, string> {
  const headers: Record<string, string> = {};
  if (json) {
    headers['Content-Type'] = 'application/json';
  }
  if (apiSecret) {
    headers['x-api-key'] = apiSecret;
  }
  return headers;
}

async function fetchBridgeWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 15_000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      redirect: 'manual',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function readBridgeErrorMessage(resp: Response, fallback: string): Promise<string> {
  if (resp.status >= 300 && resp.status < 400) {
    return 'أعاد سيرفر الواتساب تحويلاً (Redirect) غير مسموح به. تأكد من إدخال الرابط المباشر النهائي للسيرفر.';
  }
  const text = await resp.text().catch(() => '');
  if (!text) return `${fallback} (HTTP ${resp.status})`;
  try {
    const data = JSON.parse(text) as { error?: unknown; message?: unknown };
    const msg = typeof data.error === 'string' ? data.error : typeof data.message === 'string' ? data.message : '';
    if (msg.trim()) return msg.trim().slice(0, 300);
  } catch {
    // plain text fallback
  }
  return `${fallback} (HTTP ${resp.status})`;
}

export async function fetchWhatsappGroups(options?: {
  serverUrlInput?: string;
  apiSecretInput?: string;
  saveToCache?: boolean;
}): Promise<{ ok: boolean; groups: WhatsappGroupItem[]; serverUrl: string }> {
  const settings = await getMessagingSettings();

  let serverUrl = getEffectiveWhatsappServerUrl(settings);
  if (typeof options?.serverUrlInput === 'string' && options.serverUrlInput.trim()) {
    const check = normalizeWhatsappServerUrl(options.serverUrlInput);
    if (!check.ok || !check.url) {
      throw new Error(check.error || 'رابط سيرفر الواتساب غير صالح.');
    }
    serverUrl = check.url;
  }

  if (!serverUrl) {
    throw new Error('يرجى إدخال رابط سيرفر الواتساب (WHATSAPP_SERVER_URL) أولاً.');
  }

  const apiSecret =
    typeof options?.apiSecretInput === 'string' && options.apiSecretInput.trim()
      ? options.apiSecretInput.trim()
      : getEffectiveWhatsappApiSecret(settings);

  const resp = await fetchBridgeWithTimeout(
    `${serverUrl}/groups`,
    {
      method: 'GET',
      headers: buildBridgeHeaders(apiSecret, false),
    },
    15_000
  );

  if (!resp.ok) {
    throw new Error(await readBridgeErrorMessage(resp, 'تعذر جلب جروبات الواتساب من السيرفر'));
  }

  const rawData = (await resp.json().catch(() => null)) as unknown;
  const rawList = Array.isArray(rawData)
    ? rawData
    : rawData && typeof rawData === 'object' && Array.isArray((rawData as { groups?: unknown[] }).groups)
    ? (rawData as { groups: unknown[] }).groups
    : rawData && typeof rawData === 'object' && Array.isArray((rawData as { data?: unknown[] }).data)
    ? (rawData as { data: unknown[] }).data
    : [];

  const groups: WhatsappGroupItem[] = [];
  const seen = new Set<string>();
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = String(obj.id || obj.jid || obj.groupId || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const name = String(obj.name || obj.subject || obj.title || id).trim();
    const participantsCount =
      typeof obj.participantsCount === 'number'
        ? obj.participantsCount
        : typeof obj.size === 'number'
        ? obj.size
        : Array.isArray(obj.participants)
        ? obj.participants.length
        : undefined;
    groups.push({ id, name, participantsCount });
  }

  groups.sort((a, b) => a.name.localeCompare(b.name, 'ar'));

  if (options?.saveToCache !== false) {
    await db.run(
      `UPDATE whatsapp_settings SET cached_groups_json = ?, updated_at = ? WHERE id = 1`,
      JSON.stringify(groups),
      new Date().toISOString()
    );
    invalidateMessagingSettingsCache();
  }

  return { ok: true, groups, serverUrl };
}

export async function sendWhatsappGroupMessage(params: {
  groupId: string;
  message: string;
  jobType: MessagingLogJobType;
  recipientName?: string | null;
  serverUrlOverride?: string;
  apiSecretOverride?: string;
}): Promise<{ ok: boolean; error?: string; status?: number }> {
  const settings = await getMessagingSettings();
  let serverUrl = getEffectiveWhatsappServerUrl(settings);
  if (params.serverUrlOverride?.trim()) {
    const check = normalizeWhatsappServerUrl(params.serverUrlOverride);
    if (!check.ok || !check.url) {
      return { ok: false, error: check.error || 'رابط سيرفر الواتساب غير صالح.' };
    }
    serverUrl = check.url;
  }
  const apiSecret = params.apiSecretOverride?.trim() || getEffectiveWhatsappApiSecret(settings);
  const groupId = String(params.groupId || '').trim();

  if (!serverUrl) {
    return { ok: false, error: 'لم يتم ضبط رابط سيرفر الواتساب (WHATSAPP_SERVER_URL) بعد.' };
  }
  if (!groupId || !isValidWhatsappGroupId(groupId)) {
    return { ok: false, error: 'معرف جروب الواتساب (WHATSAPP_GROUP_ID) غير صالح (مثل 120363415943050273@g.us).' };
  }

  try {
    const resp = await fetchBridgeWithTimeout(
      `${serverUrl}/send-group`,
      {
        method: 'POST',
        headers: buildBridgeHeaders(apiSecret, true),
        body: JSON.stringify({
          groupId,
          message: params.message,
        }),
      },
      20_000
    );

    if (!resp.ok) {
      const errMsg = await readBridgeErrorMessage(resp, 'فشل إرسال الرسالة لجروب الواتساب');
      await logMessagingMessage({
        jobType: params.jobType,
        recipient: groupId,
        recipientName: params.recipientName ?? 'جروب الواتساب',
        messageBody: params.message,
        status: 'failed',
        errorMessage: errMsg,
      }).catch(() => undefined);
      return { ok: false, error: errMsg, status: resp.status };
    }

    await logMessagingMessage({
      jobType: params.jobType,
      recipient: groupId,
      recipientName: params.recipientName ?? 'جروب الواتساب',
      messageBody: params.message,
      status: 'sent',
    }).catch(() => undefined);

    return { ok: true, status: resp.status };
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.name === 'AbortError'
          ? 'انتهت مهلة الاتصال بسيرفر الواتساب.'
          : err.message
        : 'تعذر الاتصال بسيرفر الواتساب.';
    await logMessagingMessage({
      jobType: params.jobType,
      recipient: groupId,
      recipientName: params.recipientName ?? 'جروب الواتساب',
      messageBody: params.message,
      status: 'failed',
      errorMessage: msg,
    }).catch(() => undefined);
    return { ok: false, error: msg };
  }
}

export async function sendWhatsappBulkParents(params: {
  reports: WhatsappBulkReportEntry[];
  actorLabel?: string;
}): Promise<{ ok: boolean; error?: string; sentCount: number; failedCount: number; status?: number }> {
  const settings = await getMessagingSettings();
  const serverUrl = getEffectiveWhatsappServerUrl(settings);
  const apiSecret = getEffectiveWhatsappApiSecret(settings);

  if (!serverUrl) {
    return {
      ok: false,
      error: 'لم يتم ضبط رابط سيرفر الواتساب (WHATSAPP_SERVER_URL) بعد.',
      sentCount: 0,
      failedCount: params.reports.length,
    };
  }
  if (params.reports.length === 0) {
    return { ok: true, sentCount: 0, failedCount: 0 };
  }

  try {
    const resp = await fetchBridgeWithTimeout(
      `${serverUrl}/send-bulk-parents`,
      {
        method: 'POST',
        headers: buildBridgeHeaders(apiSecret, true),
        body: JSON.stringify({
          reports: params.reports.map((r) => ({
            phone: r.phone,
            message: r.message,
          })),
        }),
      },
      45_000
    );

    if (!resp.ok) {
      const errMsg = await readBridgeErrorMessage(resp, 'فشل إرسال التقارير الأسبوعية لأولياء الأمور');
      await logMessagingMessage({
        jobType: 'whatsapp_weekly_parent_report',
        recipient: `bulk:${params.reports.length}`,
        recipientName: `إرسال جماعي لعدد ${params.reports.length} ولي أمر`,
        messageBody: params.reports[0]?.message || '',
        status: 'failed',
        errorMessage: errMsg,
      }).catch(() => undefined);
      return { ok: false, error: errMsg, sentCount: 0, failedCount: params.reports.length, status: resp.status };
    }

    const body = (await resp.json().catch(() => ({}))) as {
      sentCount?: number;
      sent?: number;
      failedCount?: number;
      failed?: number;
    };
    const failedCount =
      typeof body.failedCount === 'number'
        ? Math.max(0, body.failedCount)
        : typeof body.failed === 'number'
        ? Math.max(0, body.failed)
        : 0;
    const sentCount =
      typeof body.sentCount === 'number'
        ? Math.max(0, body.sentCount)
        : typeof body.sent === 'number'
        ? Math.max(0, body.sent)
        : Math.max(0, params.reports.length - failedCount);

    await logMessagingMessage({
      jobType: 'whatsapp_weekly_parent_report',
      recipient: `bulk:${params.reports.length}`,
      recipientName: `إرسال جماعي لأولياء الأمور (${sentCount}/${params.reports.length})`,
      messageBody: params.reports[0]?.message || '',
      status: sentCount > 0 || failedCount === 0 ? 'sent' : 'failed',
      errorMessage: failedCount > 0 ? `تعذر إرسال ${failedCount} تقرير من أصل ${params.reports.length}.` : null,
    }).catch(() => undefined);

    if (params.actorLabel) {
      await logAudit({
        actorType: 'system',
        actorId: null,
        actorLabel: params.actorLabel,
        action: 'whatsapp_weekly_bulk_sent',
        targetType: 'whatsapp_settings',
        targetId: 1,
        details: `تم إرسال ${sentCount} من ${params.reports.length} تقرير أسبوعي عبر واتساب.`,
      }).catch(() => undefined);
    }

    return { ok: true, sentCount, failedCount, status: resp.status };
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.name === 'AbortError'
          ? 'انتهت مهلة الاتصال بسيرفر الواتساب أثناء الإرسال الجماعي.'
          : err.message
        : 'تعذر الاتصال بسيرفر الواتساب.';
    await logMessagingMessage({
      jobType: 'whatsapp_weekly_parent_report',
      recipient: `bulk:${params.reports.length}`,
      recipientName: `إرسال جماعي لعدد ${params.reports.length} ولي أمر`,
      messageBody: params.reports[0]?.message || '',
      status: 'failed',
      errorMessage: msg,
    }).catch(() => undefined);
    return { ok: false, error: msg, sentCount: 0, failedCount: params.reports.length };
  }
}

export async function testSendToWhatsappGroup(params?: {
  serverUrlInput?: string;
  apiSecretInput?: string;
  groupIdInput?: string;
  actorLabel?: string;
}): Promise<{ ok: boolean; groupId: string }> {
  const settings = await getMessagingSettings();
  const groupId = params?.groupIdInput?.trim() || getEffectiveWhatsappGroupId(settings);
  if (!groupId) {
    throw new Error('يرجى إدخال أو اختيار معرف جروب الواتساب (WHATSAPP_GROUP_ID) أولاً.');
  }
  const message =
    '✅ رسالة اختبار من منصة الشيخ عمارة السعدني رحمه الله.\n\nتم ربط سيرفر الواتساب بنجاح وجاهز لإرسال تقارير الغياب اليومية والتقارير الأسبوعية تلقائياً.';

  const sendRes = await sendWhatsappGroupMessage({
    groupId,
    message,
    jobType: 'whatsapp_group_test',
    recipientName: settings.target_group_name || 'جروب الواتساب',
    serverUrlOverride: params?.serverUrlInput,
    apiSecretOverride: params?.apiSecretInput,
  });

  if (!sendRes.ok) {
    throw new Error(sendRes.error || 'تعذر إرسال رسالة الاختبار إلى جروب الواتساب.');
  }

  if (params?.actorLabel) {
    await logAudit({
      actorType: 'system',
      actorId: null,
      actorLabel: params.actorLabel,
      action: 'whatsapp_group_test_sent',
      targetType: 'whatsapp_settings',
      targetId: 1,
      details: `جروب: ${groupId}`,
    }).catch(() => undefined);
  }

  return { ok: true, groupId };
}

export async function sendWhatsappDailyAbsenceReport(options?: {
  force?: boolean;
  actorLabel?: string;
}): Promise<{
  executed: boolean;
  skippedReason?: string;
  date: string;
  groupSent: boolean;
  failedCount: number;
  error?: string;
}> {
  const force = Boolean(options?.force);
  const cairo = getCairoHourMinute();
  const settings = await getMessagingSettings();
  const serverUrl = getEffectiveWhatsappServerUrl(settings);
  const groupId = getEffectiveWhatsappGroupId(settings);

  if (!serverUrl) {
    return {
      executed: false,
      skippedReason: 'لم يتم إدخال رابط سيرفر الواتساب (WHATSAPP_SERVER_URL) بعد.',
      date: cairo.dateStr,
      groupSent: false,
      failedCount: 0,
    };
  }
  if (!groupId) {
    return {
      executed: false,
      skippedReason: 'لم يتم تحديد معرف جروب الواتساب (WHATSAPP_GROUP_ID) بعد.',
      date: cairo.dateStr,
      groupSent: false,
      failedCount: 0,
    };
  }

  if (!force) {
    if (!(settings.whatsapp_enabled ?? 1)) {
      return {
        executed: false,
        skippedReason: 'الإرسال التلقائي عبر واتساب موقوف حالياً.',
        date: cairo.dateStr,
        groupSent: false,
        failedCount: 0,
      };
    }
    if (!settings.daily_absence_enabled) {
      return {
        executed: false,
        skippedReason: 'جدولة الغياب اليومي موقوفة.',
        date: cairo.dateStr,
        groupSent: false,
        failedCount: 0,
      };
    }
    const allowedDays = parseDayIndicesList(settings.daily_absence_days, [0, 1, 2, 3, 4, 5, 6]);
    const todayDow = getCairoDayOfWeek();
    if (allowedDays.length === 0 || !allowedDays.includes(todayDow)) {
      return {
        executed: false,
        skippedReason: 'اليوم ليس ضمن أيام إرسال الغياب اليومي المحددة.',
        date: cairo.dateStr,
        groupSent: false,
        failedCount: 0,
      };
    }
    const dayStatus = await getAcademyDayStatus(cairo.dateStr);
    if (dayStatus.isHolidayToday || dayStatus.isWeeklyOffDay) {
      return {
        executed: false,
        skippedReason: dayStatus.reasonText || 'اليوم إجازة رسمية أو أسبوعية.',
        date: cairo.dateStr,
        groupSent: false,
        failedCount: 0,
      };
    }
    const nowMinutes = cairo.hour * 60 + cairo.minute;
    const schedMinutes = Number(settings.daily_absence_hour || 8) * 60 + Number(settings.daily_absence_minute || 0);
    if (nowMinutes < schedMinutes) {
      return {
        executed: false,
        skippedReason: 'لم يحن موعد إرسال الغياب اليومي بعد.',
        date: cairo.dateStr,
        groupSent: false,
        failedCount: 0,
      };
    }
    if (settings.last_daily_absence_sent_date === cairo.dateStr) {
      return {
        executed: false,
        skippedReason: 'تم إرسال قائمة الغياب اليومي لهذا اليوم بالفعل.',
        date: cairo.dateStr,
        groupSent: false,
        failedCount: 0,
      };
    }
  }

  const preview = await buildDailyAbsenceReport(settings);
  const sendRes = await sendWhatsappGroupMessage({
    groupId,
    message: preview.message,
    jobType: 'whatsapp_daily_absence_group',
    recipientName: settings.target_group_name || 'جروب الواتساب',
  });

  if (!sendRes.ok) {
    return {
      executed: false,
      skippedReason: sendRes.error || 'تعذر إرسال قائمة الغياب اليومي لجروب الواتساب.',
      date: cairo.dateStr,
      groupSent: false,
      failedCount: 1,
      error: sendRes.error,
    };
  }

  await db.run(
    `UPDATE whatsapp_settings SET last_daily_absence_sent_date = ?, updated_at = ? WHERE id = 1`,
    cairo.dateStr,
    new Date().toISOString()
  );
  invalidateMessagingSettingsCache();

  if (options?.actorLabel) {
    await logAudit({
      actorType: 'system',
      actorId: null,
      actorLabel: options.actorLabel,
      action: 'whatsapp_daily_absence_sent',
      targetType: 'whatsapp_settings',
      targetId: 1,
      details: `تم إرسال الغياب اليومي (${cairo.dateStr}) إلى الجروب ${groupId}`,
    }).catch(() => undefined);
  }

  return {
    executed: true,
    date: cairo.dateStr,
    groupSent: true,
    failedCount: 0,
  };
}

function getBestParentPhone(student: { parent_whatsapp?: string | null; phone?: string | null }): string {
  const parentWa = normalizePhoneForMatch(String(student.parent_whatsapp || ''));
  if (parentWa.length >= 10) return parentWa;
  const studentPhone = normalizePhoneForMatch(String(student.phone || ''));
  if (studentPhone.length >= 10) return studentPhone;
  return '';
}

export async function sendWhatsappWeeklyReportsToParents(options?: {
  force?: boolean;
  onlyStudentId?: number;
  actorLabel?: string;
}): Promise<{
  executed: boolean;
  skippedReason?: string;
  weekKey: string;
  totalWithPhone: number;
  sentCount: number;
  failedCount: number;
  errors: Array<{ studentName: string; error: string }>;
}> {
  const force = Boolean(options?.force);
  const cairo = getCairoHourMinute();
  const weekKey = getCairoWeekKeyForDate(cairo.dateStr);
  const settings = await getMessagingSettings();
  const serverUrl = getEffectiveWhatsappServerUrl(settings);

  if (!serverUrl) {
    return {
      executed: false,
      skippedReason: 'لم يتم إدخال رابط سيرفر الواتساب (WHATSAPP_SERVER_URL) بعد.',
      weekKey,
      totalWithPhone: 0,
      sentCount: 0,
      failedCount: 0,
      errors: [],
    };
  }

  if (!force && !options?.onlyStudentId) {
    if (!(settings.whatsapp_enabled ?? 1)) {
      return {
        executed: false,
        skippedReason: 'الإرسال التلقائي عبر واتساب موقوف حالياً.',
        weekKey,
        totalWithPhone: 0,
        sentCount: 0,
        failedCount: 0,
        errors: [],
      };
    }
    if (!settings.weekly_reports_enabled) {
      return {
        executed: false,
        skippedReason: 'جدولة التقارير الأسبوعية موقوفة.',
        weekKey,
        totalWithPhone: 0,
        sentCount: 0,
        failedCount: 0,
        errors: [],
      };
    }
    const todayDow = getCairoDayOfWeek();
    if (todayDow !== Number(settings.weekly_reports_day ?? 5)) {
      return {
        executed: false,
        skippedReason: 'اليوم ليس يوم إرسال التقارير الأسبوعية المحدد.',
        weekKey,
        totalWithPhone: 0,
        sentCount: 0,
        failedCount: 0,
        errors: [],
      };
    }
    if (cairo.hour < Number(settings.weekly_reports_hour ?? 18)) {
      return {
        executed: false,
        skippedReason: 'لم يحن وقت إرسال التقارير الأسبوعية بعد.',
        weekKey,
        totalWithPhone: 0,
        sentCount: 0,
        failedCount: 0,
        errors: [],
      };
    }
    if (settings.last_weekly_report_week_key === weekKey) {
      return {
        executed: false,
        skippedReason: 'تم إرسال التقارير الأسبوعية لهذا الأسبوع بالفعل.',
        weekKey,
        totalWithPhone: 0,
        sentCount: 0,
        failedCount: 0,
        errors: [],
      };
    }
  }

  const { students, reportsByStudentId } = await buildAllWeeklyStudentReportsMap(options?.onlyStudentId);
  const reportsPayload: WhatsappBulkReportEntry[] = [];
  for (const st of students) {
    const parentPhone = getBestParentPhone(st);
    const report = reportsByStudentId[st.id];
    if (!parentPhone || !report?.message) continue;
    reportsPayload.push({
      phone: parentPhone,
      message: report.message,
    });
  }

  if (reportsPayload.length === 0) {
    return {
      executed: false,
      skippedReason: options?.onlyStudentId
        ? 'لا يوجد رقم هاتف مسجل لولي أمر هذا الطالب.'
        : 'لا يوجد طلاب بأرقام هواتف صالحة لأولياء الأمور حالياً.',
      weekKey,
      totalWithPhone: 0,
      sentCount: 0,
      failedCount: 0,
      errors: [],
    };
  }

  const bulkRes = await sendWhatsappBulkParents({
    reports: reportsPayload,
    actorLabel: options?.actorLabel,
  });

  if (!bulkRes.ok) {
    return {
      executed: false,
      skippedReason: bulkRes.error || 'تعذر إرسال التقارير الأسبوعية لأولياء الأمور.',
      weekKey,
      totalWithPhone: reportsPayload.length,
      sentCount: 0,
      failedCount: reportsPayload.length,
      errors: [{ studentName: 'الإرسال الجماعي', error: bulkRes.error || 'فشل الاتصال بسيرفر الواتساب.' }],
    };
  }

  if (!options?.onlyStudentId && bulkRes.sentCount > 0) {
    await db.run(
      `UPDATE whatsapp_settings SET last_weekly_report_week_key = ?, updated_at = ? WHERE id = 1`,
      weekKey,
      new Date().toISOString()
    );
    invalidateMessagingSettingsCache();
  }

  return {
    executed: true,
    weekKey,
    totalWithPhone: reportsPayload.length,
    sentCount: bulkRes.sentCount,
    failedCount: bulkRes.failedCount,
    errors:
      bulkRes.failedCount > 0
        ? [{ studentName: 'بعض أولياء الأمور', error: `تعذر إرسال ${bulkRes.failedCount} رسالة.` }]
        : [],
  };
}

let waTickRunning = false;

export async function runScheduledWhatsappCron(): Promise<{
  enabled: boolean;
  configured: boolean;
  cairoTime: string;
  skippedReason?: string;
  dailyAbsence: Awaited<ReturnType<typeof sendWhatsappDailyAbsenceReport>> | null;
  weeklyReports: Awaited<ReturnType<typeof sendWhatsappWeeklyReportsToParents>> | null;
}> {
  const cairo = getCairoHourMinute();
  const cairoTime = `${cairo.dateStr} ${String(cairo.hour).padStart(2, '0')}:${String(cairo.minute).padStart(2, '0')}`;
  const settings = await getMessagingSettings();
  const serverUrl = getEffectiveWhatsappServerUrl(settings);
  const enabled = Boolean(settings.whatsapp_enabled ?? 1);

  if (!enabled || !serverUrl) {
    return {
      enabled,
      configured: Boolean(serverUrl),
      cairoTime,
      skippedReason: !serverUrl
        ? 'لم يتم ضبط رابط سيرفر الواتساب (WHATSAPP_SERVER_URL) بعد.'
        : 'الإرسال التلقائي عبر واتساب موقوف حالياً.',
      dailyAbsence: null,
      weeklyReports: null,
    };
  }

  if (waTickRunning) {
    return {
      enabled: true,
      configured: true,
      cairoTime,
      skippedReason: 'يوجد فحص مجدول للواتساب قيد التنفيذ حالياً.',
      dailyAbsence: null,
      weeklyReports: null,
    };
  }

  waTickRunning = true;
  try {
    let dailyAbsence: Awaited<ReturnType<typeof sendWhatsappDailyAbsenceReport>> | null = null;
    try {
      dailyAbsence = await sendWhatsappDailyAbsenceReport({ force: false });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await logTechnical('error', 'whatsapp_cron_daily', 'فشل تشغيل الإرسال التلقائي للغياب اليومي عبر واتساب', msg).catch(
        () => undefined
      );
      dailyAbsence = {
        executed: false,
        skippedReason: msg,
        date: cairo.dateStr,
        groupSent: false,
        failedCount: 1,
        error: msg,
      };
    }

    let weeklyReports: Awaited<ReturnType<typeof sendWhatsappWeeklyReportsToParents>> | null = null;
    try {
      weeklyReports = await sendWhatsappWeeklyReportsToParents({ force: false });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await logTechnical('error', 'whatsapp_cron_weekly', 'فشل تشغيل الإرسال التلقائي للتقارير الأسبوعية عبر واتساب', msg).catch(
        () => undefined
      );
      weeklyReports = {
        executed: false,
        skippedReason: msg,
        weekKey: getCairoWeekKeyForDate(cairo.dateStr),
        totalWithPhone: 0,
        sentCount: 0,
        failedCount: 1,
        errors: [{ studentName: 'النظام', error: msg }],
      };
    }

    return {
      enabled: true,
      configured: true,
      cairoTime,
      dailyAbsence,
      weeklyReports,
    };
  } finally {
    waTickRunning = false;
  }
}

export async function getWhatsappStatusPayload(): Promise<WhatsappStatusPayload> {
  const cairo = getCairoHourMinute();
  const cairoTime = `${cairo.dateStr} ${String(cairo.hour).padStart(2, '0')}:${String(cairo.minute).padStart(2, '0')}`;
  const settings = await getMessagingSettings();

  const [studentsRows, logs] = await Promise.all([
    db.all<{ phone: string | null; parent_whatsapp: string | null }>(
      `SELECT phone, parent_whatsapp FROM users WHERE role = 'student' AND status = 'active'`
    ),
    db.all<{
      id: number;
      job_type: string;
      recipient: string;
      recipient_name: string | null;
      student_id: number | null;
      message_body: string;
      status: 'sent' | 'failed';
      error_message: string | null;
      sent_at: string;
    }>(
      `SELECT id, job_type, recipient, recipient_name, student_id, message_body, status, error_message, sent_at
       FROM whatsapp_message_logs
       WHERE job_type LIKE 'whatsapp_%' OR job_type = 'manual_test'
       ORDER BY id DESC
       LIMIT 50`
    ),
  ]);

  const studentsWithPhone = studentsRows.filter((s) => Boolean(getBestParentPhone(s))).length;
  const effectiveServerUrl = getEffectiveWhatsappServerUrl(settings);
  const effectiveApiSecret = getEffectiveWhatsappApiSecret(settings);
  const effectiveGroupId = getEffectiveWhatsappGroupId(settings);
  const cachedGroups = safeParseCachedGroups(settings.cached_groups_json);

  return {
    runtime: {
      serverless: isServerlessRuntime(),
      persistentStorageReady: isPersistentStorageReady(),
      cairoTime,
    },
    settings: {
      id: settings.id,
      daily_absence_enabled: Boolean(settings.daily_absence_enabled),
      daily_absence_hour: Number(settings.daily_absence_hour ?? 8),
      daily_absence_minute: Number(settings.daily_absence_minute ?? 30),
      daily_absence_days: parseDayIndicesList(settings.daily_absence_days, [0, 1, 2, 3, 4, 5, 6]),
      weekly_reports_enabled: Boolean(settings.weekly_reports_enabled),
      weekly_reports_day: Number(settings.weekly_reports_day ?? 5),
      weekly_reports_hour: Number(settings.weekly_reports_hour ?? 18),
      whatsapp_enabled: Boolean(settings.whatsapp_enabled ?? 1),
      whatsapp_server_url: String(settings.whatsapp_server_url || '').trim(),
      effective_server_url: effectiveServerUrl,
      hasWhatsappApiSecret: Boolean(effectiveApiSecret),
      whatsapp_group_id: String(settings.whatsapp_group_id || '').trim(),
      effective_group_id: effectiveGroupId,
      target_group_name: settings.target_group_name || null,
      hasEnvServerUrl: Boolean(String(process.env.WHATSAPP_SERVER_URL || '').trim()),
      hasEnvApiSecret: Boolean(String(process.env.WHATSAPP_API_SECRET || '').trim()),
      hasEnvGroupId: Boolean(String(process.env.WHATSAPP_GROUP_ID || '').trim()),
      last_daily_absence_sent_date: settings.last_daily_absence_sent_date || null,
      last_weekly_report_week_key: settings.last_weekly_report_week_key || null,
      qr_page_url: effectiveServerUrl ? `${effectiveServerUrl}/qr` : null,
      updated_at: settings.updated_at,
    },
    cachedGroups,
    parentStats: {
      studentsWithPhone,
      totalActiveStudents: studentsRows.length,
    },
    logs,
  };
}
