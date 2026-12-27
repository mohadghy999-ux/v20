import net from 'node:net';
import { db, isPersistentStorageReady, isServerlessRuntime, logAudit, logTechnical } from './db.ts';
import { getCairoHourMinute, normalizeUnifiedParentPhone } from './security.ts';
import {
  buildAllWeeklyStudentReportsMap,
  buildDailyAbsenceReport,
  getAcademyDayStatus,
  getCairoDayOfWeek,
  getCairoWeekKeyForDate,
  getMessagingSettings,
  invalidateMessagingSettingsCache,
  logMessagingMessage,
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
  const trimmedText = text.trim();
  if (!trimmedText) return `${fallback} (HTTP ${resp.status})`;

  try {
    const data = JSON.parse(trimmedText) as Record<string, unknown>;
    const parts: string[] = [];

    if (typeof data.error === 'string' && data.error.trim()) {
      parts.push(data.error.trim());
    } else if (data.error && typeof data.error === 'object') {
      const errObj = data.error as Record<string, unknown>;
      if (typeof errObj.message === 'string' && errObj.message.trim()) {
        parts.push(errObj.message.trim());
      }
    }

    if (typeof data.message === 'string' && data.message.trim() && !parts.includes(data.message.trim())) {
      parts.push(data.message.trim());
    }
    if (typeof data.detail === 'string' && data.detail.trim() && !parts.includes(data.detail.trim())) {
      parts.push(data.detail.trim());
    }
    if (typeof data.details === 'string' && data.details.trim() && !parts.includes(data.details.trim())) {
      parts.push(data.details.trim());
    }
    if (typeof data.reason === 'string' && data.reason.trim() && !parts.includes(data.reason.trim())) {
      parts.push(data.reason.trim());
    }
    if (typeof data.msg === 'string' && data.msg.trim() && !parts.includes(data.msg.trim())) {
      parts.push(data.msg.trim());
    }
    if (Array.isArray(data.errors) && data.errors.length > 0) {
      const listMsgs = data.errors
        .map((item) => {
          if (typeof item === 'string') return item.trim();
          if (item && typeof item === 'object' && typeof (item as { message?: unknown }).message === 'string') {
            return String((item as { message: string }).message).trim();
          }
          return '';
        })
        .filter(Boolean);
      if (listMsgs.length > 0) {
        parts.push(listMsgs.slice(0, 3).join(' | '));
      }
    }

    if (parts.length > 0) {
      return `${parts.join(' — ')} (HTTP ${resp.status})`.slice(0, 500);
    }
  } catch {
    // Plain text response from bridge server
    const snippet = trimmedText.replace(/\s+/g, ' ').slice(0, 300);
    if (snippet && !snippet.startsWith('<!') && !snippet.startsWith('<html')) {
      return `${snippet} (HTTP ${resp.status})`;
    }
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
    58_000
  );

  if (!resp.ok) {
    throw new Error(await readBridgeErrorMessage(resp, 'تعذر جلب جروبات الواتساب من السيرفر'));
  }

  const rawData = (await resp.json().catch(() => null)) as unknown;
  if (
    rawData &&
    typeof rawData === 'object' &&
    !Array.isArray(rawData) &&
    (rawData as { success?: unknown }).success === false
  ) {
    const bridgeErr =
      typeof (rawData as { error?: unknown }).error === 'string' &&
      String((rawData as { error: string }).error).trim()
        ? String((rawData as { error: string }).error).trim()
        : 'تعذر جلب جروبات الواتساب من السيرفر.';
    throw new Error(bridgeErr);
  }
  const extractRawEntries = (payload: unknown): unknown[] => {
    if (Array.isArray(payload)) return payload;
    if (!payload || typeof payload !== 'object') return [];
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.groups)) return obj.groups;
    if (Array.isArray(obj.data)) return obj.data;
    const candidateMap =
      obj.groups && typeof obj.groups === 'object' && !Array.isArray(obj.groups)
        ? (obj.groups as Record<string, unknown>)
        : obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)
        ? (obj.data as Record<string, unknown>)
        : obj;
    return Object.entries(candidateMap)
      .filter(([key, val]) => Boolean(val && typeof val === 'object') && (key.includes('@g.us') || !['success', 'ok', 'error', 'message', 'connected', 'phone', 'count', 'total'].includes(key)))
      .map(([key, val]) => ({ id: key, ...(val as Record<string, unknown>) }));
  };

  const rawList = extractRawEntries(rawData);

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

export async function checkWhatsappConnectionStatus(options?: {
  serverUrlInput?: string;
  apiSecretInput?: string;
}): Promise<{
  ok: boolean;
  connected: boolean;
  phone?: string;
  error?: string;
  status?: number;
}> {
  const settings = await getMessagingSettings();
  let serverUrl = getEffectiveWhatsappServerUrl(settings);
  if (typeof options?.serverUrlInput === 'string' && options.serverUrlInput.trim()) {
    const check = normalizeWhatsappServerUrl(options.serverUrlInput);
    if (!check.ok || !check.url) {
      return {
        ok: false,
        connected: false,
        error: check.error || 'رابط سيرفر الواتساب غير صالح.',
      };
    }
    serverUrl = check.url;
  }

  if (!serverUrl) {
    return {
      ok: false,
      connected: false,
      error: 'يرجى إدخال وحفظ رابط سيرفر الواتساب (WHATSAPP_SERVER_URL) أولاً.',
    };
  }

  const apiSecret =
    typeof options?.apiSecretInput === 'string' && options.apiSecretInput.trim()
      ? options.apiSecretInput.trim()
      : getEffectiveWhatsappApiSecret(settings);

  try {
    const resp = await fetchBridgeWithTimeout(
      `${serverUrl}/status`,
      {
        method: 'GET',
        headers: buildBridgeHeaders(apiSecret, false),
      },
      55_000
    );

    if (!resp.ok) {
      const errMsg = await readBridgeErrorMessage(resp, 'تعذر فحص حالة اتصال سيرفر الواتساب');
      return { ok: false, connected: false, error: errMsg, status: resp.status };
    }

    const body = (await resp.json().catch(() => ({}))) as {
      success?: boolean;
      connected?: boolean;
      phone?: unknown;
      error?: unknown;
    };

    const connected = Boolean(body.connected === true);
    const rawPhone =
      typeof body.phone === 'string' && body.phone.trim() ? body.phone.trim() : undefined;
    const errorMsg =
      !connected && typeof body.error === 'string' && body.error.trim()
        ? body.error.trim()
        : undefined;

    return {
      ok: true,
      connected,
      phone: rawPhone,
      error: errorMsg,
      status: resp.status,
    };
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.name === 'AbortError'
          ? 'انتهت مهلة فحص الاتصال بسيرفر الواتساب.'
          : err.message
        : 'تعذر الاتصال بسيرفر الواتساب.';
    return { ok: false, connected: false, error: msg };
  }
}

