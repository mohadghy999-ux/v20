import crypto from 'node:crypto';
import { GoogleGenAI, ThinkingLevel, Type, type Content, type FunctionDeclaration } from '@google/genai';
import { db, isServerlessRuntime, logAudit, logTechnical } from './db.ts';
import { createNotification, getStudentPointsSummary, markStudentAttendance, notifyRoles } from './pointsAndAttendance.ts';
import { getAcademyDateString, hashSecret, normalizePhone } from './security.ts';
import {
  getAllParentPhones,
  getBestParentPhone,
  getEffectiveWhatsappGroupId,
  normalizeBridgeParentPhone,
  sendWhatsappBulkParents,
  sendWhatsappGroupMessage,
} from './whatsappBridge.ts';
import {
  getPreviousChallengesPayload,
  publishChallengeWinners,
  runWeightedRewardDraw,
  type RewardChallengeRow,
} from './challenges.ts';
import { broadcastCommunityEvent } from './realtime.ts';
import {
  evaluateWirdSession,
  formatPointsSigned,
  formatRemainingHoursMinutesAr,
  partitionStudentWirds,
} from './wirdScoring.ts';
import {
  QURAN_RECITERS,
  buildQuranRecitation,
  ensureWorldRecitersLoaded,
  getAllQuranReciters,
  tryParseDirectRecitationRequest,
  type AyahReciterRule,
  type QuranRecitationPayload,
} from './quranRecitation.ts';

function getApiKey(): string | null {
  const raw = process.env.GEMINI_API_KEY?.trim().replace(/^["']|["']$/g, '').trim();
  if (!raw || raw === 'MY_GEMINI_API_KEY') return null;
  return raw;
}

let cachedAi: GoogleGenAI | null = null;
let cachedTtsAi: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI | null {
  const apiKey = getApiKey();
  if (!apiKey) return null;
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        timeout: isServerlessRuntime() ? 22_000 : 30_000,
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAi;
}

function getTtsClient(): GoogleGenAI | null {
  const apiKey = getApiKey();
  if (!apiKey) return null;
  if (!cachedTtsAi) {
    // speechMetadata and speechConfig require v1beta (SDK 3.0+ defaults to v1).
    cachedTtsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        timeout: 25_000,
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedTtsAi;
}

export interface ExecutedAIAction {
  tool: string;
  label: string;
  ok: boolean;
  summary: string;
}

export interface AIChatHistoryItem {
  role: 'user' | 'assistant';
  text: string;
}

export interface PendingWhatsappAction {
  kind: 'parents' | 'group';
  targetType?: 'all_parents' | 'group_parents' | 'student_parent';
  studentIdentifier?: string;
  groupName?: string;
  targetLabel: string;
  recipientCount: number;
  sharedFamilyPhonesCount?: number;
  message: string;
}

function addDaysToDateStr(dateStr: string, days: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!m) {
    return new Date(Date.now() + days * 86400_000).toISOString().slice(0, 10);
  }
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return dt.toISOString().slice(0, 10);
}

async function resolveStudent(identifier: string | number | undefined) {
  if (identifier === undefined || identifier === null) return null;
  const raw = String(identifier).trim();
  if (!raw) return null;
  if (/^\d+$/.test(raw)) {
    const byId = await db.get<{
      id: number;
      student_code: string;
      full_name: string;
      username: string;
      status: string;
      group_id: number | null;
      is_khatem: number;
    }>("SELECT id, student_code, full_name, username, status, group_id, is_khatem FROM users WHERE id = ? AND role = 'student'", Number(raw));
    if (byId) return byId;
  }
  const exact = await db.get<{
    id: number;
    student_code: string;
    full_name: string;
    username: string;
    status: string;
    group_id: number | null;
    is_khatem: number;
  }>(
    "SELECT id, student_code, full_name, username, status, group_id, is_khatem FROM users WHERE role = 'student' AND (LOWER(student_code) = LOWER(?) OR LOWER(username) = LOWER(?) OR full_name = ?)",
    raw,
    raw,
    raw
  );
  if (exact) return exact;
  return await db.get<{
    id: number;
    student_code: string;
    full_name: string;
    username: string;
    status: string;
    group_id: number | null;
    is_khatem: number;
  }>(
    "SELECT id, student_code, full_name, username, status, group_id, is_khatem FROM users WHERE role = 'student' AND full_name LIKE ? ORDER BY id ASC LIMIT 1",
    `%${raw}%`
  );
}

async function resolveTeacher(identifier: string | number | undefined) {
  if (identifier === undefined || identifier === null) return null;
  const raw = String(identifier).trim();
  if (!raw) return null;
  if (/^\d+$/.test(raw)) {
    const byId = await db.get<{
      id: number;
      full_name: string;
      username: string;
      status: string;
      specialization: string | null;
    }>("SELECT id, full_name, username, status, specialization FROM users WHERE id = ? AND role = 'teacher'", Number(raw));
    if (byId) return byId;
  }
  const exact = await db.get<{
    id: number;
    full_name: string;
    username: string;
    status: string;
    specialization: string | null;
  }>(
    "SELECT id, full_name, username, status, specialization FROM users WHERE role = 'teacher' AND (LOWER(username) = LOWER(?) OR full_name = ?)",
    raw,
    raw
  );
  if (exact) return exact;
  return await db.get<{
    id: number;
    full_name: string;
    username: string;
    status: string;
    specialization: string | null;
  }>(
    "SELECT id, full_name, username, status, specialization FROM users WHERE role = 'teacher' AND full_name LIKE ? ORDER BY id ASC LIMIT 1",
    `%${raw}%`
  );
}

async function resolveGroup(identifier: string | number | undefined) {
  if (identifier === undefined || identifier === null) return null;
  const raw = String(identifier).trim();
  if (!raw) return null;
  if (/^\d+$/.test(raw)) {
    const byId = await db.get<{ id: number; name: string }>('SELECT id, name FROM groups WHERE id = ?', Number(raw));
    if (byId) return byId;
  }
  return await db.get<{ id: number; name: string }>('SELECT id, name FROM groups WHERE name LIKE ? LIMIT 1', `%${raw}%`);
}

async function generateUniqueUsername(prefix: 'tch' | 'std'): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const num = crypto.randomInt(100000, 999999);
    const candidate = `${prefix}_${num}`;
    const exists = await db.get('SELECT id FROM users WHERE username = ?', candidate);
    if (!exists) return candidate;
  }
  return `${prefix}_${Date.now().toString().slice(-6)}`;
}

async function generateUniqueStudentCode(): Promise<string> {
  const row = await db.get<{ c: number }>("SELECT COUNT(*) as c FROM users WHERE role = 'student'");
  const count = Number(row?.c || 0);
  let seq = 1001 + count;
  for (let i = 0; i < 50; i++) {
    const code = `STD-${seq + i}`;
    const exists = await db.get('SELECT id FROM users WHERE student_code = ?', code);
    if (!exists) return code;
  }
  return `STD-${Date.now().toString().slice(-5)}`;
}

const SUPPORTED_RECITERS_SUMMARY = QURAN_RECITERS.slice(0, 65)
  .map((r) => r.name.replace(/^الشيخ\s+/, ''))
  .join('، ');

const PLAY_QURAN_RECITATION_TOOL: FunctionDeclaration = {
  name: 'play_quran_recitation',
  description:
    `تشغيل تلاوة آية أو مجموعة آيات أو سورة من القرآن الكريم بصوت أي قارئ في العالم (أكثر من 125 قارئاً ومنهم: ${SUPPORTED_RECITERS_SUMMARY} وغيرهم). تدعم الأداة أيضاً: (1) قراءة كل آية بصوت شيخ محدد عبر ayahReciters، (2) تنويع كل آية بصوت شيخ عشوائي مختلف عبر reciterMode="random_per_ayah"، (3) اختيار سورة وشيخ عشوائيين "على ذوقك / راندوم" عبر randomChoice=true.`,
  parameters: {
    type: Type.OBJECT,
    properties: {
      surahNumber: {
        type: Type.INTEGER,
        description:
          'رقم السورة في المصحف الشريف من 1 (الفاتحة) إلى 114 (الناس). اتركه فارغاً فقط إذا طلب المستخدم تلاوة عشوائية / على ذوقك (randomChoice=true).',
      },
      fromAyah: {
        type: Type.INTEGER,
        description: 'رقم أول آية مطلوبة (مثال: 255 لآية الكرسي، أو 1 لبداية السورة)',
      },
      toAyah: {
        type: Type.INTEGER,
        description:
          'رقم آخر آية مطلوبة (مساوياً لـ fromAyah إذا طلب آية واحدة، أو إجمالي عدد آيات السورة كاملة عند طلب قراءة السورة كاملة مهما كان طولها)',
      },
      reciter: {
        type: Type.STRING,
        description:
          'اسم الشيخ أو القارئ الافتراضي أو المطلوب (مثال: ياسر الدوسري، ناصر القطامي، إدريس أبكر، خالد الجليل، بندر بليلة، وديع اليمني، رعد الكردي، منصور السالمي، الزين محمد أحمد، عبدالرحمن العوسي، أحمد النفيس، عمر القزابري، العيون الكوشي، الدوكالي، مشاري العفاسي، ماهر المعيقلي، السديس، الشريم، عبدالباسط، الحصري، المنشاوي، الغامدي، العجمي، أيمن سويد، وغيرهم من قراء العالم).',
      },
      reciterMode: {
        type: Type.STRING,
        description:
          'وضع توزيع القراء على الآيات: "single" (قارئ واحد للكل، الافتراضي)، أو "custom_per_ayah" (كل آية أو نطاق آيات بصوت شيخ معين حسب ayahReciters)، أو "cycle_list" (توزيع قائمة reciterList بالترتيب على الآيات)، أو "random_per_ayah" (تغيير القارئ تلقائياً وبشكل عشوائي في كل آية)، أو "all_reciters" (قراءة الآية أو المقطع المطلوب بكل الشيوخ والقراء المتاحين الواحد تلو الآخر بلا فواصل).',
      },
      ayahReciters: {
        type: Type.ARRAY,
        description:
          'تعيين شيخ محدد لكل آية أو نطاق آيات عند اختيار reciterMode="custom_per_ayah" (مثال: آية 1 بصوت الحصري، آية 2 بصوت المنشاوي، آية 3 إلى 5 بصوت إدريس أبكر).',
        items: {
          type: Type.OBJECT,
          properties: {
            ayahNumber: { type: Type.INTEGER, description: 'رقم الآية المحددة' },
            fromAyah: { type: Type.INTEGER, description: 'بداية نطاق الآيات (بدل ayahNumber)' },
            toAyah: { type: Type.INTEGER, description: 'نهاية نطاق الآيات' },
            reciter: { type: Type.STRING, description: 'اسم القارئ لهذه الآية أو النطاق' },
          },
          required: ['reciter'],
        },
      },
      reciterList: {
        type: Type.ARRAY,
        description: 'قائمة أسماء شيوخ للتبديل بينهم بالترتيب عبر الآيات عندما يطلب المستخدم عدة قراء بالتناوب.',
        items: { type: Type.STRING },
      },
      randomChoice: {
        type: Type.BOOLEAN,
        description:
          'اجعلها true عندما يطلب المستخدم "اقرالي حاجة على ذوقك" أو "تلاوة عشوائية / راندوم" ليتم اختيار سورة وقارئ عشوائياً من كل السور (1-114) وكل الشيوخ في العالم.',
      },
      pauseMode: {
        type: Type.STRING,
        description: 'اجعلها دائماً "none" لتشغيل التلاوة متصلة بلا أي فواصل بين الآيات نهائياً.',
      },
      pauseSeconds: {
        type: Type.INTEGER,
        description: 'عدد الثواني الثابت بين الآيات (1-60) عندما يكون pauseMode="fixed".',
      },
    },
  },
};

const SHEIKH_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  PLAY_QURAN_RECITATION_TOOL,
  {
    name: 'get_platform_snapshot',
    description: 'جلب أحدث حالة للمنصة: الإعدادات، قائمة الطلاب مع رصيدهم وحضورهم اليوم، قائمة المعلمين، الحلقات، العطلات، وطلبات الجوائز.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        includePendingWirds: {
          type: Type.BOOLEAN,
          description: 'تضمين الأوراد المعلقة (الماضي واللوح) للطلاب',
        },
      },
    },
  },
  {
    name: 'update_platform_settings',
    description: 'تحديث أي من إعدادات المنصة العامة أو إعدادات النقاط أو التسجيل أو الصيانة أو صلاحيات الذكاء الاصطناعي بأمر الشيخ.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        academy_name: { type: Type.STRING, description: 'اسم المنصة' },
        daily_memorization_points: { type: Type.INTEGER, description: 'نقاط الحفظ اليومي' },
        repetition_deduction_points: { type: Type.INTEGER, description: 'خصم التكرار المعتمد' },
        absence_deduction_points: { type: Type.INTEGER, description: 'خصم الغياب المؤكد' },
        student_registration_open: { type: Type.BOOLEAN, description: 'فتح أو إغلاق تسجيل الطلاب الجدد' },
        teacher_registration_open: { type: Type.BOOLEAN, description: 'فتح أو إغلاق تسجيل المعلمين الجدد' },
        ai_enabled: { type: Type.BOOLEAN, description: 'تفعيل أو إيقاف المساعد الذكي' },
        ai_allow_points_modification: { type: Type.BOOLEAN, description: 'السماح بتعديل النقاط عبر المساعد' },
        ai_allow_admin_operations: { type: Type.BOOLEAN, description: 'السماح بالعمليات الإدارية عبر المساعد' },
        ai_system_rules: { type: Type.STRING, description: 'القواعد والتعليمات الموجهة للمساعد الذكي' },
        maintenance_mode: { type: Type.BOOLEAN, description: 'تفعيل أو إيقاف وضع الصيانة' },
      },
    },
  },
  {
    name: 'create_student',
    description: 'إضافة حساب طالب جديد وتفعيله فوراً في المنصة.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        fullName: { type: Type.STRING, description: 'الاسم الكامل للطالب' },
        phone: { type: Type.STRING, description: 'رقم هاتف الطالب أو ولي الأمر' },
        password: { type: Type.STRING, description: 'كلمة المرور (6 أحرف على الأقل)' },
        age: { type: Type.INTEGER, description: 'عمر الطالب' },
        isKhatem: { type: Type.BOOLEAN, description: 'هل الطالب خاتم للقرآن الكريم (ماضي فقط) أم غير خاتم' },
        groupNameOrId: { type: Type.STRING, description: 'اسم الحلقة أو رقمها (اختياري)' },
      },
      required: ['fullName', 'phone', 'password'],
    },
  },
  {
    name: 'update_student',
    description: 'تعديل بيانات طالب أو تفعيله أو إيقافه أو تغيير حالته (خاتم/غير خاتم) أو نقله لحلقة أخرى.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        studentIdentifier: { type: Type.STRING, description: 'اسم الطالب أو كوده (STD-...) أو معرفه الرقمي' },
        fullName: { type: Type.STRING },
        phone: { type: Type.STRING },
        age: { type: Type.INTEGER },
        status: { type: Type.STRING, description: 'active أو suspended' },
        isKhatem: { type: Type.BOOLEAN },
        mustAttend: { type: Type.BOOLEAN },
        groupNameOrId: { type: Type.STRING, description: 'اسم الحلقة أو رقمها، أو none لإزالة الحلقة' },
      },
      required: ['studentIdentifier'],
    },
  },
  {
    name: 'delete_student',
    description: 'حذف حساب طالب نهائياً من المنصة بأمر الشيخ.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        studentIdentifier: { type: Type.STRING, description: 'اسم الطالب أو كوده أو معرفه' },
      },
      required: ['studentIdentifier'],
    },
  },
  {
    name: 'adjust_student_points',
    description: 'إضافة أو خصم نقاط لطالب معين مع تسجيل السبب في دفتر النقاط.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        studentIdentifier: { type: Type.STRING, description: 'اسم الطالب أو كوده أو معرفه' },
        amount: { type: Type.INTEGER, description: 'عدد النقاط (موجب للإضافة، سالب للخصم)' },
        reason: { type: Type.STRING, description: 'سبب التعديل' },
        category: { type: Type.STRING, description: 'reward أو admin_adjustment أو memorization أو repetition_deduction' },
        walletScope: { type: Type.STRING, description: 'both (الافتراضي: الليدر بورد والجوائز) أو rewards_only (الجوائز فقط) أو leaderboard_only (الليدر بورد فقط)' },
      },
      required: ['studentIdentifier', 'amount', 'reason'],
    },
  },
  {
    name: 'mark_student_attendance',
    description: 'تسجيل أو تصحيح حضور أو غياب أو عذر لطالب (الغياب يخصم 20 نقطة تلقائياً والحضور/بعذر يستردها إن كان مخصوماً).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        studentIdentifier: { type: Type.STRING, description: 'اسم الطالب أو كوده أو معرفه' },
        status: { type: Type.STRING, description: 'present أو absent أو excused' },
        attendanceDate: { type: Type.STRING, description: 'التاريخ YYYY-MM-DD (افتراضياً اليوم الدراسي الحالي)' },
        reason: { type: Type.STRING, description: 'ملاحظة أو سبب (اختياري)' },
      },
      required: ['studentIdentifier', 'status'],
    },
  },
  {
    name: 'assign_student_wird',
    description: 'تحديد ماضي أو لوح جديد لطالب للتسميع (الطالب الخاتم ماضي فقط).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        studentIdentifier: { type: Type.STRING, description: 'اسم الطالب أو كوده أو معرفه' },
        wirdType: { type: Type.STRING, description: 'madi للماضي أو lawh للوح' },
        contentTitle: { type: Type.STRING, description: 'مقدار الماضي أو اللوح (مثال: سورة يس كاملة أو البقرة 1-50)' },
        notes: { type: Type.STRING, description: 'ملاحظات (اختياري)' },
        targetDate: { type: Type.STRING, description: 'موعد التسميع YYYY-MM-DD (افتراضياً غداً)' },
      },
      required: ['studentIdentifier', 'wirdType', 'contentTitle'],
    },
  },
  {
    name: 'grade_student_wird',
    description: 'رصد درجة ورد معلق لطالب (10 أو 9 أو 8 أو 7 أو إعادة).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        studentIdentifier: { type: Type.STRING, description: 'اسم الطالب أو كوده أو معرفه' },
        wirdType: { type: Type.STRING, description: 'madi أو lawh (اختياري لتصفية أحدث ورد معلق)' },
        wirdId: { type: Type.INTEGER, description: 'معرف الورد إن كان معروفاً' },
        grade: { type: Type.STRING, description: '10 أو 9 أو 8 أو 7 أو إعادة' },
      },
      required: ['studentIdentifier', 'grade'],
    },
  },
  {
    name: 'create_teacher',
    description: 'إضافة حساب معلم جديد في المنصة.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        fullName: { type: Type.STRING, description: 'اسم المعلم الكامل' },
        phone: { type: Type.STRING, description: 'رقم الهاتف' },
        password: { type: Type.STRING, description: 'كلمة المرور (6 أحرف على الأقل)' },
        specialization: { type: Type.STRING, description: 'التخصص أو الإجازة' },
        experienceYears: { type: Type.INTEGER, description: 'سنوات الخبرة' },
        activateImmediately: { type: Type.BOOLEAN, description: 'تفعيل المعلم فوراً أم جعله بانتظار الموافقة' },
      },
      required: ['fullName', 'phone', 'password'],
    },
  },
  {
    name: 'update_teacher',
    description: 'اعتماد معلم معلق أو إيقافه أو تفعيله أو تعديل بياناته وتخصصه.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        teacherIdentifier: { type: Type.STRING, description: 'اسم المعلم أو اسم المستخدم (tch_...) أو معرفه، أو all_pending لاعتماد كل المعلقين' },
        status: { type: Type.STRING, description: 'active أو pending أو suspended' },
        fullName: { type: Type.STRING },
        phone: { type: Type.STRING },
        specialization: { type: Type.STRING },
      },
      required: ['teacherIdentifier'],
    },
  },
  {
    name: 'delete_teacher',
    description: 'حذف حساب معلم من المنصة بأمر الشيخ.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        teacherIdentifier: { type: Type.STRING, description: 'اسم المعلم أو اسم المستخدم أو معرفه' },
      },
      required: ['teacherIdentifier'],
    },
  },
  {
    name: 'manage_group',
    description: 'إنشاء أو تعديل أو حذف حلقة قرآنية وتعيين معلم لها.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: 'create أو update أو delete' },
        groupIdentifier: { type: Type.STRING, description: 'اسم الحلقة الحالية أو رقمها (عند التعديل أو الحذف)' },
        name: { type: Type.STRING, description: 'اسم الحلقة' },
        teacherIdentifier: { type: Type.STRING, description: 'اسم المعلم أو معرفه (اختياري)' },
        scheduleDays: { type: Type.STRING, description: 'أيام الحلقة مثال: السبت,الإثنين,الأربعاء' },
        dailyTargetPages: { type: Type.NUMBER, description: 'عدد الصفحات اليومي المستهدف' },
      },
      required: ['action'],
    },
  },
  {
    name: 'manage_holiday',
    description: 'إضافة أو حذف عطلة رسمية.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: 'add أو delete' },
        holidayDate: { type: Type.STRING, description: 'YYYY-MM-DD' },
        title: { type: Type.STRING, description: 'مسمى العطلة' },
      },
      required: ['action', 'holidayDate'],
    },
  },
  {
    name: 'send_notification',
    description: 'إرسال إشعار فوري للطلاب أو المعلمين أو طالب محدد.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        targetType: { type: Type.STRING, description: 'students أو teachers أو student' },
        studentIdentifier: { type: Type.STRING, description: 'مطلوب إذا كان targetType هو student' },
        title: { type: Type.STRING, description: 'عنوان الإشعار' },
        body: { type: Type.STRING, description: 'نص الإشعار' },
      },
      required: ['targetType', 'title', 'body'],
    },
  },
  {
    name: 'send_parent_whatsapp_message',
    description:
      'إرسال رسالة واتساب منسقة إلى أولياء الأمور (أرقام الأب والأم المسجلة مع منع التكرار للإخوة): إما لجميع أولياء أمور الطلاب النشطين (all_parents)، أو لأولياء أمور حلقة معينة (group_parents)، أو لولي أمر طالب محدد (student_parent).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        targetType: {
          type: Type.STRING,
          description: 'all_parents (كل أولياء الأمور) أو group_parents (حلقة محددة) أو student_parent (ولي أمر طالب محدد)',
        },
        studentIdentifier: {
          type: Type.STRING,
          description: 'اسم الطالب أو كوده أو اسم المستخدم — مطلوب إذا كان targetType هو student_parent',
        },
        groupName: {
          type: Type.STRING,
          description: 'اسم الحلقة — مطلوب إذا كان targetType هو group_parents',
        },
        message: {
          type: Type.STRING,
          description:
            'متن رسالة الواتساب المنسق بطريقة جميلة ومهذبة باللغة العربية (يدعم تنسيق واتساب مثل *عريض*). سيقوم النظام تلقائياً بتخصيص التحية في بداية كل رسالة باسم كل ولي أمر وأسماء جميع أبنائه، ودمج الإخوة المشتركين في نفس الرقم برسالة واحدة.',
        },
      },
      required: ['targetType', 'message'],
    },
  },
  {
    name: 'send_whatsapp_group_message',
    description:
      'تجهيز وإرسال رسالة واتساب منسقة إلى جروب الواتساب الرئيسي للمنصة (المضبوط في إعدادات الواتساب). ستُعرض معاينة قابلة للتعديل والتأكيد قبل الإرسال الفعلي.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        message: {
          type: Type.STRING,
          description: 'نص رسالة الواتساب المنسق لإرساله إلى جروب الواتساب الرئيسي للمنصة.',
        },
      },
      required: ['message'],
    },
  },
  {
    name: 'manage_rewards_and_challenges',
    description:
      'إدارة الجوائز والتحديات والسحب والفائزين: عرض التحديات والجوائز (list)، إنشاء تحدي جديد (create_challenge)، إضافة جائزة لتحدي (add_reward)، نشر تحدي للطلاب (publish_challenge)، إنهاء التحدي الحالي وإجراء السحب (end_challenge)، نشر الفائزين (publish_winners).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: 'list | create_challenge | add_reward | publish_challenge | end_challenge | publish_winners',
        },
        challengeId: { type: Type.NUMBER, description: 'معرف التحدي (اختياري؛ يستخدم التحدي النشط أو الأحدث إن لم يُذكر)' },
        title: { type: Type.STRING, description: 'عنوان التحدي أو اسم الجائزة' },
        description: { type: Type.STRING, description: 'وصف الجائزة' },
        pointsCost: { type: Type.NUMBER, description: 'تكلفة الفرصة بالنقاط للجائزة' },
        stock: { type: Type.NUMBER, description: 'عدد الفائزين/النسخ المتاحة للجائزة' },
        durationDays: { type: Type.NUMBER, description: 'مدة التحدي بالأيام' },
        durationHours: { type: Type.NUMBER, description: 'ساعات إضافية لمدة التحدي' },
      },
      required: ['action'],
    },
  },
];

