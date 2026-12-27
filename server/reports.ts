import { db, isServerlessRuntime } from './db.ts';
import { getCairoDateString, getCairoHourMinute, normalizeArabicDigits } from './security.ts';
import { roundToOneDecimal } from './wirdScoring.ts';

export function formatCairoTime12Ar(hour24: number, minute = 0): string {
  const h24 = ((Math.trunc(Number(hour24)) % 24) + 24) % 24;
  const m = Math.min(59, Math.max(0, Math.trunc(Number(minute) || 0)));
  const isPm = h24 >= 12;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${isPm ? 'مساءً' : 'صباحاً'}`;
}

export interface MessagingSettingsRow {
  id: number;
  daily_absence_enabled: number;
  daily_absence_hour: number;
  daily_absence_minute: number;
  daily_absence_days?: string | null;
  weekly_reports_enabled: number;
  weekly_reports_day: number;
  weekly_reports_hour: number;
  telegram_bot_token?: string | null;
  telegram_bot_username?: string | null;
  telegram_webhook_secret?: string | null;
  telegram_webhook_url?: string | null;
  telegram_enabled?: number;
  telegram_sheikh_chat_id?: string | null;
  telegram_group_chat_id?: string | null;
  telegram_group_invite_link?: string | null;
  telegram_last_daily_absence_date?: string | null;
  telegram_last_weekly_report_week_key?: string | null;
  last_daily_absence_sent_date?: string | null;
  last_weekly_report_week_key?: string | null;
  target_group_jid?: string | null;
  target_group_name?: string | null;
  cached_groups_json?: string | null;
  whatsapp_server_url?: string | null;
  whatsapp_api_secret?: string | null;
  whatsapp_group_id?: string | null;
  whatsapp_enabled?: number;
  updated_at: string;
}

export function normalizePhoneForMatch(raw: string): string {
  let digits = normalizeArabicDigits(String(raw || '')).replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (/^2001[0125]\d{8}$/.test(digits)) {
    digits = `2${digits.slice(2)}`;
  }
  if (/^01[0125]\d{8}$/.test(digits)) {
    digits = `2${digits}`;
  } else if (/^1[0125]\d{8}$/.test(digits)) {
    digits = `20${digits}`;
  }
  return digits;
}

let cachedMsgSettings: { row: MessagingSettingsRow; expiresAt: number } | null = null;

export function invalidateMessagingSettingsCache(): void {
  cachedMsgSettings = null;
}

export async function getMessagingSettings(): Promise<MessagingSettingsRow> {
  if (cachedMsgSettings && cachedMsgSettings.expiresAt > Date.now()) {
    return cachedMsgSettings.row;
  }
  const row = await db.get<MessagingSettingsRow>('SELECT * FROM whatsapp_settings WHERE id = 1');
  if (row) {
    cachedMsgSettings = { row, expiresAt: Date.now() + 15_000 };
    return row;
  }
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO whatsapp_settings (
      id, connection_mode, daily_absence_enabled, daily_absence_hour, daily_absence_minute,
      weekly_reports_enabled, weekly_reports_day, weekly_reports_hour, updated_at
    ) VALUES (1, ?, 1, 8, 30, 1, 5, 18, ?)`,
    isServerlessRuntime() ? 'wa_me' : 'baileys',
    now
  );
  const created = await db.get<MessagingSettingsRow>('SELECT * FROM whatsapp_settings WHERE id = 1');
  if (!created) {
    throw new Error('تعذر تهيئة إعدادات بوت تليجرام والتقارير.');
  }
  cachedMsgSettings = { row: created, expiresAt: Date.now() + 15_000 };
  return created;
}

export type MessagingLogJobType =
  | 'telegram_daily_absence_group'
  | 'telegram_daily_absence_parent'
  | 'telegram_weekly_parent_report'
  | 'telegram_student_instant_report'
  | 'telegram_general_alert'
  | 'telegram_group_test'
  | 'whatsapp_daily_absence_group'
  | 'whatsapp_absence_alert'
  | 'whatsapp_winner_alert'
  | 'whatsapp_juz_congrats'
  | 'whatsapp_khatmah_congrats'
  | 'whatsapp_weekly_parent_report'
  | 'whatsapp_parent_welcome'
  | 'whatsapp_ai_parent_message'
  | 'whatsapp_group_test'
  | 'whatsapp_manual_test'
  | 'manual_test';