export async function requestWhatsappPairingCode(params: {
  phone: string;
  serverUrlInput?: string;
  apiSecretInput?: string;
  actorLabel?: string;
}): Promise<{
  ok: boolean;
  connected: boolean;
  code?: string;
  phone?: string;
  error?: string;
  status?: number;
}> {
  const settings = await getMessagingSettings();
  let serverUrl = getEffectiveWhatsappServerUrl(settings);
  if (typeof params.serverUrlInput === 'string' && params.serverUrlInput.trim()) {
    const check = normalizeWhatsappServerUrl(params.serverUrlInput);
    if (!check.ok || !check.url) {
      return {
        ok: false,
        connected: false,
        error: check.error || 'رابط سيرفر الواتساب غير صالح.',
      };
    }
    serverUrl = check.url;
  }

  if (!serverUrl) {
    return {
      ok: false,
      connected: false,
      error: 'يرجى إدخال وحفظ رابط سيرفر الواتساب (WHATSAPP_SERVER_URL) أولاً.',
    };
  }

  const normalizedPhone = normalizeBridgeParentPhone(params.phone);
  if (!/^01[0125]\d{8}$/.test(normalizedPhone)) {
    return {
      ok: false,
      connected: false,
      error: 'رقم غير صحيح، يجب إدخال رقم موبايل مصري مكون من 11 رقماً ويبدأ بـ 01.',
    };
  }

  const apiSecret =
    typeof params.apiSecretInput === 'string' && params.apiSecretInput.trim()
      ? params.apiSecretInput.trim()
      : getEffectiveWhatsappApiSecret(settings);

  try {
    const resp = await fetchBridgeWithTimeout(
      `${serverUrl}/pair`,
      {
        method: 'POST',
        headers: buildBridgeHeaders(apiSecret, true),
        body: JSON.stringify({ phone: normalizedPhone }),
      },
      55_000
    );

    if (!resp.ok) {
      const errMsg = await readBridgeErrorMessage(resp, 'تعذر طلب كود ربط الواتساب');
      return { ok: false, connected: false, error: errMsg, status: resp.status };
    }

    const body = (await resp.json().catch(() => ({}))) as {
      success?: boolean;
      connected?: boolean;
      code?: unknown;
      phone?: unknown;
      error?: unknown;
    };

    if (body.success === false) {
      const errMsg =
        typeof body.error === 'string' && body.error.trim()
          ? body.error.trim()
          : 'تعذر طلب كود ربط الواتساب من السيرفر.';
      return { ok: false, connected: false, error: errMsg, status: resp.status };
    }

    const connected = Boolean(body.connected === true);
    const code =
      typeof body.code === 'string' && body.code.trim() ? body.code.trim() : undefined;
    const returnedPhone =
      typeof body.phone === 'string' && body.phone.trim()
        ? body.phone.trim()
        : normalizedPhone;

    if (params.actorLabel) {
      await logAudit({
        actorType: 'system',
        actorId: null,
        actorLabel: params.actorLabel,
        action: connected ? 'whatsapp_paired' : 'whatsapp_pairing_code_requested',
        targetType: 'whatsapp_settings',
        targetId: 1,
        details: connected
          ? `تم ربط الواتساب بنجاح برقم ${returnedPhone}`
          : `تم طلب كود ربط واتساب للرقم ${normalizedPhone}`,
      }).catch(() => undefined);
    }

    return {
      ok: true,
      connected,
      code,
      phone: returnedPhone,
      status: resp.status,
    };
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.name === 'AbortError'
          ? 'انتهت مهلة طلب كود الربط (55 ثانية). تحقق من حالة الاتصال ثم أعد المحاولة.'
          : err.message
        : 'تعذر الاتصال بسيرفر الواتساب.';
    return { ok: false, connected: false, error: msg };
  }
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
      58_000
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

    const groupBody = (await resp.json().catch(() => null)) as { success?: boolean; error?: unknown } | null;
    if (groupBody && groupBody.success === false) {
      const errMsg =
        typeof groupBody.error === 'string' && groupBody.error.trim()
          ? groupBody.error.trim()
          : 'فشل إرسال الرسالة لجروب الواتساب';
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

export interface WhatsappBulkErrorItem {
  phone?: string;
  reason: string;
}

export async function sendWhatsappBulkParents(params: {
  reports: WhatsappBulkReportEntry[];
  actorLabel?: string;
  jobType?: MessagingLogJobType;
  recipientLabel?: string;
}): Promise<{
  ok: boolean;
  error?: string;
  sentCount: number;
  totalCount: number;
  failedCount: number;
  errors: WhatsappBulkErrorItem[];
  status?: number;
}> {
  const settings = await getMessagingSettings();
  const serverUrl = getEffectiveWhatsappServerUrl(settings);
  const apiSecret = getEffectiveWhatsappApiSecret(settings);

  if (!serverUrl) {
    return {
      ok: false,
      error: 'لم يتم ضبط رابط سيرفر الواتساب (WHATSAPP_SERVER_URL) بعد.',
      sentCount: 0,
      totalCount: params.reports.length,
      failedCount: params.reports.length,
      errors: [{ reason: 'لم يتم ضبط رابط سيرفر الواتساب (WHATSAPP_SERVER_URL) بعد.' }],
    };
  }
  const validReports = params.reports
    .map((r) => ({
      phone: normalizeBridgeParentPhone(r.phone),
      message: String(r.message || '').trim(),
    }))
    .filter((r) => r.phone.length > 0 && r.message.length > 0);

  if (validReports.length === 0) {
    return {
      ok: false,
      error: NO_VALID_PARENT_PHONES_MESSAGE,
      sentCount: 0,
      totalCount: 0,
      failedCount: 0,
      errors: [{ reason: NO_VALID_PARENT_PHONES_MESSAGE }],
    };
  }

  try {
    const resp = await fetchBridgeWithTimeout(
      `${serverUrl}/send-bulk-parents`,
      {
        method: 'POST',
        headers: buildBridgeHeaders(apiSecret, true),
        body: JSON.stringify({
          reports: validReports,
        }),
      },
      62_000
    );

    const effectiveJobType: MessagingLogJobType = params.jobType || 'whatsapp_weekly_parent_report';
    const buildRecipientName = (sent: number, total: number) =>
      params.recipientLabel
        ? `${params.recipientLabel} (${sent}/${total})`
        : validReports.length === 1
        ? `تقرير ولي الأمر (${sent}/${total})`
        : `إرسال جماعي لأولياء الأمور (${sent}/${total})`;

    if (!resp.ok) {
      const errMsg = await readBridgeErrorMessage(resp, 'فشل إرسال التقارير الأسبوعية لأولياء الأمور');
      await logMessagingMessage({
        jobType: effectiveJobType,
        recipient: validReports.length === 1 ? validReports[0].phone : `bulk:${validReports.length}`,
        recipientName: buildRecipientName(0, validReports.length),
        messageBody: validReports[0]?.message || '',
        status: 'failed',
        errorMessage: errMsg,
      }).catch(() => undefined);
      return {
        ok: false,
        error: errMsg,
        sentCount: 0,
        totalCount: validReports.length,
        failedCount: validReports.length,
        errors: [{ phone: validReports.length === 1 ? validReports[0].phone : undefined, reason: errMsg }],
        status: resp.status,
      };
    }

    const body = (await resp.json().catch(() => ({}))) as {
      success?: boolean;
      sent?: number;
      sentCount?: number;
      total?: number;
      failed?: number;
      failedCount?: number;
      error?: unknown;
      message?: unknown;
      errors?: unknown[];
    };

    const parsedErrors: WhatsappBulkErrorItem[] = Array.isArray(body.errors)
      ? body.errors
          .map((item): WhatsappBulkErrorItem | null => {
            if (typeof item === 'string' && item.trim()) {
              return { reason: item.trim() };
            }
            if (item && typeof item === 'object') {
              const obj = item as Record<string, unknown>;
              const reasonCandidate =
                typeof obj.reason === 'string' && obj.reason.trim()
                  ? obj.reason.trim()
                  : typeof obj.error === 'string' && obj.error.trim()
                  ? obj.error.trim()
                  : typeof obj.message === 'string' && obj.message.trim()
                  ? obj.message.trim()
                  : '';
              const phoneCandidate =
                typeof obj.phone === 'string' && obj.phone.trim()
                  ? obj.phone.trim()
                  : typeof obj.num === 'string' && obj.num.trim()
                  ? obj.num.trim()
                  : typeof obj.rawPhone === 'string' && obj.rawPhone.trim()
                  ? obj.rawPhone.trim()
                  : undefined;
              if (reasonCandidate) {
                return { phone: phoneCandidate, reason: reasonCandidate };
              }
            }
            return null;
          })
          .filter((e): e is WhatsappBulkErrorItem => e !== null)
      : [];

    const totalCount =
      typeof body.total === 'number' && Number.isFinite(body.total) && body.total >= 0
        ? Math.trunc(body.total)
        : validReports.length;

    const sentCount =
      typeof body.sent === 'number' && Number.isFinite(body.sent)
        ? Math.max(0, Math.trunc(body.sent))
        : typeof body.sentCount === 'number' && Number.isFinite(body.sentCount)
        ? Math.max(0, Math.trunc(body.sentCount))
        : typeof body.failedCount === 'number' && Number.isFinite(body.failedCount)
        ? Math.max(0, totalCount - Math.max(0, Math.trunc(body.failedCount)))
        : typeof body.failed === 'number' && Number.isFinite(body.failed)
        ? Math.max(0, totalCount - Math.max(0, Math.trunc(body.failed)))
        : parsedErrors.length > 0
        ? Math.max(0, totalCount - parsedErrors.length)
        : totalCount;

    const failedCount =
      typeof body.failedCount === 'number' && Number.isFinite(body.failedCount)
        ? Math.max(0, Math.trunc(body.failedCount))
        : typeof body.failed === 'number' && Number.isFinite(body.failed)
        ? Math.max(0, Math.trunc(body.failed))
        : Math.max(0, totalCount - sentCount, parsedErrors.length);

    const firstErrorReason =
      parsedErrors[0]?.reason ||
      (typeof body.error === 'string' && body.error.trim() ? body.error.trim() : '') ||
      (sentCount === 0 && typeof body.message === 'string' && body.message.trim()
        ? body.message.trim()
        : '');

    const logErrorMessage =
      sentCount === 0
        ? firstErrorReason || `تعذر إرسال التقرير (${sentCount}/${totalCount}).`
        : failedCount > 0
        ? firstErrorReason
          ? `تعذر إرسال ${failedCount} من ${totalCount}: ${firstErrorReason}`
          : `تعذر إرسال ${failedCount} تقرير من أصل ${totalCount}.`
        : null;

    await logMessagingMessage({
      jobType: effectiveJobType,
      recipient: validReports.length === 1 ? validReports[0].phone : `bulk:${totalCount}`,
      recipientName: buildRecipientName(sentCount, totalCount),
      messageBody: validReports[0]?.message || '',
      status: sentCount > 0 ? 'sent' : 'failed',
      errorMessage: logErrorMessage,
    }).catch(() => undefined);

    if (params.actorLabel) {
      await logAudit({
        actorType: 'system',
        actorId: null,
        actorLabel: params.actorLabel,
        action:
          effectiveJobType === 'whatsapp_ai_parent_message'
            ? sentCount > 0
              ? 'whatsapp_ai_parent_sent'
              : 'whatsapp_ai_parent_failed'
            : sentCount > 0
            ? 'whatsapp_weekly_bulk_sent'
            : 'whatsapp_weekly_bulk_failed',
        targetType: 'whatsapp_settings',
        targetId: 1,
        details: `تم إرسال ${sentCount} من ${totalCount} رسالة واتساب.${firstErrorReason ? ` السبب: ${firstErrorReason}` : ''}`,
      }).catch(() => undefined);
    }

    if (sentCount === 0 || body.success === false) {
      return {
        ok: false,
        error: firstErrorReason || `تعذر إرسال أي تقرير (0/${totalCount}).`,
        sentCount,
        totalCount,
        failedCount,
        errors:
          parsedErrors.length > 0
            ? parsedErrors
            : [{ reason: firstErrorReason || `تعذر إرسال أي تقرير (0/${totalCount}).` }],
        status: resp.status,
      };
    }

    return {
      ok: true,
      sentCount,
      totalCount,
      failedCount,
      errors: parsedErrors,
      status: resp.status,
    };
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.name === 'AbortError'
          ? 'انتهت مهلة الاتصال بسيرفر الواتساب أثناء الإرسال الجماعي.'
          : err.message
        : 'تعذر الاتصال بسيرفر الواتساب.';
    await logMessagingMessage({
      jobType: 'whatsapp_weekly_parent_report',
      recipient: validReports.length === 1 ? validReports[0].phone : `bulk:${validReports.length}`,
      recipientName:
        validReports.length === 1
          ? `تقرير ولي الأمر (0/${validReports.length})`
          : `إرسال جماعي لأولياء الأمور (0/${validReports.length})`,
      messageBody: validReports[0]?.message || '',
      status: 'failed',
      errorMessage: msg,
    }).catch(() => undefined);
    return {
      ok: false,
      error: msg,
      sentCount: 0,
      totalCount: validReports.length,
      failedCount: validReports.length,
      errors: [{ reason: msg }],
    };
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

export const NO_VALID_PARENT_PHONES_MESSAGE =
  'لا يوجد طلاب مسجل لهم أرقام هواتف أولياء أمور صالحة';

export function normalizeBridgeParentPhone(raw: unknown): string {
  const str = String(raw ?? '').trim();
  if (!str) return '';
  const unified = normalizeUnifiedParentPhone(str);
  // Egyptian mobile numbers formatted cleanly as 11 digits starting with 01 (e.g., 01012345678)
  if (/^01[0125]\d{8}$/.test(unified)) {
    return unified;
  }
  // Reject malformed Egyptian numbers starting with 01 that don't match 11 digits / valid prefix
  if (unified.startsWith('01')) {
    return '';
  }
  // Allow valid non-Egyptian international phone numbers (10-15 digits) without prefixes/symbols
  if (/^\d{10,15}$/.test(unified)) {
    return unified;
  }
  return '';
}

export function getBestParentPhone(student: {
  parent_phone?: string | null;
  parentPhone?: string | null;
  parent_whatsapp?: string | null;
  guardian_phone?: string | null;
  phone?: string | null;
}): string {
  const candidates = [
    student.parent_phone,
    student.parentPhone,
    student.parent_whatsapp,
    student.guardian_phone,
    student.phone,
  ];
  for (const candidate of candidates) {
    const normalized = normalizeBridgeParentPhone(candidate);
    if (normalized) return normalized;
  }
  return '';
}

export function getAllParentPhones(student: {
  parent_phone?: string | null;
  parentPhone?: string | null;
  parent_whatsapp?: string | null;
  guardian_phone?: string | null;
  phone?: string | null;
  mother_phone?: string | null;
  motherPhone?: string | null;
}): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const primary = getBestParentPhone(student);
  if (primary) {
    seen.add(primary);
    result.push(primary);
  }
  const motherCandidates = [student.mother_phone, student.motherPhone];
  for (const candidate of motherCandidates) {
    const normalized = normalizeBridgeParentPhone(candidate);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }
  return result;
}

export function buildParentWelcomeMessage(studentName: string): string {
  const safeName = String(studentName || 'الطالب').trim() || 'الطالب';
  return [
    'السلام عليكم ورحمة الله وبركاته 🌿',
    'أهلاً ومرحباً بكم في *مكتب الشيخ عمارة السعدني رحمه الله لتحفيظ القرآن الكريم* 📖✨',
    '',
    `يسعدنا انضمام الطالب/ة: *${safeName}* إلى حلقة التحفيظ.`,
    'سيتم إرسال تقارير الحضور والتقييم والإشعارات الهامة لنجلكم/كريمتكم على هذا الرقم تلقائياً.',
    '',
    '📌 *تنبيه هام:* يُرجى حفظ هذا الرقم في جهات الاتصال لديكم باسم *(مكتب الشيخ عمارة السعدني رحمه الله)* لضمان وصول الرسائل والروابط بشكل منتظم.',
    '',
    'نسأل الله له/لها التوفيق والسداد 🤲',
  ].join('\n');
}

const ARABIC_WEEKDAY_NAMES = [
  'الأحد',
  'الإثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
] as const;

export function getArabicDayName(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  const dt = match
    ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0))
    : new Date();
  const idx = dt.getUTCDay();
  return ARABIC_WEEKDAY_NAMES[idx] || 'اليوم';
}

export function buildParentAbsenceAlertMessage(
  studentName: string,
  dayNameAr: string,
  dateStr: string
): string {
  const safeName = String(studentName || 'الطالب').trim() || 'الطالب';
  const safeDay = String(dayNameAr || getArabicDayName(dateStr)).trim();
  return [
    'السلام عليكم ورحمة الله وبركاته 🌿',
    '*مكتب الشيخ عمارة السعدني رحمه الله* 📖',
    '',
    `نحيطكم علماً بأن الطالب/ة: *${safeName}*`,
    `قد تغيّب عن حلقة اليوم *${safeDay}* الموافق *${dateStr}*.`,
    '',
    'نرجو منكم متابعة الطالب/ة والحرص على الالتزام بالحضور في المواعيد المحددة لما فيه من خير وبركة في حفظ كتاب الله ✨',
    '',
    'جزاكم الله خيراً على تعاونكم واهتمامكم 🤲',
  ].join('\n');
}

export function buildParentWinnerAlertMessage(studentName: string, awardTitle: string): string {
  const safeName = String(studentName || 'الطالب').trim() || 'الطالب';
  const safeAward = String(awardTitle || 'جائزة التميز').trim() || 'جائزة التميز';
  return [
    'مبارك عليكم التميز والتفوق! 🎉🏆',
    '*مكتب الشيخ عمارة السعدني رحمه الله* 📖✨',
    '',
    `يسعدنا ويشرفنا إبلاغكم بفوز الطالب/ة: *${safeName}*`,
    `بـ: *${safeAward}* 🌟`,
    '',
    'نسأل الله أن يبارك فيه/فيها ويجعله/ها من أهل القرآن الكريم الذين هم أهل الله وخاصته 🤲💚',
  ].join('\n');
}

const absenceAlertInFlight = new Set<string>();
const winnerAlertInFlight = new Set<string>();
const khatmahAlertInFlight = new Set<string>();

export function buildJuzCongratsMessage(studentName: string, juzLabel: string): string {
  const safeName = String(studentName || 'الطالب').trim() || 'الطالب';
  const safeJuz = String(juzLabel || 'جزء من كتاب الله').trim() || 'جزء من كتاب الله';
  return [
    'مبارك عليكم هذا الإنجاز العظيم! 🎉📖',
    '*مكتب الشيخ عمارة السعدني رحمه الله* 🌿',
    '',
    `يسعدنا ويشرفنا تهنئتكم بإتمام الطالب/ة: *${safeName}*`,
    `حفظ *${safeJuz}* من كتاب الله تعالى بفضل الله وتوفيقه 🌟`,
    '',
    'نسأل الله أن يبارك فيه/فيها ويثبّت القرآن في قلبه/ها، وعقبال الختمة الكاملة 🤲💚',
  ].join('\n');
}

export function buildKhatmahCongratsMessage(studentName: string): string {
  const safeName = String(studentName || 'الطالب').trim() || 'الطالب';
  return [
    'الحمد لله الذي بنعمته تتم الصالحات! 👑🎉📖',
    '*مكتب الشيخ عمارة السعدني رحمه الله* 🌿',
    '',
    `بكل فخر وسرور نزفّ إليكم بشرى إتمام الطالب/ة: *${safeName}*`,
    '*ختم القرآن الكريم كاملاً* بفضل الله ومنّته 🌟🏆',
    '',
    'هنيئاً لكم تاج الوقار، ونسأل الله أن يجعله/ها من أهل القرآن الذين هم أهل الله وخاصته 🤲💚',
  ].join('\n');
}

async function dispatchBulkToParentPhones(
  parentPhones: string[],
  messageText: string,
  meta: {
    jobType: MessagingLogJobType;
    studentId: number;
    studentName: string;
    timeoutErrorMsg: string;
  }
): Promise<{ sentOk: boolean; sentCount: number; errReason: string }> {
  const settings = await getMessagingSettings();
  const serverUrl = getEffectiveWhatsappServerUrl(settings);
  const apiSecret = getEffectiveWhatsappApiSecret(settings);
  if (!serverUrl) {
    return { sentOk: false, sentCount: 0, errReason: 'لم يتم ضبط رابط سيرفر الواتساب (WHATSAPP_SERVER_URL) بعد.' };
  }

  const totalCount = parentPhones.length;
  let sentOk = false;
  let sentCount = 0;
  let errReason = '';

  try {
    const resp = await fetchBridgeWithTimeout(
      `${serverUrl}/send-bulk-parents`,
      {
        method: 'POST',
        headers: buildBridgeHeaders(apiSecret, true),
        body: JSON.stringify({
          reports: parentPhones.map((phone) => ({ phone, message: messageText })),
        }),
      },
      55_000
    );

    if (!resp.ok) {
      errReason = await readBridgeErrorMessage(resp, 'فشل إرسال رسالة واتساب لولي الأمر');
    } else {
      const body = (await resp.json().catch(() => ({}))) as {
        success?: boolean;
        sent?: number;
        sentCount?: number;
        error?: unknown;
        message?: unknown;
        errors?: unknown[];
      };
      sentCount =
        typeof body.sent === 'number' && Number.isFinite(body.sent)
          ? Math.max(0, Math.trunc(body.sent))
          : typeof body.sentCount === 'number' && Number.isFinite(body.sentCount)
          ? Math.max(0, Math.trunc(body.sentCount))
          : body.success === false
          ? 0
          : totalCount;
      const firstErr = Array.isArray(body.errors) ? body.errors[0] : null;
      const parsedFirstReason =
        typeof firstErr === 'string' && firstErr.trim()
          ? firstErr.trim()
          : firstErr && typeof firstErr === 'object'
          ? String(
              (firstErr as { reason?: unknown; error?: unknown; message?: unknown }).reason ||
                (firstErr as { error?: unknown }).error ||
                (firstErr as { message?: unknown }).message ||
                ''
            ).trim()
          : '';
      if (sentCount > 0 && body.success !== false) {
        sentOk = true;
        if (sentCount < totalCount && parsedFirstReason) {
          errReason = `تعذر الإرسال لأحد الرقمين (${sentCount}/${totalCount}): ${parsedFirstReason}`;
        }
      } else {
        errReason =
          parsedFirstReason ||
          (typeof body.error === 'string' && body.error.trim() ? body.error.trim() : '') ||
          (typeof body.message === 'string' && body.message.trim() ? body.message.trim() : '') ||
          'تعذر إرسال الرسالة عبر سيرفر الواتساب.';
      }
    }
  } catch (err) {
    errReason =
      err instanceof Error
        ? err.name === 'AbortError'
          ? meta.timeoutErrorMsg
          : err.message
        : 'تعذر الاتصال بسيرفر الواتساب.';
  }

  await logMessagingMessage({
    jobType: meta.jobType,
    recipient: parentPhones.join(', '),
    recipientName: totalCount > 1 ? `${meta.studentName} (${sentCount}/${totalCount})` : meta.studentName,
    studentId: meta.studentId,
    messageBody: messageText,
    status: sentOk ? 'sent' : 'failed',
    errorMessage: errReason || null,
  }).catch(() => undefined);

  return { sentOk, sentCount, errReason };
}

export async function sendInstantAbsenceWhatsapp(
  studentId: number,
  attendanceDate: string
): Promise<{ sent: boolean; skippedReason?: string; error?: string }> {
  const id = Number(studentId);
  const dateStr = String(attendanceDate || '').trim();
  if (!Number.isInteger(id) || id <= 0 || !dateStr) {
    return { sent: false, skippedReason: 'بيانات الطالب أو التاريخ غير صالحة.' };
  }
  const key = `${id}:${dateStr}`;
  if (absenceAlertInFlight.has(key)) {
    return { sent: false, skippedReason: 'جاري إرسال تنبيه الغياب بالفعل.' };
  }
  absenceAlertInFlight.add(key);
  let claimed = false;

  try {
    const existingAlert = await db.get<{ id: number }>(
      `SELECT id FROM absence_whatsapp_alerts WHERE student_id = ? AND attendance_date = ?`,
      id,
      dateStr
    );
    if (existingAlert) {
      return { sent: false, skippedReason: 'تم إرسال تنبيه الغياب لهذا الطالب اليوم مسبقاً.' };
    }

    const student = await db.get<{
      id: number;
      role: string;
      full_name: string;
      phone: string | null;
      mother_phone: string | null;
      parent_whatsapp: string | null;
    }>(
      `SELECT id, role, full_name, phone, mother_phone, parent_whatsapp FROM users WHERE id = ?`,
      id
    );
    if (!student || student.role !== 'student') {
      return { sent: false, skippedReason: 'الطالب غير موجود.' };
    }

    const parentPhones = getAllParentPhones(student);
    if (parentPhones.length === 0) {
      return { sent: false, skippedReason: NO_VALID_PARENT_PHONES_MESSAGE };
    }

    const settings = await getMessagingSettings();
    if (!getEffectiveWhatsappServerUrl(settings)) {
      return { sent: false, skippedReason: 'لم يتم ضبط رابط سيرفر الواتساب (WHATSAPP_SERVER_URL) بعد.' };
    }

    try {
      await db.run(
        `INSERT INTO absence_whatsapp_alerts (student_id, attendance_date, sent_at) VALUES (?, ?, ?)`,
        id,
        dateStr,
        new Date().toISOString()
      );
      claimed = true;
    } catch {
      return { sent: false, skippedReason: 'تم إرسال تنبيه الغياب لهذا الطالب اليوم مسبقاً.' };
    }

    const dayNameAr = getArabicDayName(dateStr);
    const msg = buildParentAbsenceAlertMessage(student.full_name, dayNameAr, dateStr);
    const dispatch = await dispatchBulkToParentPhones(parentPhones, msg, {
      jobType: 'whatsapp_absence_alert',
      studentId: student.id,
      studentName: student.full_name,
      timeoutErrorMsg: 'انتهت مهلة الاتصال بسيرفر الواتساب أثناء إرسال تنبيه الغياب.',
    });

    if (!dispatch.sentOk) {
      await db
        .run(`DELETE FROM absence_whatsapp_alerts WHERE student_id = ? AND attendance_date = ?`, id, dateStr)
        .catch(() => undefined);
      return { sent: false, error: dispatch.errReason };
    }

    return { sent: true };
  } catch (err) {
    if (claimed) {
      await db
        .run(`DELETE FROM absence_whatsapp_alerts WHERE student_id = ? AND attendance_date = ?`, id, dateStr)
        .catch(() => undefined);
    }
    return { sent: false, error: err instanceof Error ? err.message : 'تعذر إرسال تنبيه الغياب.' };
  } finally {
    absenceAlertInFlight.delete(key);
  }
}

export function triggerInstantAbsenceWhatsappInBackground(
  studentId: number,
  attendanceDate: string
): void {
  setImmediate(() => {
    void sendInstantAbsenceWhatsapp(studentId, attendanceDate).catch((err) => {
      void logTechnical(
        'warn',
        'whatsapp_absence_alert',
        'تعذر إرسال تنبيه الغياب الفوري لولي الأمر',
        err instanceof Error ? err.message : String(err)
      ).catch(() => undefined);
    });
  });
}

export async function sendInstantWinnerWhatsapp(
  studentId: number,
  awardTitle: string,
  alertKey?: string
): Promise<{ sent: boolean; skippedReason?: string; error?: string }> {
  const id = Number(studentId);
  const safeAward = String(awardTitle || '').trim();
  if (!Number.isInteger(id) || id <= 0 || !safeAward) {
    return { sent: false, skippedReason: 'بيانات الفوز غير مكتملة.' };
  }
  const dedupKey = String(alertKey || `award:${safeAward}:${getCairoHourMinute().dateStr}`).slice(0, 180);
  const lockKey = `${id}:${dedupKey}`;
  if (winnerAlertInFlight.has(lockKey)) {
    return { sent: false, skippedReason: 'جاري إرسال تهنئة الفوز بالفعل.' };
  }
  winnerAlertInFlight.add(lockKey);
  let claimed = false;

  try {
    const existing = await db.get<{ id: number }>(
      `SELECT id FROM winner_whatsapp_alerts WHERE student_id = ? AND alert_key = ?`,
      id,
      dedupKey
    );
    if (existing) {
      return { sent: false, skippedReason: 'تم إرسال تهنئة الفوز لهذا الطالب مسبقاً.' };
    }

    const student = await db.get<{
      id: number;
      role: string;
      full_name: string;
      phone: string | null;
      mother_phone: string | null;
      parent_whatsapp: string | null;
    }>(
      `SELECT id, role, full_name, phone, mother_phone, parent_whatsapp FROM users WHERE id = ?`,
      id
    );
    if (!student || student.role !== 'student') {
      return { sent: false, skippedReason: 'الطالب غير موجود.' };
    }

    const parentPhones = getAllParentPhones(student);
    if (parentPhones.length === 0) {
      return { sent: false, skippedReason: NO_VALID_PARENT_PHONES_MESSAGE };
    }

    const settings = await getMessagingSettings();
    if (!getEffectiveWhatsappServerUrl(settings)) {
      return { sent: false, skippedReason: 'لم يتم ضبط رابط سيرفر الواتساب (WHATSAPP_SERVER_URL) بعد.' };
    }

    try {
      await db.run(
        `INSERT INTO winner_whatsapp_alerts (student_id, alert_key, sent_at) VALUES (?, ?, ?)`,
        id,
        dedupKey,
        new Date().toISOString()
      );
      claimed = true;
    } catch {
      return { sent: false, skippedReason: 'تم إرسال تهنئة الفوز لهذا الطالب مسبقاً.' };
    }

    const msg = buildParentWinnerAlertMessage(student.full_name, safeAward);
    const dispatch = await dispatchBulkToParentPhones(parentPhones, msg, {
      jobType: 'whatsapp_winner_alert',
      studentId: student.id,
      studentName: student.full_name,
      timeoutErrorMsg: 'انتهت مهلة الاتصال بسيرفر الواتساب أثناء إرسال تهنئة الفوز.',
    });

    if (!dispatch.sentOk) {
      await db
        .run(`DELETE FROM winner_whatsapp_alerts WHERE student_id = ? AND alert_key = ?`, id, dedupKey)
        .catch(() => undefined);
      return { sent: false, error: dispatch.errReason };
    }

    return { sent: true };
  } catch (err) {
    if (claimed) {
      await db
        .run(`DELETE FROM winner_whatsapp_alerts WHERE student_id = ? AND alert_key = ?`, id, dedupKey)
        .catch(() => undefined);
    }
    return { sent: false, error: err instanceof Error ? err.message : 'تعذر إرسال تهنئة الفوز.' };
  } finally {
    winnerAlertInFlight.delete(lockKey);
  }
}

export function triggerInstantWinnerWhatsappInBackground(
  studentId: number,
  awardTitle: string,
  alertKey?: string
): void {
  setImmediate(() => {
    void sendInstantWinnerWhatsapp(studentId, awardTitle, alertKey).catch((err) => {
      void logTechnical(
        'warn',
        'whatsapp_winner_alert',
        'تعذر إرسال تهنئة الفوز الفورية لولي الأمر',
        err instanceof Error ? err.message : String(err)
      ).catch(() => undefined);
    });
  });
}

export async function sendKhatmahOrJuzWhatsapp(params: {
  studentId: number;
  type: 'juz' | 'khatmah';
  juzNumber?: number | null;
  juzLabel?: string | null;
  isManual?: boolean;
  allowDuplicate?: boolean;
}): Promise<{ sent: boolean; alreadySent?: boolean; sentCount?: number; skippedReason?: string; error?: string }> {
  const id = Number(params.studentId);
  if (!Number.isInteger(id) || id <= 0) {
    return { sent: false, skippedReason: 'معرف الطالب غير صالح.' };
  }
  const safeJuzNum =
    params.type === 'juz' && Number.isInteger(Number(params.juzNumber)) && Number(params.juzNumber) >= 1 && Number(params.juzNumber) <= 30
      ? Number(params.juzNumber)
      : null;
  const safeJuzLabel =
    params.type === 'juz'
      ? String(params.juzLabel || (safeJuzNum ? `الجزء رقم ${safeJuzNum}` : 'جزء جديد')).trim()
      : 'ختم القرآن الكريم كاملاً';
  const alertKey =
    params.type === 'khatmah'
      ? params.isManual && params.allowDuplicate
        ? `khatmah:manual:${Date.now()}`
        : 'khatmah:full'
      : params.isManual && params.allowDuplicate
      ? `juz:${safeJuzNum || safeJuzLabel}:manual:${Date.now()}`
      : `juz:${safeJuzNum || safeJuzLabel}`;

  const lockKey = `${id}:${params.type}:${safeJuzNum || safeJuzLabel}`;
  if (khatmahAlertInFlight.has(lockKey)) {
    return { sent: false, skippedReason: 'جاري إرسال التهنئة بالفعل.' };
  }
  khatmahAlertInFlight.add(lockKey);
  let claimed = false;

  try {
    if (!params.allowDuplicate) {
      const existing = await db.get<{ id: number }>(
        `SELECT id FROM khatmah_whatsapp_alerts WHERE student_id = ? AND alert_key = ?`,
        id,
        alertKey
      );
      if (existing) {
        return {
          sent: false,
          alreadySent: true,
          skippedReason:
            params.type === 'khatmah'
              ? 'تم إرسال تهنئة الختمة الكاملة لهذا الطالب مسبقاً.'
              : `تم إرسال تهنئة إتمام ${safeJuzLabel} لهذا الطالب مسبقاً.`,
        };
      }
    }

    const student = await db.get<{
      id: number;
      role: string;
      full_name: string;
      phone: string | null;
      mother_phone: string | null;
      parent_whatsapp: string | null;
    }>(
      `SELECT id, role, full_name, phone, mother_phone, parent_whatsapp FROM users WHERE id = ?`,
      id
    );
    if (!student || student.role !== 'student') {
      return { sent: false, skippedReason: 'الطالب غير موجود.' };
    }

    const parentPhones = getAllParentPhones(student);
    if (parentPhones.length === 0) {
      return { sent: false, skippedReason: NO_VALID_PARENT_PHONES_MESSAGE };
    }

    const settings = await getMessagingSettings();
    if (!getEffectiveWhatsappServerUrl(settings)) {
      return { sent: false, skippedReason: 'لم يتم ضبط رابط سيرفر الواتساب (WHATSAPP_SERVER_URL) بعد.' };
    }

    try {
      await db.run(
        `INSERT INTO khatmah_whatsapp_alerts (student_id, alert_key, alert_type, juz_number, is_manual, sent_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        id,
        alertKey,
        params.type,
        safeJuzNum,
        params.isManual ? 1 : 0,
        new Date().toISOString()
      );
      claimed = true;
    } catch {
      return {
        sent: false,
        alreadySent: true,
        skippedReason: 'تم إرسال هذه التهنئة لهذا الطالب مسبقاً.',
      };
    }

    const msg =
      params.type === 'khatmah'
        ? buildKhatmahCongratsMessage(student.full_name)
        : buildJuzCongratsMessage(student.full_name, safeJuzLabel);

    const dispatch = await dispatchBulkToParentPhones(parentPhones, msg, {
      jobType: params.type === 'khatmah' ? 'whatsapp_khatmah_congrats' : 'whatsapp_juz_congrats',
      studentId: student.id,
      studentName: student.full_name,
      timeoutErrorMsg: 'انتهت مهلة الاتصال بسيرفر الواتساب أثناء إرسال تهنئة الختم.',
    });

    if (!dispatch.sentOk) {
      await db
        .run(`DELETE FROM khatmah_whatsapp_alerts WHERE student_id = ? AND alert_key = ?`, id, alertKey)
        .catch(() => undefined);
      return { sent: false, error: dispatch.errReason };
    }

    return { sent: true, sentCount: dispatch.sentCount };
  } catch (err) {
    if (claimed) {
      await db
        .run(`DELETE FROM khatmah_whatsapp_alerts WHERE student_id = ? AND alert_key = ?`, id, alertKey)
        .catch(() => undefined);
    }
    return { sent: false, error: err instanceof Error ? err.message : 'تعذر إرسال التهنئة.' };
  } finally {
    khatmahAlertInFlight.delete(lockKey);
  }
}

export function triggerKhatmahOrJuzWhatsappInBackground(params: {
  studentId: number;
  type: 'juz' | 'khatmah';
  juzNumber?: number | null;
  juzLabel?: string | null;
}): void {
  setImmediate(() => {
    void sendKhatmahOrJuzWhatsapp({ ...params, isManual: false, allowDuplicate: false }).catch((err) => {
      void logTechnical(
        'warn',
        params.type === 'khatmah' ? 'whatsapp_khatmah_congrats' : 'whatsapp_juz_congrats',
        'تعذر إرسال تهنئة ختم الجزء/الختمة تلقائياً',
        err instanceof Error ? err.message : String(err)
      ).catch(() => undefined);
    });
  });
}

const welcomeInFlight = new Set<number>();

export async function sendParentWelcomeMessageIfNeeded(studentId: number): Promise<{
  sent: boolean;
  skippedReason?: string;
  error?: string;
}> {
  const id = Number(studentId);
  if (!Number.isInteger(id) || id <= 0) {
    return { sent: false, skippedReason: 'معرف الطالب غير صالح.' };
  }
  if (welcomeInFlight.has(id)) {
    return { sent: false, skippedReason: 'جاري إرسال رسالة الترحيب بالفعل.' };
  }

  welcomeInFlight.add(id);
  let claimed = false;
  try {
    const student = await db.get<{
      id: number;
      role: string;
      full_name: string;
      phone: string | null;
      mother_phone: string | null;
      parent_whatsapp: string | null;
      welcome_sent: number | boolean | null;
    }>(
      `SELECT id, role, full_name, phone, mother_phone, parent_whatsapp, welcome_sent
       FROM users
       WHERE id = ?`,
      id
    );

    if (!student || student.role !== 'student') {
      return { sent: false, skippedReason: 'الطالب غير موجود.' };
    }
    if (Boolean(student.welcome_sent)) {
      return { sent: false, skippedReason: 'تم إرسال رسالة الترحيب مسبقاً.' };
    }

    const parentPhones = getAllParentPhones(student);
    if (parentPhones.length === 0) {
      return { sent: false, skippedReason: NO_VALID_PARENT_PHONES_MESSAGE };
    }

    const settings = await getMessagingSettings();
    const serverUrl = getEffectiveWhatsappServerUrl(settings);
    const apiSecret = getEffectiveWhatsappApiSecret(settings);
    if (!serverUrl) {
      return { sent: false, skippedReason: 'لم يتم ضبط رابط سيرفر الواتساب (WHATSAPP_SERVER_URL) بعد.' };
    }

    const nowIso = new Date().toISOString();
    const claim = await db.run(
      `UPDATE users SET welcome_sent = 1, updated_at = ? WHERE id = ? AND COALESCE(welcome_sent, 0) = 0`,
      nowIso,
      id
    );
    if (!claim.changes || claim.changes === 0) {
      return { sent: false, skippedReason: 'تم إرسال رسالة الترحيب مسبقاً.' };
    }
    claimed = true;

    const welcomeText = buildParentWelcomeMessage(student.full_name);

    let sentOk = false;
    let sentCount = 0;
    const totalCount = parentPhones.length;
    let errReason = '';
    try {
      const resp = await fetchBridgeWithTimeout(
        `${serverUrl}/send-bulk-parents`,
        {
          method: 'POST',
          headers: buildBridgeHeaders(apiSecret, true),
          body: JSON.stringify({
            reports: parentPhones.map((phone) => ({ phone, message: welcomeText })),
          }),
        },
        58_000
      );

      if (!resp.ok) {
        errReason = await readBridgeErrorMessage(resp, 'فشل إرسال رسالة الترحيب عبر واتساب');
      } else {
        const body = (await resp.json().catch(() => ({}))) as {
          success?: boolean;
          sent?: number;
          sentCount?: number;
          error?: unknown;
          message?: unknown;
          errors?: unknown[];
        };
        sentCount =
          typeof body.sent === 'number' && Number.isFinite(body.sent)
            ? Math.max(0, Math.trunc(body.sent))
            : typeof body.sentCount === 'number' && Number.isFinite(body.sentCount)
            ? Math.max(0, Math.trunc(body.sentCount))
            : body.success === false
            ? 0
            : totalCount;
        const firstErr = Array.isArray(body.errors) ? body.errors[0] : null;
        const parsedFirstReason =
          typeof firstErr === 'string' && firstErr.trim()
            ? firstErr.trim()
            : firstErr && typeof firstErr === 'object'
            ? String(
                (firstErr as { reason?: unknown; error?: unknown; message?: unknown }).reason ||
                  (firstErr as { error?: unknown }).error ||
                  (firstErr as { message?: unknown }).message ||
                  ''
              ).trim()
            : '';

        if (sentCount > 0 && body.success !== false) {
          sentOk = true;
          if (sentCount < totalCount && parsedFirstReason) {
            errReason = `تعذر الإرسال لأحد الرقمين (${sentCount}/${totalCount}): ${parsedFirstReason}`;
          }
        } else {
          errReason =
            parsedFirstReason ||
            (typeof body.error === 'string' && body.error.trim() ? body.error.trim() : '') ||
            (typeof body.message === 'string' && body.message.trim() ? body.message.trim() : '') ||
            'تعذر إرسال رسالة الترحيب عبر سيرفر الواتساب.';
        }
      }
    } catch (err) {
      errReason =
        err instanceof Error
          ? err.name === 'AbortError'
            ? 'انتهت مهلة الاتصال بسيرفر الواتساب أثناء إرسال رسالة الترحيب.'
            : err.message
          : 'تعذر الاتصال بسيرفر الواتساب.';
    }

    await logMessagingMessage({
      jobType: 'whatsapp_parent_welcome',
      recipient: parentPhones.join(', '),
      recipientName:
        totalCount > 1 ? `${student.full_name} (${sentCount}/${totalCount})` : student.full_name,
      studentId: student.id,
      messageBody: welcomeText,
      status: sentOk ? 'sent' : 'failed',
      errorMessage: errReason || null,
    }).catch(() => undefined);

    if (!sentOk) {
      // Revert claim so a transient bridge outage can retry on the next login.
      await db
        .run(`UPDATE users SET welcome_sent = 0, updated_at = ? WHERE id = ?`, new Date().toISOString(), id)
        .catch(() => undefined);
      return { sent: false, error: errReason };
    }

    return { sent: true };
  } catch (err) {
    if (claimed) {
      await db
        .run(`UPDATE users SET welcome_sent = 0, updated_at = ? WHERE id = ?`, new Date().toISOString(), id)
        .catch(() => undefined);
    }
    const msg = err instanceof Error ? err.message : 'تعذر إرسال رسالة الترحيب.';
    return { sent: false, error: msg };
  } finally {
    welcomeInFlight.delete(id);
  }
}

export function triggerParentWelcomeMessageIfNeeded(studentId: number): void {
  setImmediate(() => {
    void sendParentWelcomeMessageIfNeeded(studentId).catch((err) => {
      void logTechnical(
        'warn',
        'whatsapp_parent_welcome',
        'تعذر إرسال رسالة الترحيب التلقائية لولي الأمر',
        err instanceof Error ? err.message : String(err)
      ).catch(() => undefined);
    });
  });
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
    const parentPhones = getAllParentPhones(st);
    const report = reportsByStudentId[st.id];
    if (parentPhones.length === 0 || !report?.message) continue;
    for (const parentPhone of parentPhones) {
      reportsPayload.push({
        phone: parentPhone,
        message: report.message,
      });
    }
  }

  if (reportsPayload.length === 0) {
    return {
      executed: false,
      skippedReason: options?.onlyStudentId
        ? 'لا يوجد رقم هاتف صالح مسجل لولي أمر هذا الطالب.'
        : NO_VALID_PARENT_PHONES_MESSAGE,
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

  const mappedErrors = bulkRes.errors.map((e) => ({
    studentName: e.phone || 'واتساب',
    error: e.reason,
  }));

  if (!bulkRes.ok) {
    const reason = bulkRes.errors[0]?.reason || bulkRes.error || 'تعذر إرسال التقارير الأسبوعية لأولياء الأمور.';
    return {
      executed: false,
      skippedReason: reason,
      weekKey,
      totalWithPhone: bulkRes.totalCount,
      sentCount: bulkRes.sentCount,
      failedCount: bulkRes.failedCount,
      errors: mappedErrors.length > 0 ? mappedErrors : [{ studentName: 'واتساب', error: reason }],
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
    totalWithPhone: bulkRes.totalCount,
    sentCount: bulkRes.sentCount,
    failedCount: bulkRes.failedCount,
    errors:
      mappedErrors.length > 0
        ? mappedErrors
        : bulkRes.failedCount > 0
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
    db.all<{ phone: string | null; mother_phone: string | null; parent_whatsapp: string | null }>(
      `SELECT phone, mother_phone, parent_whatsapp FROM users WHERE role = 'student' AND status = 'active'`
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

  const studentsWithPhone = studentsRows.filter((s) => getAllParentPhones(s).length > 0).length;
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