const SEND_PARENT_WHATSAPP_TOOL: FunctionDeclaration = SHEIKH_TOOL_DECLARATIONS.find(
  (t) => t.name === 'send_parent_whatsapp_message'
)!;
const SEND_WHATSAPP_GROUP_TOOL: FunctionDeclaration = SHEIKH_TOOL_DECLARATIONS.find(
  (t) => t.name === 'send_whatsapp_group_message'
)!;

async function executeSheikhTool(
  toolName: string,
  args: Record<string, unknown>,
  actor: {
    role: 'sheikh' | 'team';
    userId?: number | null;
    label: string;
    allowPointsModification?: boolean;
    confirmWhatsappDispatch?: boolean;
  }
): Promise<{
  result: Record<string, unknown>;
  actionLog: ExecutedAIAction;
  pendingWhatsapp?: PendingWhatsappAction | null;
}> {
  const now = new Date().toISOString();
  const todayAcademy = getAcademyDateString();

  try {
    if (
      actor.role === 'team' &&
      !actor.allowPointsModification &&
      (toolName === 'adjust_student_points' || toolName === 'mark_student_attendance')
    ) {
      throw new Error('صلاحية تعديل النقاط أو الحضور عبر المساعد معطلة لفريق العمل في الإعدادات.');
    }
    switch (toolName) {
      case 'get_platform_snapshot': {
        const [settings, students, teachers, groups, holidays, pendingWirds] = await Promise.all([
          db.get(
            `SELECT academy_name, daily_memorization_points, repetition_deduction_points,
                    absence_deduction_points, student_registration_open, teacher_registration_open,
                    ai_enabled, ai_allow_points_modification, ai_allow_admin_operations, maintenance_mode
             FROM platform_settings WHERE id = 1`
          ),
          db.all(
            `SELECT u.id, u.student_code, u.full_name, u.status, u.is_khatem,
                    g.name as group_name,
                    COALESCE((SELECT SUM(CASE WHEN COALESCE(pt.wallet_scope, 'both') IN ('both', 'leaderboard_only') THEN pt.amount ELSE 0 END) FROM points_transactions pt WHERE pt.student_id = u.id), 0) as points_balance,
                    (SELECT status FROM attendance_records ar WHERE ar.student_id = u.id AND ar.attendance_date = ? LIMIT 1) as today_attendance
             FROM users u
             LEFT JOIN groups g ON g.id = u.group_id
             WHERE u.role = 'student'
             ORDER BY u.id DESC
             LIMIT 60`,
            todayAcademy
          ),
          db.all(
            `SELECT id, full_name, username, status, specialization
             FROM users WHERE role = 'teacher' ORDER BY id DESC LIMIT 40`
          ),
          db.all(
            `SELECT g.id, g.name, t.full_name as teacher_name, g.schedule_days, g.daily_target_pages
             FROM groups g LEFT JOIN users t ON t.id = g.teacher_id ORDER BY g.id ASC`
          ),
          db.all('SELECT holiday_date, title FROM official_holidays ORDER BY holiday_date DESC LIMIT 12'),
          args.includePendingWirds
            ? db.all(
                `SELECT w.id, w.student_id, u.full_name as student_name, w.wird_type, w.content_title, w.target_date
                 FROM student_wirds w JOIN users u ON u.id = w.student_id
                 WHERE w.status = 'pending' ORDER BY w.target_date ASC LIMIT 40`
              )
            : Promise.resolve([]),
        ]);

        return {
          result: { todayAcademy, settings, students, teachers, groups, holidays, pendingWirds },
          actionLog: { tool: toolName, label: 'قراءة حالة المنصة', ok: true, summary: 'تم جلب أحدث بيانات المنصة والطلاب والمعلمين' },
        };
      }

      case 'update_platform_settings': {
        const current = (await db.get<Record<string, unknown>>('SELECT * FROM platform_settings WHERE id = 1')) || {};
        const toIntFlag = (val: unknown, fallback: unknown) =>
          val === undefined ? Number(fallback ?? 0) : val ? 1 : 0;

        await db.run(
          `UPDATE platform_settings SET
            academy_name = ?,
            daily_memorization_points = ?,
            repetition_deduction_points = ?,
            absence_deduction_points = ?,
            student_registration_open = ?,
            teacher_registration_open = ?,
            ai_enabled = ?,
            ai_allow_points_modification = ?,
            ai_allow_admin_operations = ?,
            ai_system_rules = ?,
            maintenance_mode = ?,
            updated_at = ?
          WHERE id = 1`,
          typeof args.academy_name === 'string' && args.academy_name.trim()
            ? args.academy_name.trim()
            : current.academy_name,
          args.daily_memorization_points !== undefined
            ? Number(args.daily_memorization_points)
            : Number(current.daily_memorization_points ?? 15),
          args.repetition_deduction_points !== undefined
            ? Number(args.repetition_deduction_points)
            : Number(current.repetition_deduction_points ?? 5),
          args.absence_deduction_points !== undefined
            ? Number(args.absence_deduction_points)
            : Number(current.absence_deduction_points ?? 20),
          toIntFlag(args.student_registration_open, current.student_registration_open),
          toIntFlag(args.teacher_registration_open, current.teacher_registration_open),
          toIntFlag(args.ai_enabled, current.ai_enabled),
          toIntFlag(args.ai_allow_points_modification, current.ai_allow_points_modification),
          toIntFlag(args.ai_allow_admin_operations, current.ai_allow_admin_operations),
          typeof args.ai_system_rules === 'string' && args.ai_system_rules.trim()
            ? args.ai_system_rules.trim()
            : current.ai_system_rules,
          toIntFlag(args.maintenance_mode, current.maintenance_mode),
          now
        );

        await logAudit({
          actorType: 'ai',
          actorId: actor.userId ?? null,
          actorLabel: `${actor.label} (أمر للذكاء الاصطناعي)`,
          action: 'ai_updated_platform_settings',
          targetType: 'platform_settings',
          targetId: 1,
          details: JSON.stringify(args),
        });

        const updated = await db.get('SELECT * FROM platform_settings WHERE id = 1');
        return {
          result: { ok: true, settings: updated },
          actionLog: { tool: toolName, label: 'تحديث إعدادات المنصة', ok: true, summary: 'تم تحديث إعدادات المنصة بأمر الشيخ' },
        };
      }

      case 'create_student': {
        const fullName = typeof args.fullName === 'string' ? args.fullName.trim() : '';
        const phone = normalizePhone(String(args.phone || ''));
        const password = typeof args.password === 'string' ? args.password : '';
        if (fullName.length < 3 || phone.length < 7 || password.length < 6) {
          throw new Error('بيانات إنشاء الطالب غير مكتملة (الاسم 3+ أحرف، الهاتف 7+ أرقام، كلمة المرور 6+ أحرف).');
        }
        const group = args.groupNameOrId ? await resolveGroup(String(args.groupNameOrId)) : null;
        const isKhatem = Boolean(args.isKhatem);
        const username = await generateUniqueUsername('std');
        const studentCode = await generateUniqueStudentCode();

        const info = await db.run(
          `INSERT INTO users (
            student_code, role, full_name, phone, username, password_hash, status,
            age, memorization_level, is_khatem, group_id, must_attend, created_at, updated_at
          ) VALUES (?, 'student', ?, ?, ?, ?, 'active', ?, ?, ?, ?, 1, ?, ?)`,
          studentCode,
          fullName,
          phone,
          username,
          hashSecret(password),
          Number(args.age) || 12,
          isKhatem ? 'خاتم للقرآن الكريم' : 'غير خاتم',
          isKhatem ? 1 : 0,
          group ? group.id : null,
          now,
          now
        );

        await logAudit({
          actorType: 'ai',
          actorId: actor.userId ?? null,
          actorLabel: `${actor.label} (أمر للذكاء الاصطناعي)`,
          action: 'ai_created_student',
          targetType: 'student',
          targetId: Number(info.lastInsertRowid),
          details: `${fullName} (${studentCode} · ${username})`,
        });

        return {
          result: { ok: true, id: Number(info.lastInsertRowid), fullName, studentCode, username },
          actionLog: { tool: toolName, label: 'إضافة طالب جديد', ok: true, summary: `تم إضافة الطالب ${fullName} (${studentCode})` },
        };
      }

      case 'update_student': {
        const student = await resolveStudent(String(args.studentIdentifier || ''));
        if (!student) throw new Error('لم يتم العثور على الطالب المطلوب.');

        if (typeof args.status === 'string' && ['active', 'suspended'].includes(args.status)) {
          await db.run('UPDATE users SET status = ?, updated_at = ? WHERE id = ?', args.status, now, student.id);
        }
        if (typeof args.fullName === 'string' && args.fullName.trim().length >= 3) {
          await db.run('UPDATE users SET full_name = ?, updated_at = ? WHERE id = ?', args.fullName.trim(), now, student.id);
        }
        if (typeof args.phone === 'string' && normalizePhone(args.phone).length >= 7) {
          await db.run('UPDATE users SET phone = ?, updated_at = ? WHERE id = ?', normalizePhone(args.phone), now, student.id);
        }
        if (args.age !== undefined && Number(args.age) >= 4) {
          await db.run('UPDATE users SET age = ?, updated_at = ? WHERE id = ?', Number(args.age), now, student.id);
        }
        if (typeof args.isKhatem === 'boolean') {
          await db.run(
            'UPDATE users SET is_khatem = ?, memorization_level = ?, updated_at = ? WHERE id = ?',
            args.isKhatem ? 1 : 0,
            args.isKhatem ? 'خاتم للقرآن الكريم' : 'غير خاتم',
            now,
            student.id
          );
        }
        if (typeof args.mustAttend === 'boolean') {
          await db.run('UPDATE users SET must_attend = ?, updated_at = ? WHERE id = ?', args.mustAttend ? 1 : 0, now, student.id);
        }
        if (args.groupNameOrId !== undefined) {
          if (args.groupNameOrId === 'none' || args.groupNameOrId === '') {
            await db.run('UPDATE users SET group_id = NULL, updated_at = ? WHERE id = ?', now, student.id);
          } else {
            const grp = await resolveGroup(String(args.groupNameOrId));
            if (!grp) throw new Error('الحلقة المطلوبة غير موجودة.');
            await db.run('UPDATE users SET group_id = ?, updated_at = ? WHERE id = ?', grp.id, now, student.id);
          }
        }

        await logAudit({
          actorType: 'ai',
          actorId: actor.userId ?? null,
          actorLabel: `${actor.label} (أمر للذكاء الاصطناعي)`,
          action: 'ai_updated_student',
          targetType: 'student',
          targetId: student.id,
          details: `${student.full_name}: ${JSON.stringify(args)}`,
        });

        return {
          result: { ok: true, studentId: student.id, fullName: student.full_name },
          actionLog: { tool: toolName, label: 'تحديث بيانات طالب', ok: true, summary: `تم تحديث بيانات الطالب ${student.full_name}` },
        };
      }

      case 'delete_student': {
        const student = await resolveStudent(String(args.studentIdentifier || ''));
        if (!student) throw new Error('لم يتم العثور على الطالب المطلوب.');
        await db.run('DELETE FROM absence_deduction_transactions WHERE student_id = ?', student.id);
        await db.run('DELETE FROM user_sessions WHERE user_id = ?', student.id);
        await db.run('DELETE FROM student_device_accounts WHERE student_id = ?', student.id);
        await db.run('DELETE FROM account_impersonation_sessions WHERE student_id = ?', student.id);
        await db.run('DELETE FROM users WHERE id = ?', student.id);
        await logAudit({
          actorType: 'ai',
          actorId: actor.userId ?? null,
          actorLabel: `${actor.label} (أمر للذكاء الاصطناعي)`,
          action: 'ai_deleted_student',
          targetType: 'student',
          targetId: student.id,
          details: `حذف الطالب: ${student.full_name}`,
        });
        return {
          result: { ok: true, deletedName: student.full_name },
          actionLog: { tool: toolName, label: 'حذف طالب', ok: true, summary: `تم حذف حساب الطالب ${student.full_name}` },
        };
      }

      case 'adjust_student_points': {
        const student = await resolveStudent(String(args.studentIdentifier || ''));
        if (!student) throw new Error('لم يتم العثور على الطالب المطلوب.');
        const amount = Number(args.amount);
        const reason = typeof args.reason === 'string' && args.reason.trim() ? args.reason.trim() : 'تعديل نقاط بأمر الشيخ';
        if (!Number.isInteger(amount) || amount === 0) throw new Error('قيمة النقاط يجب أن تكون رقماً صحيحاً غير صفري.');
        const allowedCats = ['reward', 'admin_adjustment', 'memorization', 'repetition_deduction'];
        const cat = allowedCats.includes(String(args.category)) ? String(args.category) : 'admin_adjustment';
        const allowedScopes = ['both', 'rewards_only', 'leaderboard_only'];
        const scope = allowedScopes.includes(String(args.walletScope)) ? String(args.walletScope) : 'both';

        await db.run(
          `INSERT INTO points_transactions (
            student_id, category, wallet_scope, amount, attendance_date, reference_id, reason,
            created_by_role, created_by_id, created_by_label, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'sheikh', ?, ?, ?)`,
          student.id,
          cat,
          scope,
          amount,
          todayAcademy,
          `ai:${student.id}:${Date.now()}:${crypto.randomInt(1000, 9999)}`,
          reason,
          actor.userId ?? null,
          `${actor.label} (عبر المساعد الذكي)`,
          now
        );

        await createNotification({
          userId: student.id,
          title: amount > 0 ? `إضافة ${amount} نقطة` : `خصم ${Math.abs(amount)} نقطة`,
          body: reason,
          type: amount > 0 ? 'success' : 'warning',
        });

        await logAudit({
          actorType: 'ai',
          actorId: actor.userId ?? null,
          actorLabel: `${actor.label} (أمر للذكاء الاصطناعي)`,
          action: 'ai_adjusted_points',
          targetType: 'student',
          targetId: student.id,
          details: `${student.full_name}: ${amount > 0 ? '+' : ''}${amount} (${reason})`,
        });

        return {
          result: { ok: true, studentName: student.full_name, amount, reason },
          actionLog: {
            tool: toolName,
            label: 'تعديل نقاط طالب',
            ok: true,
            summary: `${amount > 0 ? '+' : ''}${amount} نقطة للطالب ${student.full_name}`,
          },
        };
      }

      case 'mark_student_attendance': {
        const student = await resolveStudent(String(args.studentIdentifier || ''));
        if (!student) throw new Error('لم يتم العثور على الطالب المطلوب.');
        const status = String(args.status) as 'present' | 'absent' | 'excused';
        if (!['present', 'absent', 'excused'].includes(status)) throw new Error('الحالة غير صالحة.');
        const dateStr =
          typeof args.attendanceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.attendanceDate)
            ? args.attendanceDate
            : todayAcademy;
        const result = await markStudentAttendance({
          studentId: student.id,
          attendanceDate: dateStr,
          status,
          reason: typeof args.reason === 'string' ? args.reason.trim() : 'بأمر الشيخ عبر المساعد الذكي',
          recordedByRole: actor.role,
          recordedById: actor.userId ?? null,
          recordedByLabel: `${actor.label} (بالمساعد الذكي)`,
        });
        const statusAr = status === 'present' ? 'حاضر' : status === 'absent' ? 'غائب' : 'بعذر';
        return {
          result: { ok: true, studentName: student.full_name, date: dateStr, ...result },
          actionLog: { tool: toolName, label: 'تسجيل الحضور والغياب', ok: true, summary: `${student.full_name}: ${statusAr} (${dateStr})` },
        };
      }

      case 'assign_student_wird': {
        const student = await resolveStudent(String(args.studentIdentifier || ''));
        if (!student) throw new Error('لم يتم العثور على الطالب المطلوب.');
        const wirdType = args.wirdType === 'lawh' ? 'lawh' : 'madi';
        if (student.is_khatem && wirdType === 'lawh') {
          throw new Error('الطالب خاتم للقرآن الكريم ويُضاف له (ماضي) فقط.');
        }
        const contentTitle = typeof args.contentTitle === 'string' ? args.contentTitle.trim() : '';
        if (!contentTitle) throw new Error('يرجى تحديد مقدار الماضي أو اللوح.');
        const targetDate =
          typeof args.targetDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.targetDate)
            ? args.targetDate
            : addDaysToDateStr(todayAcademy, 1);

        const info = await db.run(
          `INSERT INTO student_wirds (
            student_id, wird_type, content_title, notes, target_date, status,
            is_repeat_carryover, parent_wird_id, next_assigned,
            assigned_by_role, assigned_by_id, assigned_by_label, created_at
          ) VALUES (?, ?, ?, ?, ?, 'pending', 0, NULL, 0, ?, ?, ?, ?)`,
          student.id,
          wirdType,
          contentTitle,
          typeof args.notes === 'string' ? args.notes.trim() || null : null,
          targetDate,
          actor.role,
          actor.userId ?? null,
          `${actor.label} (بالمساعد الذكي)`,
          now
        );

        const typeAr = wirdType === 'madi' ? 'ماضي' : 'لوح';
        await createNotification({
          userId: student.id,
          title: 'تم تحديد حفظك الجديد للتسميع',
          body: `${typeAr}: ${contentTitle}`,
          type: 'info',
        });

        await logAudit({
          actorType: 'ai',
          actorId: actor.userId ?? null,
          actorLabel: `${actor.label} (أمر للذكاء الاصطناعي)`,
          action: 'ai_assigned_wird',
          targetType: 'student',
          targetId: student.id,
          details: `${student.full_name}: ${typeAr} - ${contentTitle}`,
        });

        return {
          result: { ok: true, id: Number(info.lastInsertRowid), studentName: student.full_name, wirdType, contentTitle, targetDate },
          actionLog: { tool: toolName, label: 'تحديد ماضي/لوح', ok: true, summary: `${typeAr} للطالب ${student.full_name}: ${contentTitle}` },
        };
      }

      case 'grade_student_wird': {
        const student = await resolveStudent(String(args.studentIdentifier || ''));
        if (!student) throw new Error('لم يتم العثور على الطالب المطلوب.');
        const rawGrade = String(args.grade || '').trim();

        const allStudentWirds = await db.all<{
          id: number;
          student_id: number;
          wird_type: 'madi' | 'lawh';
          content_title: string;
          notes: string | null;
          target_date: string;
          status: string;
          parent_wird_id: number | null;
          graded_at: string | null;
          created_at: string | null;
          session_wird_count: number | null;
        }>(
          'SELECT id, student_id, wird_type, content_title, notes, target_date, status, parent_wird_id, graded_at, created_at, session_wird_count FROM student_wirds WHERE student_id = ? ORDER BY target_date ASC, id ASC',
          student.id
        );

        const lockCheck = partitionStudentWirds(allStudentWirds, todayAcademy);

        let wird: (typeof allStudentWirds)[number] | undefined;
        if (args.wirdId) {
          wird = allStudentWirds.find((w) => w.id === Number(args.wirdId));
        } else if (args.wirdType === 'madi' || args.wirdType === 'lawh') {
          wird = lockCheck.currentSessionPending.find((w) => w.wird_type === args.wirdType);
          if (!wird) {
            const lockedMatch = lockCheck.nextSessionPending.find((w) => w.wird_type === args.wirdType);
            if (lockedMatch) {
              const unlockAt = lockCheck.unlockAtByWirdId[lockedMatch.id];
              throw new Error(
                `هذا الورد محدد لليوم التالي وسيظهر لتعليم الدرجة بعد ${formatRemainingHoursMinutesAr(Math.max(0, (unlockAt || Date.now()) - Date.now()))}.`
              );
            }
          }
        } else {
          wird = lockCheck.currentSessionPending[0];
          if (!wird && lockCheck.nextSessionPending.length > 0) {
            const firstLocked = lockCheck.nextSessionPending[0];
            const unlockAt = lockCheck.unlockAtByWirdId[firstLocked.id];
            throw new Error(
              `أوراد الطالب الحالية محددة لليوم التالي وستظهر لتعليم الدرجة بعد ${formatRemainingHoursMinutesAr(Math.max(0, (unlockAt || Date.now()) - Date.now()))}.`
            );
          }
        }
        if (!wird || wird.status === 'graded') {
          throw new Error('لا يوجد ورد معلق متاح للتقييم حالياً لهذا الطالب.');
        }

        const lockedUnlockAt = lockCheck.unlockAtByWirdId[wird.id];
        if (lockedUnlockAt && lockedUnlockAt > Date.now()) {
          throw new Error(
            `الورد «${wird.content_title}» محدد لليوم التالي وسيظهر لتعليم الدرجة بعد ${formatRemainingHoursMinutesAr(lockedUnlockAt - Date.now())}.`
          );
        }

        const partitioned = partitionStudentWirds(allStudentWirds, todayAcademy, new Set([wird.id]));
        const evaluated = evaluateWirdSession([{ wirdId: wird.id, grade: rawGrade }], Math.max(1, partitioned.sessionTotalWirds));
        const ev = evaluated.items[0];
        const isRepeat = ev.isRepeat;
        const normalized = ev.grade;
        const numericScore = ev.numericScore;
        const earnedPoints = ev.points;
        const nextTargetDate = addDaysToDateStr(wird.target_date >= todayAcademy ? wird.target_date : todayAcademy, 1);
        const typeLabel = wird.wird_type === 'madi' ? 'الماضي' : 'اللوح';

        await db.transaction(async (tx) => {
          await tx.run(
            `UPDATE student_wirds
             SET status = 'graded', grade = ?, numeric_score = ?, unit_points = ?, points_awarded = ?,
                 session_wird_count = ?, next_assigned = ?,
                 graded_by_role = ?, graded_by_id = ?, graded_by_label = ?, graded_at = ?
             WHERE id = ?`,
            normalized,
            numericScore,
            ev.unitPoints,
            earnedPoints,
            evaluated.totalWirdsInSession,
            isRepeat ? 1 : 0,
            actor.role,
            actor.userId ?? null,
            `${actor.label} (بالمساعد الذكي)`,
            now,
            wird!.id
          );

          for (const rem of partitioned.currentSessionPending) {
            if (rem.id !== wird!.id) {
              await tx.run(
                "UPDATE student_wirds SET session_wird_count = ? WHERE id = ? AND status = 'pending'",
                evaluated.totalWirdsInSession,
                rem.id
              );
            }
          }

          if (isRepeat) {
            await tx.run(
              `INSERT INTO student_wirds (
                student_id, wird_type, content_title, notes, target_date, status,
                is_repeat_carryover, parent_wird_id, next_assigned,
                assigned_by_role, assigned_by_id, assigned_by_label, created_at
              ) VALUES (?, ?, ?, ?, ?, 'pending', 1, ?, 0, ?, ?, ?, ?)`,
              student.id,
              wird!.wird_type,
              wird!.content_title,
              wird!.notes,
              nextTargetDate,
              wird!.id,
              actor.role,
              actor.userId ?? null,
              `${actor.label} (بالمساعد الذكي)`,
              now
            );
          } else {
            await tx.run(
              `INSERT INTO memorization_records (
                student_id, group_id, surah_name, ayah_from, ayah_to, pages_count, grade, score,
                repetition_count, notes, recorded_date, recorded_by_role, recorded_by_id, recorded_by_label, created_at
              ) VALUES (?, ?, ?, 1, 1, 1, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
              student.id,
              student.group_id,
              `${typeLabel}: ${wird!.content_title}`,
              `${numericScore}/10`,
              numericScore * 10,
              wird!.notes || '',
              todayAcademy,
              actor.role,
              actor.userId ?? null,
              `${actor.label} (بالمساعد الذكي)`,
              now
            );
          }

          if (earnedPoints !== 0) {
            const category = earnedPoints > 0 ? 'memorization' : 'repetition_deduction';
            await tx.run(
              `INSERT INTO points_transactions (
                student_id, category, amount, attendance_date, reference_id, reason,
                created_by_role, created_by_id, created_by_label, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              student.id,
              category,
              earnedPoints,
              todayAcademy,
              `wird:${wird!.id}`,
              `تسميع ${typeLabel} (${wird!.content_title}) — ${isRepeat ? 'إعادة' : `الدرجة ${numericScore}/10`} (${evaluated.totalWirdsInSession} أوراد · قيمة الورد ${ev.unitPoints})`,
              actor.role,
              actor.userId ?? null,
              `${actor.label} (بالمساعد الذكي)`,
              now
            );
          }
        });

        const signedPts = formatPointsSigned(earnedPoints);
        await createNotification({
          userId: student.id,
          title: isRepeat ? `إعادة تسميع ${typeLabel}` : `تقييم ${typeLabel}: ${numericScore}/10`,
          body: isRepeat
            ? `تم رصد (إعادة) في ${typeLabel} "${wird.content_title}" (${signedPts} نقطة) وترحيله لليوم التالي.`
            : `تقييم ${typeLabel} "${wird.content_title}": ${numericScore}/10 (${signedPts} نقطة من أصل ${ev.unitPoints}).`,
          type: isRepeat ? 'warning' : 'success',
        });

        await logAudit({
          actorType: 'ai',
          actorId: actor.userId ?? null,
          actorLabel: `${actor.label} (أمر للذكاء الاصطناعي)`,
          action: 'ai_graded_wird',
          targetType: 'student_wird',
          targetId: wird.id,
          details: `${student.full_name} — ${typeLabel}: ${normalized} (${signedPts} نقطة)`,
        });

        return {
          result: { ok: true, studentName: student.full_name, wirdTitle: wird.content_title, grade: normalized, pointsAwarded: earnedPoints },
          actionLog: { tool: toolName, label: 'رصد درجة التسميع', ok: true, summary: `${student.full_name} (${typeLabel}): ${normalized} (${signedPts})` },
        };
      }

      case 'create_teacher': {
        const fullName = typeof args.fullName === 'string' ? args.fullName.trim() : '';
        const phone = normalizePhone(String(args.phone || ''));
        const password = typeof args.password === 'string' ? args.password : '';
        if (fullName.length < 3 || phone.length < 7 || password.length < 6) {
          throw new Error('بيانات المعلم غير مكتملة.');
        }
        const username = await generateUniqueUsername('tch');
        const status = args.activateImmediately === false ? 'pending' : 'active';
        const info = await db.run(
          `INSERT INTO users (
            role, full_name, phone, username, password_hash, status,
            specialization, experience_years, created_at, updated_at
          ) VALUES ('teacher', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          fullName,
          phone,
          username,
          hashSecret(password),
          status,
          typeof args.specialization === 'string' && args.specialization.trim() ? args.specialization.trim() : 'تحفيظ وتجويد',
          Number(args.experienceYears) || 1,
          now,
          now
        );

        await logAudit({
          actorType: 'ai',
          actorId: actor.userId ?? null,
          actorLabel: `${actor.label} (أمر للذكاء الاصطناعي)`,
          action: 'ai_created_teacher',
          targetType: 'teacher',
          targetId: Number(info.lastInsertRowid),
          details: `${fullName} (${username})`,
        });

        return {
          result: { ok: true, id: Number(info.lastInsertRowid), fullName, username, status },
          actionLog: { tool: toolName, label: 'إضافة معلم', ok: true, summary: `تم إضافة المعلم ${fullName} (${username})` },
        };
      }

      case 'update_teacher': {
        const ident = String(args.teacherIdentifier || '').trim();
        if (ident === 'all_pending') {
          const info = await db.run(
            "UPDATE users SET status = 'active', updated_at = ? WHERE role = 'teacher' AND status = 'pending'",
            now
          );
          await logAudit({
            actorType: 'ai',
            actorId: actor.userId ?? null,
            actorLabel: `${actor.label} (أمر للذكاء الاصطناعي)`,
            action: 'ai_approved_all_pending_teachers',
            targetType: 'teacher',
            details: `عدد المعتمدين: ${info.changes}`,
          });
          return {
            result: { ok: true, approvedCount: info.changes },
            actionLog: { tool: toolName, label: 'اعتماد المعلمين', ok: true, summary: `تم اعتماد وتفعيل (${info.changes}) معلم معلق` },
          };
        }

        const teacher = await resolveTeacher(ident);
        if (!teacher) throw new Error('لم يتم العثور على المعلم المطلوب.');

        if (typeof args.status === 'string' && ['active', 'pending', 'suspended'].includes(args.status)) {
          await db.run('UPDATE users SET status = ?, updated_at = ? WHERE id = ?', args.status, now, teacher.id);
        }
        if (typeof args.fullName === 'string' && args.fullName.trim().length >= 3) {
          await db.run('UPDATE users SET full_name = ?, updated_at = ? WHERE id = ?', args.fullName.trim(), now, teacher.id);
        }
        if (typeof args.phone === 'string' && normalizePhone(args.phone).length >= 7) {
          await db.run('UPDATE users SET phone = ?, updated_at = ? WHERE id = ?', normalizePhone(args.phone), now, teacher.id);
        }
        if (typeof args.specialization === 'string' && args.specialization.trim()) {
          await db.run('UPDATE users SET specialization = ?, updated_at = ? WHERE id = ?', args.specialization.trim(), now, teacher.id);
        }

        await logAudit({
          actorType: 'ai',
          actorId: actor.userId ?? null,
          actorLabel: `${actor.label} (أمر للذكاء الاصطناعي)`,
          action: 'ai_updated_teacher',
          targetType: 'teacher',
          targetId: teacher.id,
          details: `${teacher.full_name}: ${JSON.stringify(args)}`,
        });

        return {
          result: { ok: true, teacherId: teacher.id, fullName: teacher.full_name },
          actionLog: { tool: toolName, label: 'تحديث بيانات معلم', ok: true, summary: `تم تحديث حالة/بيانات المعلم ${teacher.full_name}` },
        };
      }

      case 'delete_teacher': {
        const teacher = await resolveTeacher(String(args.teacherIdentifier || ''));
        if (!teacher) throw new Error('لم يتم العثور على المعلم المطلوب.');
        await db.run('DELETE FROM users WHERE id = ?', teacher.id);
        await logAudit({
          actorType: 'ai',
          actorId: actor.userId ?? null,
          actorLabel: `${actor.label} (أمر للذكاء الاصطناعي)`,
          action: 'ai_deleted_teacher',
          targetType: 'teacher',
          targetId: teacher.id,
          details: `حذف المعلم: ${teacher.full_name}`,
        });
        return {
          result: { ok: true, deletedName: teacher.full_name },
          actionLog: { tool: toolName, label: 'حذف معلم', ok: true, summary: `تم حذف المعلم ${teacher.full_name}` },
        };
      }

      case 'manage_group': {
        const action = String(args.action || 'create');
        if (action === 'create') {
          const name = typeof args.name === 'string' ? args.name.trim() : '';
          if (!name) throw new Error('يرجى تحديد اسم الحلقة.');
          const teacher = args.teacherIdentifier ? await resolveTeacher(String(args.teacherIdentifier)) : null;
          const info = await db.run(
            `INSERT INTO groups (name, teacher_id, schedule_days, description, daily_target_pages, created_at)
             VALUES (?, ?, ?, '', ?, ?)`,
            name,
            teacher ? teacher.id : null,
            typeof args.scheduleDays === 'string' && args.scheduleDays.trim() ? args.scheduleDays.trim() : 'السبت,الإثنين,الأربعاء',
            Number(args.dailyTargetPages) || 1,
            now
          );
          await logAudit({
            actorType: 'ai',
            actorId: actor.userId ?? null,
            actorLabel: `${actor.label} (أمر للذكاء الاصطناعي)`,
            action: 'ai_created_group',
            targetType: 'group',
            targetId: Number(info.lastInsertRowid),
            details: name,
          });
          return {
            result: { ok: true, id: Number(info.lastInsertRowid), name },
            actionLog: { tool: toolName, label: 'إنشاء حلقة', ok: true, summary: `تم إنشاء حلقة ${name}` },
          };
        }

        const grp = await resolveGroup(String(args.groupIdentifier || args.name || ''));
        if (!grp) throw new Error('لم يتم العثور على الحلقة.');

        if (action === 'delete') {
          await db.run('DELETE FROM groups WHERE id = ?', grp.id);
          return {
            result: { ok: true, deletedGroup: grp.name },
            actionLog: { tool: toolName, label: 'حذف حلقة', ok: true, summary: `تم حذف حلقة ${grp.name}` },
          };
        }

        if (typeof args.name === 'string' && args.name.trim()) {
          await db.run('UPDATE groups SET name = ? WHERE id = ?', args.name.trim(), grp.id);
        }
        if (args.teacherIdentifier) {
          const teacher = await resolveTeacher(String(args.teacherIdentifier));
          if (!teacher) throw new Error('المعلم المحدد غير موجود.');
          await db.run('UPDATE groups SET teacher_id = ? WHERE id = ?', teacher.id, grp.id);
        }
        if (typeof args.scheduleDays === 'string' && args.scheduleDays.trim()) {
          await db.run('UPDATE groups SET schedule_days = ? WHERE id = ?', args.scheduleDays.trim(), grp.id);
        }
        if (args.dailyTargetPages !== undefined) {
          await db.run('UPDATE groups SET daily_target_pages = ? WHERE id = ?', Number(args.dailyTargetPages) || 1, grp.id);
        }
        return {
          result: { ok: true, groupId: grp.id, name: grp.name },
          actionLog: { tool: toolName, label: 'تحديث حلقة', ok: true, summary: `تم تحديث حلقة ${grp.name}` },
        };
      }

      case 'manage_holiday': {
        const action = String(args.action || 'add');
        const holidayDate = String(args.holidayDate || '').trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(holidayDate)) throw new Error('صيغة التاريخ يجب أن تكون YYYY-MM-DD.');
        if (action === 'delete') {
          await db.run('DELETE FROM official_holidays WHERE holiday_date = ?', holidayDate);
          return {
            result: { ok: true, holidayDate },
            actionLog: { tool: toolName, label: 'حذف عطلة رسمية', ok: true, summary: `تم حذف عطلة ${holidayDate}` },
          };
        }
        const title = typeof args.title === 'string' && args.title.trim() ? args.title.trim() : 'عطلة رسمية';
        await db.run('INSERT INTO official_holidays (holiday_date, title, created_at) VALUES (?, ?, ?)', holidayDate, title, now);
        return {
          result: { ok: true, holidayDate, title },
          actionLog: { tool: toolName, label: 'إضافة عطلة رسمية', ok: true, summary: `عطلة ${title} (${holidayDate})` },
        };
      }

      case 'send_notification': {
        const targetType = String(args.targetType || 'students');
        const title = typeof args.title === 'string' ? args.title.trim() : '';
        const body = typeof args.body === 'string' ? args.body.trim() : '';
        if (!title || !body) throw new Error('يرجى تحديد عنوان ونص الإشعار.');

        let recipients: Array<{ id: number; role: string }> = [];
        if (targetType === 'student') {
          const st = await resolveStudent(String(args.studentIdentifier || ''));
          if (!st) throw new Error('لم يتم العثور على الطالب المحدد.');
          recipients = [{ id: st.id, role: 'student' }];
        } else if (targetType === 'teachers') {
          recipients = await db.all<{ id: number; role: string }>(
            "SELECT id, role FROM users WHERE role = 'teacher' AND status = 'active'"
          );
        } else {
          recipients = await db.all<{ id: number; role: string }>(
            "SELECT id, role FROM users WHERE role = 'student' AND status = 'active'"
          );
        }

        for (const r of recipients) {
          await createNotification({ userId: r.id, targetRole: r.role, title, body, type: 'info' });
        }

        await logAudit({
          actorType: 'ai',
          actorId: actor.userId ?? null,
          actorLabel: `${actor.label} (أمر للذكاء الاصطناعي)`,
          action: 'ai_sent_notification',
          targetType,
          details: `${title} (${recipients.length})`,
        });

        return {
          result: { ok: true, count: recipients.length },
          actionLog: { tool: toolName, label: 'إرسال إشعار', ok: true, summary: `تم إرسال إشعار إلى ${recipients.length} مستخدم` },
        };
      }

      case 'send_parent_whatsapp_message': {
        const rawTarget = String(args.targetType || 'all_parents').trim().toLowerCase();
        const targetType: 'all_parents' | 'group_parents' | 'student_parent' =
          rawTarget === 'student_parent' || rawTarget === 'student'
            ? 'student_parent'
            : rawTarget === 'group_parents' || rawTarget === 'group'
            ? 'group_parents'
            : 'all_parents';
        const message = typeof args.message === 'string' ? args.message.trim() : '';
        if (!message) {
          throw new Error('نص رسالة الواتساب فارغ.');
        }
        if (message.length > 3500) {
          throw new Error('نص الرسالة طويل جداً (الحد الأقصى 3500 حرف).');
        }

        type ParentPhoneRow = {
          id: number;
          full_name: string;
          student_code: string;
          phone: string | null;
          mother_phone: string | null;
          parent_whatsapp: string | null;
        };

        let targetStudents: ParentPhoneRow[] = [];
        let recipientLabel = 'رسالة جماعية مخصصة لأولياء الأمور (المساعد الذكي)';

        if (targetType === 'student_parent') {
          const ident = String(args.studentIdentifier || '').trim();
          if (!ident) {
            throw new Error('يرجى تحديد اسم الطالب أو كوده لإرسال الرسالة لولي أمره.');
          }
          const st = await resolveStudent(ident);
          if (!st) {
            throw new Error(`لم يتم العثور على طالب مطابق لـ «${ident}».`);
          }
          const row = await db.get<ParentPhoneRow>(
            `SELECT id, full_name, student_code, phone, mother_phone, parent_whatsapp
             FROM users WHERE id = ? AND role = 'student'`,
            st.id
          );
          if (!row) {
            throw new Error('تعذر جلب بيانات ولي أمر الطالب.');
          }
          targetStudents = [row];
          recipientLabel = `رسالة مخصصة لولي أمر ${row.full_name} (المساعد الذكي)`;
        } else if (targetType === 'group_parents') {
          const gName = String(args.groupName || '').trim();
          if (!gName) {
            throw new Error('يرجى تحديد اسم الحلقة.');
          }
          const group = await db.get<{ id: number; name: string }>(
            'SELECT id, name FROM groups WHERE LOWER(name) = LOWER(?) OR name LIKE ? LIMIT 1',
            gName,
            `%${gName}%`
          );
          if (!group) {
            throw new Error(`لم يتم العثور على حلقة باسم «${gName}».`);
          }
          targetStudents = await db.all<ParentPhoneRow>(
            `SELECT id, full_name, student_code, phone, mother_phone, parent_whatsapp
             FROM users
             WHERE role = 'student' AND status = 'active' AND group_id = ?
             ORDER BY id ASC`,
            group.id
          );
          recipientLabel = `رسالة مخصصة لأولياء أمور ${group.name} (المساعد الذكي)`;
        } else {
          targetStudents = await db.all<ParentPhoneRow>(
            `SELECT id, full_name, student_code, phone, mother_phone, parent_whatsapp
             FROM users
             WHERE role = 'student' AND status = 'active'
             ORDER BY id ASC`
          );
        }

        if (targetStudents.length === 0) {
          throw new Error('لا يوجد طلاب نشطون في النطاق المحدد لإرسال الرسالة.');
        }

        // Helper: split Arabic student full name into first name + inferred father/family name
        const COMPOUND_FIRST_PREFIXES = new Set([
          'عبد',
          'ابو',
          'أبو',
          'ابا',
          'أبا',
          'ابي',
          'أبي',
          'ام',
          'أم',
          'امه',
          'أمة',
        ]);
        const COMPOUND_SECOND_WORDS = new Set([
          'الدين',
          'العابدين',
          'الزهراء',
          'الله',
          'الاسلام',
          'الإسلام',
          'الهدي',
          'الهدى',
          'الحق',
          'الرحمن',
          'الرحيم',
          'النور',
        ]);
        const splitArabicStudentName = (rawFullName: string) => {
          const clean = String(rawFullName || '').trim().replace(/\s+/g, ' ');
          const tokens = clean.split(' ').filter(Boolean);
          if (tokens.length === 0) {
            return { fullName: 'الطالب', firstName: 'الطالب', parentName: '' };
          }
          const t0 = tokens[0].replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه');
          let firstCount = 1;
          if (tokens.length >= 2) {
            const t1Raw = tokens[1];
            const t1Norm = t1Raw.replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي');
            if (
              COMPOUND_FIRST_PREFIXES.has(tokens[0]) ||
              COMPOUND_FIRST_PREFIXES.has(t0) ||
              COMPOUND_SECOND_WORDS.has(t1Raw) ||
              COMPOUND_SECOND_WORDS.has(t1Norm)
            ) {
              firstCount = tokens.length >= 3 ? 2 : 1;
            }
          }
          const firstName = tokens.slice(0, firstCount).join(' ');
          const parentName = tokens.slice(firstCount).join(' ').trim();
          return { fullName: clean, firstName, parentName };
        };

        const formatArabicBoldList = (names: string[]) => {
          const clean = names.filter(Boolean);
          if (clean.length === 0) return '';
          if (clean.length === 1) return `*${clean[0]}*`;
          if (clean.length === 2) return `*${clean[0]}* و*${clean[1]}*`;
          return `${clean.slice(0, -1).map((n) => `*${n}*`).join('، ')}، و*${clean[clean.length - 1]}*`;
        };

        const stripLeadingGreeting = (raw: string) => {
          let text = raw.trim();
          // Avoid repeating "السلام عليكم" when we prepend the personalized greeting header
          text = text.replace(
            /^(?:[^\n]*السلام\s+عليكم[^\n]*\n+)(?:[^\n]*(?:ولي|ولية|أهلاً|اهلا|تحية|السادة|الأفاضل)[^\n]*\n+)?/i,
            ''
          );
          return text.trim() || raw.trim();
        };

        type ChildEntry = {
          id: number;
          fullName: string;
          firstName: string;
          parentName: string;
        };
        type PhoneRecipientGroup = {
          phone: string;
          children: Map<number, ChildEntry>;
          isFatherPhone: boolean;
          isMotherPhone: boolean;
        };

        const recipientGroups = new Map<string, PhoneRecipientGroup>();
        const registerPhoneChild = (
          phone: string,
          child: ChildEntry,
          kind: 'father' | 'mother'
        ) => {
          let entry = recipientGroups.get(phone);
          if (!entry) {
            entry = {
              phone,
              children: new Map<number, ChildEntry>(),
              isFatherPhone: false,
              isMotherPhone: false,
            };
            recipientGroups.set(phone, entry);
          }
          if (kind === 'father') entry.isFatherPhone = true;
          if (kind === 'mother') entry.isMotherPhone = true;
          if (!entry.children.has(child.id)) {
            entry.children.set(child.id, child);
          }
        };

        for (const st of targetStudents) {
          const parsedChild: ChildEntry = {
            id: st.id,
            ...splitArabicStudentName(st.full_name),
          };
          const primaryPhone = getBestParentPhone({
            phone: st.phone,
            parent_whatsapp: st.parent_whatsapp,
          });
          const motherPhone = normalizeBridgeParentPhone(st.mother_phone);
          const allFallback = primaryPhone || motherPhone ? [] : getAllParentPhones({
            phone: st.phone,
            mother_phone: st.mother_phone,
            parent_whatsapp: st.parent_whatsapp,
          });

          if (primaryPhone) {
            registerPhoneChild(primaryPhone, parsedChild, 'father');
          }
          if (motherPhone) {
            registerPhoneChild(motherPhone, parsedChild, 'mother');
          }
          for (const p of allFallback) {
            registerPhoneChild(p, parsedChild, 'father');
          }
        }

        const hasPlaceholders =
          /\{(?:parent_name|اسم_ولي_الأمر|اسم_ولي_الامر|children_names|اسماء_الابناء|أسماء_الأبناء|student_name|اسم_الطالب)\}/.test(
            message
          );
        const bodyWithoutDupGreeting = hasPlaceholders ? message : stripLeadingGreeting(message);

        let sharedFamilyPhonesCount = 0;
        const reports: Array<{ phone: string; message: string }> = [];

        for (const group of recipientGroups.values()) {
          const childrenList = Array.from(group.children.values());
          if (childrenList.length === 0) continue;
          if (childrenList.length > 1) {
            sharedFamilyPhonesCount += 1;
          }

          // Pick the most frequent (then longest) non-empty father name across the children on this phone
          const parentNameCounts = new Map<string, { display: string; count: number }>();
          for (const c of childrenList) {
            if (!c.parentName) continue;
            const key = normalizeArabicCommand(c.parentName);
            const cur = parentNameCounts.get(key);
            if (cur) {
              cur.count += 1;
            } else {
              parentNameCounts.set(key, { display: c.parentName, count: 1 });
            }
          }
          const bestParentEntry = Array.from(parentNameCounts.values()).sort(
            (a, b) => b.count - a.count || b.display.length - a.display.length
          )[0];
          const inferredFatherName = bestParentEntry?.display || '';
          const allShareSameFather =
            parentNameCounts.size === 1 && childrenList.every((c) => Boolean(c.parentName));

          const isMotherOnly = group.isMotherPhone && !group.isFatherPhone;
          const parentDisplayName = isMotherOnly
            ? `ولية الأمر الفاضلة أم ${childrenList[0].firstName}`
            : inferredFatherName
            ? `ولي الأمر الفاضل أ/ ${inferredFatherName}`
            : 'ولي الأمر الفاضل';

          const childrenInlineList =
            childrenList.length === 1
              ? `*${childrenList[0].fullName}*`
              : allShareSameFather
              ? formatArabicBoldList(childrenList.map((c) => c.firstName))
              : formatArabicBoldList(childrenList.map((c) => c.fullName));

          const childrenHeaderLine =
            childrenList.length === 1
              ? `بخصوص الطالب/ة: ${childrenInlineList}`
              : `بخصوص الأبناء الكرام: ${childrenInlineList}`;

          let personalizedMessage: string;
          if (hasPlaceholders) {
            personalizedMessage = message
              .replace(/\{(?:parent_name|اسم_ولي_الأمر|اسم_ولي_الامر)\}/g, parentDisplayName)
              .replace(
                /\{(?:children_names|اسماء_الابناء|أسماء_الأبناء|student_name|اسم_الطالب)\}/g,
                childrenInlineList
              );
          } else {
            personalizedMessage = [
              'السلام عليكم ورحمة الله وبركاته 🌿',
              isMotherOnly
                ? `ولية الأمر الفاضلة *أم ${childrenList[0].firstName}*،`
                : inferredFatherName
                ? `ولي الأمر الفاضل أ/ *${inferredFatherName}*،`
                : 'ولي الأمر الفاضل،',
              childrenHeaderLine,
              '',
              bodyWithoutDupGreeting,
            ].join('\n');
          }

          if (personalizedMessage.length > 4000) {
            personalizedMessage = personalizedMessage.slice(0, 4000).trim();
          }

          reports.push({
            phone: group.phone,
            message: personalizedMessage,
          });
        }

        if (reports.length === 0) {
          throw new Error('لا توجد أرقام واتساب صالحة مسجلة لأولياء الأمور في النطاق المحدد.');
        }

        const targetLabel =
          targetType === 'student_parent'
            ? `ولي أمر ${targetStudents[0]?.full_name}`
            : targetType === 'group_parents'
            ? recipientLabel.replace(' (المساعد الذكي)', '')
            : 'جميع أولياء الأمور';

        if (!actor.confirmWhatsappDispatch) {
          const preview: PendingWhatsappAction = {
            kind: 'parents',
            targetType,
            studentIdentifier: targetType === 'student_parent' ? String(targetStudents[0]?.id) : undefined,
            groupName: targetType === 'group_parents' ? String(args.groupName || '').trim() : undefined,
            targetLabel,
            recipientCount: reports.length,
            sharedFamilyPhonesCount,
            message,
          };
          return {
            result: {
              ok: true,
              pendingConfirmation: true,
              targetType,
              targetLabel,
              studentsCount: targetStudents.length,
              uniquePhonesCount: reports.length,
              sharedFamilyPhonesCount,
              messagePreview: message,
            },
            pendingWhatsapp: preview,
            actionLog: {
              tool: toolName,
              label: 'تجهيز معاينة رسالة واتساب',
              ok: true,
              summary: `جاهزة للتعديل والتأكيد قبل الإرسال إلى ${reports.length} رقم (${targetLabel})`,
            },
          };
        }

        const sendRes = await sendWhatsappBulkParents({
          reports,
          actorLabel: `${actor.label} (المساعد الذكي)`,
          jobType: 'whatsapp_ai_parent_message',
          recipientLabel,
        });

        await logAudit({
          actorType: actor.role,
          actorId: actor.userId ?? null,
          actorLabel: `${actor.label} (المساعد الذكي)`,
          action: sendRes.ok ? 'ai_sent_parent_whatsapp' : 'ai_failed_parent_whatsapp',
          targetType,
          targetId: targetType === 'student_parent' ? targetStudents[0]?.id ?? null : null,
          details: `${recipientLabel} — تم إرسال ${sendRes.sentCount}/${sendRes.totalCount} (أرقام إخوة مدمجة: ${sharedFamilyPhonesCount})${
            sendRes.errors[0]?.reason ? ` | السبب: ${sendRes.errors[0].reason}` : ''
          }`,
        }).catch(() => undefined);

        const siblingsNote =
          sharedFamilyPhonesCount > 0
            ? `، وتم دمج الإخوة المشتركين في ${sharedFamilyPhonesCount} رقم برسالة واحدة لكل أسرة`
            : '';
        const summary = sendRes.ok
          ? `تم إرسال رسالة مخصصة باسم كل ولي أمر وأبنائه عبر واتساب إلى ${sendRes.sentCount} من أصل ${sendRes.totalCount} رقم (${targetStudents.length} طالب${siblingsNote}).`
          : sendRes.error || sendRes.errors[0]?.reason || 'تعذر إرسال الرسالة عبر واتساب.';

        return {
          result: {
            ok: sendRes.ok,
            targetType,
            studentsCount: targetStudents.length,
            uniquePhonesCount: reports.length,
            sharedFamilyPhonesCount,
            sentCount: sendRes.sentCount,
            totalCount: sendRes.totalCount,
            failedCount: sendRes.failedCount,
            firstError: sendRes.errors[0]?.reason || sendRes.error || null,
            messageSent: reports[0]?.message || message,
            targetLabel,
          },
          actionLog: {
            tool: toolName,
            label: 'إرسال رسالة واتساب مخصصة لأولياء الأمور',
            ok: sendRes.ok,
            summary,
          },
        };
      }

      case 'send_whatsapp_group_message': {
        const message = typeof args.message === 'string' ? args.message.trim() : '';
        if (!message) {
          throw new Error('نص رسالة جروب الواتساب فارغ.');
        }
        if (message.length > 3500) {
          throw new Error('نص الرسالة طويل جداً (الحد الأقصى 3500 حرف).');
        }
        const groupId = await getEffectiveWhatsappGroupId();
        if (!groupId) {
          throw new Error('لم يتم تحديد جروب واتساب في إعدادات المنصة بعد.');
        }
        const targetLabel = 'جروب الواتساب الرئيسي للمنصة';

        if (!actor.confirmWhatsappDispatch) {
          return {
            result: {
              ok: true,
              pendingConfirmation: true,
              targetLabel,
              recipientCount: 1,
              messagePreview: message,
            },
            pendingWhatsapp: {
              kind: 'group',
              targetLabel,
              recipientCount: 1,
              message,
            },
            actionLog: {
              tool: toolName,
              label: 'تجهيز معاينة رسالة لجروب الواتساب',
              ok: true,
              summary: 'جاهزة للتعديل والتأكيد قبل الإرسال لجروب الواتساب الرئيسي',
            },
          };
        }

        const sendRes = await sendWhatsappGroupMessage({
          message,
          groupId,
          jobType: 'whatsapp_ai_parent_message',
          recipientName: targetLabel,
        });
        await logAudit({
          actorType: actor.role,
          actorId: actor.userId ?? null,
          actorLabel: `${actor.label} (المساعد الذكي)`,
          action: sendRes.ok ? 'ai_sent_group_whatsapp' : 'ai_failed_group_whatsapp',
          targetType: 'whatsapp_group',
          details: sendRes.ok ? `تم الإرسال إلى ${targetLabel}` : `فشل: ${sendRes.error || ''}`,
        }).catch(() => undefined);

        return {
          result: {
            ok: sendRes.ok,
            targetLabel,
            error: sendRes.ok ? null : sendRes.error || 'تعذر الإرسال إلى جروب الواتساب.',
          },
          actionLog: {
            tool: toolName,
            label: 'إرسال رسالة إلى جروب الواتساب',
            ok: sendRes.ok,
            summary: sendRes.ok
              ? `تم إرسال الرسالة بنجاح إلى ${targetLabel}.`
              : sendRes.error || 'تعذر الإرسال إلى جروب الواتساب.',
          },
        };
      }

      case 'manage_rewards_and_challenges': {
        const subAction = String(args.action || 'list').trim().toLowerCase();
        if (subAction === 'list') {
          const [challenges, rewards, previous] = await Promise.all([
            db.all<RewardChallengeRow>('SELECT * FROM reward_challenges ORDER BY id DESC LIMIT 10'),
            db.all('SELECT id, title, points_cost, stock, challenge_id, is_active FROM rewards ORDER BY id DESC LIMIT 20'),
            getPreviousChallengesPayload(null, { includeUnpublished: true }),
          ]);
          return {
            result: { ok: true, challenges, rewards, previousChallengesCount: previous.length },
            actionLog: {
              tool: toolName,
              label: 'عرض التحديات والجوائز',
              ok: true,
              summary: `${challenges.length} تحديات و${rewards.length} جوائز مسجلة`,
            },
          };
        }

        if (subAction === 'create_challenge') {
          const title = String(args.title || '').trim();
          if (!title) throw new Error('يرجى تحديد عنوان التحدي.');
          const durationDays = Math.min(365, Math.max(0, Math.trunc(Number(args.durationDays ?? 7))));
          const durationHours = Math.min(23, Math.max(0, Math.trunc(Number(args.durationHours ?? 0))));
          const effDays = durationDays === 0 && durationHours === 0 ? 7 : durationDays;
          const info = await db.run(
            `INSERT INTO reward_challenges (title, status, duration_days, duration_hours, created_by, created_at, updated_at)
             VALUES (?, 'draft', ?, ?, ?, ?, ?)`,
            title,
            effDays,
            durationHours,
            actor.label,
            now,
            now
          );
          const challengeId = Number(info.lastInsertRowid);
          broadcastCommunityEvent('rewards:updated', { action: 'challenge_created', challengeId });
          return {
            result: { ok: true, challengeId, title, status: 'draft', durationDays: effDays, durationHours },
            actionLog: {
              tool: toolName,
              label: 'إنشاء تحدي جديد',
              ok: true,
              summary: `تم إنشاء مسودة التحدي «${title}» لمدة ${effDays} يوم`,
            },
          };
        }

        if (subAction === 'add_reward') {
          const title = String(args.title || '').trim();
          if (!title) throw new Error('يرجى تحديد اسم الجائزة.');
          const pointsCost = Math.max(1, Math.trunc(Number(args.pointsCost ?? 50)));
          const stock = Math.max(1, Math.trunc(Number(args.stock ?? 1)));
          const description = String(args.description || '').trim();
          let targetChallengeId = args.challengeId ? Number(args.challengeId) : null;
          if (!targetChallengeId) {
            const c = await db.get<{ id: number }>(
              `SELECT id FROM reward_challenges WHERE status IN ('draft','active') ORDER BY id DESC LIMIT 1`
            );
            targetChallengeId = c?.id ?? null;
          }
          const info = await db.run(
            `INSERT INTO rewards (challenge_id, title, description, points_cost, stock, max_chances_per_student, is_active, created_at)
             VALUES (?, ?, ?, ?, ?, 1, 1, ?)`,
            targetChallengeId,
            title,
            description,
            pointsCost,
            stock,
            now
          );
          broadcastCommunityEvent('rewards:updated', { action: 'created', challengeId: targetChallengeId });
          return {
            result: { ok: true, rewardId: Number(info.lastInsertRowid), challengeId: targetChallengeId, title, pointsCost, stock },
            actionLog: {
              tool: toolName,
              label: 'إضافة جائزة جديدة',
              ok: true,
              summary: `تمت إضافة الجائزة «${title}» (${pointsCost} نقطة، ${stock} فائزين)`,
            },
          };
        }

        if (subAction === 'publish_challenge') {
          const targetId = args.challengeId
            ? Number(args.challengeId)
            : (await db.get<{ id: number }>(`SELECT id FROM reward_challenges WHERE status = 'draft' ORDER BY id DESC LIMIT 1`))?.id;
          if (!targetId) throw new Error('لا يوجد تحدٍ مسودة لنشره.');
          const draft = await db.get<RewardChallengeRow>('SELECT * FROM reward_challenges WHERE id = ?', targetId);
          if (!draft) throw new Error('التحدي غير موجود.');
          const d = Number(draft.duration_days || 0);
          const h = Number(draft.duration_hours || 0);
          const finalEndsAt = new Date(Date.now() + ((d > 0 || h > 0 ? d * 24 + h : 7 * 24) * 3600 * 1000)).toISOString();
          await db.run(
            `UPDATE reward_challenges SET status = 'active', started_at = ?, ends_at = ?, published_by = ?, published_at = ?, updated_at = ? WHERE id = ?`,
            now,
            finalEndsAt,
            actor.label,
            now,
            now,
            targetId
          );
          await db.run('UPDATE platform_settings SET rewards_challenge_end_at = ?, updated_at = ? WHERE id = 1', finalEndsAt, now);
          await notifyRoles({
            roles: ['student', 'teacher', 'team', 'sheikh'],
            title: `🎁 تحدي جوائز جديد: ${draft.title}`,
            body: `بدأ تحدي جوائز جديد الآن! ادخل صفحة المكافآت والجوائز وشارك بفرصك قبل انتهاء المدة.`,
            type: 'success',
            link: 'rewards',
          }).catch(() => undefined);
          broadcastCommunityEvent('rewards:updated', { action: 'published', challengeId: targetId });
          return {
            result: { ok: true, challengeId: targetId, endsAt: finalEndsAt },
            actionLog: {
              tool: toolName,
              label: 'نشر تحدي الجوائز',
              ok: true,
              summary: `تم نشر التحدي «${draft.title}» وإرسال إشعار للجميع`,
            },
          };
        }

        if (subAction === 'end_challenge') {
          const targetId = args.challengeId
            ? Number(args.challengeId)
            : (await db.get<{ id: number }>(`SELECT id FROM reward_challenges WHERE status = 'active' ORDER BY id DESC LIMIT 1`))?.id;
          if (!targetId) throw new Error('لا يوجد تحدٍ نشط لإنهائه حالياً.');
          const ch = await db.get<RewardChallengeRow>('SELECT * FROM reward_challenges WHERE id = ?', targetId);
          const endedAt = new Date(Date.now() - 1000).toISOString();
          await db.run('UPDATE platform_settings SET rewards_challenge_end_at = ?, updated_at = ? WHERE id = 1', endedAt, now);
          await runWeightedRewardDraw({
            challengeId: targetId,
            drawnByLabel: `${actor.label} (المساعد الذكي)`,
            forceRedraw: false,
            notifyWinners: false,
          });
          await db.run(
            `UPDATE reward_challenges SET status = 'ended', ends_at = ?, drawn_at = COALESCE(drawn_at, ?), updated_at = ? WHERE id = ?`,
            endedAt,
            now,
            now,
            targetId
          );
          await notifyRoles({
            roles: ['sheikh', 'team', 'student'],
            title: `انتهى التحدي: ${ch?.title || 'تحدي الجوائز'}`,
            body: 'انتهى وقت التحدي وتم إجراء السحب التلقائي وبانتظار إعلان الفائزين.',
            type: 'info',
            link: 'rewards',
          }).catch(() => undefined);
          broadcastCommunityEvent('rewards:updated', { action: 'duration_updated', challengeId: targetId });
          return {
            result: { ok: true, challengeId: targetId },
            actionLog: {
              tool: toolName,
              label: 'إنهاء التحدي وإجراء السحب',
              ok: true,
              summary: `تم إنهاء التحدي «${ch?.title || targetId}» وإجراء السحب`,
            },
          };
        }

        if (subAction === 'publish_winners') {
          const targetId = args.challengeId
            ? Number(args.challengeId)
            : (await db.get<{ id: number }>(`SELECT id FROM reward_challenges WHERE status = 'ended' ORDER BY id DESC LIMIT 1`))?.id;
          if (!targetId) throw new Error('لا يوجد تحدٍ منتهٍ لنشر فائزيه.');
          const pubRes = await publishChallengeWinners({
            challengeId: targetId,
            publishedByLabel: actor.label,
          });
          return {
            result: { ...pubRes, ok: true },
            actionLog: {
              tool: toolName,
              label: 'نشر الفائزين وإرسال التهاني',
              ok: true,
              summary: `تم نشر الفائزين في التحدي #${targetId} وإرسال التهاني عبر المنصة والواتساب`,
            },
          };
        }

        throw new Error(`إجراء التحدي/الجوائز غير معروف: ${subAction}`);
      }

      default:
        throw new Error(`الأداة ${toolName} غير مدعومة.`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      result: { ok: false, error: msg },
      actionLog: { tool: toolName, label: toolName, ok: false, summary: msg },
    };
  }
}