export async function logMessagingMessage(entry: {
  jobType: MessagingLogJobType;
  recipient: string;
  recipientName?: string | null;
  studentId?: number | null;
  messageBody: string;
  status: 'sent' | 'failed';
  errorMessage?: string | null;
}): Promise<void> {
  await db.run(
    `INSERT INTO whatsapp_message_logs (
      job_type, recipient, recipient_name, student_id, message_body, status, error_message, sent_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    entry.jobType,
    entry.recipient,
    entry.recipientName ?? null,
    entry.studentId ?? null,
    entry.messageBody,
    entry.status,
    entry.errorMessage ?? null,
    new Date().toISOString()
  );
}

export const ARABIC_WEEKDAYS = [
  'الأحد',
  'الإثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
] as const;

export function parseDayIndicesList(raw: unknown, fallback: number[] = []): number[] {
  if (Array.isArray(raw)) {
    const valid = Array.from(
      new Set(
        raw
          .map((v) => Number(v))
          .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
      )
    ).sort((a, b) => a - b);
    return valid;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    const valid = Array.from(
      new Set(
        trimmed
          .split(',')
          .map((part) => Number(part.trim()))
          .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
      )
    ).sort((a, b) => a - b);
    return valid;
  }
  return [...fallback];
}

export function serializeDayIndicesList(raw: unknown, fallback: number[] = []): string {
  return parseDayIndicesList(raw, fallback).join(',');
}

export function getCairoDayOfWeekForDateStr(dateStr: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  if (!m) return getCairoDayOfWeek();
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
  return dt.getUTCDay();
}

export async function getAcademyDayStatus(dateStrOverride?: string): Promise<{
  date: string;
  dayOfWeek: number;
  dayNameAr: string;
  isWeeklyOffDay: boolean;
  weeklyOffDays: number[];
  weeklyOffDayNames: string[];
  officialHolidayTitle: string | null;
  isHolidayToday: boolean;
  reasonText: string | null;
}> {
  const dateStr = dateStrOverride || getCairoHourMinute().dateStr;
  const dayOfWeek = getCairoDayOfWeekForDateStr(dateStr);
  const dayNameAr = ARABIC_WEEKDAYS[dayOfWeek] || ARABIC_WEEKDAYS[0];

  const [psRow, officialHoliday] = await Promise.all([
    db
      .get<{ weekly_off_days?: string | null }>('SELECT weekly_off_days FROM platform_settings WHERE id = 1')
      .catch(() => null),
    db
      .get<{ title: string }>('SELECT title FROM official_holidays WHERE holiday_date = ?', dateStr)
      .catch(() => null),
  ]);

  const weeklyOffDays = parseDayIndicesList(psRow?.weekly_off_days, []);
  const weeklyOffDayNames = weeklyOffDays.map((idx) => ARABIC_WEEKDAYS[idx]).filter(Boolean);
  const isWeeklyOffDay = weeklyOffDays.includes(dayOfWeek);
  const officialHolidayTitle = officialHoliday?.title || null;
  const isHolidayToday = isWeeklyOffDay || Boolean(officialHolidayTitle);

  let reasonText: string | null = null;
  if (officialHolidayTitle && isWeeklyOffDay) {
    reasonText = `اليوم عطلة رسمية (${officialHolidayTitle}) وإجازة أسبوعية (${dayNameAr}) — لا يوجد تسميع اليوم`;
  } else if (officialHolidayTitle) {
    reasonText = `اليوم عطلة رسمية (${officialHolidayTitle}) — لا يوجد تسميع اليوم`;
  } else if (isWeeklyOffDay) {
    reasonText = `يوم ${dayNameAr} محدد كإجازة أسبوعية — لا يوجد تسميع للطلاب اليوم`;
  }

  return {
    date: dateStr,
    dayOfWeek,
    dayNameAr,
    isWeeklyOffDay,
    weeklyOffDays,
    weeklyOffDayNames,
    officialHolidayTitle,
    isHolidayToday,
    reasonText,
  };
}

export async function buildDailyAbsenceReport(settingsOverride?: MessagingSettingsRow): Promise<{
  date: string;
  absentCount: number;
  unmarkedCount: number;
  presentCount: number;
  excusedCount: number;
  totalMustAttend: number;
  holidayTitle: string | null;
  isWeeklyOffDay: boolean;
  weeklyOffDayLabel: string | null;
  scheduledTime12: string;
  absentStudents: Array<{
    id: number;
    student_code: string;
    full_name: string;
    group_name: string | null;
    status: 'absent' | 'unmarked';
  }>;
  message: string;
}> {
  const settings = settingsOverride || (await getMessagingSettings());
  const cairo = getCairoHourMinute();
  const todayCairo = cairo.dateStr;

  const dayStatus = await getAcademyDayStatus(todayCairo);
  const holiday = dayStatus.officialHolidayTitle ? { title: dayStatus.officialHolidayTitle } : null;

  const activeStudents = await db.all<{
    id: number;
    student_code: string;
    full_name: string;
    group_name: string | null;
  }>(
    `SELECT u.id, u.student_code, u.full_name, g.name as group_name
     FROM users u
     LEFT JOIN groups g ON g.id = u.group_id
     WHERE u.role = 'student' AND u.status = 'active' AND u.must_attend = 1
     ORDER BY g.name ASC, u.full_name ASC`
  );

  const todayAtt = await db.all<{ student_id: number; status: string; is_late?: number }>(
    `SELECT student_id, status, is_late FROM attendance_records WHERE attendance_date = ?`,
    todayCairo
  );
  const attMap = new Map<number, { status: string; is_late: number }>(
    todayAtt.map((a) => [a.student_id, { status: a.status, is_late: Number(a.is_late || 0) }])
  );

  const todayRecs = await db.all<{ student_id: number }>(
    `SELECT DISTINCT student_id FROM memorization_records WHERE recorded_date = ?`,
    todayCairo
  );
  const recitedSet = new Set(todayRecs.map((r) => r.student_id));

  const absentList: typeof activeStudents = [];
  const unmarkedList: typeof activeStudents = [];
  let presentCount = 0;
  let lateCount = 0;
  let excusedCount = 0;

  for (const st of activeStudents) {
    const rec = attMap.get(st.id);
    const status = rec?.status;
    if (status === 'absent') {
      absentList.push(st);
    } else if (status === 'present' || recitedSet.has(st.id)) {
      presentCount++;
      if (rec?.is_late) lateCount++;
    } else if (status === 'excused') {
      excusedCount++;
    } else {
      unmarkedList.push(st);
    }
  }

  const combinedAbsent = [...absentList, ...unmarkedList];
  const dayLabel = new Intl.DateTimeFormat('ar-EG', {
    timeZone: 'Africa/Cairo',
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(new Date());

  const scheduledTime12 = formatCairoTime12Ar(
    Number(settings.daily_absence_hour ?? 8),
    Number(settings.daily_absence_minute ?? 30)
  );
  const lines: string[] = [
    `🕌 *منصة الشيخ عمارة السعدني رحمه الله*`,
    `📋 *تقرير الغياب اليومي (الساعة ${scheduledTime12} بتوقيت القاهرة)*`,
    `📅 ${dayLabel} (${todayCairo})`,
    holiday ? `⚠️ ملاحظة: اليوم مسجل كعطلة رسمية (${holiday.title})` : '',
    dayStatus.isWeeklyOffDay ? `🏖️ ملاحظة: يوم ${dayStatus.dayNameAr} محدد كإجازة أسبوعية (لا يوجد تسميع اليوم)` : '',
    ``,
    `📊 *ملخص الحضور:*`,
    `• إجمالي الطلاب الملتزمين: ${activeStudents.length}`,
    `• الحاضرون: ${presentCount}${lateCount > 0 ? ` (منهم ${lateCount} متأخر)` : ''}`,
    `• غياب بعذر: ${excusedCount}`,
    `• *الغائبون / لم يحضروا حتى الآن: ${combinedAbsent.length}*`,
    ``,
  ].filter((l) => l !== '');

  if (combinedAbsent.length === 0) {
    lines.push('✅ *ما شاء الله! جميع الطلاب حضروا اليوم ولا توجد أي حالات غياب.*');
  } else {
    lines.push('📌 *قائمة الطلاب الغائبين اليوم:*');
    combinedAbsent.forEach((st, idx) => {
      const tag = attMap.get(st.id)?.status === 'absent' ? 'غائب مسجل' : 'لم يحضر بعد';
      lines.push(
        `${idx + 1}. *${st.full_name}* (${st.student_code}) — ${st.group_name || 'بدون حلقة'} [${tag}]`
      );
    });
  }

  return {
    date: todayCairo,
    absentCount: absentList.length,
    unmarkedCount: unmarkedList.length,
    presentCount,
    excusedCount,
    totalMustAttend: activeStudents.length,
    holidayTitle: holiday?.title || null,
    isWeeklyOffDay: dayStatus.isWeeklyOffDay,
    weeklyOffDayLabel: dayStatus.isWeeklyOffDay ? dayStatus.dayNameAr : null,
    scheduledTime12,
    absentStudents: [
      ...absentList.map((st) => ({ ...st, status: 'absent' as const })),
      ...unmarkedList.map((st) => ({ ...st, status: 'unmarked' as const })),
    ],
    message: lines.join('\n'),
  };
}

export function getDateDaysAgoCairo(daysAgo: number): string {
  const shifted = new Date(Date.now() - daysAgo * 86400_000);
  return getCairoDateString(shifted);
}

export function getCairoWeekKeyForDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400_000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function getCairoDayOfWeek(): number {
  const shortDay = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Cairo',
    weekday: 'short',
  }).format(new Date());
  const map: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return map[shortDay] ?? new Date().getDay();
}

export interface WeeklyReportStudentRow {
  id: number;
  full_name: string;
  student_code: string;
  phone?: string | null;
  mother_phone?: string | null;
  parent_whatsapp?: string | null;
  parent_relation: string | null;
  telegram_chat_id: string | null;
  telegram_username: string | null;
  group_name: string | null;
  teacher_name: string | null;
  is_khatem: number;
}

function formatWeeklyStudentReportMessage(params: {
  student: WeeklyReportStudentRow;
  startDate: string;
  endDate: string;
  balance: number;
  rewardsBalance: number;
  weeklyGained: number;
  weeklyDeducted: number;
  attRows: Array<{ status: string; is_late?: number }>;
  memRows: Array<{
    surah_name: string;
    pages_count: number;
    grade: string;
    recorded_date: string;
  }>;
  weeklyWirds: Array<{
    wird_type: 'madi' | 'lawh';
    content_title: string;
    status: string;
    grade: string | null;
    target_date: string;
  }>;
}): string {
  const { student, startDate, endDate, balance, rewardsBalance, weeklyGained, weeklyDeducted, attRows, memRows, weeklyWirds } = params;
  const presentDays = attRows.filter((a) => a.status === 'present').length;
  const lateDays = attRows.filter((a) => a.status === 'present' && Number(a.is_late || 0) === 1).length;
  const absentDays = attRows.filter((a) => a.status === 'absent').length;
  const excusedDays = attRows.filter((a) => a.status === 'excused').length;

  const totalPagesWeek = memRows.reduce((s, r) => s + Number(r.pages_count || 0), 0);
  const gradedWirds = weeklyWirds.filter((w) => w.status === 'graded');
  const pendingWirds = weeklyWirds.filter((w) => w.status === 'pending');
  const repeatWirds = gradedWirds.filter((w) => w.grade === 'إعادة');

  const greetingTitle =
    student.parent_relation === 'الطالب نفسه'
      ? `الطالب الفاضل / ${student.full_name}`
      : student.parent_relation === 'الأم'
      ? 'الأم الفاضلة / والدة الطالب'
      : student.parent_relation === 'الأب'
      ? 'الأب الفاضل / والد الطالب'
      : 'ولي أمر الطالب الفاضل';

  const latestMadiPending = weeklyWirds.find((w) => w.wird_type === 'madi' && w.status === 'pending');
  const latestLawhPending = weeklyWirds.find((w) => w.wird_type === 'lawh' && w.status === 'pending');

  const lines: string[] = [
    `🕌 *منصة الشيخ عمارة السعدني رحمه الله*`,
    `📑 *التقرير التفصيلي لمتابعة الطالب*`,
    `🗓️ الفترة: من ${startDate} إلى ${endDate}`,
    ``,
    `السلام عليكم ورحمة الله وبركاته، ${greetingTitle}:`,
    `👤 *الطالب:* ${student.full_name} (${student.student_code})`,
    `📖 *المسار:* ${student.is_khatem ? 'خاتم للقرآن الكريم (ماضي)' : 'حفظ ومراجعة (ماضي ولوح)'}`,
    `📚 *الحلقة:* ${student.group_name || 'غير محددة'}${student.teacher_name ? ` · المعلم: ${student.teacher_name}` : ''}`,
    ``,
    `📅 *ملخص الحضور والانضباط (آخر 7 أيام):*`,
    `• أيام الحضور: ${presentDays}${lateDays > 0 ? ` (تأخير: ${lateDays})` : ''}`,
    `• أيام الغياب: ${absentDays}`,
    `• غياب بعذر: ${excusedDays}`,
    ``,
    `⭐ *رصيد النقاط والتحفيز:*`,
    `• نقاط الليدر بورد (الترتيب): *${balance} نقطة*`,
    `• نقاط الجوائز المتاحة للشراء: *${rewardsBalance} نقطة*`,
    `• النقاط المكتسبة هذا الأسبوع: +${weeklyGained} نقطة`,
    `• الخصومات هذا الأسبوع: ${weeklyDeducted} نقطة`,
    ``,
    `📗 *إنجاز التسميع والأوراد هذا الأسبوع:*`,
    `• عدد جلسات التسميع المسجلة: ${memRows.length} (إجمالي ${totalPagesWeek.toFixed(1)} وجه/صفحة)`,
    `• الأوراد المُقيّمة: ${gradedWirds.length} · الأوراد المعلقة: ${pendingWirds.length} · حالات الإعادة: ${repeatWirds.length}`,
  ];

  if (latestMadiPending || latestLawhPending) {
    lines.push(``);
    lines.push(`📌 *الورد المطلوب حالياً:*`);
    if (latestMadiPending) {
      lines.push(`• الماضي: ${latestMadiPending.content_title} (${latestMadiPending.target_date})`);
    }
    if (latestLawhPending && !student.is_khatem) {
      lines.push(`• اللوح: ${latestLawhPending.content_title} (${latestLawhPending.target_date})`);
    }
  }

  if (gradedWirds.length > 0) {
    lines.push(``);
    lines.push(`📝 *أحدث التقييمات:*`);
    for (const w of gradedWirds.slice(0, 6)) {
      const typeAr = w.wird_type === 'madi' ? 'الماضي' : 'اللوح';
      lines.push(`• (${w.target_date}) ${typeAr}: ${w.content_title} — التقييم: *${w.grade || '-'}*`);
    }
  } else if (memRows.length > 0) {
    lines.push(``);
    lines.push(`📝 *أحدث التسميع:*`);
    for (const m of memRows.slice(0, 5)) {
      lines.push(`• (${m.recorded_date}) ${m.surah_name} — ${m.grade}`);
    }
  } else {
    lines.push(`• لم تُسجل درجات تسميع في هذا الأسبوع، نرجو المتابعة والتشجيع في المنزل.`);
  }

  lines.push(``);
  lines.push(`نسأل الله أن يبارك في الطالب ويجعله من أهل القرآن وخاصته 🌿`);
  lines.push(`— منصة الشيخ عمارة السعدني رحمه الله`);

  return lines.join('\n');
}

export async function buildWeeklyStudentReport(studentId: number): Promise<{
  student: WeeklyReportStudentRow;
  message: string;
}> {
  const student = await db.get<WeeklyReportStudentRow>(
    `SELECT u.id, u.full_name, u.student_code, u.phone, u.mother_phone, u.parent_whatsapp, u.parent_relation,
            u.telegram_chat_id, u.telegram_username, u.is_khatem,
            g.name as group_name, t.full_name as teacher_name
     FROM users u
     LEFT JOIN groups g ON g.id = u.group_id
     LEFT JOIN users t ON t.id = g.teacher_id
     WHERE u.id = ? AND u.role = 'student'`,
    studentId
  );

  if (!student) {
    throw new Error('لم يتم العثور على الطالب المطلوب.');
  }

  const endDate = getCairoDateString();
  const startDate = getDateDaysAgoCairo(6);

  const balanceRow = await db.get<{ leaderboard_balance: number; rewards_balance: number }>(
    `SELECT
       COALESCE(SUM(CASE WHEN COALESCE(wallet_scope, 'both') IN ('both', 'leaderboard_only') THEN amount ELSE 0 END), 0) as leaderboard_balance,
       COALESCE(SUM(CASE WHEN COALESCE(wallet_scope, 'both') IN ('both', 'rewards_only') THEN amount ELSE 0 END), 0) as rewards_balance
     FROM points_transactions WHERE student_id = ?`,
    studentId
  );
  const weeklyPtsRow = await db.get<{ gained: number; deducted: number }>(
    `SELECT
       COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END), 0) as gained,
       COALESCE(SUM(CASE WHEN amount < 0 AND COALESCE(wallet_scope, 'both') != 'rewards_only' THEN ABS(amount) ELSE 0 END), 0) as deducted
     FROM points_transactions
     WHERE student_id = ? AND substr(created_at, 1, 10) >= ? AND substr(created_at, 1, 10) <= ?`,
    studentId,
    startDate,
    endDate
  );

  const attRows = await db.all<{ status: string; is_late?: number }>(
    `SELECT status, is_late FROM attendance_records
     WHERE student_id = ? AND attendance_date >= ? AND attendance_date <= ?`,
    studentId,
    startDate,
    endDate
  );

  const memRows = await db.all<{
    surah_name: string;
    pages_count: number;
    grade: string;
    recorded_date: string;
  }>(
    `SELECT surah_name, pages_count, grade, recorded_date
     FROM memorization_records
     WHERE student_id = ? AND recorded_date >= ? AND recorded_date <= ?
     ORDER BY recorded_date DESC, id DESC`,
    studentId,
    startDate,
    endDate
  );

  const weeklyWirds = await db.all<{
    wird_type: 'madi' | 'lawh';
    content_title: string;
    status: string;
    grade: string | null;
    target_date: string;
  }>(
    `SELECT wird_type, content_title, status, grade, target_date
     FROM student_wirds
     WHERE student_id = ? AND target_date >= ? AND target_date <= ?
     ORDER BY target_date DESC, id DESC`,
    studentId,
    startDate,
    endDate
  );

  const message = formatWeeklyStudentReportMessage({
    student,
    startDate,
    endDate,
    balance: roundToOneDecimal(Number(balanceRow?.leaderboard_balance || 0)),
    rewardsBalance: roundToOneDecimal(Number(balanceRow?.rewards_balance || 0)),
    weeklyGained: roundToOneDecimal(Number(weeklyPtsRow?.gained || 0)),
    weeklyDeducted: roundToOneDecimal(Number(weeklyPtsRow?.deducted || 0)),
    attRows,
    memRows,
    weeklyWirds,
  });

  return {
    student,
    message,
  };
}

export interface BuiltStudentReport {
  student: WeeklyReportStudentRow;
  studentId: number;
  studentName: string;
  studentCode: string;
  parentRelation: string | null;
  message: string;
}

export async function buildAllWeeklyStudentReportsMap(onlyStudentId?: number): Promise<{
  students: WeeklyReportStudentRow[];
  reportsByStudentId: Record<number, BuiltStudentReport>;
}> {
  const endDate = getCairoDateString();
  const startDate = getDateDaysAgoCairo(6);

  const students = onlyStudentId
    ? await db.all<WeeklyReportStudentRow>(
        `SELECT u.id, u.full_name, u.student_code, u.phone, u.mother_phone, u.parent_whatsapp, u.parent_relation,
                u.telegram_chat_id, u.telegram_username, u.is_khatem,
                g.name as group_name, t.full_name as teacher_name
         FROM users u
         LEFT JOIN groups g ON g.id = u.group_id
         LEFT JOIN users t ON t.id = g.teacher_id
         WHERE u.id = ? AND u.role = 'student'`,
        onlyStudentId
      )
    : await db.all<WeeklyReportStudentRow>(
        `SELECT u.id, u.full_name, u.student_code, u.phone, u.mother_phone, u.parent_whatsapp, u.parent_relation,
                u.telegram_chat_id, u.telegram_username, u.is_khatem,
                g.name as group_name, t.full_name as teacher_name
         FROM users u
         LEFT JOIN groups g ON g.id = u.group_id
         LEFT JOIN users t ON t.id = g.teacher_id
         WHERE u.role = 'student'
         ORDER BY u.id ASC`
      );

  const [balanceRows, weeklyPtsRows, attRowsAll, memRowsAll, wirdRowsAll] = await Promise.all([
    db.all<{ student_id: number; leaderboard_balance: number; rewards_balance: number }>(
      onlyStudentId
        ? `SELECT student_id,
             COALESCE(SUM(CASE WHEN COALESCE(wallet_scope, 'both') IN ('both', 'leaderboard_only') THEN amount ELSE 0 END), 0) as leaderboard_balance,
             COALESCE(SUM(CASE WHEN COALESCE(wallet_scope, 'both') IN ('both', 'rewards_only') THEN amount ELSE 0 END), 0) as rewards_balance
           FROM points_transactions WHERE student_id = ? GROUP BY student_id`
        : `SELECT student_id,
             COALESCE(SUM(CASE WHEN COALESCE(wallet_scope, 'both') IN ('both', 'leaderboard_only') THEN amount ELSE 0 END), 0) as leaderboard_balance,
             COALESCE(SUM(CASE WHEN COALESCE(wallet_scope, 'both') IN ('both', 'rewards_only') THEN amount ELSE 0 END), 0) as rewards_balance
           FROM points_transactions GROUP BY student_id`,
      ...(onlyStudentId ? [onlyStudentId] : [])
    ),
    db.all<{ student_id: number; gained: number; deducted: number }>(
      onlyStudentId
        ? `SELECT student_id,
             COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END), 0) as gained,
             COALESCE(SUM(CASE WHEN amount < 0 AND COALESCE(wallet_scope, 'both') != 'rewards_only' THEN ABS(amount) ELSE 0 END), 0) as deducted
           FROM points_transactions
           WHERE student_id = ? AND substr(created_at, 1, 10) >= ? AND substr(created_at, 1, 10) <= ?
           GROUP BY student_id`
        : `SELECT student_id,
             COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END), 0) as gained,
             COALESCE(SUM(CASE WHEN amount < 0 AND COALESCE(wallet_scope, 'both') != 'rewards_only' THEN ABS(amount) ELSE 0 END), 0) as deducted
           FROM points_transactions
           WHERE substr(created_at, 1, 10) >= ? AND substr(created_at, 1, 10) <= ?
           GROUP BY student_id`,
      ...(onlyStudentId ? [onlyStudentId, startDate, endDate] : [startDate, endDate])
    ),
    db.all<{ student_id: number; status: string; is_late?: number }>(
      onlyStudentId
        ? `SELECT student_id, status, is_late FROM attendance_records WHERE student_id = ? AND attendance_date >= ? AND attendance_date <= ?`
        : `SELECT student_id, status, is_late FROM attendance_records WHERE attendance_date >= ? AND attendance_date <= ?`,
      ...(onlyStudentId ? [onlyStudentId, startDate, endDate] : [startDate, endDate])
    ),
    db.all<{
      student_id: number;
      surah_name: string;
      pages_count: number;
      grade: string;
      recorded_date: string;
    }>(
      onlyStudentId
        ? `SELECT student_id, surah_name, pages_count, grade, recorded_date
           FROM memorization_records
           WHERE student_id = ? AND recorded_date >= ? AND recorded_date <= ?
           ORDER BY recorded_date DESC, id DESC`
        : `SELECT student_id, surah_name, pages_count, grade, recorded_date
           FROM memorization_records
           WHERE recorded_date >= ? AND recorded_date <= ?
           ORDER BY recorded_date DESC, id DESC`,
      ...(onlyStudentId ? [onlyStudentId, startDate, endDate] : [startDate, endDate])
    ),
    db.all<{
      student_id: number;
      wird_type: 'madi' | 'lawh';
      content_title: string;
      status: string;
      grade: string | null;
      target_date: string;
    }>(
      onlyStudentId
        ? `SELECT student_id, wird_type, content_title, status, grade, target_date
           FROM student_wirds
           WHERE student_id = ? AND target_date >= ? AND target_date <= ?
           ORDER BY target_date DESC, id DESC`
        : `SELECT student_id, wird_type, content_title, status, grade, target_date
           FROM student_wirds
           WHERE target_date >= ? AND target_date <= ?
           ORDER BY target_date DESC, id DESC`,
      ...(onlyStudentId ? [onlyStudentId, startDate, endDate] : [startDate, endDate])
    ),
  ]);

  const balanceMap = new Map<number, { leaderboard: number; rewards: number }>(
    balanceRows.map((r) => [
      r.student_id,
      {
        leaderboard: Number(r.leaderboard_balance || 0),
        rewards: Number(r.rewards_balance || 0),
      },
    ])
  );
  const weeklyPtsMap = new Map<number, { gained: number; deducted: number }>(
    weeklyPtsRows.map((r) => [
      r.student_id,
      { gained: Number(r.gained || 0), deducted: Number(r.deducted || 0) },
    ])
  );
  const attByStudent = new Map<number, Array<{ status: string; is_late?: number }>>();
  for (const r of attRowsAll) {
    const arr = attByStudent.get(r.student_id) || [];
    arr.push({ status: r.status, is_late: r.is_late });
    attByStudent.set(r.student_id, arr);
  }
  const memByStudent = new Map<number, typeof memRowsAll>();
  for (const r of memRowsAll) {
    const arr = memByStudent.get(r.student_id) || [];
    arr.push(r);
    memByStudent.set(r.student_id, arr);
  }
  const wirdsByStudent = new Map<number, typeof wirdRowsAll>();
  for (const r of wirdRowsAll) {
    const arr = wirdsByStudent.get(r.student_id) || [];
    arr.push(r);
    wirdsByStudent.set(r.student_id, arr);
  }

  const reportsByStudentId: Record<number, BuiltStudentReport> = {};
  for (const st of students) {
    const pts = weeklyPtsMap.get(st.id) || { gained: 0, deducted: 0 };
    const bal = balanceMap.get(st.id) || { leaderboard: 0, rewards: 0 };
    const message = formatWeeklyStudentReportMessage({
      student: st,
      startDate,
      endDate,
      balance: roundToOneDecimal(bal.leaderboard),
      rewardsBalance: roundToOneDecimal(bal.rewards),
      weeklyGained: roundToOneDecimal(pts.gained),
      weeklyDeducted: roundToOneDecimal(pts.deducted),
      attRows: attByStudent.get(st.id) || [],
      memRows: memByStudent.get(st.id) || [],
      weeklyWirds: wirdsByStudent.get(st.id) || [],
    });

    reportsByStudentId[st.id] = {
      student: st,
      studentId: st.id,
      studentName: st.full_name,
      studentCode: st.student_code,
      parentRelation: st.parent_relation,
      message,
    };
  }

  return { students, reportsByStudentId };
}