function mapGeminiErrorMessage(err: unknown, context: 'chat' | 'transcribe'): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/API_KEY|API key|401|403|PERMISSION_DENIED|UNAUTHENTICATED/i.test(msg)) {
    return 'مفتاح الذكاء الاصطناعي غير صالح أو غير مفعّل على الخادم (GEMINI_API_KEY).';
  }
  if (/429|RESOURCE_EXHAUSTED|quota/i.test(msg)) {
    return 'تم استهلاك الحصة المتاحة حالياً لمساعد الذكاء الاصطناعي، يرجى المحاولة بعد قليل أو ترقية المفتاح.';
  }
  if (/timeout|ETIMEDOUT|ABORT|DEADLINE_EXCEEDED/i.test(msg)) {
    return 'استغرق المساعد وقتاً أطول من المعتاد، يرجى إعادة المحاولة برسالة أقصر.';
  }
  if (/404|NOT_FOUND/i.test(msg)) {
    return 'نموذج الذكاء الاصطناعي المطلوب غير متاح حالياً على الخادم.';
  }
  if (context === 'transcribe') {
    return msg.includes('واضح') ? msg : 'تعذر تحويل الصوت إلى نص حالياً، يرجى التأكد من وضوح الصوت أو الكتابة نصياً.';
  }
  return 'تعذر الحصول على رد من المساعد الذكي حالياً. يرجى المحاولة مرة أخرى.';
}

function extractRetryDelayMs(errText: string): number | null {
  const m = /retry(?:\s+in|\s*delay["':\s]+)\s*(\d+(?:\.\d+)?)s/i.exec(errText);
  if (!m) return null;
  const secs = Number(m[1]);
  return Number.isFinite(secs) && secs >= 0 ? Math.round(secs * 1000) : null;
}

const modelCooldownUntil = new Map<string, number>();

function isModelInCooldown(model: string): boolean {
  return (modelCooldownUntil.get(model) || 0) > Date.now();
}

function markModelCooldown(model: string, errText: string): void {
  const isDailyQuota = /429|RESOURCE_EXHAUSTED/i.test(errText) && /PerDay|daily/i.test(errText);
  const ms = isDailyQuota ? 120_000 : 25_000;
  modelCooldownUntil.set(model, Date.now() + ms);
}

function clearModelCooldown(model: string): void {
  modelCooldownUntil.delete(model);
}

function isNonRetryableAuthError(errText: string): boolean {
  return /401|403|API_KEY|API key|PERMISSION_DENIED|UNAUTHENTICATED/i.test(errText);
}

async function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number, label = 'Gemini request deadline exceeded'): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(label)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function transcribeArabicVoice(params: {
  audioBase64: string;
  mimeType: string;
}): Promise<string> {
  const ai = getAiClient();
  const betaAi = getTtsClient();
  if (!ai && !betaAi) {
    throw new Error('خدمة الذكاء الاصطناعي غير متصلة بمفتاح API على الخادم حالياً.');
  }

  // Prefer fast low-latency models with per-attempt deadlines & automatic 503 failover
  const candidates: Array<{ model: string; client: GoogleGenAI | null; delayMs?: number; timeoutMs: number }> = [
    { model: 'gemini-3.5-transcribe', client: betaAi, timeoutMs: 9_000 },
    { model: 'gemini-3.5-flash-lite', client: ai, timeoutMs: 9_500 },
    { model: 'gemini-3.5-transcribe', client: betaAi, delayMs: 300, timeoutMs: 10_000 },
    { model: 'gemini-4-hydrogen', client: ai, timeoutMs: 12_000 },
  ];
  let lastErr: unknown = null;

  for (const { model: modelName, client, delayMs, timeoutMs } of candidates) {
    if (!client) continue;
    if (delayMs) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
    try {
      const response = await runWithTimeout(
        client.models.generateContent({
          model: modelName,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  inlineData: {
                    mimeType: params.mimeType || 'audio/webm',
                    data: params.audioBase64,
                  },
                },
                {
                  text: 'استخرج النص العربي المنطوق في هذا التسجيل بدقة تامة دون أي إضافات أو شرح، مع مراعاة مصطلحات تحفيظ القرآن الكريم (مثل: الماضي، اللوح، التسميع، الغياب، الحضور، النقاط، المعلمين، الطلاب، إعدادات المنصة).',
                },
              ],
            },
          ],
          config:
            modelName === 'gemini-3.5-flash-lite'
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
              : modelName === 'gemini-4-hydrogen'
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : undefined,
        }),
        timeoutMs
      );
      const text = response.text?.trim() || '';
      if (!text) {
        throw new Error('لم يتم التعرف على كلام واضح في التسجيل الصوتي.');
      }
      clearModelCooldown(modelName);
      return text;
    } catch (err) {
      lastErr = err;
      const errStr = String(err);
      if (err instanceof Error && err.message.includes('واضح')) {
        throw err;
      }
      if (isNonRetryableAuthError(errStr)) {
        break;
      }
      markModelCooldown(modelName, errStr);
    }
  }

  await logTechnical('error', 'gemini_transcribe', 'فشل تحويل الصوت إلى نص', String(lastErr));
  throw new Error(mapGeminiErrorMessage(lastErr, 'transcribe'));
}

function cleanTextForSpeech(text: string, maxChars = 1200): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`#>~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxChars);
}

const memTtsCache = new Map<string, string>();

export async function synthesizeArabicSpeechDetailed(
  text: string,
  maxChars = 1200,
  options?: { fast?: boolean }
): Promise<{ audioBase64: string | null; errorStatus?: number; errorMessage?: string }> {
  const ttsAi = getTtsClient();
  if (!ttsAi) {
    return {
      audioBase64: null,
      errorStatus: 400,
      errorMessage: 'خدمة التعليق الصوتي بالذكاء الاصطناعي غير متصلة بمفتاح API على الخادم.',
    };
  }

  const spokenText = cleanTextForSpeech(text, maxChars);
  if (!spokenText) {
    return { audioBase64: null, errorStatus: 400, errorMessage: 'نص التعليق الصوتي فارغ.' };
  }

  const cacheKey = crypto.createHash('sha256').update(spokenText).digest('hex');
  const memHit = memTtsCache.get(cacheKey);
  if (memHit) {
    return { audioBase64: memHit };
  }

  try {
    const dbHit = await db.get<{ audio_base64: string }>(
      'SELECT audio_base64 FROM tts_audio_cache WHERE cache_key = ?',
      cacheKey
    );
    if (dbHit?.audio_base64) {
      if (memTtsCache.size >= 80) {
        const firstKey = memTtsCache.keys().next().value;
        if (firstKey) memTtsCache.delete(firstKey);
      }
      memTtsCache.set(cacheKey, dbHit.audio_base64);
      return { audioBase64: dbHit.audio_base64 };
    }
  } catch {
    // Ignore DB cache read errors and proceed to live TTS
  }

  const ttsModels = options?.fast
    ? (['gemini-3.8-flash-lite-tts'] as const)
    : (['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'] as const);
  const maxAttempts = options?.fast ? 1 : 2;
  let sawQuotaExhausted = false;
  let lastErrText = '';

  for (const modelName of ttsModels) {
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const response = await ttsAi.models.generateContent({
          model: modelName,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: spokenText,
                  speechMetadata: {
                    style: 'Warm, respectful, clear Modern Standard Arabic assistant voice',
                  },
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: 'Kore' },
              },
            },
          },
        });

        const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        if (base64Audio) {
          if (memTtsCache.size >= 80) {
            const firstKey = memTtsCache.keys().next().value;
            if (firstKey) memTtsCache.delete(firstKey);
          }
          memTtsCache.set(cacheKey, base64Audio);
          await db
            .run(
              `INSERT INTO tts_audio_cache (cache_key, model_name, audio_base64, created_at)
               VALUES (?, ?, ?, ?)
               ON CONFLICT (cache_key) DO UPDATE SET
                 model_name = EXCLUDED.model_name,
                 audio_base64 = EXCLUDED.audio_base64,
                 created_at = EXCLUDED.created_at`,
              cacheKey,
              modelName,
              base64Audio,
              new Date().toISOString()
            )
            .catch(() => undefined);
          return { audioBase64: base64Audio };
        }
      } catch (err) {
        const errText = String(err);
        lastErrText = errText;
        if (/API_KEY|API key|401|403|PERMISSION_DENIED|UNAUTHENTICATED/i.test(errText)) {
          await logTechnical('warn', 'gemini_tts', 'تعذر توليد الصوت الردي من النص', lastErrText);
          return {
            audioBase64: null,
            errorStatus: 400,
            errorMessage: 'مفتاح الذكاء الاصطناعي غير صالح أو غير مفعّل على الخادم (GEMINI_API_KEY).',
          };
        }
        const is429 = /429|RESOURCE_EXHAUSTED|quota/i.test(errText);
        if (is429) {
          sawQuotaExhausted = true;
          const isDaily = /PerDay|daily/i.test(errText);
          const delayMs = extractRetryDelayMs(errText);
          if (!options?.fast && !isDaily && attempt === 0 && delayMs !== null && delayMs <= 12_000) {
            await new Promise((r) => setTimeout(r, Math.min(delayMs + 600, 8_000)));
            continue;
          }
          break;
        }
        if (!options?.fast && attempt === 0 && /503|UNAVAILABLE|timeout|ECONNRESET/i.test(errText)) {
          await new Promise((r) => setTimeout(r, 900));
          continue;
        }
        break;
      }
    }
  }

  await logTechnical('warn', 'gemini_tts', 'تعذر توليد الصوت الردي من النص', lastErrText);

  if (sawQuotaExhausted) {
    return {
      audioBase64: null,
      errorStatus: 429,
      errorMessage:
        'انتهت الحصة المجانية اليومية لتوليد الصوت العربي (Gemini TTS). يرجى ترقية مفتاح API من Settings > Secrets إلى الفئة المدفوعة أو المحاولة بعد تجدد الحصة.',
    };
  }

  return {
    audioBase64: null,
    errorStatus: 400,
    errorMessage: 'تعذر توليد التعليق الصوتي لهذا المشهد حالياً.',
  };
}

export async function synthesizeArabicSpeech(
  text: string,
  maxChars = 1200,
  options?: { fast?: boolean }
): Promise<string | null> {
  const res = await synthesizeArabicSpeechDetailed(text, maxChars, options);
  return res.audioBase64;
}

function buildAlternatingContents(
  history: AIChatHistoryItem[] | undefined,
  prompt: string,
  image?: { base64: string; mimeType: string } | null
): Content[] {
  const normalized: Content[] = [];
  if (Array.isArray(history)) {
    for (const h of history.slice(-8)) {
      if (!h || typeof h.text !== 'string') continue;
      const text = h.text.trim();
      if (!text) continue;
      const role: 'user' | 'model' = h.role === 'assistant' ? 'model' : 'user';
      if (normalized.length === 0 && role !== 'user') {
        // Gemini requires the conversation history to start with a user turn
        continue;
      }
      const prev = normalized[normalized.length - 1];
      if (prev && prev.role === role) {
        const prevText = prev.parts?.[0] && 'text' in prev.parts[0] ? String(prev.parts[0].text || '') : '';
        prev.parts = [{ text: prevText ? `${prevText}\n${text}` : text }];
      } else {
        normalized.push({ role, parts: [{ text }] });
      }
    }
  }
  const cleanPrompt = prompt.trim() || 'اقرأ هذه الصورة وساعدني فيما فيها.';
  const finalUserParts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
  if (image?.base64 && image?.mimeType) {
    finalUserParts.push({
      inlineData: {
        mimeType: image.mimeType,
        data: image.base64,
      },
    });
  }
  finalUserParts.push({ text: cleanPrompt });

  const last = normalized[normalized.length - 1];
  if (last && last.role === 'user') {
    const prevText = last.parts?.[0] && 'text' in last.parts[0] ? String(last.parts[0].text || '') : '';
    if (prevText !== cleanPrompt || image?.base64) {
      const mergedText = prevText && prevText !== cleanPrompt ? `${prevText}\n${cleanPrompt}` : cleanPrompt;
      last.parts = image?.base64
        ? [{ inlineData: { mimeType: image.mimeType, data: image.base64 } }, { text: mergedText }]
        : [{ text: mergedText }];
    }
  } else {
    normalized.push({ role: 'user', parts: finalUserParts });
  }
  return normalized;
}

function normalizeArabicCommand(text: string): string {
  return String(text || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

async function tryExecuteDirectAdminCommand(
  prompt: string,
  actor: { role: 'sheikh' | 'team'; userId?: number | null; label: string; allowPointsModification?: boolean }
): Promise<{ reply: string; model: string; actionsExecuted: ExecutedAIAction[] } | null> {
  const norm = normalizeArabicCommand(prompt);
  if (!norm || norm.length > 220) return null;

  // 1. Instant Platform Summary
  if (
    /^(?:اعرض\s+(?:لي\s+)?)?(?:ملخص|احصائيات|تقرير|حاله)\s+(?:المنصه|اليوم|الطلاب|الحضور)/.test(norm) ||
    /^(?:ملخص\s+المنصه|احصائيات\s+اليوم)/.test(norm)
  ) {
    const todayAcademy = getAcademyDateString();
    const [studAgg, teachAgg, grpRow, attAgg, pendingWirdsRow, pendingRewardsRow] = await Promise.all([
      db.get<{ total: number; active: number }>(
        "SELECT COUNT(*) as total, SUM(CASE WHEN status='active' THEN 1 ELSE 0 END) as active FROM users WHERE role = 'student'"
      ),
      db.get<{ total: number; pending: number }>(
        "SELECT COUNT(*) as total, SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) as pending FROM users WHERE role = 'teacher'"
      ),
      db.get<{ c: number }>('SELECT COUNT(*) as c FROM groups'),
      db.get<{ present: number; absent: number; excused: number }>(
        `SELECT
           SUM(CASE WHEN status='present' THEN 1 ELSE 0 END) as present,
           SUM(CASE WHEN status='absent' THEN 1 ELSE 0 END) as absent,
           SUM(CASE WHEN status='excused' THEN 1 ELSE 0 END) as excused
         FROM attendance_records WHERE attendance_date = ?`,
        todayAcademy
      ),
      db.get<{ c: number }>("SELECT COUNT(*) as c FROM student_wirds WHERE status = 'pending'"),
      db.get<{ c: number }>("SELECT COUNT(*) as c FROM reward_requests WHERE status = 'pending'"),
    ]);

    const totalStudents = Number(studAgg?.total || 0);
    const activeStudents = Number(studAgg?.active || 0);
    const totalTeachers = Number(teachAgg?.total || 0);
    const pendingTeachers = Number(teachAgg?.pending || 0);
    const groupsCount = Number(grpRow?.c || 0);
    const presentCount = Number(attAgg?.present || 0);
    const absentCount = Number(attAgg?.absent || 0);
    const excusedCount = Number(attAgg?.excused || 0);
    const pendingWirds = Number(pendingWirdsRow?.c || 0);
    const pendingRewards = Number(pendingRewardsRow?.c || 0);

    const reply = [
      `ملخص المنصة لليوم الدراسي (${todayAcademy}):`,
      `• الطلاب: ${activeStudents} نشط من إجمالي ${totalStudents} طالب في ${groupsCount} حلقات.`,
      `• المعلمون: ${totalTeachers} معلم (${pendingTeachers} بانتظار الاعتماد).`,
      `• الحضور اليوم: ${presentCount} حاضر، ${absentCount} غائب، ${excusedCount} بعذر.`,
      `• المعلق حالياً: ${pendingWirds} ورد تسميع، و${pendingRewards} طلب مكافأة.`,
    ].join('\n');

    return {
      reply,
      model: 'direct-instant-command',
      actionsExecuted: [
        {
          tool: 'get_platform_snapshot',
          label: 'قراءة حالة المنصة',
          ok: true,
          summary: 'تم عرض ملخص المنصة والطلاب والحضور فوراً',
        },
      ],
    };
  }

  // 2. Approve all pending teachers immediately
  if (/(?:اعتمد|وافق\s+علي|فعل)\s+(?:كل|جميع)\s+المعلمين(?:\s+المعلقين)?/.test(norm)) {
    const execRes = await executeSheikhTool('update_teacher', { teacherIdentifier: 'all_pending' }, actor);
    const count = Number(execRes.result.approvedCount || 0);
    const reply =
      count > 0
        ? `تم تنفيذ أمركم فوراً: تم اعتماد وتفعيل (${count}) معلم معلق بنجاح.`
        : 'لا يوجد معلمون معلقون بانتظار الاعتماد حالياً؛ جميع المعلمين معتمدون بالفعل.';
    return {
      reply,
      model: 'direct-instant-command',
      actionsExecuted: [execRes.actionLog],
    };
  }

  // 3. Open/Close Student or Teacher Registration immediately
  const regMatch = /^(افتح|شغل|فعل|اقفل|اغلق|اوقف|عطل)\s+(?:تسجيل|قبول)\s+(الطلاب|المعلمين)(?:\s+الان)?$/.exec(norm);
  if (regMatch) {
    const open = ['افتح', 'شغل', 'فعل'].includes(regMatch[1]);
    const isStudents = regMatch[2] === 'الطلاب';
    const args = isStudents
      ? { student_registration_open: open }
      : { teacher_registration_open: open };
    const execRes = await executeSheikhTool('update_platform_settings', args, actor);
    const reply = isStudents
      ? open
        ? 'تم فتح تسجيل الطلاب الجدد في المنصة فوراً.'
        : 'تم إغلاق تسجيل الطلاب الجدد مؤقتاً.'
      : open
      ? 'تم فتح تسجيل المعلمين الجدد في المنصة فوراً.'
      : 'تم إغلاق تسجيل المعلمين الجدد مؤقتاً.';
    return {
      reply,
      model: 'direct-instant-command',
      actionsExecuted: [execRes.actionLog],
    };
  }

  // 4. Lock / Unlock maintenance mode immediately
  if (/^(?:اقفل|اغلق|فعل\s+وضع\s+الصيانه|فعل\s+الصيانه)\s+(?:المنصه|الموقع)?(?:\s+للتحديثات|\s+للصيانه)?(?:\s+الان)?$/.test(norm)) {
    const execRes = await executeSheikhTool('update_platform_settings', { maintenance_mode: true }, actor);
    return {
      reply: 'تم تفعيل وضع الصيانة وإغلاق المنصة للتحديثات فوراً.',
      model: 'direct-instant-command',
      actionsExecuted: [execRes.actionLog],
    };
  }
  if (/^(?:افتح|الغي\s+قفل|فك\s+قفل|عطل\s+الصيانه)\s+(?:المنصه|الموقع)(?:\s+من\s+الصيانه)?(?:\s+الان)?$/.test(norm)) {
    const execRes = await executeSheikhTool('update_platform_settings', { maintenance_mode: false }, actor);
    return {
      reply: 'تم فتح المنصة وإلغاء وضع الصيانة بنجاح.',
      model: 'direct-instant-command',
      actionsExecuted: [execRes.actionLog],
    };
  }

  // 5. Instant adjust student points: "اضف 15 نقطة للطالب أحمد" / "اخصم 10 نقاط من يوسف"
  const ptsMatch =
    /^(اضف|أضف|زود|اعطي|اعط|امنح|مكافاه|خصم|اخصم)\s+(\d{1,4})\s+(?:نقطه|نقاط)\s+(?:للطالب|ل|من|على|علي)\s+(.+)$/.exec(
      norm
    );
  if (ptsMatch) {
    const verb = ptsMatch[1];
    const num = Number(ptsMatch[2]);
    const rawTarget = ptsMatch[3].replace(/^(?:الطالب\s+)/, '').trim();
    const isDeduct = verb === 'خصم' || verb === 'اخصم';
    const amount = isDeduct ? -Math.abs(num) : Math.abs(num);
    if (num > 0 && rawTarget.length >= 2) {
      const student = await resolveStudent(rawTarget);
      if (student) {
        const execRes = await executeSheikhTool(
          'adjust_student_points',
          {
            studentIdentifier: String(student.id),
            amount,
            reason: isDeduct ? 'خصم سريع بأمر الشيخ' : 'مكافأة سريعة بأمر الشيخ',
            category: isDeduct ? 'admin_adjustment' : 'reward',
          },
          actor
        );
        return {
          reply: execRes.actionLog.ok
            ? `تم التنفيذ فوراً: ${amount > 0 ? `إضافة ${amount}` : `خصم ${Math.abs(amount)}`} نقطة للطالب ${student.full_name}.`
            : execRes.actionLog.summary,
          model: 'direct-instant-command',
          actionsExecuted: [execRes.actionLog],
        };
      }
    }
  }

  // 6. Instant attendance marking: "سجل الطالب أحمد حاضر" / "حضر الطالب يوسف" / "غيب الطالب عمر"
  const attMatch1 =
    /^(?:سجل|اجعل|حول)\s+(?:الطالب\s+)?(.+?)\s+(حاضر|غائب|بعذر)(?:\s+اليوم)?$/.exec(norm);
  const attMatch2 = /^(حضر|حضّر|غيب|غيّب)\s+(?:الطالب\s+)?(.+?)(?:\s+اليوم)?$/.exec(norm);
  if (attMatch1 || attMatch2) {
    const rawName = (attMatch1 ? attMatch1[1] : attMatch2![2]).trim();
    const rawStatus = attMatch1 ? attMatch1[2] : attMatch2![1].includes('حضر') ? 'حاضر' : 'غائب';
    const status = rawStatus === 'حاضر' ? 'present' : rawStatus === 'غائب' ? 'absent' : 'excused';
    if (rawName.length >= 2) {
      const student = await resolveStudent(rawName);
      if (student) {
        const execRes = await executeSheikhTool(
          'mark_student_attendance',
          { studentIdentifier: String(student.id), status },
          actor
        );
        const statusAr = status === 'present' ? 'حاضر' : status === 'absent' ? 'غائب (-20 نقطة)' : 'بعذر';
        return {
          reply: execRes.actionLog.ok
            ? `تم تسجيل حضور الطالب ${student.full_name} كـ (${statusAr}) فوراً.`
            : execRes.actionLog.summary,
          model: 'direct-instant-command',
          actionsExecuted: [execRes.actionLog],
        };
      }
    }
  }

  return null;
}

interface CachedAiSettings {
  academy_name: string;
  ai_enabled: number;
  ai_allow_points_modification: number;
  ai_allow_admin_operations: number;
  ai_system_rules: string;
  expiresAt: number;
}

let cachedAiSettings: CachedAiSettings | null = null;

export function invalidateAiSettingsCache(): void {
  cachedAiSettings = null;
}

async function getPlatformAiSettings(): Promise<Omit<CachedAiSettings, 'expiresAt'> | undefined> {
  if (cachedAiSettings && cachedAiSettings.expiresAt > Date.now()) {
    return cachedAiSettings;
  }
  const row = await db.get<{
    academy_name: string;
    ai_enabled: number;
    ai_allow_points_modification: number;
    ai_allow_admin_operations: number;
    ai_system_rules: string;
  }>(`
    SELECT academy_name, ai_enabled, ai_allow_points_modification, ai_allow_admin_operations, ai_system_rules
    FROM platform_settings WHERE id = 1
  `);
  if (row) {
    cachedAiSettings = { ...row, expiresAt: Date.now() + 3_000 };
  }
  return row;
}

async function tryAnswerInstantUserQuery(params: {
  prompt: string;
  userRole: 'student' | 'teacher' | 'sheikh' | 'team';
  userId?: number | null;
  userLabel: string;
}): Promise<{ reply: string; model: string; actionsExecuted: ExecutedAIAction[] } | null> {
  const norm = normalizeArabicCommand(params.prompt).replace(/[؟?!.,،؛]+$/g, '').trim();
  if (!norm || norm.length > 140) return null;

  // 1. Instant greetings & thanks (<1ms)
  if (/^(?:السلام عليكم(?:\s+ورحمه الله(?:\s+وبركاته)?)?|سلام عليكم|اهلا(?:\s+بك|\s+وسهلا)?|مرحبا(?:\s+بك)?|صباح الخير|مساء الخير|ازيك|كيف حالك|كيف الحال)$/.test(norm)) {
    return {
      reply: `وعليكم السلام ورحمة الله وبركاته يا ${params.userLabel}! أهلاً بك، أنا جاهز للإجابة عن أي سؤال عام أو علمي أو برمجي أو دراسي (مثل ChatGPT تماماً) وكذلك لمساعدتك في القرآن الكريم والتلاوة وأمور المنصة.`,
      model: 'direct-instant-reply',
      actionsExecuted: [],
    };
  }
  if (/^(?:شكرا(?:\s+لك|\s+جزيلا)?|جزاك الله خيرا(?:\s+كثيرا)?|بارك الله فيك|تسلم)$/.test(norm)) {
    return {
      reply: 'وجزاكم الله خيراً وبارك فيكم! أنا جاهز دائماً لمساعدتك في أي سؤال أو تلاوة.',
      model: 'direct-instant-reply',
      actionsExecuted: [],
    };
  }

  // 2. Instant Student Account & Academy Queries (<5ms DB queries)
  if (params.userRole === 'student' && params.userId) {
    if (/(?:كم|ما|اعرض|عرض)?\s*(?:نقاطي|رصيدي|رصيد الجوائز|نقاط الليدر|نقاطي الان|معي كام نقطة|معايا كام نقطة)/.test(norm)) {
      const [student, summary] = await Promise.all([
        db.get<{ full_name: string }>('SELECT full_name FROM users WHERE id = ?', params.userId),
        getStudentPointsSummary(params.userId),
      ]);
      if (student) {
        return {
          reply: `أهلاً يا ${student.full_name}!\n• نقاط لوحة الشرف (الليدر بورد): ${summary.leaderboardBalance} نقطة.\n• نقاط متجر الجوائز والتحديات المتاحة: ${summary.availableRewardsBalance} نقطة.`,
          model: 'direct-instant-reply',
          actionsExecuted: [],
        };
      }
    }

    if (/(?:ما|اعرض|عرض|وش|ايه)?\s*(?:اورادي|وردي|المطلوب مني|الماضي واللوح|ما علي اليوم|علي ايه|واجبي اليوم)/.test(norm)) {
      const todayStr = getAcademyDateString();
      const wirds = await db.all<{
        id: number;
        status: string;
        target_date: string;
        parent_wird_id?: number | null;
        graded_at?: string | null;
        created_at?: string | null;
        session_wird_count?: number | null;
        wird_type: string;
        content_title?: string;
        notes?: string;
      }>(
        "SELECT id, status, target_date, parent_wird_id, graded_at, created_at, session_wird_count, wird_type, content_title, notes FROM student_wirds WHERE student_id = ? AND (status = 'pending' OR (status = 'graded' AND graded_at LIKE ?)) ORDER BY target_date ASC, id ASC",
        params.userId,
        `${todayStr}%`
      );
      const { currentSessionPending } = partitionStudentWirds(wirds, todayStr);
      if (currentSessionPending.length === 0) {
        return {
          reply: `لا توجد لديك أوراد تسميع معلقة لليوم (${todayStr}). راجع حفظك القديم واستعد لورد الغد!`,
          model: 'direct-instant-reply',
          actionsExecuted: [],
        };
      }
      const lines = currentSessionPending.slice(0, 8).map((w) =>
        `• ${w.wird_type === 'madi' ? 'الماضي' : 'اللوح'}: ${w.content_title || 'مقرر تسميع'}${w.notes ? ` (${w.notes})` : ''}`
      );
      return {
        reply: `أورادك المطلوبة لليوم (${todayStr}):\n${lines.join('\n')}`,
        model: 'direct-instant-reply',
        actionsExecuted: [],
      };
    }

    if (/(?:ما|كم)?\s*(?:ترتيبي|مركزي)(?:\s+في\s+لوحه\s+الشرف|\s+علي\s+المنصه)?$/.test(norm)) {
      const rows = await db.all<{ id: number; leaderboard_balance: number }>(`
        SELECT u.id,
          COALESCE(SUM(CASE WHEN COALESCE(p.wallet_scope, 'both') IN ('both', 'leaderboard_only') THEN p.amount ELSE 0 END), 0) AS leaderboard_balance
        FROM users u
        LEFT JOIN points_transactions p ON p.student_id = u.id
        WHERE u.role = 'student'
        GROUP BY u.id
        ORDER BY leaderboard_balance DESC, u.id ASC
      `);
      const idx = rows.findIndex((r) => r.id === params.userId);
      if (idx >= 0) {
        return {
          reply: `ترتيبك الحالي في لوحة الشرف هو المركز (#${idx + 1}) من إجمالي ${rows.length} طالب برصيد ${Number(rows[idx].leaderboard_balance || 0)} نقطة! واصل التقدم.`,
          model: 'direct-instant-reply',
          actionsExecuted: [],
        };
      }
    }

    if (/(?:ما هي|ما|اعرض)?\s*(?:الجوائز|الهدايا)(?:\s+المتاحه|\s+الحاليه)?$/.test(norm)) {
      const rewards = await db.all<{ title: string; points_cost: number; stock: number }>(
        'SELECT title, points_cost, stock FROM rewards WHERE is_active = 1 AND stock > 0 ORDER BY points_cost ASC LIMIT 6'
      );
      if (rewards.length === 0) {
        return {
          reply: 'لا توجد جوائز متاحة في المتجر حالياً. تابع جمع النقاط لتكون مستعداً للتحدي القادم!',
          model: 'direct-instant-reply',
          actionsExecuted: [],
        };
      }
      const list = rewards.map((r) => `• ${r.title} (${r.points_cost} نقطة لكل فرصة · ${r.stock} جوائز)`).join('\n');
      return {
        reply: `الجوائز المتاحة حالياً في متجر التحديات:\n${list}`,
        model: 'direct-instant-reply',
        actionsExecuted: [],
      };
    }
  }

  return null;
}

type AiModelAttempt = {
  model: 'gemini-3.5-flash-lite' | 'gemini-4-hydrogen';
  thinkingLevel: ThinkingLevel;
  timeoutMs: number;
  delayMs: number;
};

function buildOrderedModelAttempts(preferStrongToolCalling = false): AiModelAttempt[] {
  const liteHealthy = !isModelInCooldown('gemini-3.5-flash-lite');
  const hydrogenHealthy = !isModelInCooldown('gemini-4-hydrogen');

  if (preferStrongToolCalling && hydrogenHealthy) {
    return [
      { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, timeoutMs: 18_000, delayMs: 0 },
      { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.LOW, timeoutMs: 12_000, delayMs: 0 },
      { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, timeoutMs: 20_000, delayMs: 450 },
    ];
  }

  if (!liteHealthy && hydrogenHealthy) {
    return [
      { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, timeoutMs: 13_000, delayMs: 0 },
      { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 10_000, delayMs: 0 },
      { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.LOW, timeoutMs: 11_000, delayMs: 350 },
      { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, timeoutMs: 15_000, delayMs: 650 },
    ];
  }

  return [
    { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 9_500, delayMs: 0 },
    { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 10_500, delayMs: 350 },
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, timeoutMs: 14_000, delayMs: 0 },
    { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.LOW, timeoutMs: 11_500, delayMs: 650 },
  ];
}

function buildAssistantSystemContext(params: {
  prompt: string;
  userRole: 'student' | 'teacher' | 'sheikh' | 'team';
  userLabel: string;
  settings: Omit<CachedAiSettings, 'expiresAt'>;
  hasImage: boolean;
  history?: AIChatHistoryItem[];
}) {
  const canSendParentWhatsapp = params.userRole === 'sheikh' || params.userRole === 'team';
  const canExecuteSheikhCommands =
    params.userRole === 'sheikh' || (params.userRole === 'team' && Boolean(params.settings.ai_allow_admin_operations));
  const allowPointsModification =
    params.userRole === 'sheikh' || Boolean(params.settings.ai_allow_points_modification);

  const normPrompt = normalizeArabicCommand(params.prompt);
  const parentWhatsappRegex =
    /(?:واتس|واتساب|whatsapp|اولياء|ولي\s*امر|وليه\s*امر|الاهل|للاهل|اهالي|ابعت|ابعث|بعت|ارسل|ارسال|ودي|وصل|انشر|مسج|رساله|رسايل|رسائل|نسق|تنسق|صيغ|صياغه|اكتبلي|بلغ|خبر|اعلم|قولهم|احتفال|حفل|اعلان|تنويه|تذكير|عاجل|تهنئه|دعوه|مسابقه|امتحان|اختبار|تاجيل|موعد)/;
  const recentHistoryMentionsWhatsapp =
    canSendParentWhatsapp &&
    Array.isArray(params.history) &&
    params.history
      .slice(-6)
      .some((item) => parentWhatsappRegex.test(normalizeArabicCommand(item?.text || '')));
  const looksLikeFollowUpSend =
    /(?:^|\s)(?:تمام|موافق|ماشي|يلا|ايوه|ايوة|نعم|توكل|نفذ|ابعت|ابعث|ارسل|ابعتها|ابعثها|ارسلها|ابعتلهم|ابعثلهم|ارسللهم|للكل|للجميع|فقط|بس)(?:\s|$)/.test(
      normPrompt
    );
  const looksLikeParentWhatsappCmd =
    canSendParentWhatsapp &&
    (parentWhatsappRegex.test(normPrompt) || (recentHistoryMentionsWhatsapp && looksLikeFollowUpSend));
  const looksLikePlatformAdminCmd =
    canExecuteSheikhCommands &&
    (looksLikeParentWhatsappCmd ||
      /(?:^|\s)(?:طالب|طلاب|معلم|معلمون|معلمين|حلقه|حلقات|نقطه|نقاط|غياب|حضور|تاخير|عذر|ماضي|لوح|تسميع|ورد|اوراد|اعداد|اعدادات|منصه|عطله|اجازه|اشعار|جائزه|جوائز|تحدي|تحديات|فائز|فائزين|قرعه|سحب|هديه|هدايا|مكافاه|مكافات|بيانات|تقرير|تقارير|ملخص|احصائيات|اضف|سجل|احذف|عدل|غير|اقفل|افتح|ارصد|قيم|امسح|اعط|اخصم|خصم|كافئ|تفاصيل|حاله|جروب|واتس|واتساب)(?:\s|$)/.test(
        normPrompt
      ));
  const looksLikeRecitation =
    /(?:اقرا|اقرالي|قراءه|تلاوه|اتل|شغل|شغلي|تشغيل|اسمع|اسمعني|سمعني|سمعنا|بصوت|سوره|ايه\s+الكرسي|ايات|راندوم|عشوائي|عشوائيه|ذوقك|زوقك|كل\s+ايه|لكل\s+ايه)/.test(
      normPrompt
    );

  const totalWorldReciters = Math.max(125, getAllQuranReciters().length);
  const todayAcademy = getAcademyDateString();

  const generalInstruction = [
    'أنت مساعد ذكاء اصطناعي فائق السرعة والذكاء بقدرات شاملة (مثل ChatGPT تماماً):',
    '- أجب عن جميع الأسئلة والاستفسارات في كل المجالات بلا أي استثناء أو رفض (العلوم، البرمجة والأكواد، الرياضيات، الفيزياء، الكيمياء، الأحياء، التاريخ، الجغرافيا، اللغات والترجمة، الكتابة والصياغة، التلخيص، التقنية، الدراسة، الحياة اليومية، إلى جانب القرآن الكريم والتجويد والتفسير والفقه).',
    '- أجب مباشرة وبأسلوب واضح ومنظم ووافٍ من أول جملة دون مقدمات طويلة أو مماطلة.',
    '- التزم بلغة السؤال (العربية الواضحة أو الإنجليزية أو أي لغة أخرى مطلوبة).',
  ].join('\n');

  const imageInstruction = params.hasImage
    ? 'أرفق المستخدم صورة مع رسالته؛ حلل محتواها بدقة (صفحات المصحف، تمارين، معادلات، أكواد، كتابة يدوية، أو لقطات شاشة) وأجب مباشرة.'
    : '';

  const compactRecitationInstruction =
    looksLikeRecitation || canExecuteSheikhCommands
      ? `عندما يطلب المستخدم قراءة أو سماع أو تلاوة آية أو سورة بصوت قارئ (لدينا ${totalWorldReciters}+ قارئاً حول العالم)، استدعِ أداة play_quran_recitation فوراً واجعل pauseMode="none". يدعم أيضاً reciterMode="custom_per_ayah" أو "random_per_ayah" أو "cycle_list" أو "all_reciters" أو randomChoice=true.`
      : '';

  const parentWhatsappInstruction =
    canSendParentWhatsapp && looksLikeParentWhatsappCmd
      ? [
          `مهم جداً: لديك صلاحية حقيقية وفعّالة لإرسال رسائل واتساب مباشرة لأولياء أمور طلاب «${params.settings.academy_name}» عبر أداة send_parent_whatsapp_message، أو إلى جروب الواتساب الرئيسي عبر أداة send_whatsapp_group_message.`,
          '- عند استدعاء إحدى أداتي الواتساب يقوم النظام تلقائياً بإظهار بطاقة معاينة قابلة للتعديل للمستخدم فيها زر «تأكيد وإرسال الآن» قبل الإرسال الفعلي لحماية أولياء الأمور من أي خطأ.',
          '- النظام يخصّص كل رسالة لولي الأمر تلقائياً باسمه وأسماء جميع أبنائه المسجلين على رقمه، ويدمج الإخوة المشتركين في نفس الرقم برسالة واحدة فقط.',
          '- ممنوع تماماً أن تقول «بما أنني مساعد ذكي نصي لا يمكنني إرسال رسائل واتساب»! استدعِ الأداة المناسبة لتجهيز بطاقة الإرسال الفورية.',
          '- عند تمرير message إلى send_parent_whatsapp_message اكتب فقط متن الرسالة المنسق الجميل (تنسيق واتساب *عريض*، إيموجي هادئ، وتوقيع باسم مكتب الشيخ عمارة السعدني رحمه الله) دون ترحيب متكرر.',
          '- إذا طلب الإرسال لجروب الواتساب الرئيسي أو جروب المنصة استدعِ send_whatsapp_group_message. وإذا طلب الإرسال لأولياء الأمور (الجميع أو حلقة أو طالب) استدعِ send_parent_whatsapp_message.',
          '- بعد تجهيز المعاينة أخبر المستخدم بإيجاز أنه يمكنه مراجعة الرسالة أو تعديلها في البطاقة الظاهرة ثم الضغط على زر «تأكيد وإرسال الآن».',
        ].join('\n')
      : '';

  const systemInstruction = canExecuteSheikhCommands
    ? [
        generalInstruction,
        params.settings.ai_system_rules
          ? `توجيه إضافي للمنصة (دون تقييد الأسئلة العامة): ${params.settings.ai_system_rules}`
          : '',
        `أنت المساعد التنفيذي المعتمد تحت أمر فضيلة الشيخ / فريق العمل (${params.userLabel}) مالك «${params.settings.academy_name}» (التاريخ الدراسي بتوقيت القاهرة: ${todayAcademy}).`,
        looksLikePlatformAdminCmd
          ? 'لديك صلاحية كاملة بأمر الشيخ لتنفيذ الأوامر الفعلية على المنصة عبر الأدوات المتاحة فوراً. عند الحاجة لمعرفة المعرفات استدعِ get_platform_snapshot أولاً ثم نفّذ.'
          : '',
        parentWhatsappInstruction,
        compactRecitationInstruction,
        imageInstruction,
      ]
        .filter(Boolean)
        .join('\n')
    : [
        generalInstruction,
        params.settings.ai_system_rules
          ? `توجيه إضافي للمنصة (دون تقييد الأسئلة العامة): ${params.settings.ai_system_rules}`
          : '',
        parentWhatsappInstruction || 'لا تنفّذ أي تعديلات إدارية أو تغييرات في النقاط لغير الشيخ.',
        compactRecitationInstruction,
        `المستخدم الحالي: ${params.userLabel}. أجب على سؤاله بدقة ووضوح وسرعة.`,
        imageInstruction,
      ]
        .filter(Boolean)
        .join('\n');

  return {
    canSendParentWhatsapp,
    canExecuteSheikhCommands,
    allowPointsModification,
    looksLikeParentWhatsappCmd,
    looksLikePlatformAdminCmd,
    looksLikeRecitation,
    systemInstruction,
  };
}

async function tryInstantAssistantPaths(params: {
  prompt: string;
  userRole: 'student' | 'teacher' | 'sheikh' | 'team';
  userId?: number | null;
  userLabel: string;
  image?: { base64: string; mimeType: string } | null;
  canExecuteSheikhCommands: boolean;
  allowPointsModification: boolean;
}): Promise<{
  reply: string;
  model: string;
  actionsExecuted: ExecutedAIAction[];
  recitation?: QuranRecitationPayload | null;
} | null> {
  if (params.image?.base64) return null;

  const instantUserReply = await tryAnswerInstantUserQuery(params);
  if (instantUserReply) {
    return { ...instantUserReply, recitation: null };
  }

  const directRec = tryParseDirectRecitationRequest(params.prompt);
  if (directRec) {
    const rec = await buildQuranRecitation(directRec);
    const rangeDesc =
      rec.fromAyah === rec.toAyah
        ? `الآية ${rec.fromAyah}`
        : `الآيات ${rec.fromAyah} إلى ${rec.toAyah}`;
    const reply = rec.isRandomSelection
      ? rec.isMultiReciter
        ? `اخترتُ لكم على ذوقي من كل السور والشيوخ: سورة ${rec.surahName} (${rangeDesc}) بتلاوة متصلة متنوعة (${rec.reciterName}):`
        : `اخترتُ لكم على ذوقي تلاوة فضيلة ${rec.reciterName} — سورة ${rec.surahName} (${rangeDesc}):`
      : rec.isMultiReciter
      ? rec.fromAyah === rec.toAyah
        ? `إليكم تلاوة متصلة للآية (${rec.fromAyah}) من سورة ${rec.surahName} بصوت ${rec.tracks.length} قارئاً متتاليين (${rec.reciterName}):`
        : `إليكم تلاوة متصلة متنوعة لكل آية بصوت قارئ — سورة ${rec.surahName} (${rangeDesc}) · ${rec.reciterName}:`
      : `إليكم تلاوة فضيلة ${rec.reciterName} — سورة ${rec.surahName} (${rangeDesc}):`;
    const actionsExecuted: ExecutedAIAction[] = [
      {
        tool: 'play_quran_recitation',
        label: rec.isRandomSelection ? 'تلاوة عشوائية على ذوقي' : rec.isMultiReciter ? 'تلاوة متنوعة بعدة قراء' : `تلاوة ${rec.reciterName}`,
        ok: true,
        summary: `سورة ${rec.surahName} (${rangeDesc})`,
      },
    ];
    void logAudit({
      actorType: 'ai',
      actorId: params.userId ?? null,
      actorLabel: params.userLabel,
      action: 'ai_command_executed',
      targetType: params.userRole,
      details: `${params.prompt.slice(0, 120)} | تلاوة مباشر: ${rec.reciterId} (${rec.surahName})`,
    }).catch(() => undefined);
    return {
      reply,
      model: 'direct-quran-recitation',
      actionsExecuted,
      recitation: rec,
    };
  }

  if (params.canExecuteSheikhCommands) {
    const directAdmin = await tryExecuteDirectAdminCommand(params.prompt, {
      role: params.userRole === 'team' ? 'team' : 'sheikh',
      userId: params.userId,
      label: params.userLabel,
      allowPointsModification: params.allowPointsModification,
    });
    if (directAdmin) {
      void logAudit({
        actorType: 'ai',
        actorId: params.userId ?? null,
        actorLabel: params.userLabel,
        action: 'ai_command_executed',
        targetType: params.userRole,
        details: `${params.prompt.slice(0, 120)} | تنفيذ فوري`,
      }).catch(() => undefined);
      return { ...directAdmin, recitation: null };
    }
  }

  return null;
}

export async function executeConfirmedWhatsappAction(
  action: PendingWhatsappAction,
  actor: { role: 'sheikh' | 'team'; userId?: number | null; label: string }
): Promise<{ ok: boolean; summary: string; details?: Record<string, unknown> }> {
  if (action.kind === 'group') {
    const res = await executeSheikhTool(
      'send_whatsapp_group_message',
      { message: action.message },
      { ...actor, confirmWhatsappDispatch: true }
    );
    return {
      ok: res.actionLog.ok,
      summary: res.actionLog.summary,
      details: res.result,
    };
  }
  const res = await executeSheikhTool(
    'send_parent_whatsapp_message',
    {
      targetType: action.targetType || 'all_parents',
      studentIdentifier: action.studentIdentifier,
      groupName: action.groupName,
      message: action.message,
    },
    { ...actor, confirmWhatsappDispatch: true }
  );
  return {
    ok: res.actionLog.ok,
    summary: res.actionLog.summary,
    details: res.result,
  };
}

export async function askQuranAssistant(params: {
  prompt: string;
  userRole: 'student' | 'teacher' | 'sheikh' | 'team';
  userId?: number | null;
  userLabel: string;
  history?: AIChatHistoryItem[];
  image?: { base64: string; mimeType: string } | null;
}): Promise<{
  reply: string;
  model: string;
  actionsExecuted: ExecutedAIAction[];
  recitation?: QuranRecitationPayload | null;
  pendingWhatsapp?: PendingWhatsappAction | null;
}> {
  const settings = await getPlatformAiSettings();

  if (!settings || (!settings.ai_enabled && params.userRole !== 'sheikh')) {
    throw new Error('المساعد الذكي معطّل حالياً من قِبل إدارة المنصة.');
  }

  const ctx = buildAssistantSystemContext({
    prompt: params.prompt,
    userRole: params.userRole,
    userLabel: params.userLabel,
    settings,
    hasImage: Boolean(params.image?.base64),
    history: params.history,
  });

  const instant = await tryInstantAssistantPaths({
    ...params,
    canExecuteSheikhCommands: ctx.canExecuteSheikhCommands,
    allowPointsModification: ctx.allowPointsModification,
  });
  if (instant) {
    return instant;
  }

  const ai = getAiClient();
  if (!ai) {
    throw new Error('خدمة الذكاء الاصطناعي غير متصلة بمفتاح API على الخادم حالياً.');
  }

  // Only warm/load world reciters quickly when recitation is requested; never stall general Q&A
  if (ctx.looksLikeRecitation) {
    await Promise.race([
      ensureWorldRecitersLoaded().catch(() => undefined),
      new Promise<void>((r) => setTimeout(r, 900)),
    ]);
  } else {
    void ensureWorldRecitersLoaded().catch(() => undefined);
  }

  const activeTools = ctx.looksLikePlatformAdminCmd
    ? [{ functionDeclarations: SHEIKH_TOOL_DECLARATIONS }]
    : ctx.looksLikeParentWhatsappCmd
    ? [{ functionDeclarations: [SEND_PARENT_WHATSAPP_TOOL, SEND_WHATSAPP_GROUP_TOOL] }]
    : ctx.looksLikeRecitation
    ? [{ functionDeclarations: [PLAY_QURAN_RECITATION_TOOL] }]
    : undefined;

  const runSingleAttempt = async (attempt: AiModelAttempt): Promise<{
    reply: string;
    model: string;
    actionsExecuted: ExecutedAIAction[];
    recitation?: QuranRecitationPayload | null;
    pendingWhatsapp?: PendingWhatsappAction | null;
  }> => {
    if (attempt.delayMs > 0) {
      await new Promise((r) => setTimeout(r, attempt.delayMs));
    }

    const contents = buildAlternatingContents(params.history, params.prompt, params.image);
    const actionsExecuted: ExecutedAIAction[] = [];
    let recitationPayload: QuranRecitationPayload | null = null;
    let pendingWhatsapp: PendingWhatsappAction | null = null;
    let lastSentWhatsappMessage: string | null = null;
    let reply = '';

    try {
      for (let step = 0; step < 3; step++) {
        const response = await runWithTimeout(
          ai.models.generateContent({
            model: attempt.model,
            contents,
            config: {
              systemInstruction: ctx.systemInstruction,
              thinkingConfig: { thinkingLevel: attempt.thinkingLevel },
              ...(activeTools ? { tools: activeTools } : {}),
            },
          }),
          attempt.timeoutMs
        );

        const candidateContent = response.candidates?.[0]?.content;
        const calls = response.functionCalls;

        if (calls && calls.length > 0 && candidateContent) {
          contents.push(candidateContent);
          const functionResponseParts = [];
          let onlyRecitationCalled = true;
          let hasInspectionTool = false;

          for (const call of calls) {
            const toolName = call.name || '';
            const toolArgs = (call.args || {}) as Record<string, unknown>;
            if (toolName === 'get_platform_snapshot') {
              hasInspectionTool = true;
            }

            if (toolName === 'play_quran_recitation') {
              try {
                const rawRules = Array.isArray(toolArgs.ayahReciters)
                  ? (toolArgs.ayahReciters as Array<Record<string, unknown>>)
                      .filter((item) => item && typeof item.reciter === 'string' && item.reciter.trim())
                      .map((item): AyahReciterRule => ({
                        ayahNumber: item.ayahNumber !== undefined ? Number(item.ayahNumber) : undefined,
                        fromAyah: item.fromAyah !== undefined ? Number(item.fromAyah) : undefined,
                        toAyah: item.toAyah !== undefined ? Number(item.toAyah) : undefined,
                        reciter: String(item.reciter),
                      }))
                  : undefined;
                const rawList = Array.isArray(toolArgs.reciterList)
                  ? toolArgs.reciterList.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
                  : undefined;

                const rec = await buildQuranRecitation({
                  surahNumber: toolArgs.surahNumber !== undefined ? Number(toolArgs.surahNumber) : undefined,
                  fromAyah: toolArgs.fromAyah !== undefined ? Number(toolArgs.fromAyah) : undefined,
                  toAyah: toolArgs.toAyah !== undefined ? Number(toolArgs.toAyah) : undefined,
                  reciter: typeof toolArgs.reciter === 'string' ? toolArgs.reciter : undefined,
                  reciterMode: typeof toolArgs.reciterMode === 'string' ? toolArgs.reciterMode : undefined,
                  ayahReciters: rawRules,
                  reciterList: rawList,
                  randomChoice: Boolean(toolArgs.randomChoice),
                  pauseMode: typeof toolArgs.pauseMode === 'string' ? toolArgs.pauseMode : undefined,
                  pauseSeconds: toolArgs.pauseSeconds !== undefined ? Number(toolArgs.pauseSeconds) : undefined,
                });
                recitationPayload = rec;
                const rangeDesc =
                  rec.fromAyah === rec.toAyah
                    ? `الآية ${rec.fromAyah}`
                    : `الآيات ${rec.fromAyah} إلى ${rec.toAyah}`;
                actionsExecuted.push({
                  tool: 'play_quran_recitation',
                  label: rec.isRandomSelection
                    ? 'تلاوة عشوائية على ذوقي'
                    : rec.isMultiReciter
                    ? 'تلاوة متنوعة بعدة قراء'
                    : `تلاوة ${rec.reciterName}`,
                  ok: true,
                  summary: `سورة ${rec.surahName} (${rangeDesc})`,
                });
                functionResponseParts.push({
                  functionResponse: {
                    id: call.id,
                    name: toolName,
                    response: {
                      ok: true,
                      reciter: rec.reciterName,
                      isMultiReciter: Boolean(rec.isMultiReciter),
                      isRandomSelection: Boolean(rec.isRandomSelection),
                      surahName: rec.surahName,
                      fromAyah: rec.fromAyah,
                      toAyah: rec.toAyah,
                      pauseMode: rec.pauseMode,
                      pauseSeconds: rec.pauseSeconds,
                      ayahCount: rec.tracks.length,
                    },
                  },
                });
              } catch (recErr) {
                onlyRecitationCalled = false;
                const msg = recErr instanceof Error ? recErr.message : 'تعذر تجهيز التلاوة.';
                actionsExecuted.push({
                  tool: 'play_quran_recitation',
                  label: 'تلاوة القرآن الكريم',
                  ok: false,
                  summary: msg,
                });
                functionResponseParts.push({
                  functionResponse: {
                    id: call.id,
                    name: toolName,
                    response: { ok: false, error: msg },
                  },
                });
              }
              continue;
            }

            onlyRecitationCalled = false;
            const allowToolExecution =
              ctx.canExecuteSheikhCommands ||
              (ctx.canSendParentWhatsapp &&
                (toolName === 'send_parent_whatsapp_message' || toolName === 'send_whatsapp_group_message'));
            if (!allowToolExecution) {
              functionResponseParts.push({
                functionResponse: {
                  id: call.id,
                  name: toolName,
                  response: { ok: false, error: 'هذه الأداة متاحة للإدارة فقط.' },
                },
              });
              continue;
            }

            const execRes = await executeSheikhTool(toolName, toolArgs, {
              role: params.userRole === 'team' ? 'team' : 'sheikh',
              userId: params.userId,
              label: params.userLabel,
              allowPointsModification: ctx.allowPointsModification,
              confirmWhatsappDispatch: false,
            });
            if (execRes.pendingWhatsapp) {
              pendingWhatsapp = execRes.pendingWhatsapp;
            }
            if (toolName === 'send_parent_whatsapp_message') {
              const maybeMsg = (execRes.result as Record<string, unknown> | undefined)?.messageSent;
              if (typeof maybeMsg === 'string' && maybeMsg.trim()) {
                lastSentWhatsappMessage = maybeMsg.trim();
              }
            }
            actionsExecuted.push(execRes.actionLog);
            functionResponseParts.push({
              functionResponse: {
                id: call.id,
                name: toolName,
                response: execRes.result,
              },
            });
          }

          if (onlyRecitationCalled && recitationPayload) {
            const rangeDesc =
              recitationPayload.fromAyah === recitationPayload.toAyah
                ? `الآية ${recitationPayload.fromAyah}`
                : `الآيات ${recitationPayload.fromAyah} إلى ${recitationPayload.toAyah}`;
            reply = recitationPayload.isRandomSelection
              ? recitationPayload.isMultiReciter
                ? `اخترتُ لكم على ذوقي: سورة ${recitationPayload.surahName} (${rangeDesc}) بتلاوة متصلة متنوعة (${recitationPayload.reciterName}):`
                : `اخترتُ لكم على ذوقي تلاوة فضيلة ${recitationPayload.reciterName} — سورة ${recitationPayload.surahName} (${rangeDesc}):`
              : recitationPayload.isMultiReciter
              ? recitationPayload.fromAyah === recitationPayload.toAyah
                ? `إليكم تلاوة متصلة للآية (${recitationPayload.fromAyah}) من سورة ${recitationPayload.surahName} بصوت ${recitationPayload.tracks.length} قارئاً متتاليين (${recitationPayload.reciterName}):`
                : `إليكم تلاوة متصلة متنوعة لكل آية بصوت قارئ — سورة ${recitationPayload.surahName} (${rangeDesc}) · ${recitationPayload.reciterName}:`
              : `إليكم تلاوة فضيلة ${recitationPayload.reciterName} — سورة ${recitationPayload.surahName} (${rangeDesc}):`;
            break;
          }

          if (pendingWhatsapp) {
            reply =
              pendingWhatsapp.kind === 'group'
                ? '📝 جهّزتُ لك رسالة واتساب لجروب المنصة الرئيسي. راجعها أو عدّلها في البطاقة بالأسفل ثم اضغط «تأكيد وإرسال الآن».'
                : `📝 جهّزتُ لك رسالة واتساب مخصصة إلى *${pendingWhatsapp.targetLabel}* (${pendingWhatsapp.recipientCount} رقم${
                    pendingWhatsapp.sharedFamilyPhonesCount
                      ? ` — مع دمج الإخوة في ${pendingWhatsapp.sharedFamilyPhonesCount} أسرة`
                      : ''
                  }). يمكنك تعديل النص في البطاقة بالأسفل ثم الضغط على «تأكيد وإرسال الآن».`;
            break;
          }

          if (!hasInspectionTool && actionsExecuted.length > 0 && actionsExecuted.every((a) => a.ok)) {
            if (lastSentWhatsappMessage) {
              reply = `✅ تم التنفيذ فوراً: ${actionsExecuted.map((a) => a.summary).join('، ')}.\n\n📨 *نموذج من الرسالة المخصصة التي تم إرسالها:*\n${lastSentWhatsappMessage}`;
            } else {
              reply = `تم التنفيذ فوراً: ${actionsExecuted.map((a) => a.summary).join('، ')}.`;
            }
            break;
          }

          contents.push({ role: 'user', parts: functionResponseParts });
          continue;
        }

        reply = response.text?.trim() || '';
        if (!reply && actionsExecuted.length === 0 && activeTools) {
          const fallbackResp = await runWithTimeout(
            ai.models.generateContent({
              model: attempt.model,
              contents,
              config: {
                systemInstruction: ctx.systemInstruction,
                thinkingConfig: { thinkingLevel: attempt.thinkingLevel },
              },
            }),
            attempt.timeoutMs
          );
          reply = fallbackResp.text?.trim() || '';
        }
        break;
      }

      if (!reply) {
        if (actionsExecuted.length > 0) {
          reply = `تم تنفيذ الإجراءات التالية بأمركم: ${actionsExecuted.map((a) => a.summary).join('، ')}.`;
        } else {
          throw new Error('لم يتم استلام رد نصي من النموذج، جاري المحاولة بالنموذج البديل.');
        }
      }

      clearModelCooldown(attempt.model);
      return { reply, model: attempt.model, actionsExecuted, recitation: recitationPayload, pendingWhatsapp };
    } catch (err) {
      if (actionsExecuted.length > 0) {
        return {
          reply: `تم تنفيذ الإجراءات التالية بأمركم: ${actionsExecuted.map((a) => a.summary).join('، ')}.`,
          model: attempt.model,
          actionsExecuted,
          recitation: recitationPayload,
          pendingWhatsapp,
        };
      }
      markModelCooldown(attempt.model, String(err));
      throw err;
    }
  };

  const attempts = buildOrderedModelAttempts(ctx.looksLikeParentWhatsappCmd);
  let lastErr: unknown = null;

  // For pure Q&A (no mutating tools), race primary + hedged backup if primary takes > 4.2s
  if (!activeTools) {
    try {
      const primary = attempts[0];
      const hedgeCandidate: AiModelAttempt = {
        model: primary.model === 'gemini-3.5-flash-lite' ? 'gemini-4-hydrogen' : 'gemini-3.5-flash-lite',
        thinkingLevel: primary.model === 'gemini-3.5-flash-lite' ? ThinkingLevel.LOW : ThinkingLevel.MINIMAL,
        timeoutMs: 11_000,
        delayMs: 0,
      };

      const primaryPromise = runSingleAttempt(primary);
      let hedgeTimer: ReturnType<typeof setTimeout> | null = null;
      const hedgedPromise = new Promise<Awaited<ReturnType<typeof runSingleAttempt>>>((resolve, reject) => {
        let settled = false;
        const failIfAuth = (err: unknown) => {
          if (isNonRetryableAuthError(String(err)) && !settled) {
            settled = true;
            if (hedgeTimer) clearTimeout(hedgeTimer);
            reject(err);
          }
        };

        primaryPromise.then(
          (val) => {
            if (!settled) {
              settled = true;
              if (hedgeTimer) clearTimeout(hedgeTimer);
              resolve(val);
            }
          },
          (err) => {
            failIfAuth(err);
            if (!settled) {
              if (hedgeTimer) clearTimeout(hedgeTimer);
              runSingleAttempt(hedgeCandidate).then(
                (val2) => {
                  if (!settled) {
                    settled = true;
                    resolve(val2);
                  }
                },
                (err2) => {
                  if (!settled) {
                    settled = true;
                    reject(err2);
                  }
                }
              );
            }
          }
        );

        // If primary hasn't answered within 4.2s, launch backup model in parallel
        hedgeTimer = setTimeout(() => {
          if (settled) return;
          runSingleAttempt(hedgeCandidate).then(
            (val2) => {
              if (!settled) {
                settled = true;
                resolve(val2);
              }
            },
            () => {
              // Let primary finish or trigger fallback on reject
            }
          );
        }, 4_200);
      });

      const hedgedResult = await hedgedPromise;
      void logAudit({
        actorType: 'ai',
        actorId: params.userId ?? null,
        actorLabel: params.userLabel,
        action: 'ai_assistant_query',
        targetType: params.userRole,
        details: `${params.prompt.slice(0, 120)}`,
      }).catch(() => undefined);
      return hedgedResult;
    } catch (err) {
      lastErr = err;
      if (isNonRetryableAuthError(String(err))) {
        await logTechnical('error', 'gemini_ai', 'فشل استدعاء نموذج المساعد الذكي', String(lastErr));
        throw new Error(mapGeminiErrorMessage(lastErr, 'chat'));
      }
    }
  }

  // Sequential resilient wave retries (handles mutating tool paths AND post-hedge recovery waves)
  const retryList = !activeTools ? attempts.slice(1) : attempts;
  for (const attempt of retryList) {
    try {
      const result = await runSingleAttempt(attempt);
      void logAudit({
        actorType: 'ai',
        actorId: params.userId ?? null,
        actorLabel: params.userLabel,
        action: result.actionsExecuted.length > 0 ? 'ai_command_executed' : 'ai_assistant_query',
        targetType: params.userRole,
        details: `${params.prompt.slice(0, 120)}${
          result.actionsExecuted.length > 0
            ? ` | إجراءات: ${result.actionsExecuted.map((a) => a.tool).join(',')}`
            : ''
        }`,
      }).catch(() => undefined);
      return result;
    } catch (err) {
      lastErr = err;
      if (isNonRetryableAuthError(String(err))) {
        break;
      }
    }
  }

  await logTechnical('error', 'gemini_ai', 'فشل استدعاء نموذج المساعد الذكي', String(lastErr));
  throw new Error(mapGeminiErrorMessage(lastErr, 'chat'));
}

export async function askQuranAssistantStream(params: {
  prompt: string;
  userRole: 'student' | 'teacher' | 'sheikh' | 'team';
  userId?: number | null;
  userLabel: string;
  history?: AIChatHistoryItem[];
  image?: { base64: string; mimeType: string } | null;
  signal?: AbortSignal;
  onChunk: (delta: string) => void;
}): Promise<{
  reply: string;
  model: string;
  actionsExecuted: ExecutedAIAction[];
  recitation?: QuranRecitationPayload | null;
  pendingWhatsapp?: PendingWhatsappAction | null;
}> {
  const settings = await getPlatformAiSettings();

  if (!settings || (!settings.ai_enabled && params.userRole !== 'sheikh')) {
    throw new Error('المساعد الذكي معطّل حالياً من قِبل إدارة المنصة.');
  }

  const ctx = buildAssistantSystemContext({
    prompt: params.prompt,
    userRole: params.userRole,
    userLabel: params.userLabel,
    settings,
    hasImage: Boolean(params.image?.base64),
    history: params.history,
  });

  const instant = await tryInstantAssistantPaths({
    prompt: params.prompt,
    userRole: params.userRole,
    userId: params.userId,
    userLabel: params.userLabel,
    image: params.image,
    canExecuteSheikhCommands: ctx.canExecuteSheikhCommands,
    allowPointsModification: ctx.allowPointsModification,
  });
  if (instant) {
    params.onChunk(instant.reply);
    return instant;
  }

  // Tool-calling or Quran recitation requests use the fast resilient non-stream engine and emit final text
  if (ctx.looksLikePlatformAdminCmd || ctx.looksLikeParentWhatsappCmd || ctx.looksLikeRecitation) {
    const res = await askQuranAssistant({
      prompt: params.prompt,
      userRole: params.userRole,
      userId: params.userId,
      userLabel: params.userLabel,
      history: params.history,
      image: params.image,
    });
    params.onChunk(res.reply);
    return res;
  }

  const ai = getAiClient();
  if (!ai) {
    throw new Error('خدمة الذكاء الاصطناعي غير متصلة بمفتاح API على الخادم حالياً.');
  }

  void ensureWorldRecitersLoaded().catch(() => undefined);

  const attempts = buildOrderedModelAttempts();
  let lastErr: unknown = null;

  for (const attempt of attempts) {
    if (params.signal?.aborted) {
      throw new Error('تم إلغاء الطلب.');
    }
    if (attempt.delayMs > 0) {
      await new Promise((r) => setTimeout(r, attempt.delayMs));
    }

    const attemptAbort = new AbortController();
    const onParentAbort = () => attemptAbort.abort();
    params.signal?.addEventListener('abort', onParentAbort, { once: true });

    let firstChunkTimer: ReturnType<typeof setTimeout> | null = null;
    let firstChunkTimedOut = false;
    let emittedAnyChunk = false;
    let fullText = '';

    try {
      const contents = buildAlternatingContents(params.history, params.prompt, params.image);
      const firstChunkBudget = attempt.model === 'gemini-3.5-flash-lite' ? 6_000 : 11_000;

      firstChunkTimer = setTimeout(() => {
        if (!emittedAnyChunk) {
          firstChunkTimedOut = true;
          attemptAbort.abort();
        }
      }, firstChunkBudget);

      const stream = await ai.models.generateContentStream({
        model: attempt.model,
        contents,
        config: {
          systemInstruction: ctx.systemInstruction,
          abortSignal: attemptAbort.signal,
          thinkingConfig: { thinkingLevel: attempt.thinkingLevel },
        },
      });

      for await (const chunk of stream) {
        if (params.signal?.aborted) break;
        const delta = chunk.text || '';
        if (!delta) continue;
        if (!emittedAnyChunk) {
          emittedAnyChunk = true;
          if (firstChunkTimer) {
            clearTimeout(firstChunkTimer);
            firstChunkTimer = null;
          }
        }
        fullText += delta;
        params.onChunk(delta);
      }

      if (firstChunkTimer) {
        clearTimeout(firstChunkTimer);
        firstChunkTimer = null;
      }

      const trimmed = fullText.trim();
      if (!trimmed) {
        throw new Error(firstChunkTimedOut ? 'Gemini first-chunk deadline exceeded' : 'لم يتم استلام رد نصي من النموذج.');
      }

      clearModelCooldown(attempt.model);
      void logAudit({
        actorType: 'ai',
        actorId: params.userId ?? null,
        actorLabel: params.userLabel,
        action: 'ai_assistant_query',
        targetType: params.userRole,
        details: `${params.prompt.slice(0, 120)}`,
      }).catch(() => undefined);

      return { reply: trimmed, model: attempt.model, actionsExecuted: [], recitation: null };
    } catch (err) {
      if (firstChunkTimer) {
        clearTimeout(firstChunkTimer);
        firstChunkTimer = null;
      }
      if (params.signal?.aborted) {
        throw err;
      }
      if (emittedAnyChunk && fullText.trim().length > 15) {
        return { reply: fullText.trim(), model: attempt.model, actionsExecuted: [], recitation: null };
      }
      lastErr = firstChunkTimedOut ? new Error('Gemini request deadline exceeded') : err;
      const errStr = String(lastErr);
      markModelCooldown(attempt.model, errStr);
      if (isNonRetryableAuthError(errStr)) {
        break;
      }
    } finally {
      params.signal?.removeEventListener('abort', onParentAbort);
    }
  }

  await logTechnical('error', 'gemini_ai', 'فشل استدعاء نموذج المساعد الذكي', String(lastErr));
  throw new Error(mapGeminiErrorMessage(lastErr, 'chat'));
}

export type TourSceneKey =
  | 'intro_auth'
  | 'topbar_overview'
  | 'students_bar'
  | 'wirds_grading'
  | 'teachers_groups'
  | 'attendance_cron'
  | 'points_rewards'
  | 'quran_recitation_49'
  | 'ai_voice_control'
  | 'student_portal'
  | 'leaderboard_telegram'
  | 'community_support_team';

export type TourFocusRole = 'all' | 'sheikh_teacher' | 'student' | 'team';

export interface TourButtonStep {
  targetId: string;
  buttonLabel: string;
  explanation: string;
}

export interface PlatformTourScene {
  id: string;
  sceneKey: TourSceneKey;
  sidebarLabel: string;
  title: string;
  badge: string;
  summaryPoints: string[];
  buttonSteps: TourButtonStep[];
  narration: string;
  durationHintSec: number;
}

export interface PlatformTourScript {
  title: string;
  subtitle: string;
  focusRole: TourFocusRole;
  model: string;
  scriptSource?: 'gemini_live' | 'curated_fallback';
  modelNotice?: string | null;
  scenes: PlatformTourScene[];
}

const VALID_SCENE_KEYS: TourSceneKey[] = [
  'intro_auth',
  'topbar_overview',
  'students_bar',
  'wirds_grading',
  'teachers_groups',
  'attendance_cron',
  'points_rewards',
  'quran_recitation_49',
  'ai_voice_control',
  'student_portal',
  'leaderboard_telegram',
  'community_support_team',
];

const SIDEBAR_LABELS: Record<TourSceneKey, string> = {
  intro_auth: 'بوابة الدخول',
  topbar_overview: 'لوحة القيادة',
  students_bar: 'إدارة الطلاب',
  wirds_grading: 'الحلقات والتسميع',
  teachers_groups: 'إدارة المعلمين',
  attendance_cron: 'الحضور والغياب',
  points_rewards: 'النقاط والمكافآت',
  quran_recitation_49: 'تلاوة 49 قارئاً',
  ai_voice_control: 'المساعد الذكي',
  student_portal: 'لوحة الطالب',
  leaderboard_telegram: 'لوحة الشرف وتليجرام',
  community_support_team: 'الدعم والأمان والفريق',
};

const CANONICAL_BUTTON_STEPS: Record<TourSceneKey, TourButtonStep[]> = {
  intro_auth: [
    {
      targetId: 'role_tabs',
      buttonLabel: 'تبويبات الصلاحيات (طالب · معلم · شيخ · فريق العمل)',
      explanation: 'تختار من هنا نوع حسابك قبل الدخول؛ الطالب بكود STD، والمعلم بكود tch_، والشيخ بالاسم والهاتف، وفريق العمل برمز التطوير.',
    },
    {
      targetId: 'auth_inputs',
      buttonLabel: 'حقول الدخول وأيقونة العين لكلمة المرور',
      explanation: 'اكتب اسم المستخدم أو كود الطالب أو رقم الهاتف مع كلمة المرور، واضغط أيقونة العين لإظهار كلمة المرور والتأكد منها قبل الدخول.',
    },
    {
      targetId: 'login_submit',
      buttonLabel: 'زر «دخول» وزر «إنشاء حساب جديد»',
      explanation: 'زر دخول يفتح لوحتك فوراً مع حفظ الجلسة، بينما زر إنشاء حساب جديد ينقلك لتسجيل طالب جديد أو تقديم طلب انضمام معلم.',
    },
    {
      targetId: 'quick_accounts',
      buttonLabel: 'الحسابات المرتبطة و«فيديو الشرح» و«تثبيت التطبيق»',
      explanation: 'تظهر هنا حسابات الطلاب المرتبطة على نفس الجهاز (حتى 5 حسابات) للدخول بنقرة واحدة، مع أزرار تثبيت التطبيق ومشاهدة فيديو الشرح.',
    },
  ],
  topbar_overview: [
    {
      targetId: 'top_tour',
      buttonLabel: 'زر «فيديو شرح المنصة»',
      explanation: 'زر أزرق ثابت في أعلى المنصة يفتح هذا الدليل التفاعلي بالذكاء الاصطناعي لتصفح شرح كل زر وميزة في أي وقت.',
    },
    {
      targetId: 'top_notif',
      buttonLabel: 'زر جرس الإشعارات',
      explanation: 'للشيخ وفريق العمل؛ يفتح نافذة إرسال إشعار فوري للجميع أو لحلقة معينة أو لطالب محدد ويصل في نفس اللحظة.',
    },
    {
      targetId: 'top_refresh',
      buttonLabel: 'زر «تحديث»',
      explanation: 'يعيد تحميل أحدث الإحصائيات والطلاب والحضور والنقاط مباشرة من الخادم مع استمرار التحديث التلقائي المباشر.',
    },
    {
      targetId: 'top_add_logout',
      buttonLabel: 'زرا «إضافة حساب» و«خروج»',
      explanation: 'زر إضافة حساب يرجعك لبوابة الدخول لفتح حساب آخر على المنصة، وزر خروج ينهي جلستك الحالية بأمان تام.',
    },
  ],
  students_bar: [
    {
      targetId: 'btn_add_student',
      buttonLabel: 'نموذج وزر «إضافة طالب وتفعيله فوراً»',
      explanation: 'أدخل اسم الطالب وهاتفه وعمره واختر هل هو خاتم للقرآن أم لا وحلقته، وبالضغط يتم إنشاء كوده واسم مستخدمه وتفعيله فوراً.',
    },
    {
      targetId: 'btn_open_wirds',
      buttonLabel: 'زر «تقييم الماضي واللوح» على شريط الطالب',
      explanation: 'بضغطة على أي طالب أو هذا الزر تُفتح بطاقة التسميع اليومي الخاصة به مباشرة لوضع أوراده ورصد درجاته.',
    },
    {
      targetId: 'btn_att_present_absent',
      buttonLabel: 'زرا الحضور السريع: «حاضر» و«غائب (-20)»',
      explanation: 'سجل حضور الطالب أو غيابه من نفس الشريط بضغطة واحدة؛ وعند اختيار غائب يُخصم 20 نقطة تلقائياً من رصيده.',
    },
    {
      targetId: 'btn_att_excused_actions',
      buttonLabel: 'أزرار «بعذر» و«إيقاف / تفعيل» و«حذف»',
      explanation: 'زر بعذر يوثق العذر ويسترد الـ20 نقطة المخصومة تلقائياً بالمعاملة العكسية، وتتيح أزرار الحالة تعليق الحساب أو تفعيله.',
    },
  ],
  wirds_grading: [
    {
      targetId: 'btn_toggle_khatem',
      buttonLabel: 'زر تبديل حالة الطالب «خاتم / غير خاتم»',
      explanation: 'يحوّل مسار الطالب بنقرة واحدة؛ فالطالب الخاتم يظهر له قسم الماضي للمراجعة فقط، وغير الخاتم يظهر له الماضي واللوح معاً.',
    },
    {
      targetId: 'btn_add_wird_draft',
      buttonLabel: 'أزرار «إضافة ماضي» و«إضافة لوح جديد» و«حفظ وإرسال»',
      explanation: 'تضيف بها أكثر من مقطع تسميع في نفس اليوم مع ملاحظات وتاريخ مستهدف، ثم تضغط حفظ وإرسال ليظهر فوراً في صفحة الطالب.',
    },
    {
      targetId: 'btn_grade_numbers',
      buttonLabel: 'أزرار رصد الدرجة السريعة «10 / 9 / 8 / 7»',
      explanation: 'ترصد درجة الطالب فورياً وتضيف نقاط الحفظ اليومي لحسابه مع تسجيل المقيّم وتوقيت التقييم تلقائياً.',
    },
    {
      targetId: 'btn_grade_repeat_next',
      buttonLabel: 'زر «إعادة» وخانة «حفظ الغد» وزر «حذف»',
      explanation: 'اختيار «إعادة» يرحّل نفس المقرر تلقائياً ليوم الغد دون حذف السجل، وتساعدك خانة الغد في كتابة المقرر التالي مباشرة.',
    },
  ],
  teachers_groups: [
    {
      targetId: 'btn_teacher_approve',
      buttonLabel: 'أزرار «اعتماد وتفعيل» و«تعليق / حذف» المعلمين',
      explanation: 'في تبويب إدارة المعلمين يعتمد الشيخ طلبات المعلمين الجدد لتفعيل دخولهم، أو يعلق أي حساب عند الحاجة.',
    },
    {
      targetId: 'btn_create_group',
      buttonLabel: 'نموذج وزر «إنشاء حلقة جديدة»',
      explanation: 'أنشئ حلقة تحفيظ وحدد المعلم المسؤول وأيام الانعقاد والهدف اليومي من الصفحات ليختارها الطلاب عند التسجيل.',
    },
    {
      targetId: 'btn_assign_task',
      buttonLabel: 'أزرار «تسجيل تسميع مخصص» و«إرسال واجب»',
      explanation: 'من تبويب الحلقات يمكنك تسجيل تسميع مخصص بالآيات والتكرار أو إرسال واجب وتكليف لحلقة كاملة أو طالب معين.',
    },
    {
      targetId: 'btn_reg_toggles',
      buttonLabel: 'مفاتيح «فتح تسجيل الطلاب والمعلمين» وزر «حفظ»',
      explanation: 'من تبويب إدارة التسجيل تفتح أو تغلق استقبال حسابات جديدة للطلاب أو المعلمين بضغطة واحدة وتُحفظ فوراً.',
    },
  ],
  attendance_cron: [
    {
      targetId: 'btn_cron_cycle',
      buttonLabel: 'مؤشر الدورة اليومية (تجدد تلقائي 3:00 صباحاً بتوقيت القاهرة)',
      explanation: 'تتجدد صفحة اليوم الدراسي تلقائياً الساعة الثالثة فجراً بتوقيت القاهرة لبدء تسجيل حضور وتسميع اليوم الجديد بدقة.',
    },
    {
      targetId: 'btn_mark_attendance',
      buttonLabel: 'نموذج وزر «اعتماد الحضور والغياب بالتاريخ»',
      explanation: 'اختر الطالب والتاريخ والحالة (حاضر أو غائب أو بعذر) واكتب السبب ثم اضغط اعتماد لتحديث السجل والنقاط فوراً.',
    },
    {
      targetId: 'btn_add_holiday',
      buttonLabel: 'نموذج وزر «إضافة عطلة رسمية»',
      explanation: 'سجل تواريخ الإجازات والأعياد الرسمية ليتم استثناء هذه الأيام تلقائياً من احتساب الغياب على جميع الطلاب.',
    },
    {
      targetId: 'btn_absence_ledger',
      buttonLabel: 'جدول «دفتر خصومات الغياب والمعاملات العكسية»',
      explanation: 'يعرض بشفافية كل خصم (-20 نقطة) مع توضيح ما إذا كان نشطاً أو تم استرداده (+20 نقطة) بعد تقديم العذر.',
    },
  ],
  points_rewards: [
    {
      targetId: 'btn_points_adjust',
      buttonLabel: 'نموذج «تسجيل معاملة النقاط» واستعراض السجل',
      explanation: 'أضف مكافأة تشجيعية أو خصم تكرار (-5) أو تعديل إداري لأي طالب مع كتابة السبب والاطلاع على كشف نقاطه الكامل.',
    },
    {
      targetId: 'btn_create_reward',
      buttonLabel: 'نموذج وزر «إضافة مكافأة جديدة» مع صورة',
      explanation: 'أضف جائزة جديدة لكتالوج المنصة مع تحديد قيمتها بالنقاط وعدد القطع المتاحة وإرفاق صورة توضيحية لها.',
    },
    {
      targetId: 'btn_reward_approve_reject',
      buttonLabel: 'أزرار «اعتماد» و«رفض» طلبات المكافآت',
      explanation: 'عند طلب الطالب لجائزة يظهر طلبه هنا؛ وبالضغط على اعتماد تُخصم النقاط وتُحجز الجائزة، أو رفض لإعادة النقاط للطالب.',
    },
    {
      targetId: 'btn_delete_reward',
      buttonLabel: 'زر «حذف الجائزة»',
      explanation: 'لإزالة أي جائزة انتهت كميتها أو لم تعد متاحة في المتجر من قائمة المكافآت الظاهرة للطلاب.',
    },
  ],
  quran_recitation_49: [
    {
      targetId: 'btn_reciter_select',
      buttonLabel: 'مكتبة 49 قارئاً (ياسر الدوسري · ناصر القطامي · العفاسي · الحصري)',
      explanation: 'اطلب أي سورة أو آية بصوت قارئك المفضل من بين 49 شيخاً من مشاهير القراء وتنطلق التلاوة فوراً بنفس الصوت المطلوب.',
    },
    {
      targetId: 'btn_pause_mode',
      buttonLabel: 'أوضاع الترديد والفواصل (متصل · ثوانٍ محددة · حسب طول الآية)',
      explanation: 'تعمل التلاوة متصلة بدون تقطيع افتراضياً، ويمكنك طلب مهلة ثوانٍ محددة أو وقتاً تلقائياً يناسب طول كل آية ليرددها الطالب.',
    },
    {
      targetId: 'btn_ayah_track',
      buttonLabel: 'شريط الآيات والتحميل المسبق بدون انقطاع',
      explanation: 'يعرض الآية القرآنية بالتشكيل الكامل مع تحميل مسبق للآيات التالية لتنتقل التلاوة بانسيابية تامة دون تأخير.',
    },
    {
      targetId: 'btn_skip_pause',
      buttonLabel: 'زر «تخطي فترة الترديد والانتقال للآية التالية»',
      explanation: 'عند تفعيل الترديد بعد الآيات، يتيح هذا الزر للطالب أو الشيخ تخطي وقت الانتظار والانتقال فوراً للآية التالية.',
    },
  ],
  ai_voice_control: [
    {
      targetId: 'btn_ai_mic',
      buttonLabel: 'أزرار «تحدث صوتياً» و«تصوير / إرفاق صورة مصحف»',
      explanation: 'اضغط للتحدث بالعربية صوتياً أو صوّر صفحة المصحف أو لقطة شاشة بالكاميرا ليفحصها الذكاء الاصطناعي ويجيبك فوراً.',
    },
    {
      targetId: 'btn_ai_send_quick',
      buttonLabel: 'التنفيذ الفوري لحظة الإرسال وأزرار «الأوامر السريعة»',
      explanation: 'بمجرد الضغط على إرسال تُنفذ الأوامر الإدارية والتلاوات والنقاط والحضور في لحظتها مباشرة عبر المسار السريع الفوري.',
    },
    {
      targetId: 'btn_ai_speak_mute',
      buttonLabel: 'زرا «الرد الصوتي التلقائي» و«استماع / إيقاف القراءة»',
      explanation: 'يحول رد المساعد الذكي إلى صوت عربي طبيعي مسموع، ويمكنك تشغيله تلقائياً أو كتمه في أي وقت بنقرة واحدة.',
    },
    {
      targetId: 'btn_ai_rules_save',
      buttonLabel: 'مفاتيح «صلاحيات المساعد» و«مراقبة محادثات الطلاب مع AI»',
      explanation: 'يتحكم الشيخ وفريق العمل في تفعيل المساعد وقواعده وصلاحيات التعديل، مع متابعة حية لكل أسئلة الطلاب وصورهم وردود AI.',
    },
  ],
  student_portal: [
    {
      targetId: 'btn_std_tabs',
      buttonLabel: 'شريط تبويبات الطالب السريعة',
      explanation: 'يتنقل الطالب بين لوحة الطالب، الماضي واللوح، النقاط والحضور، المكافآت، لوحة الشرف، جروب المنصة، الدعم، وحسابي.',
    },
    {
      targetId: 'btn_std_redeem',
      buttonLabel: 'زر «طلب الجائزة الآن» في صفحة المكافآت',
      explanation: 'يستعرض الطالب الجوائز المتاحة وعدد نقاطها، وبضغطة زر يرسل طلب استبدال جائزة فور اكتمال رصيده.',
    },
    {
      targetId: 'btn_std_switcher',
      buttonLabel: 'زر «تبديل الحساب (5/5)»',
      explanation: 'ميزة مخصصة للأسرة لربط حتى 5 حسابات على نفس الهاتف والتبديل بين الحسابات بلمسة واحدة دون خروج.',
    },
    {
      targetId: 'btn_std_add_remove',
      buttonLabel: 'أزرار «إضافة حساب طالب آخر» و«إزالة»',
      explanation: 'تتيح ربط حساب جديد بنفس الجهاز (بحد أقصى 5 حسابات) أو إزالة حساب مرتبط بنقرة واحدة.',
    },
  ],
  leaderboard_telegram: [
    {
      targetId: 'btn_leaderboard_rank',
      buttonLabel: 'لوحة الشرف والترتيب التفاعلية للطلاب والحلقات',
      explanation: 'تعرض مراكز الطلاب الأعلى في النقاط والالتزام والتسميع لتحفيز التنافس الإيجابي داخل كل حلقة وعلى مستوى المنصة.',
    },
    {
      targetId: 'btn_tg_personal_link',
      buttonLabel: 'زر «ربط تليجرام الشخصي لولي الأمر والطالب»',
      explanation: 'رابط مباشر للبوت الشخصي يرسل لولي الأمر والطالب تنبيهات الحضور والغياب والدرجات وتقارير التسميع أولاً بأول.',
    },
    {
      targetId: 'btn_tg_group_join',
      buttonLabel: 'زر «الانضمام لجروب/قناة تليجرام الرسمية للمنصة»',
      explanation: 'ينقل المستخدمين بنقرة واحدة إلى قناة أو جروب المنصة على تليجرام لمتابعة الإعلانات والمسابقات والتكريمات.',
    },
    {
      targetId: 'btn_tg_send_report',
      buttonLabel: 'أزرار «إرسال تقرير فوري» والتقرير الأسبوعي التلقائي',
      explanation: 'ترسل ملخص أداء الأسبوع أو اليوم كاملاً إلى تليجرام أولياء الأمور والقناة الرسمية أسبوعياً أو فوراً بضغطة زر.',
    },
  ],
  community_support_team: [
    {
      targetId: 'btn_community_support',
      buttonLabel: 'زرا «جروب المنصة» و«تواصل مع دعم المنصة»',
      explanation: 'جروب المنصة يجمع الطلاب والمعلمين والشيخ بالرسائل والصور الفورية، وزر الدعم يفتح تذكرة مباشرة لفريق التطوير.',
    },
    {
      targetId: 'btn_settings_security',
      buttonLabel: 'أزرار «حفظ الإعدادات» و«تدوير رمز فريق التطوير»',
      explanation: 'لضبط اسم المنصة وقيم نقاط الحفظ والتكرار والغياب، بينما ينفرد الشيخ المالك بزر تدوير أو تعطيل رمز فريق العمل.',
    },
    {
      targetId: 'btn_team_tools',
      buttonLabel: 'أزرار فريق التطوير (معاينة طالب · قاعدة البيانات · سجل التدقيق)',
      explanation: 'تتيح لفريق العمل معاينة حساب أي طالب لحل مشكلته بتوثيق كامل، وفحص اتصال قاعدة PostgreSQL السحابية وسجل التدقيق.',
    },
    {
      targetId: 'btn_team_lock',
      buttonLabel: 'زر «قفل المنصة للتحديثات / إلغاء القفل»',
      explanation: 'زر طوارئ وصيانة لفريق العمل يغلق المنصة أمام المستخدمين مؤقتاً أثناء التحديثات ويعيد فتحها فوراً عند الانتهاء.',
    },
  ],
};

function buildCuratedPlatformTourScript(
  academyName: string,
  focusRole: TourFocusRole
): PlatformTourScript {
  const allScenes: PlatformTourScene[] = [
    {
      id: 'scene_1_intro_auth',
      sceneKey: 'intro_auth',
      sidebarLabel: SIDEBAR_LABELS.intro_auth,
      title: 'بوابة الدخول وتبويبات الصلاحيات والحسابات السريعة',
      badge: 'الشاشة الأولى',
      summaryPoints: [
        'اختيار تبويب الطالب أو المعلم أو الشيخ أو فريق العمل',
        'حقول الدخول مع أيقونة إظهار كلمة المرور وإنشاء حساب جديد',
        'الدخول السريع حتى 5 حسابات على الجهاز وتثبيت التطبيق PWA',
      ],
      buttonSteps: CANONICAL_BUTTON_STEPS.intro_auth,
      narration:
        'أهلاً بكم في جولة الدليل الشامل داخل منصة الشيخ عمارة السعدني رحمه الله. نبدأ من بوابة الدخول: في الأعلى أربعة أزرار للتبويب بين الطالب والمعلم والشيخ وفريق العمل. بعد كتابة بياناتك وتجربة أيقونة العين لإظهار كلمة المرور، تضغط زر دخول أو زر إنشاء حساب جديد، كما تجد بالأسفل أزرار الدخول السريع لخمسة حسابات وزر تثبيت التطبيق PWA.',
      durationHintSec: 21,
    },
    {
      id: 'scene_2_topbar_overview',
      sceneKey: 'topbar_overview',
      sidebarLabel: SIDEBAR_LABELS.topbar_overview,
      title: 'الشريط العلوي وأزرار التنقل في لوحة القيادة',
      badge: 'الشريط العلوي',
      summaryPoints: [
        'زر فيديو شرح المنصة وجرس إرسال الإشعارات الفورية',
        'زر تحديث الأرقام والبيانات مباشرة من الخادم',
        'زرا إضافة حساب آخر وتسجيل الخروج الآمن',
      ],
      buttonSteps: CANONICAL_BUTTON_STEPS.topbar_overview,
      narration:
        'بعد الدخول ننتقل إلى الشريط العلوي للوحة القيادة: أول زر هو فيديو شرح المنصة لفتح هذا الدليل، وبجانبه زر جرس الإشعارات لإرسال تنبيه فوري للطلاب أو الحلقات. ثم زر تحديث لجلب أحدث الإحصائيات، وأخيراً زر إضافة حساب لفتح حساب آخر بسهولة وزر خروج لإنهاء الجلسة بأمان.',
      durationHintSec: 19,
    },
    {
      id: 'scene_3_students_bar',
      sceneKey: 'students_bar',
      sidebarLabel: SIDEBAR_LABELS.students_bar,
      title: 'تبويب إدارة الطلاب وأزرار التحضير السريع من الشريط',
      badge: 'إدارة الطلاب',
      summaryPoints: [
        'نموذج إضافة طالب جديد وتوليد كوده وتفعيله فوراً',
        'فتح بطاقة الماضي واللوح مباشرة من شريط اسم الطالب',
        'أزرار حاضر وغائب (-20) وبعذر (+20 عكسي) وإيقاف الحساب',
      ],
      buttonSteps: CANONICAL_BUTTON_STEPS.students_bar,
      narration:
        'نضغط من القائمة الجانبية على إدارة الطلاب: من الأعلى نملأ نموذج إضافة طالب جديد ونحدد هل هو خاتم للقرآن وحلقته ثم نضغط إنشاء وتفعيل فوراً. وعلى شريط كل طالب نجد زر تقييم الماضي واللوح، وبجانبه ثلاثة أزرار سريعة للحضور: حاضر، وغائب الذي يخصم عشرين نقطة، وبعذر الذي يستردها تلقائياً، إضافة لأزرار الإيقاف والحذف.',
      durationHintSec: 21,
    },
    {
      id: 'scene_4_wirds_grading',
      sceneKey: 'wirds_grading',
      sidebarLabel: SIDEBAR_LABELS.wirds_grading,
      title: 'بطاقة التسميع اليومي (الماضي واللوح والدرجات والإعادة)',
      badge: 'التسميع اليومي',
      summaryPoints: [
        'زر تبديل حالة الطالب بين خاتم (ماضي فقط) وغير خاتم',
        'أزرار إضافة مقاطع الماضي واللوح وإرسالها لجدول الطالب',
        'أزرار 10، 9، 8، 7 وزر إعادة للترحيل التلقائي للغد',
      ],
      buttonSteps: CANONICAL_BUTTON_STEPS.wirds_grading,
      narration:
        'عند فتح بطاقة التسميع للطالب نرى زر تبديل حالة خاتم أو غير خاتم ليُخفي اللوح الجديد تلقائياً عن الخاتم. بعدها نستخدم أزرار إضافة ماضي وإضافة لوح جديد ثم حفظ وإرسال. وعند سماع التلاوة نضغط مباشرة على أزرار الدرجات من عشرة إلى سبعة، أو نضغط زر إعادة ليرحّل المقرر تلقائياً ليوم الغد، مع خانة كتابة حفظ الغد وزر الحذف.',
      durationHintSec: 22,
    },
    {
      id: 'scene_5_teachers_groups',
      sceneKey: 'teachers_groups',
      sidebarLabel: SIDEBAR_LABELS.teachers_groups,
      title: 'إدارة المعلمين والحلقات وإعدادات فتح التسجيل',
      badge: 'المعلمون والحلقات',
      summaryPoints: [
        'أزرار اعتماد وتفعيل المعلمين الجدد أو تعليقهم',
        'إنشاء الحلقات وتعيين المعلم وهدف الصفحات اليومي',
        'مفاتيح فتح وغلق تسجيل الطلاب والمعلمين الفوري',
      ],
      buttonSteps: CANONICAL_BUTTON_STEPS.teachers_groups,
      narration:
        'نقلب الآن إلى إدارة المعلمين والحلقات: يضغط الشيخ على زر اعتماد وتفعيل لقبول المعلمين الجدد، ثم في تبويب الحلقات نضغط إنشاء حلقة جديدة لتحديد اسمها ومعلمها وأيامها، كما تتيح أزرار التسميع المخصص والواجب متابعة إضافية. وفي تبويب إدارة التسجيل نجد مفاتيح فتح أو إغلاق تسجيل الطلاب والمعلمين وزر حفظ.',
      durationHintSec: 20,
    },
    {
      id: 'scene_6_attendance_cron',
      sceneKey: 'attendance_cron',
      sidebarLabel: SIDEBAR_LABELS.attendance_cron,
      title: 'إدارة الحضور والغياب والعطلات وتجدد 3 صباحاً',
      badge: 'الحضور والعطلات',
      summaryPoints: [
        'تجدد اليوم الدراسي تلقائياً الساعة 3:00 صباحاً بتوقيت القاهرة',
        'نموذج تسجيل الحضور والغياب بتاريخ محدد وسبب واضح',
        'إضافة العطلات الرسمية ودفتر خصومات الغياب العكسية',
      ],
      buttonSteps: CANONICAL_BUTTON_STEPS.attendance_cron,
      narration:
        'في تبويب الحضور والغياب تتجدد صفحة اليوم الدراسي تلقائياً الساعة الثالثة صباحاً بتوقيت القاهرة. نختار الطالب والتاريخ والحالة ثم نضغط زر اعتماد الحالة. وبالأسفل نستخدم نموذج إضافة عطلة رسمية حتى لا يُحتسب غياب في الإجازات، ويظهر دفتر خصومات الغياب لتتبع كل خصم وكل معاملة استرداد عكسية.',
      durationHintSec: 20,
    },
    {
      id: 'scene_7_points_rewards',
      sceneKey: 'points_rewards',
      sidebarLabel: SIDEBAR_LABELS.points_rewards,
      title: 'أزرار إدارة النقاط وكتالوج الجوائز واعتماد المكافآت',
      badge: 'النقاط والمكافآت',
      summaryPoints: [
        'منح نقاط المكافأة أو خصم التكرار (-5) مع كشف السجل',
        'إضافة جائزة جديدة بصورة وتكلفة نقاط ومخزون محدد',
        'أزرار اعتماد أو رفض طلبات المكافآت وحذف الجائزة',
      ],
      buttonSteps: CANONICAL_BUTTON_STEPS.points_rewards,
      narration:
        'ننتقل لتبويب إدارة النقاط والمكافآت: نحدد الطالب ونوع المعاملة سواء مكافأة أو خصم تكرار خمس نقاط أو تعديل إداري ثم نضغط تسجيل المعاملة. وفي تبويب الجوائز نضيف مكافأة جديدة بصورة ونحدد تكلفتها بالنقاط، وعندما يطلب الطالب جائزة نضغط زر اعتماد لخصم نقاطه أو رفض لإلغاء الطلب، مع توفر زر حذف الجائزة.',
      durationHintSec: 21,
    },
    {
      id: 'scene_8_quran_recitation_49',
      sceneKey: 'quran_recitation_49',
      sidebarLabel: SIDEBAR_LABELS.quran_recitation_49,
      title: 'مشغل التلاوة القرآنية لـ 49 قارئاً وأوضاع الترديد',
      badge: '49 قارئاً',
      summaryPoints: [
        '49 شيخاً وقارئاً منهم ياسر الدوسري وناصر القطامي والحصري',
        'تلاوة متصلة بدون تقطيع أو بمهلة ثوانٍ أو وقت يناسب طول الآية للترديد',
        'عرض الآية بالتشكيل مع التحميل المسبق وزر تخطي الفاصل',
      ],
      buttonSteps: CANONICAL_BUTTON_STEPS.quran_recitation_49,
      narration:
        'نصل الآن لميزة التلاوة القرآنية المتكاملة بصوت تسعة وأربعين قارئاً، في مقدمتهم الشيخ ياسر الدوسري والشيخ ناصر القطامي والعفاسي والحصري. عند طلب أي سورة أو آية تنطلق التلاوة فوراً ومتصلة دون انقطاع بين الآيات؛ وإذا طلبت ترك ثوانٍ محددة أو مهلة تناسب طول كل آية للترديد، يتوقف المشغل ليردد الطالب مع توفر زر تخطي الفاصل للانتقال الفوري.',
      durationHintSec: 23,
    },
    {
      id: 'scene_9_ai_voice_control',
      sceneKey: 'ai_voice_control',
      sidebarLabel: SIDEBAR_LABELS.ai_voice_control,
      title: 'المساعد الذكي الفوري بالصوت والكاميرا ومراقبة الطلاب',
      badge: 'تنفيذ فوري AI',
      summaryPoints: [
        'التحدث صوتياً بالعربية أو تصوير وإرفاق صفحة المصحف بالكاميرا',
        'التنفيذ الفوري للأوامر الإدارية والتلاوات لحظة الضغط على إرسال',
        'قواعد التحكم بالمساعد ومتابعة محادثات الطلاب وصورهم حياً',
      ],
      buttonSteps: CANONICAL_BUTTON_STEPS.ai_voice_control,
      narration:
        'في قسم المساعد الذكي يمكنك التحدث بالميكروفون أو الضغط على زر تصوير وإرفاق صورة لفحص صفحات المصحف أو لقطات الشاشة. وبمجرد الضغط على إرسال، يعمل التنفيذ الفوري للأوامر السريعة والتلاوات والنقاط والحضور في لحظتها. كما يتحكم الشيخ في تفعيل الرد الصوتي وقواعد المساعد ويتابع محادثات الطلاب مع الذكاء الاصطناعي أولاً بأول.',
      durationHintSec: 22,
    },
    {
      id: 'scene_10_student_portal',
      sceneKey: 'student_portal',
      sidebarLabel: SIDEBAR_LABELS.student_portal,
      title: 'لوحة الطالب الكاملة وتبديل حتى 5 حسابات على الجهاز',
      badge: 'بوابة الطالب',
      summaryPoints: [
        'تبويبات الماضي واللوح والنقاط والحضور والإشعارات وحسابي',
        'زر طلب الجائزة الآن من كتالوج المكافآت',
        'زر تبديل الحساب للتنقل بين 5 حسابات على نفس الجهاز',
      ],
      buttonSteps: CANONICAL_BUTTON_STEPS.student_portal,
      narration:
        'والآن نقلب داخل واجهة الطالب: يرى الطالب في الأعلى وفي القائمة أزرار لوحة الطالب والماضي واللوح والنقاط والحضور والإشعارات وحسابي. وفي صفحة المكافآت يضغط زر طلب الجائزة الآن عند اكتمال نقاطه. كما يوجد زر تبديل الحساب لفتح نافذة التنقل السريع بين حتى خمسة حسابات على نفس الهاتف بأزرار إضافة حساب وإزالة.',
      durationHintSec: 21,
    },
    {
      id: 'scene_11_leaderboard_telegram',
      sceneKey: 'leaderboard_telegram',
      sidebarLabel: SIDEBAR_LABELS.leaderboard_telegram,
      title: 'لوحة الشرف والترتيب وبوت تليجرام والتقارير الأسبوعية',
      badge: 'الشرف وتليجرام',
      summaryPoints: [
        'لوحة الشرف والترتيب التفاعلية للطلاب المتفوقين والحلقات',
        'ربط بوت تليجرام الشخصي لولي الأمر والطالب والانضمام للجروب',
        'إرسال التقارير الفورية والأسبوعية التلقائية عبر تليجرام',
      ],
      buttonSteps: CANONICAL_BUTTON_STEPS.leaderboard_telegram,
      narration:
        'وفي لوحة الشرف والربط مع تليجرام يظهر ترتيب الطلاب المتفوقين بالنقاط والتسميع لتشجيع المنافسة الشريفة. كما يجد الطالب وولي الأمر زر ربط تليجرام الشخصي لتلقي تنبيهات الحضور والدرجات، وزر الانضمام لجروب المنصة الرسمي على تليجرام، إضافة لأزرار إرسال التقرير الفوري والتقارير الأسبوعية التلقائية لأولياء الأمور.',
      durationHintSec: 22,
    },
    {
      id: 'scene_12_community_support_team',
      sceneKey: 'community_support_team',
      sidebarLabel: SIDEBAR_LABELS.community_support_team,
      title: 'جروب المنصة والدعم الفني والأمان وأزرار فريق التطوير',
      badge: 'الدعم والفريق',
      summaryPoints: [
        'أزرار جروب المنصة الجماعي وفتح تذاكر دعم الطلاب بالصور',
        'حفظ إعدادات المنصة وتدوير رمز فريق العمل من حساب الشيخ',
        'أدوات الفريق: معاينة طالب وقاعدة PostgreSQL وزر قفل المنصة',
      ],
      buttonSteps: CANONICAL_BUTTON_STEPS.community_support_team,
      narration:
        'في المحطة الأخيرة نستعرض زر جروب المنصة للدردشة الجماعية وزر تواصل مع دعم المنصة لرفع المشكلات بالصور. ومن إعدادات الأمان ينفرد الشيخ بزر تدوير أو تعطيل رمز فريق العمل. وأخيراً يملك فريق التطوير أزرار معاينة حساب الطالب، وفحص قاعدة البيانات السحابية، وسجل التدقيق، وزر قفل المنصة للتحديثات عند الصيانة.',
      durationHintSec: 22,
    },
  ];

  const sceneByKey = new Map(allScenes.map((s) => [s.sceneKey, s]));
  const pick = (keys: TourSceneKey[]) => keys.map((k) => sceneByKey.get(k)!).filter(Boolean);

  const selected =
    focusRole === 'student'
      ? pick([
          'intro_auth',
          'student_portal',
          'wirds_grading',
          'quran_recitation_49',
          'attendance_cron',
          'points_rewards',
          'ai_voice_control',
          'leaderboard_telegram',
          'community_support_team',
        ])
      : focusRole === 'sheikh_teacher'
      ? pick([
          'intro_auth',
          'topbar_overview',
          'students_bar',
          'wirds_grading',
          'teachers_groups',
          'attendance_cron',
          'points_rewards',
          'quran_recitation_49',
          'ai_voice_control',
          'leaderboard_telegram',
          'community_support_team',
        ])
      : focusRole === 'team'
      ? pick([
          'intro_auth',
          'topbar_overview',
          'students_bar',
          'quran_recitation_49',
          'ai_voice_control',
          'leaderboard_telegram',
          'community_support_team',
        ])
      : allScenes;

  return {
    title: `الدليل الشامل لكل مميزات ${academyName}`,
    subtitle: 'شرح تفاعلي فوري بالصوت والمؤشر الذكي لكل شاشة وزر وميزة في المنصة',
    focusRole,
    model: 'gemini-3.8-flash-lite-tts',
    scriptSource: 'curated_fallback',
    modelNotice: null,
    scenes: selected,
  };
}

export async function generatePlatformTourScript(params: {
  focusRole?: TourFocusRole;
  forceRefresh?: boolean;
}): Promise<PlatformTourScript> {
  const ai = getAiClient();
  const settings = await db.get<{ academy_name: string }>(
    'SELECT academy_name FROM platform_settings WHERE id = 1'
  );
  const academyName =
    settings?.academy_name || 'منصة الشيخ عمارة السعدني رحمه الله';

  const focusRole: TourFocusRole =
    params.focusRole && ['all', 'sheikh_teacher', 'student', 'team'].includes(params.focusRole)
      ? params.focusRole
      : 'all';

  const curatedBase = buildCuratedPlatformTourScript(academyName, focusRole);

  if (!params.forceRefresh) {
    try {
      const cachedRow = await db.get<{ script_json: string }>(
        'SELECT script_json FROM tour_script_cache WHERE focus_role = ?',
        focusRole
      );
      if (cachedRow?.script_json) {
        const parsedCached = JSON.parse(cachedRow.script_json) as PlatformTourScript;
        if (
          parsedCached &&
          Array.isArray(parsedCached.scenes) &&
          parsedCached.scenes.length >= curatedBase.scenes.length &&
          parsedCached.scenes.some((s) => s.sceneKey === 'quran_recitation_49') &&
          parsedCached.scenes.some((s) => s.sceneKey === 'leaderboard_telegram')
        ) {
          return parsedCached;
        }
      }
    } catch {
      // Ignore corrupt cache
    }
    // Instant open: return full 12-scene curated script immediately without waiting for slow LLM JSON generation
    return curatedBase;
  }

  if (!ai) {
    return curatedBase;
  }

  const targetKeys = curatedBase.scenes.map((s) => s.sceneKey);

  const buttonsCatalog = targetKeys
    .map((key) => {
      const steps = CANONICAL_BUTTON_STEPS[key]
        .map((b) => `  - targetId="${b.targetId}" | الزر="${b.buttonLabel}" | المعنى="${b.explanation}"`)
        .join('\n');
      return `الشاشة [${key}] (${SIDEBAR_LABELS[key]}):\n${steps}`;
    })
    .join('\n\n');

  const systemPrompt = [
    `أنت نموذج الذكاء الاصطناعي المرشد داخل «${academyName}».`,
    'تظهر في فيديو تفاعلي وأنت تتنقل فعلياً بمؤشر الذكاء الاصطناعي داخل شاشات المنصة الحقيقية، تضغط على التبويبات والأزرار واحداً تلو الآخر وتشرح وظيفة كل زر للمستخدم بالتفصيل وبأسلوب عربي فصيح واضح ومباشر.',
    'الالتزام الصارم بترتيب الشاشات والأزرار التالية دون اختراع أزرار غير موجودة:',
    buttonsCatalog,
    'لكل مشهد من المشاهد المطلوبة:',
    '1) اكتب title واضحاً بالعربية، وbadge من كلمتين.',
    '2) اكتب summaryPoints من 3 نقاط مختصرة.',
    '3) أرجع buttonSteps بنفس targetId المحددة لتلك الشاشة وبنفس الترتيب، مع buttonLabel دقيق وexplanation من 15 إلى 28 كلمة تشرح ما يحدث عند الضغط على الزر.',
    '4) اكتب narration (60 إلى 95 كلمة عربية مضبوطة وسلسة بدون رموز تنسيق أو إيموجي) تتحدث فيه بصيغة المرشد الذي يضغط على الأزرار واحداً تلو الآخر ويشرح كل زر بالتفصيل.',
  ].join('\n');

  try {
    const candidateModels = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'] as const;
    let usedModel: string = candidateModels[0];
    let rawText = '';
    let lastModelErr: unknown = null;

    for (const candidateModel of candidateModels) {
      try {
        const response = await ai.models.generateContent({
          model: candidateModel,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `أنشئ سيناريو الفيديو التفاعلي للشاشات التالية بالترتيب الدقيق: ${targetKeys.join(', ')}. ركز على شرح كل زر بالضغط عليه خطوة بخطوة.`,
                },
              ],
            },
          ],
          config: {
            systemInstruction: systemPrompt,
            ...(candidateModel === 'gemini-4-hydrogen'
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                subtitle: { type: Type.STRING },
                scenes: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      sceneKey: {
                        type: Type.STRING,
                        enum: VALID_SCENE_KEYS,
                      },
                      title: { type: Type.STRING },
                      badge: { type: Type.STRING },
                      summaryPoints: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      buttonSteps: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            targetId: { type: Type.STRING },
                            buttonLabel: { type: Type.STRING },
                            explanation: { type: Type.STRING },
                          },
                          required: ['targetId', 'buttonLabel', 'explanation'],
                        },
                      },
                      narration: { type: Type.STRING },
                      durationHintSec: { type: Type.INTEGER },
                    },
                    required: ['sceneKey', 'title', 'badge', 'summaryPoints', 'buttonSteps', 'narration', 'durationHintSec'],
                  },
                },
              },
              required: ['title', 'subtitle', 'scenes'],
            },
          },
        });
        rawText = response.text?.trim() || '';
        if (rawText) {
          usedModel = candidateModel;
          break;
        }
      } catch (modelErr) {
        lastModelErr = modelErr;
      }
    }

    if (!rawText) {
      throw lastModelErr || new Error('لم يُرجع الذكاء الاصطناعي نصاً.');
    }

    const parsed = JSON.parse(rawText) as {
      title?: string;
      subtitle?: string;
      scenes?: Array<Partial<PlatformTourScene>>;
    };

    if (!Array.isArray(parsed.scenes) || parsed.scenes.length === 0) {
      return curatedBase;
    }

    const generatedByKey = new Map<TourSceneKey, Partial<PlatformTourScene>>();
    for (const s of parsed.scenes) {
      if (s.sceneKey && VALID_SCENE_KEYS.includes(s.sceneKey as TourSceneKey)) {
        generatedByKey.set(s.sceneKey as TourSceneKey, s);
      }
    }

    const mergedScenes: PlatformTourScene[] = curatedBase.scenes.map((fallbackScene, idx) => {
      const aiScene = generatedByKey.get(fallbackScene.sceneKey);
      if (!aiScene) return fallbackScene;

      const canonicalSteps = CANONICAL_BUTTON_STEPS[fallbackScene.sceneKey];
      const aiStepById = new Map(
        (Array.isArray(aiScene.buttonSteps) ? aiScene.buttonSteps : [])
          .filter((b): b is TourButtonStep => Boolean(b && typeof b.targetId === 'string'))
          .map((b) => [b.targetId, b])
      );

      const mergedSteps: TourButtonStep[] = canonicalSteps.map((canon) => {
        const aiBtn = aiStepById.get(canon.targetId);
        return {
          targetId: canon.targetId,
          buttonLabel:
            aiBtn?.buttonLabel && aiBtn.buttonLabel.trim().length > 2
              ? aiBtn.buttonLabel.trim().slice(0, 80)
              : canon.buttonLabel,
          explanation:
            aiBtn?.explanation && aiBtn.explanation.trim().length > 8
              ? aiBtn.explanation.trim().slice(0, 220)
              : canon.explanation,
        };
      });

      const points = Array.isArray(aiScene.summaryPoints)
        ? aiScene.summaryPoints
            .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
            .map((p) => p.trim().slice(0, 90))
            .slice(0, 3)
        : [];

      const narration =
        typeof aiScene.narration === 'string' && aiScene.narration.trim().length > 20
          ? cleanTextForSpeech(aiScene.narration, 1150)
          : fallbackScene.narration;

      return {
        id: `scene_${idx + 1}_${fallbackScene.sceneKey}`,
        sceneKey: fallbackScene.sceneKey,
        sidebarLabel: SIDEBAR_LABELS[fallbackScene.sceneKey],
        title:
          typeof aiScene.title === 'string' && aiScene.title.trim()
            ? aiScene.title.trim().slice(0, 85)
            : fallbackScene.title,
        badge:
          typeof aiScene.badge === 'string' && aiScene.badge.trim()
            ? aiScene.badge.trim().slice(0, 40)
            : fallbackScene.badge,
        summaryPoints: points.length > 0 ? points : fallbackScene.summaryPoints,
        buttonSteps: mergedSteps,
        narration,
        durationHintSec: Math.max(16, Math.min(36, Number(aiScene.durationHintSec) || fallbackScene.durationHintSec)),
      };
    });

    const finalScript: PlatformTourScript = {
      title:
        typeof parsed.title === 'string' && parsed.title.trim()
          ? parsed.title.trim()
          : curatedBase.title,
      subtitle:
        typeof parsed.subtitle === 'string' && parsed.subtitle.trim()
          ? parsed.subtitle.trim()
          : curatedBase.subtitle,
      focusRole,
      model: usedModel,
      scriptSource: 'gemini_live',
      modelNotice: null,
      scenes: mergedScenes,
    };

    await db
      .run(
        `INSERT INTO tour_script_cache (focus_role, script_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT (focus_role) DO UPDATE SET
           script_json = EXCLUDED.script_json,
           updated_at = EXCLUDED.updated_at`,
        focusRole,
        JSON.stringify(finalScript),
        new Date().toISOString()
      )
      .catch(() => undefined);

    return finalScript;
  } catch (err) {
    const errText = String(err);
    await logTechnical('warn', 'gemini_tour_video', 'استخدام السيناريو الإرشادي المعتمد مع التعليق الصوتي الذكي', errText);
    return curatedBase;
  }
}

export class TourAudioError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export async function synthesizeTourSceneAudio(text: string): Promise<string> {
  const cleaned = cleanTextForSpeech(text, 1250);
  if (!cleaned) {
    throw new TourAudioError('نص التعليق الصوتي فارغ.', 400);
  }
  const result = await synthesizeArabicSpeechDetailed(cleaned, 1250);
  if (!result.audioBase64) {
    throw new TourAudioError(
      result.errorMessage || 'تعذر توليد التعليق الصوتي لهذا المشهد حالياً.',
      result.errorStatus || 400
    );
  }
  return result.audioBase64;
}

