import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Award,
  Bell,
  BookOpen,
  Bot,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  Clock,
  Crown,
  Database,
  Dices,
  Edit3,
  Eye,
  FileBarChart,
  Film,
  FolderKanban,
  Gift,
  GraduationCap,
  Hourglass,
  Image as ImageIcon,
  LifeBuoy,
  Lock,
  LockOpen,
  LogOut,
  Megaphone,
  Menu,
  Mic,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  Trophy,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { apiRequest, formatArabicDateTime } from '../lib/api';
import {
  evaluateWirdSession,
  formatPointsSigned,
  formatRemainingHoursMinutesAr,
  partitionStudentWirds,
  roundToOneDecimal,
  type WirdGradeChoice,
} from '../lib/wirdScoring';
import type {
  AcademyScheduleStatus,
  AuthSession,
  AuthUser,
  DeviceAccount,
  PlatformSettings,
  PointsSummary,
  PreviousChallengeSummary,
  RewardChallenge,
  StudentWird,
  WhatsappBridgeStatusPayload,
} from '../types';
import { PWAInstallButton } from './PWAInstallButton';
import { ChallengeCountdownBanner } from './ChallengeCountdownBanner';
import { PreviousChallengeCtaButton, PreviousChallengeWinnersView } from './PreviousChallengeWinnersView';
import { TopBarClock } from './TopBarClock';
import { ChangePasswordCard } from './ChangePasswordCard';
import { NotificationCenter } from './NotificationCenter';
import { useLiveCast } from '../hooks/useLiveCast';
import { useFloatingPiP } from '../hooks/useFloatingPiP';
import { LiveCastControl } from './LiveCastControl';
import { ParentPhoneNotice } from './ParentPhoneNotice';
import {
  FATHER_PHONE_LABEL,
  MOTHER_PHONE_LABEL,
  PARENT_PHONE_ERROR_MESSAGE,
  PARENT_PHONE_PLACEHOLDER,
  formatParentPhoneInput,
  isValidEgyptianMobile,
} from '../lib/phone';

const SupportChatPanel = lazy(() =>
  import('./SupportChatPanel').then((m) => ({ default: m.SupportChatPanel }))
);
const CommunityChatPanel = lazy(() =>
  import('./CommunityChatPanel').then((m) => ({ default: m.CommunityChatPanel }))
);
const LeaderboardPanel = lazy(() =>
  import('./LeaderboardPanel').then((m) => ({ default: m.LeaderboardPanel }))
);
const AIVoiceAssistant = lazy(() =>
  import('./AIVoiceAssistant').then((m) => ({ default: m.AIVoiceAssistant }))
);
const PlatformTourVideoModal = lazy(() =>
  import('./PlatformTourVideoModal').then((m) => ({ default: m.PlatformTourVideoModal }))
);
const AccountSwitcherModal = lazy(() =>
  import('./AccountSwitcherModal').then((m) => ({ default: m.AccountSwitcherModal }))
);
const TelegramReportsPanel = lazy(() =>
  import('./TelegramReportsPanel').then((m) => ({ default: m.TelegramReportsPanel }))
);
const KhatmahCongratsModal = lazy(() =>
  import('./KhatmahCongratsModal').then((m) => ({ default: m.KhatmahCongratsModal }))
);
const AdminPeerChallengesPanel = lazy(() =>
  import('./AdminPeerChallengesPanel').then((m) => ({ default: m.AdminPeerChallengesPanel }))
);

function renderListeningDot(summary?: {
  status: 'red' | 'green' | 'blue';
  completedListens: number;
  requiredListens: number;
  pendingWirdsCount: number;
  labelAr: string;
}) {
  if (!summary || summary.pendingWirdsCount === 0) return null;
  const colorClass =
    summary.status === 'blue'
      ? 'bg-blue-500 ring-blue-200'
      : summary.status === 'green'
      ? 'bg-emerald-500 ring-emerald-200'
      : 'bg-rose-500 ring-rose-200';
  const textClass =
    summary.status === 'blue'
      ? 'text-blue-700 bg-blue-50 border-blue-200'
      : summary.status === 'green'
      ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
      : 'text-rose-700 bg-rose-50 border-rose-200';
  return (
    <span
      title={summary.labelAr}
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-extrabold whitespace-nowrap ${textClass}`}
    >
      <span className={`h-2.5 w-2.5 rounded-full ring-2 shrink-0 ${colorClass}`} />
      <span className="font-mono-num">
        {summary.completedListens}/{summary.requiredListens}
      </span>
    </span>
  );
}

function getClientAcademyDateCairo(): string {
  const shifted = new Date(Date.now() - 3 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(shifted);
}

const ADMIN_WEEK_DAYS = [
  { value: 6, label: 'السبت' },
  { value: 0, label: 'الأحد' },
  { value: 1, label: 'الإثنين' },
  { value: 2, label: 'الثلاثاء' },
  { value: 3, label: 'الأربعاء' },
  { value: 4, label: 'الخميس' },
  { value: 5, label: 'الجمعة' },
] as const;

function parseWeekDaysDraft(raw: unknown): number[] {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(raw.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))
    ).sort((a, b) => a - b);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    return Array.from(
      new Set(
        trimmed
          .split(',')
          .map((p) => Number(p.trim()))
          .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
      )
    ).sort((a, b) => a - b);
  }
  return [];
}

interface AdminDashboardProps {
  session: AuthSession;
  deviceAccounts: DeviceAccount[];
  realtimeTick: number;
  persistentDbConfigured?: boolean;
  onRefreshBootstrap?: () => Promise<void> | void;
  onUpdateUser?: (user: AuthUser) => void;
  onSwitchAccount: (targetUserId: number) => Promise<void>;
  onAddDeviceAccount: (username: string, password: string, role?: 'student' | 'teacher' | 'sheikh' | 'team') => Promise<void>;
  onRemoveDeviceAccount: (targetUserId: number) => Promise<void>;
  onStartImpersonation: (studentId: number, reason: string) => Promise<void>;
  onExitToAccountPortal?: () => Promise<void>;
  onLogout: () => Promise<void>;
}

type AdminSection =
  | 'dashboard'
  | 'leaderboard'
  | 'community'
  | 'students'
  | 'teachers'
  | 'student_access'
  | 'troubleshooting'
  | 'database'
  | 'ai_management'
  | 'ai_student_chats'
  | 'rewards'
  | 'points'
  | 'attendance'
  | 'support'
  | 'registration'
  | 'groups'
  | 'reports'
  | 'audit'
  | 'telegram_reports'
  | 'settings'
  | 'security'
  | 'profile';

const VALID_ADMIN_SECTIONS = new Set<AdminSection>([
  'dashboard',
  'leaderboard',
  'community',
  'students',
  'teachers',
  'student_access',
  'troubleshooting',
  'database',
  'ai_management',
  'ai_student_chats',
  'rewards',
  'points',
  'attendance',
  'support',
  'registration',
  'groups',
  'reports',
  'audit',
  'telegram_reports',
  'settings',
  'security',
  'profile',
]);

const ADMIN_SECTION_LABELS: Record<AdminSection, string> = {
  dashboard: 'اللوحة الرئيسية',
  leaderboard: 'لوحة الشرف والترتيب',
  community: 'جروب المنصة',
  students: 'إدارة الطلاب',
  teachers: 'إدارة المعلمين',
  student_access: 'معاينة حساب طالب',
  troubleshooting: 'تشخيص وإصلاح المنصة',
  database: 'حالة قاعدة البيانات',
  ai_management: 'إدارة المساعد الذكي',
  ai_student_chats: 'محادثات الطلاب مع AI',
  rewards: 'الجوائز والمكافآت',
  points: 'إدارة النقاط',
  attendance: 'إدارة الحضور والغياب',
  support: 'محادثات دعم الطلاب',
  registration: 'إدارة التسجيل',
  groups: 'إدارة الحلقات والتسميع',
  reports: 'التقارير والإحصائيات',
  audit: 'سجل التدقيق',
  telegram_reports: 'الربط والتقارير',
  settings: 'إعدادات المنصة',
  security: 'إعدادات الأمان',
  profile: 'حسابي',
};

interface AdminOverviewData {
  stats: {
    totalStudents: number;
    activeStudents: number;
    suspendedStudents: number;
    totalTeachers: number;
    pendingTeachers: number;
    todayAbsences: number;
    todayAbsenceDeductions: number;
    todayPointsAwarded: number;
    todayPointsDeducted: number;
    openSupport: number;
    unreadSupport: number;
    todayCairo: string;
  };
  students: Array<{
    id: number;
    student_code: string;
    full_name: string;
    phone: string;
    mother_phone?: string | null;
    username: string;
    status: 'active' | 'suspended';
    age: number;
    memorization_level: string;
    is_khatem?: number;
    group_id: number | null;
    group_name: string | null;
    must_attend: number;
    points_balance: number;
    reward_points_balance?: number;
    telegram_chat_id?: string | null;
    telegram_username?: string | null;
    telegram_linked_at?: string | null;
    telegram_connect_url?: string | null;
    created_at: string;
    last_login_at?: string | null;
    active_session_count?: number;
    current_streak?: number;
    best_streak?: number;
    unlocked_badge_keys?: string[];
    unlocked_badges_count?: number;
    listening_summary?: {
      status: 'red' | 'green' | 'blue';
      completedListens: number;
      requiredListens: number;
      pendingWirdsCount: number;
      blueCount: number;
      greenCount: number;
      redCount: number;
      labelAr: string;
    };
  }>;
  teachers: Array<{
    id: number;
    full_name: string;
    phone: string;
    username: string;
    status: 'active' | 'pending' | 'suspended';
    specialization: string;
    experience_years: number;
    created_at: string;
  }>;
  groups: Array<{
    id: number;
    name: string;
    teacher_id: number | null;
    teacher_name: string | null;
    schedule_days: string;
    description: string;
    daily_target_pages: number;
    student_count: number;
  }>;
  settings: PlatformSettings;
  holidays: Array<{ id: number; holiday_date: string; title: string }>;
  scheduleStatus?: AcademyScheduleStatus;
  activeChallenge?: RewardChallenge | null;
  draftChallenge?: RewardChallenge | null;
  draftRewards?: AdminOverviewData['rewards'];
  previousChallenges?: PreviousChallengeSummary[];
  unpublishedEndedChallenges?: PreviousChallengeSummary[];
  rewards: Array<{
    id: number;
    challenge_id?: number | null;
    title: string;
    description: string;
    points_cost: number;
    stock: number;
    image_url?: string | null;
    images?: string[];
    max_chances_per_student?: number;
    total_chances_limit?: number | null;
    total_claims_count?: number;
    claimers?: Array<{
      studentId: number;
      studentName: string;
      studentCode: string;
      chancesCount: number;
      probabilityPct: number;
    }>;
    winners?: Array<{
      studentId: number;
      studentName: string;
      studentCode: string | null;
      groupName?: string | null;
      chancesCount: number;
      totalPoolChances: number;
      drawnBy: string;
      drawnAt: string;
    }>;
  }>;
  rewardRequests: Array<{
    id: number;
    reward_id?: number;
    challenge_id?: number | null;
    student_id?: number;
    student_name: string;
    student_code: string;
    reward_title: string;
    points_cost: number;
    status: string;
    created_at: string;
  }>;
  rewardWinners?: Array<{
    id: number;
    reward_id: number;
    challenge_id?: number | null;
    student_id: number;
    student_name: string;
    student_code: string | null;
    group_name?: string | null;
    live_group_name?: string | null;
    reward_title: string;
    chances_count: number;
    total_pool_chances: number;
    drawn_by: string;
    drawn_at: string;
  }>;
  todayAttendance: Array<{
    id: number;
    student_id: number;
    student_name: string;
    student_code: string;
    attendance_date: string;
    status: string;
    is_late?: number;
    reason: string | null;
    recorded_by_label: string;
    is_auto: number;
  }>;
  recentMemorization: Array<{
    id: number;
    student_name: string;
    surah_name: string;
    ayah_from: number;
    ayah_to: number;
    pages_count: number;
    grade: string;
    score: number;
    repetition_count: number;
    recorded_date: string;
    recorded_by_label: string;
  }>;
  studentWirds?: StudentWird[];
  assignments: Array<{
    id: number;
    title: string;
    surah_range: string;
    due_date: string;
    group_name: string | null;
    student_name: string | null;
    created_by_label: string;
  }>;
  auditLogs?: Array<{
    id: number;
    actor_type: string;
    actor_label: string;
    action: string;
    target_type: string | null;
    target_id: string | null;
    details: string | null;
    impersonation_session_id: number | null;
    created_at: string;
  }>;
  technicalLogs?: Array<{
    id: number;
    level: string;
    source: string;
    message: string;
    details: string | null;
    resolved: number;
    created_at: string;
  }>;
  impersonationLogs?: Array<{
    id: number;
    student_name: string;
    student_code: string;
    reason: string;
    started_at: string;
    ended_at: string | null;
  }>;
  absenceLedger?: Array<{
    id: number;
    student_name: string;
    student_code: string;
    attendance_date: string;
    amount: number;
    status: string;
    recorded_by: string;
    reason: string | null;
    created_at: string;
    reversed_at: string | null;
  }>;
  teamAccessInfo?: { is_enabled: number; rotated_at: string | null; updated_at: string };
  sheikhOwner?: { id: number; full_name: string; phone: string; status: string; created_at: string } | null;
  dbInfo?: {
    engine: 'postgresql' | 'sqlite';
    envName: string | null;
    serverless: boolean;
  };
}

interface DatabaseStatus {
  status: string;
  integrityCheck: string;
  foreignKeysEnabled: boolean;
  engine?: 'postgresql' | 'sqlite';
  persistentDbConfigured?: boolean;
  connectionEnvVar?: string | null;
  serverlessRuntime?: boolean;
  tableCounts: Array<{ table: string; count: number }>;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  session,
  deviceAccounts,
  realtimeTick,
  persistentDbConfigured,
  onRefreshBootstrap,
  onUpdateUser,
  onSwitchAccount,
  onAddDeviceAccount,
  onRemoveDeviceAccount,
  onStartImpersonation,
  onExitToAccountPortal,
  onLogout,
}) => {
  const isTeam = session.role === 'team';
  const isSheikh = session.role === 'sheikh';
  const isTeacher = session.role === 'teacher';

  const [section, setSection] = useState<AdminSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [dbStatus, setDbStatus] = useState<DatabaseStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [maintenanceToggling, setMaintenanceToggling] = useState(false);
  const [showTourVideo, setShowTourVideo] = useState(false);
  const [showSwitcher, setShowSwitcher] = useState(false);
  const [telegramStatus, setTelegramStatus] = useState<WhatsappBridgeStatusPayload | null>(null);
  const [sendingTelegramStudentId, setSendingTelegramStudentId] = useState<number | null>(null);
  const [sendingTelegramDailyAbsence, setSendingTelegramDailyAbsence] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleteStudentTarget, setDeleteStudentTarget] = useState<{
    id: number;
    full_name: string;
    student_code: string;
    username: string;
  } | null>(null);
  const [deletingStudent, setDeletingStudent] = useState(false);
  const [aiStudentChats, setAiStudentChats] = useState<{
    selectedStudentId: number | null;
    totalStudents: number;
    totalMessages: number;
    threads: Array<{
      student_id: number;
      student_name: string;
      student_code: string | null;
      username: string | null;
      message_count: number;
      image_count: number;
      last_message_at: string;
    }>;
    messages: Array<{
      id: number;
      student_id: number;
      student_name: string;
      student_code: string | null;
      sender_role: 'student' | 'assistant';
      message_text: string;
      via_voice: number;
      image_data_url: string | null;
      model_name: string | null;
      created_at: string;
    }>;
  } | null>(null);
  const [selectedAiChatStudentId, setSelectedAiChatStudentId] = useState<number | null>(null);
  const [loadingAiChats, setLoadingAiChats] = useState(false);
  const [aiChatSearch, setAiChatSearch] = useState('');
  const hasLoadedOverviewRef = useRef(false);
  const lastOverviewAtRef = useRef(0);
  const overviewInFlightRef = useRef<Promise<void> | null>(null);
  const [liveDataVersion, setLiveDataVersion] = useState(0);

  // Forms state
  const [newStudent, setNewStudent] = useState({
    fullName: '',
    phone: '',
    motherPhone: '',
    age: '12',
    isKhatem: false,
    groupId: '',
    password: '',
  });
  const [newGroup, setNewGroup] = useState({
    name: '',
    teacherId: '',
    scheduleDays: 'السبت,الإثنين,الأربعاء',
    dailyTargetPages: '1',
  });
  const [confirmDeleteGroupId, setConfirmDeleteGroupId] = useState<number | null>(null);
  const [deletingGroupId, setDeletingGroupId] = useState<number | null>(null);
  const [memForm, setMemForm] = useState({
    studentId: '',
    surahName: 'البقرة',
    ayahFrom: '1',
    ayahTo: '10',
    pagesCount: '1',
    grade: 'ممتاز',
    score: '98',
    repetitionCount: '0',
    notes: '',
  });
  const [assignForm, setAssignForm] = useState({
    groupId: '',
    title: '',
    surahRange: '',
    dueDate: '',
  });
  const [attForm, setAttForm] = useState({
    studentId: '',
    attendanceDate: '',
    status: 'absent' as 'present' | 'absent' | 'excused' | 'late',
    reason: '',
  });
  const [ptsForm, setPtsForm] = useState({
    studentId: '',
    amount: '25',
    category: 'reward',
    walletScope: 'both' as 'both' | 'rewards_only' | 'leaderboard_only',
    reason: '',
  });
  const [selectedStudentPoints, setSelectedStudentPoints] = useState<PointsSummary | null>(null);
  const [holidayDate, setHolidayDate] = useState('');
  const [holidayTitle, setHolidayTitle] = useState('');
  const [impersonateReason, setImpersonateReason] = useState('تشخيص حساب الطالب والتحقق من السجلات');
  const [newTeamCode, setNewTeamCode] = useState('');
  const [settingsDraft, setSettingsDraft] = useState<Partial<PlatformSettings>>({});
  const settingsDirtyRef = useRef(false);
  const attDateInitializedRef = useRef(false);
  const [rewardForm, setRewardForm] = useState({
    title: '',
    description: '',
    pointsCost: '100',
    stock: '1',
    maxChancesPerStudent: '3',
    totalChancesLimit: '',
    images: [] as string[],
  });
  const [editingRewardId, setEditingRewardId] = useState<number | null>(null);
  const [editRewardForm, setEditRewardForm] = useState({
    title: '',
    description: '',
    pointsCost: '100',
    stock: '1',
    maxChancesPerStudent: '3',
    totalChancesLimit: '',
    images: [] as string[],
  });
  const [challengeDaysInput, setChallengeDaysInput] = useState('15');
  const [challengeDatetimeInput, setChallengeDatetimeInput] = useState('');
  const [resetWinnersOnDuration, setResetWinnersOnDuration] = useState(false);
  const [savingDuration, setSavingDuration] = useState(false);
  const [drawingRewardId, setDrawingRewardId] = useState<number | 'all' | null>(null);
  const [showPreviousChallengePage, setShowPreviousChallengePage] = useState(false);
  const [showNewChallengeCreator, setShowNewChallengeCreator] = useState(false);
  const [newChallengeForm, setNewChallengeForm] = useState({
    title: '',
    durationDays: '7',
    durationHours: '0',
    endsAt: '',
    mode: 'duration' as 'duration' | 'datetime',
  });
  const [savingChallengeDraft, setSavingChallengeDraft] = useState(false);
  const [publishingChallenge, setPublishingChallenge] = useState(false);
  const [discardingDraft, setDiscardingDraft] = useState(false);
  const [publishingWinnersChallengeId, setPublishingWinnersChallengeId] = useState<number | null>(null);
  const [publishPreviousWinnersOnNew, setPublishPreviousWinnersOnNew] = useState(true);
  const [showNotifModal, setShowNotifModal] = useState(false);
  const [notifForm, setNotifForm] = useState({ targetType: 'students', studentId: '', title: '', body: '' });

  // Student Wird & Recitation Panel State
  const [selectedWirdStudent, setSelectedWirdStudent] = useState<AdminOverviewData['students'][number] | null>(null);
  const [editStudentPhone, setEditStudentPhone] = useState('');
  const [editStudentMotherPhone, setEditStudentMotherPhone] = useState('');
  const [newStudentPhoneError, setNewStudentPhoneError] = useState<string | null>(null);
  const [newStudentMotherPhoneError, setNewStudentMotherPhoneError] = useState<string | null>(null);
  const [editStudentPhoneError, setEditStudentPhoneError] = useState<string | null>(null);
  const [editStudentMotherPhoneError, setEditStudentMotherPhoneError] = useState<string | null>(null);
  const [savingStudentPhone, setSavingStudentPhone] = useState(false);
  const [studentWirds, setStudentWirds] = useState<StudentWird[]>([]);
  const [wirdsLoading, setWirdsLoading] = useState(false);
  const [wirdNotice, setWirdNotice] = useState<string | null>(null);
  const [wirdError, setWirdError] = useState<string | null>(null);
  const [wirdDraftItems, setWirdDraftItems] = useState<
    Array<{ tempId: string; wirdType: 'madi' | 'lawh'; contentTitle: string; notes: string; targetDate: string }>
  >([]);
  const [nextWirdInputs, setNextWirdInputs] = useState<Record<number, { contentTitle: string; targetDate: string }>>({});
  const [sessionGrades, setSessionGrades] = useState<Record<number, WirdGradeChoice>>({});
  const [sessionFlawless, setSessionFlawless] = useState<Record<number, boolean>>({});
  const [flawlessLoadingId, setFlawlessLoadingId] = useState<number | null>(null);
  const [savingWirdSession, setSavingWirdSession] = useState(false);
  const [wirdNowMs, setWirdNowMs] = useState<number>(() => Date.now());
  const [quickAttLoadingId, setQuickAttLoadingId] = useState<number | null>(null);
  const [studentSearch, setStudentSearch] = useState('');
  const [khatmahModalStudent, setKhatmahModalStudent] = useState<{
    id: number;
    full_name: string;
    unlocked_badge_keys?: string[];
  } | null>(null);

  useEffect(() => {
    if (!selectedWirdStudent) return;
    setWirdNowMs(Date.now());
    const id = window.setInterval(() => setWirdNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [selectedWirdStudent]);

  // Passwordless Self Profile State (Sheikh & Teacher)
  const [profileForm, setProfileForm] = useState({
    fullName: session.user?.full_name || '',
    phone: session.user?.phone || '',
    specialization: session.user?.specialization || '',
    experienceYears: String(session.user?.experience_years ?? 1),
  });
  const [profileSaving, setProfileSaving] = useState(false);

  useEffect(() => {
    if (session.user) {
      setProfileForm({
        fullName: session.user.full_name || '',
        phone: session.user.phone || '',
        specialization: session.user.specialization || '',
        experienceYears: String(session.user.experience_years ?? 1),
      });
    }
  }, [session.user]);

  const getTomorrowDateStr = (todayStr?: string) => {
    const base = todayStr && /^\d{4}-\d{2}-\d{2}$/.test(todayStr) ? new Date(`${todayStr}T12:00:00Z`) : new Date();
    base.setUTCDate(base.getUTCDate() + 1);
    return base.toISOString().slice(0, 10);
  };

  const adminOverviewCacheKey = `dar_adm_ov_v1_${session.role}_${session.user?.id || 'team'}`;

  const loadOverview = useCallback(async (silent = false) => {
    if (overviewInFlightRef.current) {
      return overviewInFlightRef.current;
    }
    if (!silent) {
      setError(null);
    }
    const promise = (async () => {
      try {
        const ov = await apiRequest<AdminOverviewData>('/api/admin/overview');
        hasLoadedOverviewRef.current = true;
        lastOverviewAtRef.current = Date.now();
        setData(ov);
        setLiveDataVersion((v) => v + 1);
        try {
          const serialized = JSON.stringify(ov);
          if (serialized.length <= 450_000) {
            sessionStorage.setItem(adminOverviewCacheKey, serialized);
          }
        } catch {
          // Ignore storage quota errors
        }
        setSelectedWirdStudent((prev) => (prev ? ov.students.find((s) => s.id === prev.id) || prev : null));
        if (!settingsDirtyRef.current) {
          setSettingsDraft(ov.settings);
        }
        if (!attDateInitializedRef.current) {
          attDateInitializedRef.current = true;
          setAttForm((prev) => (prev.attendanceDate ? prev : { ...prev, attendanceDate: ov.stats.todayCairo }));
        }
      } catch (err) {
        if (!silent || !hasLoadedOverviewRef.current) {
          setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات الإدارة.');
        }
      } finally {
        setLoading(false);
        overviewInFlightRef.current = null;
      }
    })();
    overviewInFlightRef.current = promise;
    return promise;
  }, [adminOverviewCacheKey]);

  const liveCast = useLiveCast({
    accountKey: session.kind === 'team' ? 'team' : `user_${session.user?.id || 0}`,
    activeTab: section,
    dataVersion: liveDataVersion,
    updatedData: data
      ? {
          activeStudents: data.stats.activeStudents,
          todayAbsences: data.stats.todayAbsences,
          todayPointsAwarded: data.stats.todayPointsAwarded,
          openSupport: data.stats.openSupport,
        }
      : null,
    onRemoteTab: useCallback((remoteTab: string) => {
      if (VALID_ADMIN_SECTIONS.has(remoteTab as AdminSection)) {
        setSection(remoteTab as AdminSection);
        setMobileMenuOpen(false);
      }
    }, []),
    onRemoteDataUpdate: useCallback(() => {
      void loadOverview(true);
    }, [loadOverview]),
  });

  const floatingPiP = useFloatingPiP({
    academyName: data?.settings?.academy_name || 'منصة الشيخ عمارة السعدني رحمه الله',
    userName: isTeam ? 'فريق التطوير' : isSheikh ? `الشيخ ${session.label}` : `المعلم ${session.label}`,
    tabLabel: ADMIN_SECTION_LABELS[section] || 'لوحة الإدارة',
    summaryText: `الطلاب النشطون: ${data?.stats.activeStudents ?? 0} · غياب اليوم: ${data?.stats.todayAbsences ?? 0} · نقاط اليوم: ${data?.stats.todayPointsAwarded ?? 0}`,
    syncEnabled: liveCast.enabled,
  });

  useEffect(() => {
    let hydrated: AdminOverviewData | null = null;
    try {
      const raw = sessionStorage.getItem(adminOverviewCacheKey);
      if (raw) {
        hydrated = JSON.parse(raw) as AdminOverviewData;
      }
    } catch {
      hydrated = null;
    }

    if (hydrated && hydrated.stats) {
      hasLoadedOverviewRef.current = true;
      setData(hydrated);
      setLoading(false);
      if (!settingsDirtyRef.current && hydrated.settings) {
        setSettingsDraft(hydrated.settings);
      }
      if (!attDateInitializedRef.current && hydrated.stats.todayCairo) {
        attDateInitializedRef.current = true;
        setAttForm((prev) => (prev.attendanceDate ? prev : { ...prev, attendanceDate: hydrated!.stats.todayCairo }));
      }
    }
    void loadOverview(Boolean(hydrated) || hasLoadedOverviewRef.current);
  }, [adminOverviewCacheKey, loadOverview, realtimeTick]);

  useEffect(() => {
    if ((isTeam || isSheikh) && section === 'database') {
      apiRequest<DatabaseStatus>('/api/admin/database-status')
        .then((dbs) => setDbStatus(dbs))
        .catch(() => undefined);
    }
  }, [isTeam, isSheikh, section, realtimeTick]);

  const loadStudentAiChats = useCallback(
    async (explicitStudentId?: number | null) => {
      if (!isTeam) return;
      setLoadingAiChats(true);
      try {
        const targetId = explicitStudentId !== undefined ? explicitStudentId : selectedAiChatStudentId;
        const qs = targetId ? `?studentId=${targetId}` : '';
        const payload = await apiRequest<{
          selectedStudentId: number | null;
          totalStudents: number;
          totalMessages: number;
          threads: Array<{
            student_id: number;
            student_name: string;
            student_code: string | null;
            username: string | null;
            message_count: number;
            image_count: number;
            last_message_at: string;
          }>;
          messages: Array<{
            id: number;
            student_id: number;
            student_name: string;
            student_code: string | null;
            sender_role: 'student' | 'assistant';
            message_text: string;
            via_voice: number;
            image_data_url: string | null;
            model_name: string | null;
            created_at: string;
          }>;
        }>(`/api/admin/ai-student-chats${qs}`);
        setAiStudentChats(payload);
        if (payload.selectedStudentId && payload.selectedStudentId !== selectedAiChatStudentId) {
          setSelectedAiChatStudentId(payload.selectedStudentId);
        }
      } catch {
        // Ignore background load error
      } finally {
        setLoadingAiChats(false);
      }
    },
    [isTeam, selectedAiChatStudentId]
  );

  useEffect(() => {
    if (!isTeam) return;
    if (section === 'ai_student_chats' || section === 'ai_management') {
      void loadStudentAiChats();
    }
  }, [isTeam, section, realtimeTick, loadStudentAiChats]);

  const loadTelegramStatus = useCallback(async () => {
    if (isTeacher) return;
    try {
      const tg = await apiRequest<WhatsappBridgeStatusPayload>('/api/admin/whatsapp/status');
      setTelegramStatus(tg);
    } catch {
      // Ignore background check error
    }
  }, [isTeacher]);

  useEffect(() => {
    if (isTeacher) {
      setTelegramStatus(null);
      return;
    }
    void loadTelegramStatus();
  }, [isTeacher, session.user?.id, loadTelegramStatus]);

  useEffect(() => {
    if (!isTeacher && section === 'telegram_reports') {
      void loadTelegramStatus();
    }
  }, [isTeacher, section, loadTelegramStatus]);

  // Periodically tick due scheduled Telegram/auto-absence jobs while staff/admin dashboard is open
  useEffect(() => {
    let active = true;
    const tick = () => {
      if (!active || document.visibilityState === 'hidden') return;
      void apiRequest<{ ok: boolean; settings?: WhatsappBridgeStatusPayload['settings'] } & Partial<WhatsappBridgeStatusPayload>>(
        '/api/admin/whatsapp/cron-tick',
        { method: 'POST' }
      )
        .then((res) => {
          if (active && !isTeacher && res?.settings && res?.runtime) {
            setTelegramStatus(res as WhatsappBridgeStatusPayload);
          }
        })
        .catch(() => undefined);
    };
    const initialTimer = window.setTimeout(tick, 2500);
    const interval = window.setInterval(tick, 60_000);
    return () => {
      active = false;
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, [isTeacher]);

  const handleSendTelegramStudentReport = async (studentId: number, studentName: string) => {
    setSendingTelegramStudentId(studentId);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<
        WhatsappBridgeStatusPayload & {
          ok: boolean;
          result: { sentCount: number; failedCount: number; errors?: Array<{ studentName: string; error: string }> };
        }
      >('/api/admin/whatsapp/send-weekly', {
        method: 'POST',
        body: JSON.stringify({ studentId }),
      });
      setTelegramStatus(res);
      if (res.result?.sentCount > 0) {
        showSuccess(`تم إرسال التقرير التفصيلي لولي أمر الطالب ${studentName} عبر واتساب بنجاح.`);
      } else {
        setError(res.result?.errors?.[0]?.error || `تعذر إرسال تقرير الطالب ${studentName} عبر واتساب.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : `تعذر إرسال تقرير الطالب ${studentName} عبر واتساب.`);
    } finally {
      setSendingTelegramStudentId(null);
    }
  };

  const handleSendTelegramDailyAbsence = async () => {
    setSendingTelegramDailyAbsence(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<
        WhatsappBridgeStatusPayload & {
          ok: boolean;
          result: { groupSent?: boolean; skippedReason?: string; error?: string };
        }
      >('/api/admin/whatsapp/send-daily-absence', { method: 'POST' });
      setTelegramStatus(res);
      if (res.result?.groupSent) {
        showSuccess('تم إرسال قائمة الغياب اليومي إلى جروب الواتساب بنجاح.');
      } else {
        setError(
          res.result?.error ||
            res.result?.skippedReason ||
            'يرجى تحديد معرف جروب الواتساب أولاً.'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال قائمة الغياب اليومي إلى جروب الواتساب.');
    } finally {
      setSendingTelegramDailyAbsence(false);
    }
  };

  // Keep Admin/Sheikh dashboard synced without excessive polling overhead
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadOverview(true);
      }
    }, 60_000);
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastOverviewAtRef.current >= 25_000) {
        void loadOverview(true);
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [loadOverview]);

  // Automatic daily rollover refresh at 3:00 AM Cairo time
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (data?.stats?.todayCairo && getClientAcademyDateCairo() !== data.stats.todayCairo) {
        void loadOverview(true);
      }
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [data?.stats?.todayCairo, loadOverview]);

  const showSuccess = (msg: string) => {
    setNotice(msg);
    setError(null);
  };

  const handleUserStatus = async (userId: number, status: 'active' | 'suspended') => {
    try {
      await apiRequest(`/api/admin/users/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      showSuccess('تم تحديث حالة الحساب بنجاح.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر التحديث.');
    }
  };

  const handleConfirmDeleteStudent = async () => {
    if (!isTeam || !deleteStudentTarget || deletingStudent) return;
    setDeletingStudent(true);
    setError(null);
    try {
      await apiRequest(`/api/admin/users/${deleteStudentTarget.id}`, {
        method: 'DELETE',
      });
      if (selectedWirdStudent?.id === deleteStudentTarget.id) {
        setSelectedWirdStudent(null);
      }
      const deletedName = deleteStudentTarget.full_name;
      setDeleteStudentTarget(null);
      showSuccess(`تم حذف الطالب (${deletedName}) نهائياً وإلغاء حسابه بنجاح.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف حساب الطالب.');
    } finally {
      setDeletingStudent(false);
    }
  };

  const handleCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedPhone = formatParentPhoneInput(newStudent.phone);
    if (!isValidEgyptianMobile(normalizedPhone)) {
      setNewStudentPhoneError(PARENT_PHONE_ERROR_MESSAGE);
      setError(PARENT_PHONE_ERROR_MESSAGE);
      return;
    }
    setNewStudentPhoneError(null);
    const normalizedMotherPhone = formatParentPhoneInput(newStudent.motherPhone);
    if (normalizedMotherPhone && !isValidEgyptianMobile(normalizedMotherPhone)) {
      setNewStudentMotherPhoneError(PARENT_PHONE_ERROR_MESSAGE);
      setError('رقم هاتف الأم غير صحيح، يجب إدخال رقم موبايل مصري مكون من 11 رقماً ويبدأ بـ 01');
      return;
    }
    setNewStudentMotherPhoneError(null);
    try {
      const res = await apiRequest<{ username: string; studentCode: string }>('/api/admin/students', {
        method: 'POST',
        body: JSON.stringify({
          ...newStudent,
          phone: normalizedPhone,
          motherPhone: normalizedMotherPhone || undefined,
        }),
      });
      setNewStudent({
        fullName: '',
        phone: '',
        motherPhone: '',
        age: '12',
        isKhatem: false,
        groupId: '',
        password: '',
      });
      showSuccess(`تم إنشاء حساب الطالب (${res.studentCode} · ${res.username}) وتفعيله فوراً.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء الطالب.');
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/groups', { method: 'POST', body: JSON.stringify(newGroup) });
      setNewGroup({ name: '', teacherId: '', scheduleDays: 'السبت,الإثنين,الأربعاء', dailyTargetPages: '1' });
      showSuccess('تم إنشاء الحلقة الجديدة.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء الحلقة.');
    }
  };

  const handleDeleteGroup = async (groupId: number, groupName: string) => {
    setDeletingGroupId(groupId);
    try {
      await apiRequest(`/api/admin/groups/${groupId}`, { method: 'DELETE' });
      setConfirmDeleteGroupId(null);
      showSuccess(`تم حذف حلقة «${groupName}» بنجاح.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الحلقة.');
    } finally {
      setDeletingGroupId(null);
    }
  };

  const handleRecordMemorization = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ earnedPoints: number; repDeduction: number }>('/api/admin/memorization', {
        method: 'POST',
        body: JSON.stringify(memForm),
      });
      showSuccess(
        `تم تسجيل التسميع بنجاح (+${res.earnedPoints} نقطة${res.repDeduction ? `، خصم تكرار -${res.repDeduction}` : ''}).`
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل التسميع.');
    }
  };

  const handleCreateAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/assignments', { method: 'POST', body: JSON.stringify(assignForm) });
      setAssignForm({ groupId: '', title: '', surahRange: '', dueDate: '' });
      showSuccess('تم إضافة الواجب بنجاح.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة الواجب.');
    }
  };

  const handleMarkAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{
        absencePointsDeducted?: number;
        deductionApplied: boolean;
        alreadyDeducted: boolean;
        reversalApplied: boolean;
        lateDeductionApplied?: boolean;
        alreadyLateDeducted?: boolean;
        lateReversalApplied?: boolean;
      }>('/api/admin/attendance', {
        method: 'POST',
        body: JSON.stringify(attForm),
      });
      const absPts = res.absencePointsDeducted ?? 20;
      if (res.deductionApplied) {
        showSuccess(`تم تسجيل الغياب المؤكد وخصم ${absPts} نقطة في دفتر النقاط.`);
      } else if (res.alreadyDeducted) {
        showSuccess('الطالب مسجل غائب بالفعل لهذا التاريخ — لم يتم تكرار خصم النقاط.');
      } else if (res.lateDeductionApplied) {
        showSuccess('تم تسجيل تأخير الطالب وخصم 10 نقاط في دفتر النقاط.');
      } else if (res.alreadyLateDeducted) {
        showSuccess('الطالب مسجل متأخر بالفعل لهذا التاريخ — لم يتم تكرار خصم الـ 10 نقاط.');
      } else if (res.reversalApplied || res.lateReversalApplied) {
        const refunded = (res.reversalApplied ? absPts : 0) + (res.lateReversalApplied ? 10 : 0);
        showSuccess(`تم تصحيح حالة الحضور وإنشاء معاملة عكسية (+${refunded} نقطة) دون حذف السجل الأصلي.`);
      } else {
        showSuccess('تم تحديث سجل الحضور بنجاح.');
      }
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الحضور.');
    }
  };

  const handleQuickAttendance = async (
    studentId: number,
    status: 'present' | 'absent' | 'excused' | 'late',
    options?: { clearLate?: boolean }
  ) => {
    setQuickAttLoadingId(studentId);
    try {
      const targetDate = data?.stats.todayCairo || new Date().toISOString().slice(0, 10);
      const res = await apiRequest<{
        isLate?: boolean;
        absencePointsDeducted?: number;
        deductionApplied: boolean;
        alreadyDeducted: boolean;
        reversalApplied: boolean;
        lateDeductionApplied?: boolean;
        alreadyLateDeducted?: boolean;
        lateReversalApplied?: boolean;
      }>('/api/admin/attendance', {
        method: 'POST',
        body: JSON.stringify({
          studentId,
          attendanceDate: targetDate,
          status,
          preserveLate: status === 'present' && !options?.clearLate,
          reason:
            status === 'absent'
              ? 'تسجيل غياب من شريط الطالب'
              : status === 'late'
              ? 'تسجيل تأخير (-10 نقاط) من شريط الطالب'
              : '',
        }),
      });
      const absPts = res.absencePointsDeducted ?? 20;
      if (res.deductionApplied) {
        showSuccess(`تم تسجيل غياب الطالب وخصم ${absPts} نقطة.`);
      } else if (res.alreadyDeducted) {
        showSuccess('الطالب مسجل غائب بالفعل اليوم — لم يتكرر الخصم.');
      } else if (res.lateDeductionApplied) {
        showSuccess('تم تسجيل حضور الطالب متأخراً وخصم 10 نقاط — يمكنك الآن تسميع الورد له.');
      } else if (res.alreadyLateDeducted) {
        showSuccess('الطالب مسجل متأخر بالفعل اليوم — لم يتكرر خصم الـ 10 نقاط.');
      } else if (res.reversalApplied || res.lateReversalApplied) {
        const refunded = (res.reversalApplied ? absPts : 0) + (res.lateReversalApplied ? 10 : 0);
        showSuccess(`تم تعديل الحالة واسترداد +${refunded} نقطة للطالب.`);
      } else if (status === 'present' && res.isLate) {
        showSuccess('الطالب مسجل حاضر (متأخر -10 نقاط) بالفعل اليوم.');
      } else {
        showSuccess(status === 'present' ? 'تم تسجيل حضور الطالب.' : 'تم تسجيل الغياب بعذر.');
      }
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الحضور.');
    } finally {
      setQuickAttLoadingId(null);
    }
  };

  const loadStudentWirds = async (studentId: number) => {
    setWirdsLoading(true);
    setWirdError(null);
    try {
      const res = await apiRequest<{
        student: { id: number; student_code: string; full_name: string; is_khatem: number };
        wirds: StudentWird[];
      }>(`/api/admin/students/${studentId}/wirds`);
      setStudentWirds(res.wirds || []);
      setSelectedWirdStudent((prev) => (prev && prev.id === studentId ? { ...prev, is_khatem: res.student.is_khatem } : prev));
    } catch (err) {
      setWirdError(err instanceof Error ? err.message : 'تعذر تحميل الماضي واللوح.');
    } finally {
      setWirdsLoading(false);
    }
  };

  const openStudentWirdPanel = async (student: AdminOverviewData['students'][number]) => {
    setSelectedWirdStudent(student);
    setEditStudentPhone(student.phone || '');
    setEditStudentMotherPhone(student.mother_phone || '');
    setEditStudentPhoneError(null);
    setEditStudentMotherPhoneError(null);
    setWirdNotice(null);
    setWirdError(null);
    setSessionGrades({});
    setSessionFlawless({});
    setNextWirdInputs({});
    const tomorrow = getTomorrowDateStr(data?.stats.todayCairo);
    setWirdDraftItems([
      {
        tempId: `${Date.now()}_madi`,
        wirdType: 'madi',
        contentTitle: '',
        notes: '',
        targetDate: tomorrow,
      },
    ]);
    await loadStudentWirds(student.id);
  };

  const handleUpdateStudentPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWirdStudent) return;
    const normalizedPhone = formatParentPhoneInput(editStudentPhone);
    if (!isValidEgyptianMobile(normalizedPhone)) {
      setEditStudentPhoneError(PARENT_PHONE_ERROR_MESSAGE);
      setWirdError(PARENT_PHONE_ERROR_MESSAGE);
      return;
    }
    setEditStudentPhoneError(null);
    const normalizedMotherPhone = formatParentPhoneInput(editStudentMotherPhone);
    if (normalizedMotherPhone && !isValidEgyptianMobile(normalizedMotherPhone)) {
      setEditStudentMotherPhoneError(PARENT_PHONE_ERROR_MESSAGE);
      setWirdError('رقم هاتف الأم غير صحيح، يجب إدخال رقم موبايل مصري مكون من 11 رقماً ويبدأ بـ 01');
      return;
    }
    setEditStudentMotherPhoneError(null);
    setSavingStudentPhone(true);
    setWirdError(null);
    setWirdNotice(null);
    try {
      await apiRequest(`/api/admin/users/${selectedWirdStudent.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          phone: normalizedPhone,
          motherPhone: normalizedMotherPhone,
        }),
      });
      setEditStudentPhone(normalizedPhone);
      setEditStudentMotherPhone(normalizedMotherPhone);
      setWirdNotice('تم حفظ أرقام هواتف ولي الأمر بنجاح.');
      await loadOverview(true);
    } catch (err) {
      setWirdError(err instanceof Error ? err.message : 'تعذر تحديث رقم هاتف ولي الأمر.');
    } finally {
      setSavingStudentPhone(false);
    }
  };

  const handleAddWirdDraft = (wirdType: 'madi' | 'lawh') => {
    const tomorrow = getTomorrowDateStr(data?.stats.todayCairo);
    setWirdDraftItems((prev) => [
      ...prev,
      {
        tempId: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        wirdType,
        contentTitle: '',
        notes: '',
        targetDate: tomorrow,
      },
    ]);
  };

  const handleSaveWirdBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWirdStudent) return;
    setWirdError(null);
    const validItems = wirdDraftItems.filter((it) => it.contentTitle.trim().length > 0);
    if (validItems.length === 0) {
      setWirdError('يرجى كتابة ماضي أو لوح واحد على الأقل قبل الحفظ والتأكيد.');
      return;
    }
    try {
      const res = await apiRequest<{ ok: boolean; count: number }>('/api/admin/wirds/batch', {
        method: 'POST',
        body: JSON.stringify({
          studentId: selectedWirdStudent.id,
          items: validItems,
        }),
      });
      setWirdNotice(`تم حفظ وتأكيد (${res.count}) عناصر وإرسالها لحساب الطالب بنجاح.`);
      const tomorrow = getTomorrowDateStr(data?.stats.todayCairo);
      setWirdDraftItems([
        {
          tempId: `${Date.now()}_next`,
          wirdType: 'madi',
          contentTitle: '',
          notes: '',
          targetDate: tomorrow,
        },
      ]);
      await loadStudentWirds(selectedWirdStudent.id);
    } catch (err) {
      setWirdError(err instanceof Error ? err.message : 'تعذر حفظ الماضي واللوح.');
    }
  };

  const handleToggleSessionGrade = (wirdId: number, grade: WirdGradeChoice) => {
    setSessionGrades((prev) => {
      if (prev[wirdId] === grade) {
        const next = { ...prev };
        delete next[wirdId];
        setSessionFlawless((flPrev) => {
          const flNext = { ...flPrev };
          delete flNext[wirdId];
          return flNext;
        });
        return next;
      }
      if (grade === 'إعادة') {
        setSessionFlawless((flPrev) => {
          if (!flPrev[wirdId]) return flPrev;
          const flNext = { ...flPrev };
          delete flNext[wirdId];
          return flNext;
        });
      }
      return { ...prev, [wirdId]: grade };
    });
  };

  const handleToggleSessionFlawless = (wirdId: number) => {
    if (isTeacher) return;
    setSessionFlawless((prev) => {
      const nextActive = !prev[wirdId];
      if (nextActive) {
        setSessionGrades((gPrev) => {
          if (!gPrev[wirdId] || gPrev[wirdId] === 'إعادة') {
            return { ...gPrev, [wirdId]: '10' };
          }
          return gPrev;
        });
      }
      const next = { ...prev };
      if (nextActive) {
        next[wirdId] = true;
      } else {
        delete next[wirdId];
      }
      return next;
    });
  };

  const handleAwardFlawlessOnGradedWird = async (wirdId: number) => {
    if (isTeacher || !selectedWirdStudent) return;
    setFlawlessLoadingId(wirdId);
    setWirdError(null);
    setWirdNotice(null);
    try {
      const res = await apiRequest<{ ok: boolean; bonusPoints: number; message: string }>(
        `/api/admin/wirds/${wirdId}/flawless`,
        { method: 'POST' }
      );
      setWirdNotice(res.message);
      await Promise.all([loadStudentWirds(selectedWirdStudent.id), loadOverview(true)]);
    } catch (err) {
      setWirdError(err instanceof Error ? err.message : 'تعذر إضافة مكافأة التسميع بدون أخطاء.');
    } finally {
      setFlawlessLoadingId(null);
    }
  };

  const handleSaveWirdSession = async () => {
    if (!selectedWirdStudent) return;
    const todayCairo = data?.stats.todayCairo || new Date().toISOString().slice(0, 10);
    const { currentSessionPending } = partitionStudentWirds(studentWirds, todayCairo);
    const items = currentSessionPending
      .filter((w) => sessionGrades[w.id])
      .map((w) => ({
        wirdId: w.id,
        grade: sessionGrades[w.id],
        flawless: !isTeacher && sessionGrades[w.id] !== 'إعادة' && Boolean(sessionFlawless[w.id]),
      }));

    if (items.length === 0) {
      setWirdError('يرجى اختيار الدرجة لورد واحد على الأقل قبل حفظ التسميع.');
      return;
    }

    setSavingWirdSession(true);
    setWirdError(null);
    setWirdNotice(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        sessionWirdCount: number;
        unitPoints: number;
        totalPoints: number;
        items: Array<{
          wirdId: number;
          isRepeat: boolean;
          nextTargetDate: string;
        }>;
        promptMessage: string;
      }>('/api/admin/wirds/grade-session', {
        method: 'POST',
        body: JSON.stringify({
          studentId: selectedWirdStudent.id,
          items,
        }),
      });

      setWirdNotice(res.promptMessage);
      setSessionGrades((prev) => {
        const next = { ...prev };
        for (const it of items) {
          delete next[it.wirdId];
        }
        return next;
      });
      setSessionFlawless((prev) => {
        const next = { ...prev };
        for (const it of items) {
          delete next[it.wirdId];
        }
        return next;
      });
      setNextWirdInputs((prev) => {
        const next = { ...prev };
        for (const graded of res.items) {
          if (!graded.isRepeat) {
            next[graded.wirdId] = {
              contentTitle: '',
              targetDate: graded.nextTargetDate || getTomorrowDateStr(data?.stats.todayCairo),
            };
          }
        }
        return next;
      });

      await Promise.all([loadStudentWirds(selectedWirdStudent.id), loadOverview()]);
    } catch (err) {
      setWirdError(err instanceof Error ? err.message : 'تعذر حفظ جلسة التسميع.');
    } finally {
      setSavingWirdSession(false);
    }
  };

  const handleSaveNextDayWird = async (gradedWird: StudentWird) => {
    if (!selectedWirdStudent) return;
    const draft = nextWirdInputs[gradedWird.id];
    const content = draft?.contentTitle?.trim() || '';
    if (!content) {
      setWirdError('يرجى كتابة حفظ الطالب لليوم التالي أولاً.');
      return;
    }
    setWirdError(null);
    try {
      const targetDate = draft?.targetDate || getTomorrowDateStr(data?.stats.todayCairo);
      await apiRequest('/api/admin/wirds/batch', {
        method: 'POST',
        body: JSON.stringify({
          studentId: selectedWirdStudent.id,
          replaceForWirdId: gradedWird.id,
          items: [
            {
              wirdType: gradedWird.wird_type,
              contentTitle: content,
              notes: '',
              targetDate,
            },
          ],
        }),
      });
      setWirdNotice(
        `تم تحديد حفظ اليوم التالي للـ${gradedWird.wird_type === 'madi' ? 'ماضي' : 'لوح'} وإرساله للطالب، وسيظهر في قائمة تعليم الدرجات بعد 15 ساعة.`
      );
      await loadStudentWirds(selectedWirdStudent.id);
    } catch (err) {
      setWirdError(err instanceof Error ? err.message : 'تعذر حفظ الورد التالي.');
    }
  };

  const handleDeleteWird = async (wirdId: number) => {
    if (!selectedWirdStudent) return;
    try {
      await apiRequest(`/api/admin/wirds/${wirdId}`, { method: 'DELETE' });
      await loadStudentWirds(selectedWirdStudent.id);
    } catch (err) {
      setWirdError(err instanceof Error ? err.message : 'تعذر حذف العنصر.');
    }
  };

  const handleToggleStudentKhatem = async () => {
    if (!selectedWirdStudent) return;
    const nextKhatem = !Boolean(selectedWirdStudent.is_khatem);
    try {
      await apiRequest(`/api/admin/users/${selectedWirdStudent.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isKhatem: nextKhatem }),
      });
      setSelectedWirdStudent((prev) => (prev ? { ...prev, is_khatem: nextKhatem ? 1 : 0 } : null));
      if (nextKhatem) {
        setWirdDraftItems((prev) => prev.filter((it) => it.wirdType === 'madi'));
      }
      setWirdNotice(nextKhatem ? 'تم تحديث الطالب إلى: خاتم للقرآن الكريم (ماضي فقط).' : 'تم تحديث الطالب إلى: غير خاتم (ماضي ولوح).');
      await loadOverview();
    } catch (err) {
      setWirdError(err instanceof Error ? err.message : 'تعذر تحديث حالة الطالب.');
    }
  };

  const handleAdjustPoints = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/points/adjust', { method: 'POST', body: JSON.stringify(ptsForm) });
      setPtsForm((prev) => ({ ...prev, reason: '' }));
      showSuccess('تم تسجيل معاملة النقاط بنجاح.');
      if (ptsForm.studentId) {
        const s = await apiRequest<PointsSummary>(`/api/admin/students/${ptsForm.studentId}/points`);
        setSelectedStudentPoints(s);
      }
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تعديل النقاط.');
    }
  };

  const handleSaveSettings = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify(settingsDraft),
      });
      settingsDirtyRef.current = false;
      showSuccess('تم حفظ الإعدادات وتطبيقها فوراً.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الإعدادات.');
    }
  };

  const handleAddHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/holidays', {
        method: 'POST',
        body: JSON.stringify({ holidayDate, title: holidayTitle }),
      });
      setHolidayDate('');
      setHolidayTitle('');
      showSuccess('تمت إضافة العطلة الرسمية.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة العطلة.');
    }
  };

  const handleRewardDecision = async (id: number, status: 'approved' | 'rejected') => {
    try {
      await apiRequest(`/api/admin/reward-requests/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      showSuccess(status === 'approved' ? 'تم اعتماد المكافأة وخصم النقاط.' : 'تم رفض الطلب.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث الطلب.');
    }
  };

  const handleRewardImagesUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    mode: 'create' | 'edit'
  ) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const existingCount = mode === 'create' ? rewardForm.images.length : editRewardForm.images.length;
    const remainingSlots = Math.max(0, 6 - existingCount);
    if (remainingSlots <= 0) {
      setError('الحد الأقصى 6 صور لكل هدية.');
      return;
    }

    const picked = files.slice(0, remainingSlots);
    const dataUrls: string[] = [];
    for (const file of picked) {
      if (file.size > 2.5 * 1024 * 1024) {
        setError('حجم إحدى الصور يتجاوز 2.5 ميجابايت.');
        continue;
      }
      const result = await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
      });
      if (result) dataUrls.push(result);
    }

    if (dataUrls.length === 0) return;
    if (mode === 'create') {
      setRewardForm((prev) => ({ ...prev, images: [...prev.images, ...dataUrls].slice(0, 6) }));
    } else {
      setEditRewardForm((prev) => ({ ...prev, images: [...prev.images, ...dataUrls].slice(0, 6) }));
    }
  };

  const handleCreateReward = async (e: React.FormEvent, explicitChallengeId?: number | null) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/rewards', {
        method: 'POST',
        body: JSON.stringify({
          title: rewardForm.title,
          description: rewardForm.description,
          pointsCost: Number(rewardForm.pointsCost) || 100,
          stock: Number(rewardForm.stock) || 1,
          maxChancesPerStudent: Number(rewardForm.maxChancesPerStudent) || 3,
          totalChancesLimit: rewardForm.totalChancesLimit.trim()
            ? Number(rewardForm.totalChancesLimit)
            : null,
          images: rewardForm.images,
          ...(explicitChallengeId ? { challengeId: explicitChallengeId } : {}),
        }),
      });
      setRewardForm({
        title: '',
        description: '',
        pointsCost: '100',
        stock: '1',
        maxChancesPerStudent: '3',
        totalChancesLimit: '',
        images: [],
      });
      showSuccess(
        explicitChallengeId
          ? 'تمت إضافة الهدية وتحديد فرصها داخل مسودة التحدي الجديد. اضغط «نشر التحدي للطلاب» عند الانتهاء.'
          : 'تمت إضافة الجائزة بنجاح وتحديث لوحة الطلاب.'
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إضافة المكافأة.');
    }
  };

  const handleSaveChallengeDraft = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!isSheikh && !isTeam) return;
    setSavingChallengeDraft(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        title: newChallengeForm.title.trim() || undefined,
      };
      if (newChallengeForm.mode === 'datetime' && newChallengeForm.endsAt) {
        payload.endsAt = new Date(newChallengeForm.endsAt).toISOString();
      } else {
        payload.durationDays = Math.max(0, Math.trunc(Number(newChallengeForm.durationDays) || 0));
        payload.durationHours = Math.max(0, Math.trunc(Number(newChallengeForm.durationHours) || 0));
      }

      if (data?.draftChallenge) {
        await apiRequest(`/api/admin/rewards/challenges/${data.draftChallenge.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showSuccess('تم تحديث بيانات ومدة التحدي الجديد.');
      } else {
        await apiRequest('/api/admin/rewards/challenges', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showSuccess('تم فتح تحدي جديد! أضف الهدايا وحدد فرص كل هدية ثم اضغط «نشر التحدي للطلاب».');
      }
      setShowNewChallengeCreator(true);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ بيانات التحدي.');
    } finally {
      setSavingChallengeDraft(false);
    }
  };

  const handlePublishChallenge = async (challengeId: number) => {
    if (!isSheikh && !isTeam) return;
    setPublishingChallenge(true);
    setError(null);
    try {
      await apiRequest(`/api/admin/rewards/challenges/${challengeId}/publish`, {
        method: 'POST',
        body: JSON.stringify({ publishPreviousWinners: publishPreviousWinnersOnNew }),
      });
      setShowNewChallengeCreator(false);
      setNewChallengeForm({
        title: '',
        durationDays: '7',
        durationHours: '0',
        endsAt: '',
        mode: 'duration',
      });
      showSuccess(
        publishPreviousWinnersOnNew
          ? 'تم نشر التحدي الجديد بجوائزه للطلاب، وإظهار الفائزين في التحدي السابق!'
          : 'تم نشر التحدي الجديد بجوائزه للطلاب بنجاح!'
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر نشر التحدي.');
    } finally {
      setPublishingChallenge(false);
    }
  };

  const handlePublishChallengeWinners = async (challengeId: number) => {
    if (!isSheikh && !isTeam) return;
    setPublishingWinnersChallengeId(challengeId);
    setError(null);
    try {
      const res = await apiRequest<{ ok: boolean; winnersCount: number }>(
        `/api/admin/rewards/challenges/${challengeId}/publish-winners`,
        { method: 'POST' }
      );
      showSuccess(
        res.winnersCount > 0
          ? `تم نشر نتائج التحدي وإعلان ${res.winnersCount} فائز للطلاب بنجاح!`
          : 'تم نشر نتائج التحدي للطلاب بنجاح.'
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر نشر الفائزين.');
    } finally {
      setPublishingWinnersChallengeId(null);
    }
  };

  const handleDiscardDraftChallenge = async (challengeId: number) => {
    if (!isSheikh && !isTeam) return;
    setDiscardingDraft(true);
    setError(null);
    try {
      await apiRequest(`/api/admin/rewards/challenges/${challengeId}`, {
        method: 'DELETE',
      });
      setShowNewChallengeCreator(false);
      showSuccess('تم إلغاء مسودة التحدي الجديد.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إلغاء المسودة.');
    } finally {
      setDiscardingDraft(false);
    }
  };

  const handleSaveEditReward = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRewardId) return;
    try {
      await apiRequest(`/api/admin/rewards/${editingRewardId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: editRewardForm.title,
          description: editRewardForm.description,
          pointsCost: Number(editRewardForm.pointsCost) || 100,
          stock: Number(editRewardForm.stock) || 1,
          maxChancesPerStudent: Number(editRewardForm.maxChancesPerStudent) || 3,
          totalChancesLimit: editRewardForm.totalChancesLimit.trim()
            ? Number(editRewardForm.totalChancesLimit)
            : null,
          images: editRewardForm.images,
        }),
      });
      setEditingRewardId(null);
      showSuccess('تم تحديث بيانات الهدية والفرص والصور بنجاح.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تعديل الجائزة.');
    }
  };

  const handleSaveChallengeDuration = async (opts: {
    durationDays?: number;
    endNow?: boolean;
    useDatetime?: boolean;
  }) => {
    if (!isSheikh && !isTeam) return;
    setSavingDuration(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        resetWinners: resetWinnersOnDuration && !opts.endNow,
      };
      if (opts.endNow) {
        payload.endNow = true;
      } else if (opts.useDatetime && challengeDatetimeInput) {
        payload.rewardsChallengeEndAt = new Date(challengeDatetimeInput).toISOString();
      } else {
        payload.durationDays = opts.durationDays ?? Math.max(1, Number(challengeDaysInput) || 15);
      }
      await apiRequest('/api/admin/rewards/challenge-duration', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setResetWinnersOnDuration(false);
      showSuccess(
        opts.endNow
          ? 'تم إنهاء التحدي وإخفاء جوائزه عن الطلاب وإجراء السحب العشوائي تلقائياً! يمكنك نشر الفائزين للطلاب في أي وقت.'
          : 'تم تحديث مدة الجوائز بنجاح وتزامن العداد التنازلي للطلاب.'
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث مدة الجوائز.');
    } finally {
      setSavingDuration(false);
    }
  };

  const handleRunRandomDraw = async (rewardId?: number, redraw = false) => {
    setDrawingRewardId(rewardId ?? 'all');
    setError(null);
    try {
      const res = await apiRequest<{ ok: boolean; drawn: Array<{ rewardTitle: string }> }>(
        '/api/admin/rewards/draw',
        {
          method: 'POST',
          body: JSON.stringify({
            ...(rewardId ? { rewardId } : {}),
            ...(data?.activeChallenge?.id ? { challengeId: data.activeChallenge.id } : {}),
            redraw,
          }),
        }
      );
      showSuccess(
        res.drawn.length > 0
          ? `تم إجراء السحب العشوائي الموزون وإعلان الفائزين (${res.drawn.length} هدايا)!`
          : 'لا توجد فرص غير مسحوبة حالياً — أعد السحب أو انتظر مشاركة الطلاب.'
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إجراء السحب العشوائي.');
    } finally {
      setDrawingRewardId(null);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSaving(true);
    try {
      const res = await apiRequest<{ ok: boolean; user: AuthUser }>('/api/account/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: profileForm.fullName,
          phone: profileForm.phone,
          ...(isTeacher
            ? {
                specialization: profileForm.specialization,
                experienceYears: Number(profileForm.experienceYears) || 0,
              }
            : {}),
        }),
      });
      if (res.user && onUpdateUser) {
        onUpdateUser(res.user);
      }
      showSuccess('تم تحديث بيانات حسابك بنجاح بدون الحاجة لكلمة مرور.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ بيانات الحساب.');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleDeleteReward = async (rewardId: number) => {
    try {
      await apiRequest(`/api/admin/rewards/${rewardId}`, { method: 'DELETE' });
      showSuccess('تم حذف الجائزة.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الجائزة.');
    }
  };

  const handleUpdateTeamAccessCode = async (payload: { newAccessCode?: string; isEnabled?: boolean }) => {
    try {
      await apiRequest('/api/security/team-access-code', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setNewTeamCode('');
      showSuccess('تم تحديث إعدادات رمز دخول فريق التطوير بنجاح.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث رمز الفريق.');
    }
  };

  const handleTogglePlatformLock = async (enableLock: boolean) => {
    setMaintenanceToggling(true);
    setError(null);
    try {
      await apiRequest('/api/team/maintenance', {
        method: 'POST',
        body: JSON.stringify({ enabled: enableLock }),
      });
      settingsDirtyRef.current = false;
      showSuccess(
        enableLock
          ? 'تم إغلاق المنصة بالكامل أمام جميع المستخدمين لإجراء التحديثات.'
          : 'تم إلغاء القفل وإعادة فتح المنصة لجميع المستخدمين.'
      );
      await Promise.all([loadOverview(), onRefreshBootstrap ? Promise.resolve(onRefreshBootstrap()) : Promise.resolve()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تغيير حالة قفل المنصة.');
    } finally {
      setMaintenanceToggling(false);
    }
  };


  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ count: number }>('/api/admin/notifications', {
        method: 'POST',
        body: JSON.stringify(notifForm),
      });
      setShowNotifModal(false);
      setNotifForm({ targetType: 'students', studentId: '', title: '', body: '' });
      showSuccess(`تم إرسال الإشعار بنجاح إلى ${res.count} مستخدم.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال الإشعار.');
    }
  };

  // Sidebar Items (Technical/developer diagnostics kept in code and shown for Team only; clean office menu for Sheikh & Teacher)
  const teamSidebar: Array<{ id: AdminSection; label: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: isTeam ? 'لوحة الفريق' : isSheikh ? 'لوحة الشيخ المالك' : 'لوحة المعلم', icon: <Activity className="h-4 w-4" /> },
    { id: 'leaderboard', label: 'لوحة الشرف والترتيب', icon: <Trophy className="h-4 w-4" /> },
    { id: 'community', label: 'جروب المنصة', icon: <Users className="h-4 w-4" /> },
    { id: 'students', label: 'إدارة الطلاب', icon: <Users className="h-4 w-4" /> },
    ...(isTeacher ? [] : [{ id: 'teachers' as AdminSection, label: 'إدارة المعلمين', icon: <UserCheck className="h-4 w-4" /> }]),
    { id: 'groups', label: 'إدارة الحلقات والتسميع', icon: <FolderKanban className="h-4 w-4" /> },
    { id: 'rewards', label: isTeacher ? 'الجوائز والفائزون' : 'الجوائز والمكافآت', icon: <Gift className="h-4 w-4" /> },
    { id: 'points', label: 'إدارة النقاط', icon: <Award className="h-4 w-4" /> },
    { id: 'attendance', label: 'إدارة الحضور والغياب', icon: <CalendarCheck className="h-4 w-4" /> },
    ...(isTeacher ? [] : [{ id: 'support' as AdminSection, label: 'محادثات دعم الطلاب', icon: <LifeBuoy className="h-4 w-4" /> }]),
    { id: 'ai_management', label: 'إدارة المساعد الذكي', icon: <Bot className="h-4 w-4" /> },
    ...(isTeacher ? [] : [{ id: 'telegram_reports' as AdminSection, label: 'الربط والتقارير', icon: <Send className="h-4 w-4" /> }]),
    ...(isTeacher ? [] : [{ id: 'registration' as AdminSection, label: 'إدارة التسجيل', icon: <ClipboardList className="h-4 w-4" /> }]),
    ...(isTeacher ? [] : [{ id: 'settings' as AdminSection, label: 'إعدادات المنصة', icon: <Settings className="h-4 w-4" /> }]),
    ...(isTeacher ? [] : [{ id: 'security' as AdminSection, label: 'إعدادات الأمان', icon: <Lock className="h-4 w-4" /> }]),
    ...(!isTeam ? [{ id: 'profile' as AdminSection, label: 'حسابي', icon: <UserCog className="h-4 w-4" /> }] : []),
    ...(isTeam ? [{ id: 'student_access' as AdminSection, label: 'معاينة حساب طالب', icon: <Eye className="h-4 w-4" /> }] : []),
    ...(isTeam ? [{ id: 'troubleshooting' as AdminSection, label: 'تشخيص وإصلاح المنصة', icon: <Wrench className="h-4 w-4" /> }] : []),
    ...(isTeam ? [{ id: 'database' as AdminSection, label: 'حالة قاعدة البيانات', icon: <Database className="h-4 w-4" /> }] : []),
    ...(isTeam ? [{ id: 'ai_student_chats' as AdminSection, label: 'محادثات الطلاب مع AI', icon: <Bot className="h-4 w-4" /> }] : []),
    ...(isTeam ? [{ id: 'reports' as AdminSection, label: 'التقارير والإحصائيات', icon: <FileBarChart className="h-4 w-4" /> }] : []),
    ...(isTeam ? [{ id: 'audit' as AdminSection, label: 'سجل التدقيق', icon: <Shield className="h-4 w-4" /> }] : []),
  ];

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden calm-ambient-bg text-slate-800 flex flex-col">
      {/* Top Bar matching calm style */}
      <header className="w-full max-w-full border-b border-slate-100 bg-white/90 backdrop-blur-sm sticky top-0 z-30">
        <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-3 px-3 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="shrink-0 rounded-xl border border-slate-200 p-2 text-slate-700 lg:hidden"
              aria-label="القائمة"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full border border-emerald-200 bg-emerald-50 shadow-xs">
                <img
                  src="/assets/aistudio/image_6d330e7c.png"
                  alt="الشيخ محمد عمارة السعدني"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover object-top"
                />
              </div>
              <div className="min-w-0">
                <div className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
                  {isTeam ? 'لوحة فريق التطوير' : isSheikh ? 'لوحة المشرف العام' : 'لوحة المعلم'}
                </div>
                <div className="text-[11px] text-slate-500 hidden sm:block truncate">
                  {data?.settings?.academy_name || 'منصة الشيخ عمارة السعدني رحمه الله'}
                </div>
              </div>
            </div>
          </div>

          <div className="flex max-w-full flex-wrap items-center justify-end gap-2 sm:gap-2.5">
            <TopBarClock className="hidden xl:inline-flex" />
            <LiveCastControl
              enabled={liveCast.enabled}
              status={liveCast.status}
              transport={liveCast.transport}
              pusherConfigured={liveCast.pusherConfigured}
              lastSyncAt={liveCast.lastSyncAt}
              errorMsg={liveCast.errorMsg}
              isPiPOpen={floatingPiP.isPiPOpen}
              piPSupported={floatingPiP.piPSupported}
              pipError={floatingPiP.pipError}
              onToggleEnabled={liveCast.toggleEnabled}
              onTogglePiP={floatingPiP.togglePiP}
            />
            <button
              type="button"
              onClick={() => setShowTourVideo(true)}
              className="el-btn-press inline-flex max-w-full items-center gap-1.5 rounded-full bg-gradient-to-l from-[#00A8E8] to-[#0086BA] px-3.5 py-1.5 text-xs font-bold text-white shadow-[0_6px_14px_-4px_rgba(0,168,232,0.4)] hover:brightness-105 whitespace-nowrap shrink-0 cursor-pointer"
              title="فيديو شرح المنصة بالذكاء الاصطناعي"
            >
              <Film className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">فيديو شرح المنصة</span>
              <span className="sm:hidden">فيديو الشرح</span>
            </button>
            <PWAInstallButton />
            <NotificationCenter
              realtimeTick={realtimeTick}
              onNavigate={(link) => {
                if (link === 'support') setSection('support');
                else if (link === 'community') setSection('community');
                else if (link === 'rewards') setSection('rewards');
              }}
            />
            {!isTeacher && (
              <button
                type="button"
                onClick={() => setShowNotifModal(true)}
                className="el-btn-press relative rounded-full border border-slate-200/80 bg-white p-2 text-amber-500 shadow-xs hover:bg-amber-50 cursor-pointer"
                title="إرسال إشعار جماعي"
              >
                <Megaphone className="h-4 w-4" />
              </button>
            )}
            <span className="hidden md:inline text-xs font-bold text-slate-600">
              {isTeam ? 'أهلاً بفريق التطوير' : isSheikh ? `أهلاً بالشيخ ${session.label}` : `أهلاً بالمعلم ${session.label}`}
            </span>
            {isTeam && data && (
              <button
                type="button"
                disabled={maintenanceToggling}
                onClick={() => handleTogglePlatformLock(!Boolean(data.settings.maintenance_mode))}
                className={`el-btn-press inline-flex max-w-full items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition cursor-pointer disabled:opacity-50 ${
                  data.settings.maintenance_mode
                    ? 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs'
                    : 'bg-rose-600 text-white hover:bg-rose-700 shadow-xs'
                }`}
              >
                {data.settings.maintenance_mode ? (
                  <>
                    <LockOpen className="h-3.5 w-3.5 shrink-0" />
                    <span className="hidden sm:inline">إلغاء القفل وفتح المنصة</span>
                    <span className="sm:hidden">فتح المنصة</span>
                  </>
                ) : (
                  <>
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                    <span className="hidden sm:inline">قفل المنصة للتحديثات</span>
                    <span className="sm:hidden">قفل المنصة</span>
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadOverview(false)}
              className="el-btn-press inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5 text-sky-500" />
              تحديث
            </button>
            <button
              type="button"
              onClick={() => setShowSwitcher(true)}
              className="el-btn-press inline-flex max-w-full items-center gap-1.5 rounded-full bg-violet-50 border border-violet-200 px-3.5 py-1.5 text-xs font-bold text-violet-800 hover:bg-violet-100 whitespace-nowrap shrink-0 cursor-pointer"
              title="تبديل الحساب أو إضافة حساب على نفس الجهاز"
            >
              <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />
              <span>تبديل الحساب ({deviceAccounts.length})</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="el-btn-press inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-3.5 py-1.5 text-xs font-bold text-[#EF233C] hover:bg-rose-100 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" />
              خروج
            </button>
          </div>
        </div>
        <div className="xl:hidden border-t border-slate-100/80 bg-slate-50/75 px-4 py-1 flex items-center justify-center">
          <TopBarClock compact />
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-[1440px] min-w-0 flex-1 flex-col lg:flex-row gap-6 px-3 py-5 sm:px-6">
        {/* Mobile Drawer Backdrop */}
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-30 bg-slate-900/40 backdrop-blur-[2px] lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
        )}

        {/* Sidebar */}
        <aside
          className={`${
            mobileMenuOpen
              ? 'fixed inset-y-0 right-0 z-40 w-72 max-w-[85vw] h-[100dvh] bg-white p-4 shadow-2xl overflow-y-auto overscroll-contain pb-[max(1.5rem,env(safe-area-inset-bottom))]'
              : 'hidden'
          } lg:block lg:w-64 lg:shrink-0`}
        >
          {mobileMenuOpen && (
            <div className="mb-4 flex items-center justify-between lg:hidden">
              <span className="font-bold text-slate-900">أقسام الإدارة</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50"
                aria-label="إغلاق القائمة"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          )}

          <nav className="space-y-1 rounded-3xl border border-slate-100 bg-white/95 p-3 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.05)]">
            {teamSidebar.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSection(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`el-btn-press flex w-full items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                    active
                      ? 'bg-gradient-to-l from-[#00A8E8] to-[#0086BA] text-white shadow-[0_8px_18px_-4px_rgba(0,168,232,0.42)]'
                      : 'text-slate-600 hover:bg-sky-50/70 hover:text-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <span className={active ? 'text-white' : 'text-[#00A8E8]'}>{item.icon}</span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {active && <ArrowLeft className="h-4 w-4 shrink-0" />}
                </button>
              );
            })}

            <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setShowSwitcher(true);
                }}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-[#A855F7] to-[#8B5CF6] px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:opacity-95 cursor-pointer"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                تبديل الحساب ({deviceAccounts.length})
              </button>
              {onExitToAccountPortal && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void onExitToAccountPortal();
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100 cursor-pointer"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  إضافة حساب آخر
                </button>
              )}
            </div>
          </nav>
        </aside>

        {/* Main Viewport */}
        <main className="flex-1 min-w-0 w-full max-w-full overflow-x-hidden space-y-6">
          {isTeam && data?.settings?.maintenance_mode ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs sm:text-sm font-bold text-rose-900">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 shrink-0 text-rose-600" />
                <span>
                  المنصة مقفولة حالياً وقت التحديثات: لا يمكن للطلاب أو المعلمين أو الشيخ أو الزوار الدخول، والمتاح فقط هو لوحة فريق العمل.
                </span>
              </div>
              <button
                type="button"
                disabled={maintenanceToggling}
                onClick={() => handleTogglePlatformLock(false)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
              >
                <LockOpen className="h-3.5 w-3.5" />
                فتح المنصة الآن
              </button>
            </div>
          ) : null}
          {persistentDbConfigured === false && !isTeacher && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs font-semibold text-amber-950">
              تنبيه: قاعدة البيانات الدائمة PostgreSQL غير مربوطة بعد في Vercel، لذلك لن تبقى البيانات ثابتة بين الطلبات. أضف رابط قاعدة البيانات في متغير البيئة{' '}
              <span className="font-mono-num font-bold" dir="ltr">STORAGE_URL</span> أو{' '}
              <span className="font-mono-num font-bold" dir="ltr">POSTGRES_URL</span> أو{' '}
              <span className="font-mono-num font-bold" dir="ltr">DATABASE_URL</span> ثم أعد النشر (Redeploy).
            </div>
          )}
          {isSheikh &&
            telegramStatus &&
            (!telegramStatus.settings.effective_server_url || !telegramStatus.settings.effective_group_id) &&
            section !== 'telegram_reports' && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-xs sm:text-sm font-bold text-emerald-950">
                <div className="flex items-center gap-2">
                  <Send className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span>
                    {!telegramStatus.settings.effective_server_url
                      ? 'سيرفر الواتساب غير مربوط بعد — أضف رابط السيرفر ومفتاح الأمان لإرسال تقارير الغياب تلقائياً.'
                      : 'معرف جروب الواتساب (WHATSAPP_GROUP_ID) غير مضاف بعد — أضفه الآن لإرسال الغياب اليومي للجروب.'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSection('telegram_reports')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 whitespace-nowrap cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  الربط والتقارير (واتساب)
                </button>
              </div>
            )}
          {data?.scheduleStatus?.isHolidayToday && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs sm:text-sm font-bold text-amber-950 flex flex-wrap items-center justify-between gap-2">
              <span>
                {data.scheduleStatus.reasonText ||
                  `اليوم (${data.scheduleStatus.dayNameAr}) إجازة — لا يوجد تسميع للطلاب اليوم.`}
              </span>
              {data.scheduleStatus.weeklyOffDayNames.length > 0 && (
                <span className="rounded-lg bg-white/80 px-2.5 py-1 text-[11px] font-bold text-amber-900">
                  الإجازة الأسبوعية: {data.scheduleStatus.weeklyOffDayNames.join('، ')}
                </span>
              )}
            </div>
          )}
          {notice && (
            <div className="flex items-center justify-between rounded-2xl border border-emerald-100 bg-emerald-50/90 px-4 py-3 text-xs sm:text-sm font-semibold text-emerald-900">
              <span>{notice}</span>
              <button type="button" onClick={() => setNotice(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          {error && (
            <div className="flex items-center justify-between rounded-2xl border border-rose-100 bg-rose-50 px-4 py-3 text-xs sm:text-sm font-semibold text-rose-800">
              <span>{error}</span>
              <button type="button" onClick={() => setError(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {loading || !data ? (
            <div className="rounded-3xl bg-white p-10 text-center text-sm text-slate-500 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.05)]">
              جاري تحميل لوحة التحكم...
            </div>
          ) : (
            <div key={section} className="animate-fade-slide-up space-y-6">
              {/* 1. DASHBOARD OVERVIEW */}
              {section === 'dashboard' && (
                <div className="space-y-6">
                  {/* Active 1v1 Peer & Sibling Weekly Challenges Overview */}
                  <Suspense fallback={null}>
                    <AdminPeerChallengesPanel realtimeTick={realtimeTick} />
                  </Suspense>

                  {/* Greeting & Calm Action Pills */}
                  <div className="el-card-hover flex flex-wrap items-center justify-between gap-4 rounded-[26px] border border-slate-100/90 border-r-4 border-r-[#00A8E8] bg-white p-5 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.05)]">
                    <div>
                      <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
                        أهلاً بك،{' '}
                        <span className="text-[#0096D6]">
                          {isTeam ? 'فريق التطوير' : isSheikh ? 'فضيلة الشيخ' : session.label}
                        </span>
                      </h1>
                      <p className="text-xs sm:text-sm text-slate-500 mt-1">
                        إدارة المعلمين والحلقات ومتابعة الإنجاز العام
                        {isTeam && (
                          <>
                            {' · تاريخ القاهرة: '}
                            <span className="font-mono-num">{data.stats.todayCairo}</span>
                          </>
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {isTeam && (
                        <button
                          type="button"
                          disabled={maintenanceToggling}
                          onClick={() => handleTogglePlatformLock(!Boolean(data.settings.maintenance_mode))}
                          className={`el-btn-press inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                            data.settings.maintenance_mode
                              ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                              : 'bg-rose-600 text-white hover:bg-rose-700'
                          }`}
                        >
                          {data.settings.maintenance_mode ? (
                            <>
                              <LockOpen className="h-4 w-4" />
                              إلغاء قفل التحديثات (فتح المنصة)
                            </>
                          ) : (
                            <>
                              <Lock className="h-4 w-4" />
                              قفل المنصة وقت التحديثات
                            </>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSection('students')}
                        className="el-btn-press inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap cursor-pointer"
                      >
                        <BookOpen className="h-4 w-4 text-emerald-700" />
                        الطلاب والتسميع والغياب
                      </button>
                      <button
                        type="button"
                        onClick={() => setSection('ai_management')}
                        className="el-btn-press inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-4 py-2 text-xs font-bold text-[#0086BA] hover:bg-sky-100 whitespace-nowrap cursor-pointer"
                      >
                        <Mic className="h-4 w-4" />
                        المساعد الصوتي الذكي
                      </button>
                      <button
                        type="button"
                        onClick={() => setSection('leaderboard')}
                        className="el-btn-press inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-4 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100 whitespace-nowrap cursor-pointer"
                      >
                        <Trophy className="h-4 w-4 text-amber-600" />
                        لوحة الشرف والترتيب
                      </button>
                      <button
                        type="button"
                        onClick={() => setSection('community')}
                        className="el-btn-press inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                      >
                        <Users className="h-4 w-4 text-sky-500" />
                        جروب المنصة
                      </button>
                      {!isTeacher && (
                        <button
                          type="button"
                          onClick={() => setSection('rewards')}
                          className="el-btn-press inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-4 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100 whitespace-nowrap cursor-pointer"
                        >
                          <Gift className="h-4 w-4 text-amber-600" />
                          إضافة جائزة
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSection('groups')}
                        className="el-btn-press inline-flex items-center gap-1.5 rounded-full bg-gradient-to-l from-[#00A8E8] to-[#0086BA] px-4 py-2 text-xs font-bold text-white shadow-xs hover:brightness-105 whitespace-nowrap cursor-pointer"
                      >
                        <FolderKanban className="h-4 w-4" />
                        إنشاء حلقة
                      </button>
                      {!isTeacher && (
                        <button
                          type="button"
                          onClick={() => setSection('telegram_reports')}
                          className="el-btn-press inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 whitespace-nowrap cursor-pointer"
                        >
                          <Send className="h-4 w-4" />
                          الربط والتقارير (واتساب)
                        </button>
                      )}
                      {!isTeacher && (
                        <button
                          type="button"
                          onClick={() => setShowNotifModal(true)}
                          className="el-btn-press inline-flex items-center gap-1.5 rounded-full bg-violet-50 px-4 py-2 text-xs font-bold text-violet-700 hover:bg-violet-100 whitespace-nowrap cursor-pointer"
                        >
                          <Megaphone className="h-4 w-4" />
                          إضافة إشعار جديد
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 4 Calm Pastel Stat Cards */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="el-card-hover el-stagger-1 flex items-center justify-between rounded-[24px] border border-slate-100 border-r-4 border-r-[#00A8E8] bg-white p-5 shadow-[0_8px_28px_-10px_rgba(15,23,42,0.05)]">
                      <div>
                        <div className="text-xs font-semibold text-slate-500">إجمالي الحلقات</div>
                        <div className="mt-1 font-mono-num text-3xl font-extrabold text-slate-900">{data.groups.length}</div>
                        <div className="text-[11px] font-semibold text-sky-600 mt-0.5">حلقة نشطة</div>
                      </div>
                      <div className="animate-float-slow flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E1F4FD] text-[#0096D6]">
                        <BookOpen className="h-6 w-6" />
                      </div>
                    </div>

                    <div className="el-card-hover el-stagger-2 flex items-center justify-between rounded-[24px] border border-slate-100 border-r-4 border-r-emerald-500 bg-white p-5 shadow-[0_8px_28px_-10px_rgba(15,23,42,0.05)]">
                      <div>
                        <div className="text-xs font-semibold text-slate-500">عدد المعلمين</div>
                        <div className="mt-1 font-mono-num text-3xl font-extrabold text-slate-900">{data.stats.totalTeachers}</div>
                        <div className="text-[11px] font-semibold text-emerald-600 mt-0.5">
                          {data.stats.pendingTeachers} بانتظار الاعتماد
                        </div>
                      </div>
                      <div className="animate-float-slow flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
                        <GraduationCap className="h-6 w-6" />
                      </div>
                    </div>

                    <div className="el-card-hover el-stagger-3 flex items-center justify-between rounded-[24px] border border-slate-100 border-r-4 border-r-amber-500 bg-white p-5 shadow-[0_8px_28px_-10px_rgba(15,23,42,0.05)]">
                      <div>
                        <div className="text-xs font-semibold text-slate-500">إجمالي الطلاب</div>
                        <div className="mt-1 font-mono-num text-3xl font-extrabold text-slate-900">{data.stats.totalStudents}</div>
                        <div className="text-[11px] font-semibold text-amber-600 mt-0.5">
                          {data.stats.activeStudents} نشط · {data.stats.suspendedStudents} موقوف
                        </div>
                      </div>
                      <div className="animate-float-slow flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-500">
                        <Target className="h-6 w-6" />
                      </div>
                    </div>

                    <div className="el-card-hover el-stagger-4 flex items-center justify-between rounded-[24px] border border-slate-100 border-r-4 border-r-[#A63A79] bg-white p-5 shadow-[0_8px_28px_-10px_rgba(15,23,42,0.05)]">
                      <div>
                        <div className="text-xs font-semibold text-slate-500">فئة المستخدم</div>
                        <div className="mt-1 text-lg font-extrabold text-slate-900">
                          {isTeam ? 'فريق التطوير' : isSheikh ? 'مشرف عام' : 'معلم حلقة'}
                        </div>
                        <div className="text-[11px] font-semibold text-[#A63A79] mt-0.5">
                          {isTeacher ? 'إدارة الحلقات والتسميع' : 'صلاحيات كاملة'}
                        </div>
                      </div>
                      <div className="animate-float-slow flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FDF2F8] text-[#A63A79]">
                        <Zap className="h-6 w-6" />
                      </div>
                    </div>
                  </div>

                  {/* Two-Column Teachers & Active Groups Panels */}
                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                    {/* Right Panel: قائمة المعلمين */}
                    <div className="el-card-hover rounded-[26px] border border-slate-100 bg-white p-6 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.05)]">
                      <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                            <GraduationCap className="h-5 w-5" />
                          </div>
                          <h2 className="text-base sm:text-lg font-extrabold text-slate-900">قائمة المعلمين</h2>
                        </div>
                        <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
                          {data.teachers.length} معلم
                        </span>
                      </div>

                      {data.teachers.length === 0 ? (
                        <div className="rounded-2xl bg-[#F8FAFC] p-6 text-center text-sm text-slate-500">
                          لا يوجد معلمون مسجلون حالياً.
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {data.teachers.slice(0, 6).map((t) => (
                            <div
                              key={t.id}
                              className="el-card-hover flex items-center justify-between rounded-2xl border border-slate-100/70 bg-[#F8FAFC] px-4 py-3.5"
                            >
                              <div className="flex items-center gap-3">
                                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-100 bg-white font-bold text-slate-700 shadow-2xs">
                                  {t.full_name.trim().charAt(0)}
                                </div>
                                <div>
                                  <div className="text-sm font-bold text-slate-900">{t.full_name}</div>
                                  <div className="text-xs text-slate-500 font-mono-num" dir="ltr">
                                    @{t.username} · {t.specialization}
                                  </div>
                                </div>
                              </div>
                              <div className="rounded-full bg-sky-50 px-3 py-1 text-xs font-bold text-[#0096D6]">
                                {t.status === 'active'
                                  ? `${data.groups.filter((g) => g.teacher_id === t.id).length} حلقات`
                                  : t.status === 'pending'
                                  ? 'قيد المراجعة'
                                  : 'موقوف'}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Left Panel: الحلقات النشطة */}
                    <div className="el-card-hover rounded-[26px] border border-slate-100 bg-white p-6 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.05)]">
                      <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E1F4FD] text-[#0096D6]">
                            <FolderKanban className="h-5 w-5" />
                          </div>
                          <h2 className="text-base sm:text-lg font-extrabold text-slate-900">الحلقات النشطة</h2>
                        </div>
                        <span className="rounded-full bg-[#E1F4FD] px-3 py-1 text-xs font-bold text-[#0096D6]">
                          {data.groups.length} حلقة
                        </span>
                      </div>

                      {data.groups.length === 0 ? (
                        <div className="rounded-2xl bg-[#F8FAFC] p-6 text-center text-sm text-slate-500">
                          لا توجد حلقات مضافة بعد.
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {data.groups.slice(0, 6).map((g) => (
                            <div
                              key={g.id}
                              className="el-card-hover flex items-center justify-between rounded-2xl border border-slate-100/70 bg-[#F8FAFC] px-4 py-3.5"
                            >
                              <div className="flex items-center gap-3">
                                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
                                  <BookOpen className="h-5 w-5" />
                                </div>
                                <div>
                                  <div className="text-sm font-bold text-slate-900">{g.name}</div>
                                  <div className="text-xs text-slate-500">
                                    المعلم: {g.teacher_name || 'غير محدد'} · {g.schedule_days}
                                  </div>
                                </div>
                              </div>
                              <div className="rounded-full bg-violet-50 px-3 py-1 text-center font-mono-num text-xs font-bold text-violet-700">
                                {g.student_count} طالب
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Additional Team Operational Telemetry Row (Hidden from regular Sheikh/Teacher view) */}
                  {isTeam && (
                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
                      <div className="rounded-2xl border border-slate-200/80 bg-white p-4">
                        <div className="text-xs text-slate-500">الغياب اليوم</div>
                        <div className="mt-1 font-mono-num text-xl font-extrabold text-red-700">
                          {data.stats.todayAbsences}
                        </div>
                      </div>
                      <div className="rounded-2xl border border-slate-200/80 bg-white p-4">
                        <div className="text-xs text-slate-500">خصومات الغياب اليوم</div>
                        <div className="mt-1 font-mono-num text-xl font-extrabold text-red-700">
                          -{data.stats.todayAbsenceDeductions}
                        </div>
                      </div>
                      <div className="rounded-2xl border border-slate-200/80 bg-white p-4">
                        <div className="text-xs text-slate-500">نقاط ممنوحة اليوم</div>
                        <div className="mt-1 font-mono-num text-xl font-extrabold text-emerald-700">
                          +{data.stats.todayPointsAwarded}
                        </div>
                      </div>
                      <div className="rounded-2xl border border-slate-200/80 bg-white p-4">
                        <div className="text-xs text-slate-500">نقاط مخصومة اليوم</div>
                        <div className="mt-1 font-mono-num text-xl font-extrabold text-amber-700">
                          -{data.stats.todayPointsDeducted}
                        </div>
                      </div>
                      <div className="rounded-2xl border border-slate-200/80 bg-white p-4">
                        <div className="text-xs text-slate-500">محادثات دعم مفتوحة</div>
                        <div className="mt-1 font-mono-num text-xl font-extrabold text-slate-900">
                          {data.stats.openSupport} ({data.stats.unreadSupport} غير مقروء)
                        </div>
                      </div>
                      <div className="rounded-2xl border border-slate-200/80 bg-white p-4">
                        <div className="text-xs text-slate-500">حالة المنصة والأخطاء</div>
                        <div className="mt-1 text-sm font-extrabold text-emerald-700">
                          {data.settings.maintenance_mode ? 'صيانة' : 'مستقرة'} ·{' '}
                          <span className="font-mono-num text-slate-700">
                            {(data.technicalLogs || []).filter((l) => !l.resolved && l.level === 'error').length} أخطاء
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 2. STUDENTS MANAGEMENT */}
              {section === 'students' && (
                <div className="space-y-6">
                  {!isTeacher && (
                    <form
                      onSubmit={handleCreateStudent}
                      autoComplete="off"
                      className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4 shadow-[0_8px_24px_-12px_rgba(15,23,42,0.06)]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h2 className="text-base font-extrabold text-slate-900">
                            إضافة حساب طالب جديد (تفعيل فوري)
                          </h2>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            يُنشأ اسم المستخدم وكود الطالب تلقائياً ويُفعّل الحساب فور الحفظ.
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 items-start">
                        <div className="space-y-1.5">
                          <label className="block text-xs font-bold text-slate-700">
                            الاسم الكامل <span className="text-rose-600">*</span>
                          </label>
                          <input
                            type="text"
                            name="new_student_full_name"
                            autoComplete="off"
                            required
                            minLength={3}
                            placeholder="اكتب اسم الطالب الثلاثي أو الرباعي"
                            value={newStudent.fullName}
                            onChange={(e) => setNewStudent({ ...newStudent, fullName: e.target.value })}
                            className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-[#F8FAFC] px-3.5 py-2 text-sm focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="block text-xs font-bold text-slate-700">
                            كلمة المرور (6 أحرف أو أكثر) <span className="text-rose-600">*</span>
                          </label>
                          <input
                            type="password"
                            name="new_student_password"
                            autoComplete="new-password"
                            required
                            minLength={6}
                            placeholder="أدخل كلمة مرور للطالب"
                            value={newStudent.password}
                            onChange={(e) => setNewStudent({ ...newStudent, password: e.target.value })}
                            className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-[#F8FAFC] px-3.5 py-2 text-sm focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="block text-xs font-bold text-slate-700">
                            {FATHER_PHONE_LABEL} <span className="text-rose-600">*</span>
                          </label>
                          <input
                            type="tel"
                            inputMode="numeric"
                            name="new_student_father_phone"
                            autoComplete="off"
                            required
                            dir="ltr"
                            placeholder={PARENT_PHONE_PLACEHOLDER}
                            title={PARENT_PHONE_ERROR_MESSAGE}
                            value={newStudent.phone}
                            onChange={(e) => {
                              const formatted = formatParentPhoneInput(e.target.value);
                              setNewStudent({ ...newStudent, phone: formatted });
                              if (newStudentPhoneError && (!formatted || isValidEgyptianMobile(formatted))) {
                                setNewStudentPhoneError(null);
                              }
                            }}
                            onBlur={() => {
                              if (newStudent.phone && !isValidEgyptianMobile(newStudent.phone)) {
                                setNewStudentPhoneError(PARENT_PHONE_ERROR_MESSAGE);
                              }
                            }}
                            className={`w-full min-h-[42px] rounded-xl border px-3.5 py-2 text-sm font-mono-num focus:bg-white focus:outline-none ${
                              newStudentPhoneError
                                ? 'border-rose-400 bg-rose-50/40 focus:border-rose-500'
                                : 'border-slate-300 bg-[#F8FAFC] focus:border-emerald-600'
                            }`}
                          />
                          <ParentPhoneNotice error={newStudentPhoneError} />
                        </div>

                        <div className="space-y-1.5">
                          <label className="block text-xs font-bold text-slate-700">
                            {MOTHER_PHONE_LABEL}
                          </label>
                          <input
                            type="tel"
                            inputMode="numeric"
                            name="new_student_mother_phone"
                            autoComplete="off"
                            dir="ltr"
                            placeholder={PARENT_PHONE_PLACEHOLDER}
                            title={PARENT_PHONE_ERROR_MESSAGE}
                            value={newStudent.motherPhone}
                            onChange={(e) => {
                              const formatted = formatParentPhoneInput(e.target.value);
                              setNewStudent({ ...newStudent, motherPhone: formatted });
                              if (newStudentMotherPhoneError && (!formatted || isValidEgyptianMobile(formatted))) {
                                setNewStudentMotherPhoneError(null);
                              }
                            }}
                            onBlur={() => {
                              if (newStudent.motherPhone && !isValidEgyptianMobile(newStudent.motherPhone)) {
                                setNewStudentMotherPhoneError(PARENT_PHONE_ERROR_MESSAGE);
                              }
                            }}
                            className={`w-full min-h-[42px] rounded-xl border px-3.5 py-2 text-sm font-mono-num focus:bg-white focus:outline-none ${
                              newStudentMotherPhoneError
                                ? 'border-rose-400 bg-rose-50/40 focus:border-rose-500'
                                : 'border-slate-300 bg-[#F8FAFC] focus:border-emerald-600'
                            }`}
                          />
                          <ParentPhoneNotice error={newStudentMotherPhoneError} />
                        </div>

                        <div className="sm:col-span-2 grid grid-cols-1 gap-4 sm:grid-cols-3 items-start">
                          <div className="space-y-1.5">
                            <label className="block text-xs font-bold text-slate-700">العمر</label>
                            <input
                              type="number"
                              min={4}
                              max={99}
                              inputMode="numeric"
                              placeholder="العمر"
                              value={newStudent.age}
                              onChange={(e) => setNewStudent({ ...newStudent, age: e.target.value })}
                              className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-[#F8FAFC] px-3.5 py-2 text-sm focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                            />
                          </div>
                          <div className="space-y-1.5">
                            <label className="block text-xs font-bold text-slate-700">مستوى الحفظ</label>
                            <select
                              value={newStudent.isKhatem ? 'khatem' : 'not_khatem'}
                              onChange={(e) => setNewStudent({ ...newStudent, isKhatem: e.target.value === 'khatem' })}
                              className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-[#F8FAFC] px-3.5 py-2 text-sm focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                            >
                              <option value="not_khatem">غير خاتم (ماضي ولوح)</option>
                              <option value="khatem">خاتم للقرآن الكريم (ماضي فقط)</option>
                            </select>
                          </div>
                          <div className="space-y-1.5">
                            <label className="block text-xs font-bold text-slate-700">الحلقة</label>
                            <select
                              value={newStudent.groupId}
                              onChange={(e) => setNewStudent({ ...newStudent, groupId: e.target.value })}
                              className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-[#F8FAFC] px-3.5 py-2 text-sm focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                            >
                              <option value="">بدون حلقة</option>
                              {data.groups.map((g) => (
                                <option key={g.id} value={g.id}>
                                  {g.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      </div>

                      <div className="flex justify-end pt-1">
                        <button
                          type="submit"
                          className="el-btn-press inline-flex w-full sm:w-auto min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-bold text-white shadow-xs hover:bg-emerald-800 cursor-pointer"
                        >
                          <Plus className="h-4 w-4" />
                          إنشاء وتفعيل الطالب
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-base font-extrabold text-slate-900">
                          قائمة الطلاب ({data.students.length}) — التسميع والماضي والحضور
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                          اضغط على شريط أي طالب للدخول للتسميع وإضافة الماضيات والألواح ورصد الدرجات، أو حدد حضوره وغيابه مباشرة من الشريط.
                        </p>
                      </div>
                      <input
                        type="text"
                        placeholder="ابحث باسم الطالب أو الكود..."
                        value={studentSearch}
                        onChange={(e) => setStudentSearch(e.target.value)}
                        className="w-full sm:w-64 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2 text-xs focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                      />
                    </div>

                    {/* Daily 3:00 AM Cairo cycle banner + Telegram Daily Absence Send */}
                    {(() => {
                      const absentStudentsList = data.students
                        .filter((st) => {
                          if (st.status !== 'active' || !st.must_attend) return false;
                          const rec = data.todayAttendance.find((a) => a.student_id === st.id);
                          return !rec || rec.status === 'absent';
                        })
                        .map((st) => ({
                          id: st.id,
                          student_code: st.student_code,
                          full_name: st.full_name,
                          group_name: st.group_name,
                          status: (data.todayAttendance.find((a) => a.student_id === st.id)?.status === 'absent'
                            ? 'absent'
                            : 'unmarked') as 'absent' | 'unmarked',
                        }));

                      return (
                        <div className="rounded-2xl border border-sky-100 bg-[#F0F9FF] px-4 py-3 text-xs space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="font-bold text-[#0077A8]">
                              اليوم الدراسي: <span className="font-mono-num">{data.stats.todayCairo}</span> · يتجدد الحضور والغياب تلقائياً كل يوم الساعة 3:00 صباحاً بتوقيت القاهرة
                            </div>
                            <div className="flex flex-wrap items-center gap-2 font-bold">
                              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-emerald-800">
                                حاضر: {data.todayAttendance.filter((a) => a.status === 'present').length}
                              </span>
                              <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-orange-800">
                                متأخر: {data.todayAttendance.filter((a) => a.status === 'present' && Boolean(a.is_late)).length}
                              </span>
                              <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-rose-800">
                                غائب: {data.todayAttendance.filter((a) => a.status === 'absent').length}
                              </span>
                              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-amber-800">
                                بعذر: {data.todayAttendance.filter((a) => a.status === 'excused').length}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-sky-200/70 pt-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-extrabold text-slate-800">
                                قائمة الغياب اليومي ({absentStudentsList.length}):
                              </span>
                              {absentStudentsList.length === 0 ? (
                                <span className="text-emerald-700 font-bold">لا يوجد غياب حتى الآن</span>
                              ) : (
                                <>
                                  {absentStudentsList.slice(0, 5).map((abs) => (
                                    <span
                                      key={abs.id}
                                      className="rounded-lg border border-rose-200 bg-white px-2 py-0.5 text-[11px] font-bold text-rose-800"
                                    >
                                      {abs.full_name}
                                    </span>
                                  ))}
                                  {absentStudentsList.length > 5 && (
                                    <span className="text-[11px] font-bold text-slate-500">
                                      +{absentStudentsList.length - 5} آخرين
                                    </span>
                                  )}
                                </>
                              )}
                            </div>
                            {!isTeacher && (
                              <button
                                type="button"
                                disabled={
                                  sendingTelegramDailyAbsence ||
                                  !telegramStatus?.settings.effective_server_url ||
                                  !telegramStatus?.settings.effective_group_id
                                }
                                onClick={() => void handleSendTelegramDailyAbsence()}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-extrabold text-white shadow-2xs hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                              >
                                <Send className="h-3.5 w-3.5" />
                                {sendingTelegramDailyAbsence ? 'جاري الإرسال...' : 'إرسال الغياب لجروب الواتساب'}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })()}

                    {data.dbInfo?.engine === 'sqlite' && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
                        تعمل المنصة حالياً بقاعدة بيانات محلية (SQLite) على هذا الرابط فقط. لظهور الطلاب المسجلين من تطبيق الموبايل (APK) أو رابط آخر لدى الشيخ مباشرة، تأكد من فتح نفس رابط الـ APK أو ربط قاعدة بيانات PostgreSQL السحابية المشتركة.
                      </div>
                    )}

                    {data.students.length === 0 ? (
                      <p className="text-sm text-slate-500">لا يوجد طلاب مسجلون حتى الآن.</p>
                    ) : (
                      <>
                        {/* Mobile-First Touch Cards */}
                        <div className="space-y-3 md:hidden">
                          {data.students
                            .filter((st) => {
                              const q = studentSearch.trim().toLowerCase();
                              if (!q) return true;
                              return (
                                st.full_name.toLowerCase().includes(q) ||
                                st.student_code.toLowerCase().includes(q) ||
                                st.username.toLowerCase().includes(q)
                              );
                            })
                            .map((st) => {
                              const todayRec = data.todayAttendance.find((a) => a.student_id === st.id);
                              const isLate = todayRec?.status === 'present' && Boolean(todayRec?.is_late);
                              const isPresent = todayRec?.status === 'present';
                              const isAbsent = todayRec?.status === 'absent';
                              const isExcused = todayRec?.status === 'excused';
                              const isBusy = quickAttLoadingId === st.id;
                              const pendingCount = (data.studentWirds || []).filter(
                                (w) => w.student_id === st.id && w.status === 'pending'
                              ).length;

                              return (
                                <div
                                  key={`mob-${st.id}`}
                                  onClick={() => openStudentWirdPanel(st)}
                                  className="rounded-2xl border border-slate-200/90 bg-slate-50/40 p-3.5 space-y-3 active:bg-sky-50/70 transition cursor-pointer"
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="font-extrabold text-sm text-slate-900">
                                          {st.full_name}
                                        </span>
                                        {renderListeningDot(st.listening_summary)}
                                        {Number(st.current_streak || 0) > 0 && (
                                          <span
                                            title={`ملتزم منذ ${st.current_streak} حلقات متتالية`}
                                            className="inline-flex items-center gap-0.5 rounded-full bg-orange-50 border border-orange-200 px-2 py-0.5 text-[10px] font-extrabold text-orange-700"
                                          >
                                            <span>🔥</span>
                                            <span className="font-mono-num">{st.current_streak}</span>
                                          </span>
                                        )}
                                        {pendingCount > 0 && (
                                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                                            {pendingCount} للتسميع
                                          </span>
                                        )}
                                      </div>
                                      <div className="mt-0.5 text-[11px] text-slate-400 font-mono-num" dir="ltr">
                                        {st.student_code} · {st.username}
                                      </div>
                                    </div>
                                    <span
                                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                        st.is_khatem
                                          ? 'bg-emerald-50 text-emerald-700'
                                          : 'bg-sky-50 text-[#0086BA]'
                                      }`}
                                    >
                                      {st.is_khatem ? 'خاتم' : 'غير خاتم'}
                                    </span>
                                  </div>

                                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-white rounded-xl border border-slate-100 px-3 py-2">
                                    <span className="text-slate-600 font-medium">
                                      {st.group_name || 'بدون حلقة'}
                                    </span>
                                    <div className="flex items-center gap-2 font-mono-num">
                                      <span className="font-extrabold text-amber-700">
                                        ليدر: {st.points_balance}
                                      </span>
                                      <span className="font-bold text-emerald-700">
                                        جوائز: {st.reward_points_balance ?? st.points_balance}
                                      </span>
                                    </div>
                                  </div>

                                  <div
                                    className="grid grid-cols-4 gap-1.5"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleQuickAttendance(st.id, 'present')}
                                      className={`min-h-[38px] rounded-xl text-xs font-bold transition cursor-pointer ${
                                        isPresent
                                          ? 'bg-emerald-600 text-white shadow-2xs'
                                          : 'bg-emerald-50 text-emerald-800'
                                      }`}
                                    >
                                      حاضر
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleQuickAttendance(st.id, 'absent')}
                                      className={`min-h-[38px] rounded-xl text-xs font-bold transition cursor-pointer ${
                                        isAbsent
                                          ? 'bg-rose-600 text-white shadow-2xs'
                                          : 'bg-rose-50 text-rose-700'
                                      }`}
                                    >
                                      غائب
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleQuickAttendance(st.id, 'excused')}
                                      className={`min-h-[38px] rounded-xl text-xs font-bold transition cursor-pointer ${
                                        isExcused
                                          ? 'bg-amber-600 text-white shadow-2xs'
                                          : 'bg-amber-50 text-amber-800'
                                      }`}
                                    >
                                      بعذر
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleQuickAttendance(st.id, 'late')}
                                      className={`min-h-[38px] rounded-xl text-[11px] font-bold transition cursor-pointer ${
                                        isLate
                                          ? 'bg-orange-600 text-white shadow-2xs'
                                          : 'bg-orange-50 text-orange-800 border border-orange-200/70'
                                      }`}
                                    >
                                      {isLate ? 'متأخر ✓' : 'متأخر'}
                                    </button>
                                  </div>

                                  <div
                                    className="flex flex-wrap items-center gap-1.5"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => openStudentWirdPanel(st)}
                                      className="flex-1 min-w-[130px] inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl bg-[#00A8E8] px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                                    >
                                      <BookOpen className="h-3.5 w-3.5" />
                                      الماضي والتسميع
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setKhatmahModalStudent({
                                          id: st.id,
                                          full_name: st.full_name,
                                          unlocked_badge_keys: st.unlocked_badge_keys,
                                        })
                                      }
                                      className="min-h-[38px] inline-flex items-center justify-center gap-1 rounded-xl bg-amber-50 border border-amber-200 px-3 text-xs font-extrabold text-amber-900 hover:bg-amber-100 cursor-pointer"
                                    >
                                      <Award className="h-3.5 w-3.5" />
                                      تهنئة ختم
                                    </button>
                                    {isTeam && (
                                      <button
                                        type="button"
                                        onClick={() => onStartImpersonation(st.id, impersonateReason)}
                                        className="min-h-[38px] rounded-xl bg-emerald-50 border border-emerald-200 px-3 text-xs font-bold text-emerald-900 cursor-pointer"
                                      >
                                        معاينة
                                      </button>
                                    )}
                                    {!isTeacher &&
                                      String(st.phone || '').replace(/[^\d]/g, '').length >= 10 &&
                                      telegramStatus?.settings.effective_server_url && (
                                        <button
                                          type="button"
                                          disabled={sendingTelegramStudentId === st.id}
                                          onClick={() => void handleSendTelegramStudentReport(st.id, st.full_name)}
                                          className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
                                        >
                                          <Send className="h-3 w-3" />
                                          {sendingTelegramStudentId === st.id ? '...' : 'واتساب'}
                                        </button>
                                      )}
                                    {!isTeacher && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleUserStatus(st.id, st.status === 'active' ? 'suspended' : 'active')
                                        }
                                        className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 cursor-pointer"
                                      >
                                        {st.status === 'active' ? 'إيقاف' : 'تفعيل'}
                                      </button>
                                    )}
                                    {isTeam && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setDeleteStudentTarget({
                                            id: st.id,
                                            full_name: st.full_name,
                                            student_code: st.student_code,
                                            username: st.username,
                                          })
                                        }
                                        className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-rose-50 border border-rose-200 px-3 text-xs font-bold text-rose-700 cursor-pointer"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                        حذف
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                        </div>

                        {/* Desktop Table */}
                        <div className="hidden md:block overflow-x-auto w-full max-w-full">
                          <table className="w-full text-right text-sm">
                          <thead className="border-b border-slate-200 text-xs text-slate-500">
                            <tr>
                              <th className="py-2.5 px-3">الطالب (اضغط للدخول والتسميع)</th>
                              <th className="py-2.5 px-3">الختم / الحلقة</th>
                              <th className="py-2.5 px-3">النقاط (ليدر بورد / جوائز)</th>
                              <th className="py-2.5 px-3">حضور اليوم ({data.stats.todayCairo})</th>
                              <th className="py-2.5 px-3">التسميع وإجراءات</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {data.students
                              .filter((st) => {
                                const q = studentSearch.trim().toLowerCase();
                                if (!q) return true;
                                return (
                                  st.full_name.toLowerCase().includes(q) ||
                                  st.student_code.toLowerCase().includes(q) ||
                                  st.username.toLowerCase().includes(q)
                                );
                              })
                              .map((st) => {
                                const todayRec = data.todayAttendance.find((a) => a.student_id === st.id);
                                const isLate = todayRec?.status === 'present' && Boolean(todayRec?.is_late);
                                const isPresent = todayRec?.status === 'present';
                                const isAbsent = todayRec?.status === 'absent';
                                const isExcused = todayRec?.status === 'excused';
                                const isBusy = quickAttLoadingId === st.id;
                                const pendingCount = (data.studentWirds || []).filter(
                                  (w) => w.student_id === st.id && w.status === 'pending'
                                ).length;

                                return (
                                  <tr
                                    key={st.id}
                                    onClick={() => openStudentWirdPanel(st)}
                                    className="hover:bg-sky-50/50 transition cursor-pointer"
                                  >
                                    <td className="py-3 px-3">
                                      <div className="text-right group">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <span className="font-bold text-slate-900 group-hover:text-[#0096D6]">
                                            {st.full_name}
                                          </span>
                                          {renderListeningDot(st.listening_summary)}
                                          {Number(st.current_streak || 0) > 0 && (
                                            <span
                                              title={`ملتزم منذ ${st.current_streak} حلقات متتالية`}
                                              className="inline-flex items-center gap-0.5 rounded-full bg-orange-50 border border-orange-200 px-2 py-0.5 text-[10px] font-extrabold text-orange-700"
                                            >
                                              <span>🔥</span>
                                              <span className="font-mono-num">{st.current_streak}</span>
                                            </span>
                                          )}
                                          <div className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                                            <button
                                              type="button"
                                              disabled={isBusy}
                                              onClick={() => void handleQuickAttendance(st.id, 'late')}
                                              title={
                                                isLate
                                                  ? 'تم تسجيل حضور الطالب متأخراً وخصم 10 نقاط اليوم — يمكنه التسميع الآن'
                                                  : `تسجيل تأخير للطالب ${st.full_name} وخصم 10 نقاط مع احتسابه حاضراً للتسميع`
                                              }
                                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-extrabold transition whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                                                isLate
                                                  ? 'bg-orange-600 text-white shadow-2xs'
                                                  : 'border border-orange-200 bg-orange-50 text-orange-800 hover:bg-orange-100'
                                              }`}
                                            >
                                              {isLate ? 'متأخر (-10) ✓' : 'متأخر (-10)'}
                                            </button>
                                            {isLate && (
                                              <button
                                                type="button"
                                                disabled={isBusy}
                                                onClick={() => void handleQuickAttendance(st.id, 'present', { clearLate: true })}
                                                title="إلغاء خصم التأخير واسترداد +10 نقاط"
                                                className="inline-flex items-center justify-center rounded-lg border border-orange-200 bg-white px-1.5 py-1 text-[11px] font-bold text-orange-700 hover:bg-orange-50 cursor-pointer disabled:opacity-50"
                                              >
                                                ×
                                              </button>
                                            )}
                                          </div>
                                          {!isTeacher &&
                                            String(st.phone || '').replace(/[^\d]/g, '').length >= 10 &&
                                            telegramStatus?.settings.effective_server_url && (
                                            <button
                                              type="button"
                                              disabled={sendingTelegramStudentId === st.id}
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                void handleSendTelegramStudentReport(st.id, st.full_name);
                                              }}
                                              title={`إرسال التقرير التفصيلي عبر واتساب لولي أمر الطالب ${st.full_name}`}
                                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-extrabold text-white shadow-2xs hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                                            >
                                              <Send className="h-3 w-3" />
                                              {sendingTelegramStudentId === st.id ? 'جاري الإرسال...' : 'تقرير واتساب'}
                                            </button>
                                          )}
                                          {pendingCount > 0 && (
                                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                                              {pendingCount} للتسميع
                                            </span>
                                          )}
                                        </div>
                                        <div className="text-[11px] text-slate-400 font-mono-num" dir="ltr">
                                          {st.student_code} · {st.username}
                                        </div>
                                        <div className="mt-0.5 text-[11px] font-medium">
                                          {Number(st.active_session_count || 0) > 0 ? (
                                            <span className="text-emerald-700">
                                              جلسة نشطة {st.last_login_at ? `· ${formatArabicDateTime(st.last_login_at)}` : ''}
                                            </span>
                                          ) : st.last_login_at ? (
                                            <span className="text-slate-400">آخر دخول: {formatArabicDateTime(st.last_login_at)}</span>
                                          ) : (
                                            <span className="text-slate-400">لم يسجل دخولاً بعد</span>
                                          )}
                                        </div>
                                      </div>
                                    </td>
                                    <td className="py-3 px-3 text-xs">
                                      <span
                                        className={`inline-block rounded-full px-2.5 py-0.5 font-bold ${
                                          st.is_khatem
                                            ? 'bg-emerald-50 text-emerald-700'
                                            : 'bg-sky-50 text-[#0086BA]'
                                        }`}
                                      >
                                        {st.is_khatem ? 'خاتم للقرآن' : 'غير خاتم'}
                                      </span>
                                      <div className="mt-1 text-slate-500">{st.group_name || 'بدون حلقة'}</div>
                                    </td>
                                    <td className="py-3 px-3 font-mono-num text-xs">
                                      <div className="font-extrabold text-amber-700">
                                        ليدر بورد: {st.points_balance}
                                      </div>
                                      <div className="mt-0.5 font-bold text-emerald-700">
                                        جوائز: {st.reward_points_balance ?? st.points_balance}
                                      </div>
                                    </td>
                                    <td className="py-3 px-3" onClick={(e) => e.stopPropagation()}>
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => handleQuickAttendance(st.id, 'present')}
                                          className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                                            isPresent
                                              ? 'bg-emerald-600 text-white shadow-2xs'
                                              : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                          }`}
                                        >
                                          حاضر
                                        </button>
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => handleQuickAttendance(st.id, 'absent')}
                                          className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                                            isAbsent
                                              ? 'bg-rose-600 text-white shadow-2xs'
                                              : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                                          }`}
                                        >
                                          غائب (-20)
                                        </button>
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => handleQuickAttendance(st.id, 'excused')}
                                          className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                                            isExcused
                                              ? 'bg-amber-600 text-white shadow-2xs'
                                              : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                                          }`}
                                        >
                                          بعذر
                                        </button>
                                      </div>
                                    </td>
                                    <td className="py-3 px-3" onClick={(e) => e.stopPropagation()}>
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => openStudentWirdPanel(st)}
                                          className="inline-flex items-center gap-1 rounded-lg bg-[#00A8E8] px-3 py-1.5 text-xs font-bold text-white shadow-2xs hover:bg-[#0094CD] cursor-pointer"
                                        >
                                          <BookOpen className="h-3.5 w-3.5" />
                                          الماضي والتسميع
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setKhatmahModalStudent({
                                              id: st.id,
                                              full_name: st.full_name,
                                              unlocked_badge_keys: st.unlocked_badge_keys,
                                            })
                                          }
                                          title={`إرسال تهنئة ختم جزء / ختمة كاملة أو منح وسام للطالب ${st.full_name}`}
                                          className="inline-flex items-center gap-1 rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-xs font-extrabold text-amber-900 hover:bg-amber-100 cursor-pointer"
                                        >
                                          <Award className="h-3.5 w-3.5" />
                                          تهنئة ختم
                                        </button>
                                        {isTeam && (
                                          <button
                                            type="button"
                                            onClick={() => onStartImpersonation(st.id, impersonateReason)}
                                            className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 text-xs font-medium text-emerald-900 hover:bg-emerald-100 cursor-pointer"
                                          >
                                            معاينة
                                          </button>
                                        )}
                                        {!isTeacher && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleUserStatus(st.id, st.status === 'active' ? 'suspended' : 'active')
                                            }
                                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                                          >
                                            {st.status === 'active' ? 'إيقاف' : 'تفعيل'}
                                          </button>
                                        )}
                                        {isTeam && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setDeleteStudentTarget({
                                                id: st.id,
                                                full_name: st.full_name,
                                                student_code: st.student_code,
                                                username: st.username,
                                              })
                                            }
                                            title={`حذف الطالب ${st.full_name} نهائياً وإلغاء حسابه`}
                                            className="inline-flex items-center gap-1 rounded-lg bg-rose-50 border border-rose-200 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-600 hover:text-white hover:border-rose-600 transition cursor-pointer"
                                          >
                                            <Trash2 className="h-3.5 w-3.5" />
                                            حذف نهائي
                                          </button>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                          </tbody>
                          </table>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* 3. TEACHERS MANAGEMENT */}
              {(section === 'teachers' || section === 'registration') && !isTeacher && (
                <div className="space-y-6">
                  {section === 'registration' && (
                    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                      <h2 className="text-base font-bold text-slate-900">إعدادات بوابات التسجيل</h2>
                      <div className="flex flex-wrap gap-6">
                        <label className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={Boolean(settingsDraft.student_registration_open)}
                            onChange={(e) =>
                              setSettingsDraft({ ...settingsDraft, student_registration_open: e.target.checked ? 1 : 0 })
                            }
                          />
                          السماح بتسجيل الطلاب الجدد (تفعيل فوري تلقائي)
                        </label>
                        <label className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={Boolean(settingsDraft.teacher_registration_open)}
                            onChange={(e) =>
                              setSettingsDraft({ ...settingsDraft, teacher_registration_open: e.target.checked ? 1 : 0 })
                            }
                          />
                          السماح بتقديم طلبات المعلمين (يتطلب موافقة الإدارة)
                        </label>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSaveSettings()}
                        className="rounded-lg bg-emerald-800 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-900"
                      >
                        حفظ إعدادات التسجيل
                      </button>
                    </div>
                  )}

                  <div className="rounded-xl border border-slate-200 bg-white p-5">
                    <h2 className="text-base font-bold text-slate-900 mb-4">
                      إدارة حسابات المعلمين وطلبات الانضمام ({data.teachers.length})
                    </h2>
                    {data.teachers.length === 0 ? (
                      <p className="text-sm text-slate-500">لا يوجد معلمون مسجلون بعد.</p>
                    ) : (
                      <div className="overflow-x-auto w-full max-w-full">
                        <table className="w-full text-right text-sm">
                          <thead className="border-b border-slate-200 text-xs text-slate-500">
                            <tr>
                              <th className="py-2.5 px-3">الاسم</th>
                              <th className="py-2.5 px-3">اسم المستخدم</th>
                              <th className="py-2.5 px-3">الهاتف</th>
                              <th className="py-2.5 px-3">التخصص</th>
                              <th className="py-2.5 px-3">الحالة</th>
                              <th className="py-2.5 px-3">إجراء</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {data.teachers.map((t) => (
                              <tr key={t.id}>
                                <td className="py-2.5 px-3 font-medium">{t.full_name}</td>
                                <td className="py-2.5 px-3 font-mono-num text-xs" dir="ltr">
                                  {t.username}
                                </td>
                                <td className="py-2.5 px-3 font-mono-num text-xs" dir="ltr">
                                  {t.phone}
                                </td>
                                <td className="py-2.5 px-3 text-xs">{t.specialization}</td>
                                <td className="py-2.5 px-3 text-xs font-semibold">
                                  {t.status === 'pending' && <span className="text-amber-700">بانتظار الموافقة</span>}
                                  {t.status === 'active' && <span className="text-emerald-700">معتمد ونشط</span>}
                                  {t.status === 'suspended' && <span className="text-red-700">موقوف</span>}
                                </td>
                                <td className="py-2.5 px-3 flex gap-2">
                                  {t.status !== 'active' && (
                                    <button
                                      type="button"
                                      onClick={() => handleUserStatus(t.id, 'active')}
                                      className="rounded-md bg-emerald-800 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-900"
                                    >
                                      اعتماد وتفعيل
                                    </button>
                                  )}
                                  {t.status === 'active' && (
                                    <button
                                      type="button"
                                      onClick={() => handleUserStatus(t.id, 'suspended')}
                                      className="rounded-md border border-slate-200 px-3 py-1 text-xs text-slate-700 hover:bg-slate-50"
                                    >
                                      إيقاف
                                    </button>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 4. VIEW STUDENT ACCOUNT (TEAM IMPERSONATION) */}
              {section === 'student_access' && isTeam && (
                <div className="space-y-6">
                  <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                    <div>
                      <h2 className="text-lg font-bold text-slate-900">معاينة حساب طالب (View Student Account)</h2>
                      <p className="text-sm text-slate-500 mt-1">
                        افتح لوحة أي طالب لتشخيص المشاكل التقنية ومراجعة النقاط والحفظ والحضور دون الحاجة لكلمة مرور الطالب. تُسجل كل جلسة معاينة في سجل التدقيق.
                      </p>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">سبب المعاينة الإدارية</label>
                      <input
                        type="text"
                        value={impersonateReason}
                        onChange={(e) => setImpersonateReason(e.target.value)}
                        className="w-full max-w-lg rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {data.students.map((st) => (
                        <div key={st.id} className="rounded-xl border border-slate-200 p-4 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-bold text-sm text-slate-900 truncate">{st.full_name}</div>
                            <div className="text-xs text-slate-500 font-mono-num truncate" dir="ltr">
                              {st.student_code} · {st.username}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => onStartImpersonation(st.id, impersonateReason)}
                              className="rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-900 cursor-pointer"
                            >
                              فتح الحساب
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteStudentTarget({
                                  id: st.id,
                                  full_name: st.full_name,
                                  student_code: st.student_code,
                                  username: st.username,
                                })
                              }
                              title={`حذف الطالب ${st.full_name} نهائياً وإلغاء حسابه`}
                              className="inline-flex items-center gap-1 rounded-lg bg-rose-50 border border-rose-200 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-600 hover:text-white hover:border-rose-600 transition cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              حذف
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-6">
                    <h3 className="text-base font-bold text-slate-900 mb-3">سجل جلسات المعاينة الإدارية</h3>
                    {(data.impersonationLogs || []).length === 0 ? (
                      <p className="text-sm text-slate-500">لا توجد جلسات معاينة مسجلة بعد.</p>
                    ) : (
                      <div className="divide-y divide-slate-100 text-xs">
                        {(data.impersonationLogs || []).map((imp) => (
                          <div key={imp.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <strong>{imp.student_name}</strong> ({imp.student_code}) · {imp.reason}
                            </div>
                            <div className="text-slate-500">
                              بدأت: {formatArabicDateTime(imp.started_at)} ·{' '}
                              {imp.ended_at ? `انتهت: ${formatArabicDateTime(imp.ended_at)}` : 'نشطة'}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 5. TROUBLESHOOTING & 6. DATABASE STATUS */}
              {section === 'troubleshooting' && !isTeacher && (
                <div className="space-y-6">
                  <div className="rounded-xl border border-slate-200 bg-white p-6 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h2 className="text-base font-bold text-slate-900">تشخيص وإصلاح المنصة</h2>
                      <p className="text-xs text-slate-500 mt-1">
                        مراقبة السجلات التقنية، وقفل المنصة بالكامل وقت التحديثات والصيانة.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      {isTeam && (
                        <button
                          type="button"
                          disabled={maintenanceToggling}
                          onClick={() => handleTogglePlatformLock(!Boolean(data.settings.maintenance_mode))}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-50 ${
                            data.settings.maintenance_mode
                              ? 'bg-emerald-600 hover:bg-emerald-700'
                              : 'bg-rose-600 hover:bg-rose-700'
                          }`}
                        >
                          {data.settings.maintenance_mode ? (
                            <>
                              <LockOpen className="h-4 w-4" />
                              فتح المنصة بعد التحديث
                            </>
                          ) : (
                            <>
                              <Lock className="h-4 w-4" />
                              قفل المنصة وقت التحديثات
                            </>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void loadOverview(false)}
                        className="rounded-lg bg-emerald-800 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-900 cursor-pointer"
                      >
                        تحديث السجلات التقنية
                      </button>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-6">
                    <h3 className="text-base font-bold text-slate-900 mb-3">السجلات التقنية وأخطاء النظام</h3>
                    {(data.technicalLogs || []).length === 0 ? (
                      <p className="text-sm text-slate-500">لا توجد سجلات تقنية.</p>
                    ) : (
                      <div className="divide-y divide-slate-100 text-xs">
                        {(data.technicalLogs || []).map((log) => (
                          <div key={log.id} className="py-3 flex items-center justify-between gap-4">
                            <div>
                              <div className="font-semibold text-slate-900">
                                [{log.level.toUpperCase()}] {log.source} — {log.message}
                              </div>
                              {log.details && <div className="text-slate-500 mt-0.5">{log.details}</div>}
                              <div className="text-slate-400 mt-0.5">{formatArabicDateTime(log.created_at)}</div>
                            </div>
                            {!log.resolved ? (
                              <button
                                type="button"
                                onClick={async () => {
                                  await apiRequest(`/api/admin/technical-logs/${log.id}/resolve`, { method: 'POST' });
                                  await loadOverview();
                                }}
                                className="rounded-md bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-medium text-emerald-900"
                              >
                                تحديد كمحلول
                              </button>
                            ) : (
                              <span className="text-emerald-700 font-semibold">محلول</span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {section === 'database' && !isTeacher && (
                <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold text-slate-900">حالة قاعدة البيانات وسلامة القيود</h2>
                      <p className="text-xs text-slate-500 mt-1">
                        فحص مباشر لقاعدة البيانات العلائقية والمفاتيح الأجنبية والقيود الفريدة.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      {dbStatus && (
                        <div
                          className={`flex flex-wrap items-center gap-2 text-xs font-bold ${
                            dbStatus.engine === 'postgresql' ? 'text-emerald-800' : 'text-amber-800'
                          }`}
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          <span>
                            المحرك:{' '}
                            {dbStatus.engine === 'postgresql'
                              ? `PostgreSQL دائم (${dbStatus.connectionEnvVar || 'STORAGE_URL'})`
                              : 'SQLite محلي'}
                          </span>
                          <span>·</span>
                          <span>الحالة: {dbStatus.integrityCheck}</span>
                          <span>·</span>
                          <span>المفاتيح الأجنبية: {dbStatus.foreignKeysEnabled ? 'مفعّلة' : 'معطّلة'}</span>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => void loadOverview(false)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5 text-emerald-700" />
                        تحديث الفحص
                      </button>
                    </div>
                  </div>

                  {dbStatus && dbStatus.engine !== 'postgresql' && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-4 text-xs text-amber-950 leading-relaxed space-y-2">
                      <div className="font-extrabold text-sm">
                        خطوات تفعيل قاعدة بيانات PostgreSQL الدائمة على Vercel:
                      </div>
                      <ol className="list-decimal list-inside space-y-1">
                        <li>
                          من لوحة مشروعك في <strong>Vercel</strong> افتح تبويب <strong>Storage</strong> وأنشئ قاعدة بيانات{' '}
                          <strong>Postgres / Neon</strong> (أو اربط قاعدة بيانات Supabase / Neon خارجية).
                        </li>
                        <li>
                          انسخ رابط الاتصال واضفه في <strong>Settings ← Environment Variables</strong> باسم{' '}
                          <span className="font-mono-num font-bold" dir="ltr">POSTGRES_URL</span> أو{' '}
                          <span className="font-mono-num font-bold" dir="ltr">DATABASE_URL</span> أو{' '}
                          <span className="font-mono-num font-bold" dir="ltr">STORAGE_URL</span>.
                        </li>
                        <li>
                          أعد نشر المشروع (<strong>Redeploy</strong>)، وسيتم إنشاء كافة الجداول وتشغيل المنصة على PostgreSQL تلقائياً.
                        </li>
                      </ol>
                    </div>
                  )}

                  {dbStatus && (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                      {dbStatus.tableCounts.map((t) => (
                        <div key={t.table} className="rounded-lg border border-slate-200 p-3">
                          <div className="font-mono-num text-xs text-slate-500" dir="ltr">
                            {t.table}
                          </div>
                          <div className="mt-1 font-mono-num text-lg font-bold text-slate-900">{t.count} سجل</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 7. AI MANAGEMENT */}
              {section === 'ai_management' && (
                <div className="space-y-6">
                  {!isTeacher && (
                    <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                      <h2 className="text-base font-bold text-slate-900">
                        إدارة وقواعد المساعد الذكي
                      </h2>
                      <div className="space-y-3 text-sm">
                        <label className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={Boolean(settingsDraft.ai_enabled)}
                            onChange={(e) =>
                              setSettingsDraft({ ...settingsDraft, ai_enabled: e.target.checked ? 1 : 0 })
                            }
                          />
                          تفعيل قدرات المساعد الذكي في المنصة
                        </label>
                        <label className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={Boolean(settingsDraft.ai_allow_points_modification)}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                ai_allow_points_modification: e.target.checked ? 1 : 0,
                              })
                            }
                          />
                          السماح للمساعد الذكي باقتراح/تعديل نقاط الطلاب
                        </label>
                        <label className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={Boolean(settingsDraft.ai_allow_admin_operations)}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                ai_allow_admin_operations: e.target.checked ? 1 : 0,
                              })
                            }
                          />
                          السماح بالعمليات الإدارية المولدة بالذكاء الاصطناعي
                        </label>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          القواعد والتعليمات الموجهة للمساعد الذكي
                        </label>
                        <textarea
                          rows={3}
                          value={settingsDraft.ai_system_rules || ''}
                          onChange={(e) => setSettingsDraft({ ...settingsDraft, ai_system_rules: e.target.value })}
                          className="w-full rounded-lg border border-slate-300 p-3 text-sm"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSaveSettings()}
                        className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-900"
                      >
                        حفظ صلاحيات وقواعد الذكاء الاصطناعي
                      </button>
                    </div>
                  )}

                  <Suspense fallback={<div className="rounded-2xl bg-white p-6 text-center text-xs text-slate-500">جاري تحميل المساعد الذكي...</div>}>
                    <AIVoiceAssistant
                      isSheikh={isSheikh}
                      isTeam={isTeam}
                      aiEnabled={Boolean(data.settings.ai_enabled)}
                      userKey={`${session.kind}_${session.role}_${session.user?.id ?? 'team'}`}
                      onActionsExecuted={loadOverview}
                    />
                  </Suspense>
                </div>
              )}

              {/* 8B. STUDENT AI CHATS MONITOR (TEAM ONLY — TEXT ONLY, STUDENT IMAGES HIDDEN) */}
              {isTeam && (section === 'ai_student_chats' || section === 'ai_management') && (
                <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                          محادثات الطلاب مع المساعد الذكي (AI)
                        </h2>
                        <span className="rounded-full bg-sky-50 border border-sky-200 px-2.5 py-0.5 text-[11px] font-bold text-[#0086BA]">
                          {aiStudentChats?.totalStudents || 0} طلاب · {aiStudentChats?.totalMessages || 0} رسالة
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        متابعة مباشرة للأسئلة النصية والصوتية التي يرسلها الطلاب للمساعد الذكي مع ردوده الكاملة (الخصوصية محفوظة: صور الطلاب لا تظهر لفريق العمل).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadStudentAiChats()}
                      disabled={loadingAiChats}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${loadingAiChats ? 'animate-spin' : ''}`} />
                      تحديث المحادثات
                    </button>
                  </div>

                  {(!aiStudentChats || aiStudentChats.threads.length === 0) ? (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-8 text-center text-sm text-slate-500">
                      لا توجد محادثات مسجلة بين الطلاب والمساعد الذكي حتى الآن.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                      {/* Students Thread List */}
                      <div className="lg:col-span-4 space-y-2.5">
                        <input
                          type="text"
                          value={aiChatSearch}
                          onChange={(e) => setAiChatSearch(e.target.value)}
                          placeholder="ابحث باسم الطالب أو الكود..."
                          className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                        />
                        <div className="max-h-[420px] overflow-y-auto space-y-2 pr-0.5">
                          {aiStudentChats.threads
                            .filter((t) => {
                              const q = aiChatSearch.trim().toLowerCase();
                              if (!q) return true;
                              return (
                                t.student_name.toLowerCase().includes(q) ||
                                (t.student_code || '').toLowerCase().includes(q) ||
                                (t.username || '').toLowerCase().includes(q)
                              );
                            })
                            .map((t) => {
                              const isSelected = aiStudentChats.selectedStudentId === t.student_id;
                              return (
                                <button
                                  key={t.student_id}
                                  type="button"
                                  onClick={() => {
                                    setSelectedAiChatStudentId(t.student_id);
                                    void loadStudentAiChats(t.student_id);
                                  }}
                                  className={`w-full text-right rounded-xl border p-3 transition cursor-pointer ${
                                    isSelected
                                      ? 'border-[#00A8E8] bg-sky-50/70 shadow-2xs'
                                      : 'border-slate-200 bg-white hover:bg-slate-50'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-bold text-sm text-slate-900 truncate">{t.student_name}</span>
                                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700 shrink-0">
                                      {t.message_count} رسالة
                                    </span>
                                  </div>
                                  <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                                    <span className="font-mono-num truncate" dir="ltr">
                                      {t.student_code || `#${t.student_id}`}
                                    </span>
                                  </div>
                                  <div className="mt-1 text-[10px] text-slate-400">
                                    آخر نشاط: {formatArabicDateTime(t.last_message_at)}
                                  </div>
                                </button>
                              );
                            })}
                        </div>
                      </div>

                      {/* Selected Student AI Conversation */}
                      <div className="lg:col-span-8 flex flex-col rounded-xl border border-slate-200 bg-[#F8FAFC]">
                        <div className="border-b border-slate-200 bg-white px-4 py-3 rounded-t-xl flex items-center justify-between gap-2">
                          <div>
                            <div className="font-bold text-sm text-slate-900">
                              {aiStudentChats.threads.find((t) => t.student_id === aiStudentChats.selectedStudentId)
                                ?.student_name || 'محادثة الطالب'}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono-num" dir="ltr">
                              {aiStudentChats.threads.find((t) => t.student_id === aiStudentChats.selectedStudentId)
                                ?.student_code || ''}
                            </div>
                          </div>
                          <span className="text-[11px] font-semibold text-slate-500">
                            {aiStudentChats.messages.length} رسالة معروضة
                          </span>
                        </div>
                        <div className="max-h-[420px] overflow-y-auto p-4 space-y-3">
                          {aiStudentChats.messages.map((msg) => (
                            <div
                              key={msg.id}
                              className={`flex flex-col ${
                                msg.sender_role === 'student' ? 'items-start' : 'items-end'
                              }`}
                            >
                              <div
                                className={`max-w-[86%] rounded-2xl px-4 py-2.5 text-xs sm:text-sm leading-relaxed shadow-2xs ${
                                  msg.sender_role === 'student'
                                    ? 'bg-[#00A8E8] text-white'
                                    : 'bg-white border border-slate-200 text-slate-800'
                                }`}
                              >
                                <div className="mb-1 flex flex-wrap items-center gap-2 text-[10px] font-bold opacity-85">
                                  <span>{msg.sender_role === 'student' ? msg.student_name : 'المساعد الذكي (AI)'}</span>
                                  {Boolean(msg.via_voice) && (
                                    <span className="inline-flex items-center gap-0.5 rounded-full bg-white/20 px-1.5 py-0.5">
                                      <Mic className="h-2.5 w-2.5" /> صوتي
                                    </span>
                                  )}
                                  <span className="font-normal">{formatArabicDateTime(msg.created_at)}</span>
                                </div>
                                <div className="whitespace-pre-wrap">{msg.message_text}</div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 9. POINTS MANAGEMENT */}
              {section === 'points' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                    <form onSubmit={handleAdjustPoints} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                      <h2 className="text-base font-bold text-slate-900">إضافة أو خصم نقاط لطالب</h2>
                      <select
                        required
                        value={ptsForm.studentId}
                        onChange={async (e) => {
                          const sid = e.target.value;
                          setPtsForm({ ...ptsForm, studentId: sid });
                          if (sid) {
                            const summary = await apiRequest<PointsSummary>(`/api/admin/students/${sid}/points`);
                            setSelectedStudentPoints(summary);
                          } else {
                            setSelectedStudentPoints(null);
                          }
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      >
                        <option value="">اختر الطالب...</option>
                        {data.students.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.full_name} ({st.student_code}) — ليدر بورد: {st.points_balance} · جوائز: {st.reward_points_balance ?? st.points_balance}
                          </option>
                        ))}
                      </select>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <input
                          type="number"
                          required
                          placeholder="عدد النقاط (موجب أو سالب)"
                          value={ptsForm.amount}
                          onChange={(e) => setPtsForm({ ...ptsForm, amount: e.target.value })}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                        <select
                          value={ptsForm.category}
                          onChange={(e) => setPtsForm({ ...ptsForm, category: e.target.value })}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                        >
                          <option value="reward">مكافأة إضافية</option>
                          <option value="admin_adjustment">تعديل إداري</option>
                          <option value="memorization">نقاط حفظ</option>
                          <option value="repetition_deduction">خصم تكرار</option>
                        </select>
                        <select
                          value={ptsForm.walletScope}
                          onChange={(e) =>
                            setPtsForm({
                              ...ptsForm,
                              walletScope: e.target.value as 'both' | 'rewards_only' | 'leaderboard_only',
                            })
                          }
                          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                        >
                          <option value="both">الليدر بورد والجوائز معاً (الافتراضي)</option>
                          <option value="rewards_only">نقاط الجوائز فقط</option>
                          <option value="leaderboard_only">نقاط الليدر بورد فقط</option>
                        </select>
                      </div>
                      <input
                        type="text"
                        required
                        placeholder="سبب المعاملة..."
                        value={ptsForm.reason}
                        onChange={(e) => setPtsForm({ ...ptsForm, reason: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-900"
                      >
                        تنفيذ معاملة النقاط
                      </button>
                    </form>

                    {/* Selected Student Ledger Preview */}
                    <div className="rounded-xl border border-slate-200 bg-white p-5">
                      <h2 className="text-base font-bold text-slate-900 mb-3">كشف رصيد الطالب المحدد</h2>
                      {selectedStudentPoints ? (
                        <div className="space-y-3 text-xs">
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2">
                              الليدر بورد: <strong className="font-mono-num text-amber-800">{selectedStudentPoints.leaderboardBalance ?? selectedStudentPoints.balance}</strong>
                            </div>
                            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-2">
                              نقاط الجوائز: <strong className="font-mono-num text-emerald-800">{selectedStudentPoints.rewardsBalance ?? selectedStudentPoints.balance}</strong>
                            </div>
                            <div className="rounded-lg border border-slate-200 p-2">
                              مشتريات الجوائز: <strong className="font-mono-num text-violet-700">{selectedStudentPoints.spentOnRewards > 0 ? `-${selectedStudentPoints.spentOnRewards}` : 0}</strong>
                            </div>
                            <div className="rounded-lg border border-slate-200 p-2">
                              حفظ: <strong className="font-mono-num">+{selectedStudentPoints.memorizationPoints}</strong>
                            </div>
                            <div className="rounded-lg border border-slate-200 p-2">
                              تكرار: <strong className="font-mono-num">{selectedStudentPoints.repetitionDeductions}</strong>
                            </div>
                            <div className="rounded-lg border border-slate-200 p-2">
                              غياب: <strong className="font-mono-num">{selectedStudentPoints.absenceDeductions}</strong>
                            </div>
                          </div>
                          <div className="max-h-36 overflow-y-auto divide-y divide-slate-100">
                            {selectedStudentPoints.transactions.map((t) => (
                              <div key={t.id} className="py-1.5 flex items-center justify-between gap-2">
                                <span className="truncate">
                                  {t.reason}
                                  {t.wallet_scope === 'rewards_only' && (
                                    <span className="mr-1.5 rounded bg-violet-50 px-1.5 py-0.5 text-[10px] font-bold text-violet-700">
                                      جوائز فقط
                                    </span>
                                  )}
                                </span>
                                <span className={`font-mono-num font-bold shrink-0 ${t.amount >= 0 ? 'text-emerald-700' : 'text-red-700'}`} dir="ltr">
                                  {t.amount > 0 ? `+${t.amount}` : t.amount}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <p className="text-sm text-slate-500">اختر طالباً لعرض تفصيل رصيده ومعاملاته.</p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* DEDICATED REWARDS, CHALLENGES BUILDER, DURATION, WEIGHTED RAFFLE & ALL-PLATFORM WINNERS */}
              {section === 'rewards' && (() => {
                const activeCh = data.activeChallenge || null;
                const draftCh = data.draftChallenge || null;
                const draftRewardsList = data.draftRewards || [];
                const previousChallengesList = data.previousChallenges || [];
                const unpublishedEndedList = data.unpublishedEndedChallenges || [];

                if (showPreviousChallengePage) {
                  return (
                    <PreviousChallengeWinnersView
                      previousChallenges={previousChallengesList}
                      onBack={() => setShowPreviousChallengePage(false)}
                    />
                  );
                }

                const endAtStr = activeCh?.ends_at || data.settings.rewards_challenge_end_at;
                const endMs = endAtStr ? Date.parse(endAtStr) : NaN;
                const isChallengeExpired =
                  activeCh?.status === 'ended' || (Number.isFinite(endMs) && Date.now() > endMs);
                const allWinners = data.rewardWinners || [];
                const canManageRewards = isSheikh || isTeam;
                const isDraftWorkspaceOpen = canManageRewards && (Boolean(draftCh) || showNewChallengeCreator);

                const renderRewardFormCard = (targetChallengeId: number | null, headingTitle: string, submitLabel: string) => (
                  <form
                    onSubmit={(e) => void handleCreateReward(e, targetChallengeId)}
                    className="rounded-3xl border border-slate-100 bg-white p-6 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.05)] space-y-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                          <Gift className="h-5 w-5" />
                        </div>
                        <h2 className="text-base font-extrabold text-slate-900">{headingTitle}</h2>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setRewardForm((prev) => ({
                            ...prev,
                            stock: '1',
                            maxChancesPerStudent: '1',
                            totalChancesLimit: '1',
                          }))
                        }
                        className="el-btn-press rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-[11px] font-extrabold text-amber-900 hover:bg-amber-100 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        ضبط: فرصة واحدة 100%
                      </button>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">اسم الهدية</label>
                      <input
                        type="text"
                        required
                        placeholder="مثال: ساعة سمارت، مصحف فاخر، إيربودز"
                        value={rewardForm.title}
                        onChange={(e) => setRewardForm({ ...rewardForm, title: e.target.value })}
                        className="w-full rounded-xl border border-slate-200/80 bg-[#F8FAFC] px-3.5 py-2.5 text-sm focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">وصف مختصر (اختياري)</label>
                      <input
                        type="text"
                        placeholder="تفاصيل الجائزة للطلاب"
                        value={rewardForm.description}
                        onChange={(e) => setRewardForm({ ...rewardForm, description: e.target.value })}
                        className="w-full rounded-xl border border-slate-200/80 bg-[#F8FAFC] px-3.5 py-2.5 text-sm focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">سعر الفرصة (بالنقاط)</label>
                        <input
                          type="number"
                          required
                          min={1}
                          value={rewardForm.pointsCost}
                          onChange={(e) => setRewardForm({ ...rewardForm, pointsCost: e.target.value })}
                          className="w-full rounded-xl border border-slate-200/80 bg-[#F8FAFC] px-3.5 py-2.5 text-sm font-mono-num focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">عدد الجوائز (الكمية)</label>
                        <input
                          type="number"
                          required
                          min={1}
                          value={rewardForm.stock}
                          onChange={(e) => setRewardForm({ ...rewardForm, stock: e.target.value })}
                          className="w-full rounded-xl border border-slate-200/80 bg-[#F8FAFC] px-3.5 py-2.5 text-sm font-mono-num focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">أقصى فرص لكل طالب</label>
                        <input
                          type="number"
                          required
                          min={1}
                          max={100}
                          value={rewardForm.maxChancesPerStudent}
                          onChange={(e) =>
                            setRewardForm({ ...rewardForm, maxChancesPerStudent: e.target.value })
                          }
                          className="w-full rounded-xl border border-slate-200/80 bg-[#F8FAFC] px-3.5 py-2.5 text-sm font-mono-num focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          إجمالي الفرص للهدية (اختياري)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={1000}
                          placeholder="1 = فائز مضمون 100%"
                          value={rewardForm.totalChancesLimit}
                          onChange={(e) =>
                            setRewardForm({ ...rewardForm, totalChancesLimit: e.target.value })
                          }
                          className="w-full rounded-xl border border-slate-200/80 bg-[#F8FAFC] px-3.5 py-2.5 text-sm font-mono-num focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                        />
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      عند تحديد إجمالي الفرص بـ <strong>1</strong> يحصل الطالب المشتري على الجائزة بنسبة{' '}
                      <strong>100%</strong>. وعند تحديد عدد أكبر يزيد الطالب فرصته في الراندوم كلما اشترى فرصاً أكثر.
                    </p>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        صور الهدية (يمكن إضافة أكثر من صورة حتى 6 صور)
                      </label>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer">
                          <ImageIcon className="h-4 w-4 text-[#0096D6]" />
                          إرفاق صورة أو أكثر ({rewardForm.images.length}/6)
                          <input
                            type="file"
                            multiple
                            accept="image/png,image/jpeg,image/webp,image/gif"
                            onChange={(e) => void handleRewardImagesUpload(e, 'create')}
                            className="hidden"
                          />
                        </label>
                        {rewardForm.images.map((imgUrl, idx) => (
                          <div key={idx} className="relative h-14 w-14 rounded-xl border border-slate-200 bg-white overflow-hidden">
                            <img src={imgUrl} alt="" className="h-full w-full object-cover" />
                            <button
                              type="button"
                              onClick={() =>
                                setRewardForm((prev) => ({
                                  ...prev,
                                  images: prev.images.filter((_, i) => i !== idx),
                                }))
                              }
                              className="absolute top-0.5 left-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-rose-600 text-white shadow-xs cursor-pointer"
                              title="حذف الصورة"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="el-btn-press w-full rounded-xl bg-gradient-to-l from-[#00A8E8] to-[#0086BA] px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white shadow-xs hover:brightness-105 cursor-pointer"
                    >
                      {submitLabel}
                    </button>
                  </form>
                );

                const renderRewardCard = (rw: AdminOverviewData['rewards'][number], allowAdminActions: boolean) => {
                  const imgs = rw.images && rw.images.length > 0 ? rw.images : rw.image_url ? [rw.image_url] : [];
                  const isEditing = editingRewardId === rw.id;
                  const hasWinners = (rw.winners?.length || 0) > 0;
                  const hasClaims = (rw.total_claims_count || 0) > 0;

                  return (
                    <div
                      key={rw.id}
                      className="rounded-2xl bg-[#F8FAFC] p-4 flex flex-col justify-between border border-slate-200/80 gap-3"
                    >
                      {isEditing && allowAdminActions ? (
                        <form onSubmit={handleSaveEditReward} className="space-y-2.5 bg-white rounded-xl p-3 border border-sky-200">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-extrabold text-[#0086BA]">تعديل الهدية والفرص والصور</span>
                            <button
                              type="button"
                              onClick={() => setEditingRewardId(null)}
                              className="text-xs font-bold text-slate-500 hover:text-slate-700 cursor-pointer"
                            >
                              إلغاء
                            </button>
                          </div>
                          <input
                            type="text"
                            required
                            value={editRewardForm.title}
                            onChange={(e) => setEditRewardForm({ ...editRewardForm, title: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold"
                            placeholder="اسم الهدية"
                          />
                          <input
                            type="text"
                            value={editRewardForm.description}
                            onChange={(e) =>
                              setEditRewardForm({ ...editRewardForm, description: e.target.value })
                            }
                            className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                            placeholder="وصف الهدية"
                          />
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <input
                              type="number"
                              min={1}
                              value={editRewardForm.pointsCost}
                              onChange={(e) =>
                                setEditRewardForm({ ...editRewardForm, pointsCost: e.target.value })
                              }
                              className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono-num"
                              placeholder="سعر الفرصة"
                            />
                            <input
                              type="number"
                              min={1}
                              value={editRewardForm.stock}
                              onChange={(e) =>
                                setEditRewardForm({ ...editRewardForm, stock: e.target.value })
                              }
                              className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono-num"
                              placeholder="الكمية"
                            />
                            <input
                              type="number"
                              min={1}
                              max={100}
                              value={editRewardForm.maxChancesPerStudent}
                              onChange={(e) =>
                                setEditRewardForm({
                                  ...editRewardForm,
                                  maxChancesPerStudent: e.target.value,
                                })
                              }
                              className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono-num"
                              placeholder="أقصى فرص/طالب"
                            />
                            <input
                              type="number"
                              min={1}
                              max={1000}
                              value={editRewardForm.totalChancesLimit}
                              onChange={(e) =>
                                setEditRewardForm({
                                  ...editRewardForm,
                                  totalChancesLimit: e.target.value,
                                })
                              }
                              className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono-num"
                              placeholder="إجمالي الفرص (1=100%)"
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 cursor-pointer">
                              <ImageIcon className="h-3.5 w-3.5 text-[#0096D6]" />
                              إضافة صور ({editRewardForm.images.length}/6)
                              <input
                                type="file"
                                multiple
                                accept="image/png,image/jpeg,image/webp,image/gif"
                                onChange={(e) => void handleRewardImagesUpload(e, 'edit')}
                                className="hidden"
                              />
                            </label>
                            {editRewardForm.images.map((imgUrl, idx) => (
                              <div key={idx} className="relative h-10 w-10 rounded-lg border overflow-hidden">
                                <img src={imgUrl} alt="" className="h-full w-full object-cover" />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditRewardForm((prev) => ({
                                      ...prev,
                                      images: prev.images.filter((_, i) => i !== idx),
                                    }))
                                  }
                                  className="absolute top-0 left-0 bg-rose-600 text-white rounded-full h-4 w-4 flex items-center justify-center text-[10px] cursor-pointer"
                                >
                                  ×
                                </button>
                              </div>
                            ))}
                          </div>
                          <button
                            type="submit"
                            className="w-full rounded-lg bg-[#00A8E8] py-1.5 text-xs font-bold text-white cursor-pointer"
                          >
                            حفظ التعديلات
                          </button>
                        </form>
                      ) : (
                        <>
                          {imgs.length > 0 && (
                            <div className="flex items-center gap-2 overflow-x-auto pb-1">
                              {imgs.map((imgUrl, idx) => (
                                <img
                                  key={idx}
                                  src={imgUrl}
                                  alt={rw.title}
                                  referrerPolicy="no-referrer"
                                  className="h-24 w-28 shrink-0 rounded-xl object-cover border border-slate-200 bg-white"
                                />
                              ))}
                            </div>
                          )}
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-extrabold text-slate-900 text-sm">{rw.title}</span>
                                {rw.total_chances_limit === 1 && (
                                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-900">
                                    فرصة واحدة 100%
                                  </span>
                                )}
                              </div>
                              {rw.description && <p className="mt-1 text-xs text-slate-500">{rw.description}</p>}
                            </div>
                            {allowAdminActions && (
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingRewardId(rw.id);
                                    setEditRewardForm({
                                      title: rw.title,
                                      description: rw.description || '',
                                      pointsCost: String(rw.points_cost),
                                      stock: String(rw.stock),
                                      maxChancesPerStudent: String(rw.max_chances_per_student ?? 3),
                                      totalChancesLimit:
                                        rw.total_chances_limit !== null && rw.total_chances_limit !== undefined
                                          ? String(rw.total_chances_limit)
                                          : '',
                                      images: imgs,
                                    });
                                  }}
                                  title="تعديل الهدية والفرص والصور"
                                  className="rounded-lg p-1.5 text-slate-500 hover:bg-sky-50 hover:text-[#0086BA] cursor-pointer"
                                >
                                  <Edit3 className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteReward(rw.id)}
                                  title="حذف الجائزة"
                                  className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                            <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-amber-800 font-mono-num">
                              {rw.points_cost} نقطة/فرصة
                            </span>
                            <span className="rounded-full bg-white border border-slate-200 px-2.5 py-0.5 text-slate-700 font-mono-num">
                              الكمية: {rw.stock}
                            </span>
                            <span className="rounded-full bg-white border border-slate-200 px-2.5 py-0.5 text-slate-700 font-mono-num">
                              أقصى فرص/طالب: {rw.max_chances_per_student ?? 3}
                            </span>
                            <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-[#0077A8] font-mono-num">
                              الحد الكلي: {rw.total_chances_limit ?? 'مفتوح'} · المشاركات: {rw.total_claims_count ?? 0}
                            </span>
                          </div>

                          <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-extrabold text-slate-800">
                                صندوق الراندوم ونسب الفوز المباشرة
                              </span>
                              {allowAdminActions && hasClaims && (
                                <button
                                  type="button"
                                  disabled={drawingRewardId === rw.id}
                                  onClick={() => void handleRunRandomDraw(rw.id, hasWinners)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                                >
                                  <Dices className="h-3.5 w-3.5" />
                                  {drawingRewardId === rw.id
                                    ? 'جاري السحب...'
                                    : hasWinners
                                    ? 'إعادة السحب العشوائي'
                                    : 'سحب عشوائي الآن'}
                                </button>
                              )}
                            </div>
                            {(!rw.claimers || rw.claimers.length === 0) ? (
                              <p className="text-[11px] text-slate-400">
                                لم يشتري أي طالب فرصة على هذه الهدية بعد.
                              </p>
                            ) : (
                              <div className="flex flex-wrap gap-1.5">
                                {rw.claimers.map((cl) => (
                                  <span
                                    key={cl.studentId}
                                    className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50/70 px-2.5 py-1 text-[11px] font-bold text-slate-800"
                                  >
                                    <span>{cl.studentName}</span>
                                    <span className="font-mono-num text-[#0086BA]">
                                      ({cl.chancesCount} {cl.chancesCount === 1 ? 'فرصة' : 'فرص'} ·{' '}
                                      {cl.probabilityPct}%)
                                    </span>
                                  </span>
                                ))}
                              </div>
                            )}
                            {rw.winners && rw.winners.length > 0 && (
                              <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-extrabold text-amber-950">
                                🏆 الفائز: {rw.winners.map((w) => w.studentName).join('، ')}
                              </div>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                };

                return (
                  <div className="space-y-6">
                    {/* Top Action Header: Start New Challenge & Previous Challenge Result */}
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[26px] border border-slate-100 bg-white p-5 shadow-[0_8px_28px_-12px_rgba(15,23,42,0.06)]">
                      <div className="flex items-center gap-3">
                        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#00A8E8] to-[#0086BA] text-white shadow-sm">
                          <Gift className="h-5 w-5" />
                        </div>
                        <div>
                          <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                            {isTeacher ? 'صفحة الجوائز والفائزون في المنصة' : 'إدارة تحديات الجوائز والسحب التلقائي'}
                          </h2>
                          <p className="text-xs text-slate-500">
                            {isTeacher
                              ? 'متابعة التحدي الحالي، الفائزين بكل هدية بعد انتهاء المدة، ونتائج التحديات السابقة.'
                              : 'ابدأ تحدياً جديداً، حدد مدته وأضف الهدايا والفرص ثم انشره للطلاب ليتم السحب تلقائياً عند انتهاء المدة.'}
                          </p>
                        </div>
                      </div>

                      <div className="flex max-w-full flex-wrap items-center gap-2.5">
                        {canManageRewards && !isDraftWorkspaceOpen && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowNewChallengeCreator(true);
                              setNewChallengeForm((prev) => ({
                                ...prev,
                                title:
                                  prev.title ||
                                  `تحدي الجوائز رقم ${(previousChallengesList.length || 0) + unpublishedEndedList.length + (activeCh?.status === 'active' ? 2 : 1)}`,
                              }));
                            }}
                            className="el-btn-press inline-flex max-w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-[#00A8E8] to-[#0086BA] px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white shadow-[0_10px_22px_-8px_rgba(0,168,232,0.55)] hover:brightness-105 cursor-pointer whitespace-normal sm:whitespace-nowrap text-center shrink-0"
                          >
                            <Plus className="h-4 w-4 shrink-0" />
                            <span>إضافة تحدي جديد</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setShowPreviousChallengePage(true)}
                          className="el-btn-press inline-flex max-w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-[#1E40AF] to-[#2563EB] px-4 py-2.5 text-xs sm:text-sm font-extrabold text-white shadow-sm hover:brightness-110 cursor-pointer whitespace-normal sm:whitespace-nowrap text-center shrink-0"
                        >
                          <Trophy className="h-4 w-4 text-amber-300 shrink-0" />
                          <span>إظهار الفائزين في التحدي السابق</span>
                        </button>
                      </div>
                    </div>

                    {/* UNPUBLISHED ENDED CHALLENGES — READY TO PUBLISH WINNERS ANYTIME (Sheikh & Team) */}
                    {canManageRewards && unpublishedEndedList.length > 0 && (
                      <div className="rounded-[26px] border-2 border-amber-300 bg-gradient-to-l from-amber-50/90 via-white to-emerald-50/70 p-5 sm:p-6 shadow-[0_14px_34px_-14px_rgba(245,158,11,0.35)] space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-500 text-white shadow-xs">
                              <Megaphone className="h-5 w-5" />
                            </div>
                            <div>
                              <h3 className="text-base font-extrabold text-slate-900">
                                تحديات منتهية بانتظار نشر الفائزين ({unpublishedEndedList.length})
                              </h3>
                              <p className="text-xs text-slate-600">
                                تم إجراء السحب العشوائي تلقائياً لهذه التحديات. الطلاب يرون حالياً «انتهى التحدي، ستظهر النتائج فيما بعد» وجوائز التحدي مخفية، ويمكنك نشر الفائزين في أي وقت.
                              </p>
                            </div>
                          </div>
                        </div>

                        <div className="space-y-3">
                          {unpublishedEndedList.map((uch) => (
                            <div
                              key={uch.id}
                              className="rounded-2xl border border-amber-200 bg-white p-4 space-y-3"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <div>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-sm font-extrabold text-slate-900">{uch.title}</span>
                                    <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                                      انتهى · السحب التلقائي مكتمل ({uch.totalWinners} فائز)
                                    </span>
                                  </div>
                                  {uch.ends_at && (
                                    <p className="mt-0.5 text-[11px] text-slate-500">
                                      انتهى في: {formatArabicDateTime(uch.ends_at)}
                                    </p>
                                  )}
                                </div>

                                <div className="flex max-w-full flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={publishingWinnersChallengeId === uch.id}
                                    onClick={() => void handlePublishChallengeWinners(uch.id)}
                                    className="el-btn-press inline-flex max-w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-emerald-600 to-teal-600 px-4 py-2 text-xs sm:text-sm font-extrabold text-white shadow-sm hover:brightness-105 disabled:opacity-50 cursor-pointer whitespace-normal sm:whitespace-nowrap text-center"
                                  >
                                    <Megaphone className="h-4 w-4 shrink-0" />
                                    <span>
                                      {publishingWinnersChallengeId === uch.id
                                        ? 'جاري نشر الفائزين...'
                                        : 'نشر الفائزين للطلاب الآن'}
                                    </span>
                                  </button>
                                </div>
                              </div>

                              {uch.rewards.length > 0 && (
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                  {uch.rewards.map((urw) => (
                                    <div
                                      key={urw.id}
                                      className="rounded-xl border border-slate-200/80 bg-[#F8FAFC] p-3 text-xs space-y-1.5"
                                    >
                                      <div className="font-extrabold text-slate-900">{urw.title}</div>
                                      {urw.winners.length === 0 ? (
                                        <div className="text-[11px] text-slate-400">
                                          لم يشارك طلاب على هذه الجائزة
                                        </div>
                                      ) : (
                                        <div className="space-y-1">
                                          {urw.winners.map((w, wi) => (
                                            <div
                                              key={`${urw.id}-${w.studentId}-${wi}`}
                                              className="flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1 border border-amber-100"
                                            >
                                              <span className="font-bold text-emerald-800 truncate">
                                                🏆 {w.studentName}
                                              </span>
                                              <span className="font-mono-num text-[10px] text-slate-500 shrink-0">
                                                {w.chancesCount}/{w.totalPoolChances}
                                              </span>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* STEP-BY-STEP NEW CHALLENGE BUILDER WORKSPACE (Sheikh & Team) */}
                    {isDraftWorkspaceOpen && (
                      <div className="rounded-[28px] border-2 border-sky-200 bg-gradient-to-b from-sky-50/70 via-white to-white p-5 sm:p-6 shadow-[0_16px_40px_-14px_rgba(0,168,232,0.25)] space-y-6">
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-100 pb-4">
                          <div className="flex items-center gap-3">
                            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#00A8E8] text-white font-extrabold shadow-xs">
                              {draftCh ? '2' : <Hourglass className="h-4 w-4 animate-wiggle" />}
                            </span>
                            <div>
                              <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
                                {draftCh ? `مسودة التحدي الجديد: ${draftCh.title}` : 'الخطوة 1: بداية تحدي جديد وتحديد المدة'}
                              </h3>
                              <p className="text-xs text-slate-500">
                                {draftCh
                                  ? 'أضف الجوائز وحدد فرص كل هدية في الأسفل، وعندما تكون جاهزاً اضغط «نشر التحدي للطلاب».'
                                  : 'حدد اسم التحدي ومدته ثم احفظه لتبدأ في وضع الجوائز والهدايا داخله قبل النشر.'}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            {draftCh ? (
                              <button
                                type="button"
                                disabled={discardingDraft}
                                onClick={() => void handleDiscardDraftChallenge(draftCh.id)}
                                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-extrabold text-rose-700 hover:bg-rose-100 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                              >
                                {discardingDraft ? 'جاري الإلغاء...' : 'إلغاء المسودة'}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setShowNewChallengeCreator(false)}
                                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                              >
                                إغلاق
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Challenge Name & Duration Form */}
                        <form onSubmit={(e) => void handleSaveChallengeDraft(e)} className="rounded-2xl border border-sky-100 bg-white p-4 sm:p-5 space-y-4">
                          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                            <div>
                              <label className="block text-xs font-bold text-slate-700 mb-1">اسم التحدي الجديد</label>
                              <input
                                type="text"
                                required
                                value={newChallengeForm.title || draftCh?.title || ''}
                                onChange={(e) =>
                                  setNewChallengeForm((prev) => ({ ...prev, title: e.target.value }))
                                }
                                placeholder="مثال: تحدي رمضان للجوائز الكبرى"
                                className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 text-sm font-bold focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                              />
                            </div>

                            <div>
                              <label className="block text-xs font-bold text-slate-700 mb-1">طريقة تحديد المدة</label>
                              <div className="flex flex-wrap items-center gap-2">
                                {[3, 7, 15, 30].map((d) => (
                                  <button
                                    key={d}
                                    type="button"
                                    onClick={() =>
                                      setNewChallengeForm((prev) => ({
                                        ...prev,
                                        mode: 'duration',
                                        durationDays: String(d),
                                        durationHours: '0',
                                      }))
                                    }
                                    className={`rounded-xl px-3 py-2 text-xs font-extrabold border cursor-pointer transition ${
                                      newChallengeForm.mode === 'duration' &&
                                      Number(newChallengeForm.durationDays) === d &&
                                      Number(newChallengeForm.durationHours || 0) === 0
                                        ? 'border-[#00A8E8] bg-sky-50 text-[#0086BA]'
                                        : 'border-slate-200 bg-[#F8FAFC] text-slate-700 hover:bg-slate-100'
                                    }`}
                                  >
                                    {d} أيام
                                  </button>
                                ))}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setNewChallengeForm((prev) => ({ ...prev, mode: 'datetime' }))
                                  }
                                  className={`rounded-xl px-3 py-2 text-xs font-extrabold border cursor-pointer transition ${
                                    newChallengeForm.mode === 'datetime'
                                      ? 'border-[#00A8E8] bg-sky-50 text-[#0086BA]'
                                      : 'border-slate-200 bg-[#F8FAFC] text-slate-700 hover:bg-slate-100'
                                  }`}
                                >
                                  تاريخ ووقت محدد
                                </button>
                              </div>
                            </div>
                          </div>

                          {newChallengeForm.mode === 'datetime' ? (
                            <div className="flex flex-wrap items-end gap-3">
                              <div className="flex-1 min-w-0 w-full sm:min-w-[220px] max-w-full">
                                <label className="block text-xs font-bold text-slate-700 mb-1">تاريخ ووقت انتهاء التحدي</label>
                                <input
                                  type="datetime-local"
                                  dir="ltr"
                                  required
                                  value={newChallengeForm.endsAt}
                                  onChange={(e) =>
                                    setNewChallengeForm((prev) => ({ ...prev, endsAt: e.target.value }))
                                  }
                                  className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 text-sm font-mono-num"
                                />
                              </div>
                              <button
                                type="submit"
                                disabled={savingChallengeDraft}
                                className="el-btn-press max-w-full rounded-xl bg-slate-900 px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-normal sm:whitespace-nowrap text-center"
                              >
                                {savingChallengeDraft ? 'جاري الحفظ...' : draftCh ? 'تحديث بيانات المسودة' : 'بدء المسودة والانتقال لإضافة الهدايا'}
                              </button>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-end gap-3">
                              <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">عدد الأيام</label>
                                <input
                                  type="number"
                                  min={0}
                                  max={365}
                                  value={newChallengeForm.durationDays}
                                  onChange={(e) =>
                                    setNewChallengeForm((prev) => ({ ...prev, durationDays: e.target.value }))
                                  }
                                  className="w-28 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-sm font-mono-num"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">ساعات إضافية</label>
                                <input
                                  type="number"
                                  min={0}
                                  max={23}
                                  value={newChallengeForm.durationHours}
                                  onChange={(e) =>
                                    setNewChallengeForm((prev) => ({ ...prev, durationHours: e.target.value }))
                                  }
                                  className="w-28 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-sm font-mono-num"
                                />
                              </div>
                              <button
                                type="submit"
                                disabled={savingChallengeDraft}
                                className="el-btn-press max-w-full rounded-xl bg-slate-900 px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-normal sm:whitespace-nowrap text-center"
                              >
                                {savingChallengeDraft ? 'جاري الحفظ...' : draftCh ? 'تحديث بيانات المسودة' : 'بدء المسودة والانتقال لإضافة الهدايا'}
                              </button>
                            </div>
                          )}
                        </form>

                        {/* Step 2 & 3: Add Prizes to Draft + Publish Button */}
                        {draftCh && (
                          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                            {renderRewardFormCard(
                              draftCh.id,
                              'الخطوة 2: إضافة هدية وتحديد فرصها داخل التحدي',
                              'إضافة الهدية إلى مسودة التحدي'
                            )}

                            <div className="rounded-3xl border border-slate-100 bg-white p-6 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.05)] flex flex-col justify-between gap-4">
                              <div className="space-y-3">
                                <div className="flex items-center justify-between gap-2">
                                  <h4 className="text-base font-extrabold text-slate-900">
                                    جوائز مسودة التحدي ({draftRewardsList.length})
                                  </h4>
                                  <span className="rounded-full bg-amber-50 px-3 py-1 text-[11px] font-extrabold text-amber-800">
                                    مسودة غير منشورة بعد
                                  </span>
                                </div>
                                {draftRewardsList.length === 0 ? (
                                  <div className="rounded-2xl border border-dashed border-slate-200 bg-[#F8FAFC] p-6 text-center text-xs text-slate-500">
                                    أضف هدية واحدة على الأقل من النموذج المجاور وحدد فرصها وسعرها بالنقاط، ثم اضغط «نشر التحدي للطلاب».
                                  </div>
                                ) : (
                                  <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
                                    {draftRewardsList.map((rw) => renderRewardCard(rw, true))}
                                  </div>
                                )}
                              </div>

                              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-3">
                                <p className="text-xs font-bold text-emerald-950 leading-relaxed">
                                  عند الضغط على «نشر التحدي للطلاب الآن»، يظهر التحدي الجديد بجوائزه فوراً للطلاب ويبدأ العد التنازلي.
                                </p>
                                {unpublishedEndedList.length > 0 && (
                                  <label className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={publishPreviousWinnersOnNew}
                                      onChange={(e) => setPublishPreviousWinnersOnNew(e.target.checked)}
                                    />
                                    <span>
                                      إظهار الفائزين في التحدي السابق للطلاب تلقائياً عند نشر التحدي الجديد
                                    </span>
                                  </label>
                                )}
                                <button
                                  type="button"
                                  disabled={publishingChallenge || draftRewardsList.length === 0}
                                  onClick={() => void handlePublishChallenge(draftCh.id)}
                                  className="el-btn-press w-full flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-emerald-600 to-teal-600 px-6 py-3 text-sm font-extrabold text-white shadow-[0_12px_26px_-8px_rgba(5,150,105,0.5)] hover:brightness-105 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                                >
                                  <Megaphone className="h-4 w-4" />
                                  <span>
                                    {publishingChallenge
                                      ? 'جاري نشر التحدي للطلاب...'
                                      : 'نشر التحدي للطلاب الآن'}
                                  </span>
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* CURRENT ACTIVE / LATEST CHALLENGE BANNER & CONTROLS */}
                    <div className="el-card-hover rounded-[26px] border border-orange-200/80 bg-gradient-to-l from-orange-50/70 via-white to-amber-50/50 p-5 sm:p-6 shadow-[0_8px_28px_-12px_rgba(234,88,12,0.18)] space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div className="flex items-center gap-3">
                          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-l from-[#FB923C] to-[#DC2626] text-white shadow-xs">
                            <Hourglass className="h-5 w-5 animate-wiggle" />
                          </div>
                          <div>
                            <h2 className="text-base font-extrabold text-slate-900">
                              {activeCh ? activeCh.title : 'التحدي الحالي والعد التنازلي للسحب التلقائي'}
                            </h2>
                            <p className="text-xs text-slate-500">
                              {endAtStr
                                ? `ينتهي التحدي الحالي في: ${formatArabicDateTime(endAtStr)} ${
                                    isChallengeExpired
                                      ? activeCh?.winners_published
                                        ? '— (منتهي وتم نشر الفائزين للطلاب)'
                                        : '— (منتهي وتم السحب التلقائي · مخفي عن الطلاب حتى النشر)'
                                      : '— (نشط الآن وسيُجرى السحب تلقائياً عند الانتهاء)'
                                  }`
                                : 'لم يُنشر تحدٍ نشط بعد — اضغط «إضافة تحدي جديد» لإنشاء التحدي ونشره للطلاب'}
                            </p>
                          </div>
                        </div>

                        {canManageRewards && (
                          <div className="flex max-w-full flex-wrap items-center gap-2">
                            {activeCh && isChallengeExpired && !activeCh.winners_published && (
                              <button
                                type="button"
                                disabled={publishingWinnersChallengeId === activeCh.id}
                                onClick={() => void handlePublishChallengeWinners(activeCh.id)}
                                className="el-btn-press inline-flex max-w-full items-center justify-center gap-1.5 rounded-2xl bg-gradient-to-l from-amber-500 to-orange-500 px-4 py-2 text-xs font-extrabold text-white shadow-xs hover:brightness-105 disabled:opacity-50 cursor-pointer whitespace-normal sm:whitespace-nowrap text-center"
                              >
                                <Megaphone className="h-4 w-4 shrink-0" />
                                {publishingWinnersChallengeId === activeCh.id
                                  ? 'جاري النشر...'
                                  : 'نشر الفائزين للطلاب'}
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={drawingRewardId === 'all'}
                              onClick={() => void handleRunRandomDraw(undefined, isChallengeExpired)}
                              className="el-btn-press inline-flex max-w-full items-center justify-center gap-1.5 rounded-2xl bg-gradient-to-l from-emerald-600 to-teal-600 px-4 py-2 text-xs font-extrabold text-white shadow-xs hover:brightness-105 disabled:opacity-50 cursor-pointer whitespace-normal sm:whitespace-nowrap text-center"
                            >
                              <Dices className="h-4 w-4 shrink-0" />
                              {drawingRewardId === 'all'
                                ? 'جاري السحب...'
                                : isChallengeExpired
                                ? 'إعادة السحب العشوائي'
                                : 'إجراء السحب العشوائي الآن (لكل الهدايا)'}
                            </button>
                          </div>
                        )}
                      </div>

                      {endAtStr && (
                        <ChallengeCountdownBanner
                          endsAt={endAtStr}
                          challengeTitle={activeCh?.title}
                          challengeStatus={activeCh?.status}
                          winnersPublished={Boolean(activeCh?.winners_published)}
                          isAdminView={true}
                          onExpired={() => void loadOverview(true)}
                        />
                      )}

                      {canManageRewards && (
                        <div className="rounded-2xl border border-orange-100 bg-white/90 p-4 space-y-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-700">
                              <Clock className="h-4 w-4 text-orange-500 animate-wiggle" />
                              تعديل سريع لمدة التحدي الحالي:
                            </span>
                            {[3, 7, 15, 30].map((days) => (
                              <button
                                key={days}
                                type="button"
                                disabled={savingDuration}
                                onClick={() => void handleSaveChallengeDuration({ durationDays: days })}
                                className="el-btn-press rounded-xl border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-extrabold text-orange-900 hover:bg-orange-100 disabled:opacity-50 cursor-pointer"
                              >
                                {days} أيام
                              </button>
                            ))}
                            <button
                              type="button"
                              disabled={savingDuration || isChallengeExpired}
                              onClick={() => void handleSaveChallengeDuration({ endNow: true })}
                              className="el-btn-press rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                            >
                              إنهاء التحدي الآن (سحب تلقائي)
                            </button>
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min={1}
                                max={365}
                                value={challengeDaysInput}
                                onChange={(e) => setChallengeDaysInput(e.target.value)}
                                className="w-24 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs font-mono-num"
                                placeholder="أيام"
                              />
                              <button
                                type="button"
                                disabled={savingDuration}
                                onClick={() =>
                                  void handleSaveChallengeDuration({
                                    durationDays: Math.max(1, Number(challengeDaysInput) || 15),
                                  })
                                }
                                className="el-btn-press rounded-xl bg-[#00A8E8] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#0086BA] disabled:opacity-50 cursor-pointer"
                              >
                                حفظ بالأيام
                              </button>
                            </div>

                            <div className="flex items-center gap-2">
                              <input
                                type="datetime-local"
                                dir="ltr"
                                value={challengeDatetimeInput}
                                onChange={(e) => setChallengeDatetimeInput(e.target.value)}
                                className="flex-1 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs font-mono-num"
                              />
                              <button
                                type="button"
                                disabled={savingDuration || !challengeDatetimeInput}
                                onClick={() => void handleSaveChallengeDuration({ useDatetime: true })}
                                className="el-btn-press rounded-xl bg-slate-800 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-900 disabled:opacity-50 cursor-pointer"
                              >
                                تحديد تاريخ
                              </button>
                            </div>
                          </div>

                          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={resetWinnersOnDuration}
                              onChange={(e) => setResetWinnersOnDuration(e.target.checked)}
                            />
                            تصفير قائمة الفائزين الحاليين عند تمديد المدة
                          </label>
                        </div>
                      )}
                    </div>

                    {/* Winners Board (Visible to Everyone: Sheikh, Team, and Teachers) */}
                    <div className="rounded-3xl border border-amber-200 bg-gradient-to-b from-amber-50/70 to-white p-6 shadow-[0_8px_30px_-10px_rgba(245,158,11,0.16)] space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Crown className="h-5 w-5 text-amber-600" />
                          <div>
                            <h2 className="text-base font-extrabold text-slate-900">
                              الفائزون بالجوائز بعد السحب العشوائي التلقائي
                            </h2>
                            <p className="text-[11px] text-slate-500">
                              يظهر هنا كل فائز والهدية التي كسبها بمجرد انتهاء مدة التحدي أمام الجميع على المنصة
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-900 font-mono-num">
                            {allWinners.length} فائز
                          </span>
                          {activeCh && (
                            <span
                              className={`rounded-full px-3 py-1 text-[11px] font-extrabold ${
                                activeCh.winners_published
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : isChallengeExpired
                                  ? 'bg-indigo-100 text-indigo-800'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {activeCh.winners_published
                                ? 'منشور للطلاب ✓'
                                : isChallengeExpired
                                ? 'مخفي عن الطلاب حتى النشر'
                                : 'تحدي نشط'}
                            </span>
                          )}
                        </div>
                      </div>

                      {allWinners.length === 0 ? (
                        <div className="rounded-2xl bg-white/90 border border-amber-100 p-5 text-center text-xs text-slate-500">
                          {isChallengeExpired && !activeCh?.winners_published && isTeacher
                            ? 'انتهى التحدي وتم إخفاء جوائزه — بانتظار نشر الفائزين من فضيلة الشيخ أو فريق العمل.'
                            : 'لم يتم إجراء السحب العشوائي لهذا التحدي بعد. يظهر الفائزون والهدايا التي فازوا بها هنا تلقائياً عند انتهاء مدة التحدي.'}
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                          {allWinners.map((w) => (
                            <div
                              key={w.id}
                              className="rounded-2xl border border-amber-200/80 bg-white px-4 py-3 flex items-center justify-between gap-3 shadow-2xs"
                            >
                              <div className="min-w-0">
                                <div className="font-extrabold text-slate-900 text-sm truncate">
                                  🏆 {w.student_name}
                                </div>
                                <div className="text-xs font-bold text-[#0086BA] truncate mt-0.5">
                                  الهدية: {w.reward_title}
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                                  {(w.group_name || w.live_group_name) && `${w.group_name || w.live_group_name} · `}
                                  {w.student_code && <span className="font-mono-num">{w.student_code}</span>}
                                </div>
                              </div>
                              <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 font-mono-num text-[11px] font-bold text-emerald-800 shrink-0">
                                {w.chances_count}/{w.total_pool_chances}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Quick Add Gift to Current Active Challenge (when draft builder is closed) + Participations */}
                    {canManageRewards && (
                      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                        {!isDraftWorkspaceOpen &&
                          renderRewardFormCard(
                            activeCh?.id ?? null,
                            'إضافة هدية مباشرة للتحدي الحالي',
                            'حفظ الهدية وإضافتها للتحدي الحالي'
                          )}

                        <div className={`rounded-3xl border border-slate-100 bg-white p-6 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.05)] ${isDraftWorkspaceOpen ? 'lg:col-span-2' : ''}`}>
                          <h2 className="text-base font-extrabold text-slate-900 mb-1">
                            سجل الفرص المشتراة من الطلاب ({data.rewardRequests.length})
                          </h2>
                          <p className="text-[11px] text-slate-500 mb-3">
                            كل فرصة يشتريها الطالب تُخصم من نقاط الجوائز فقط وتُضاف باسمه في صندوق السحب العشوائي.
                          </p>
                          {data.rewardRequests.length === 0 ? (
                            <div className="rounded-2xl bg-[#F8FAFC] p-5 text-center text-xs text-slate-500">
                              لا توجد فرص مشتراة من الطلاب في التحدي الحالي حتى الآن.
                            </div>
                          ) : (
                            <div className="divide-y divide-slate-100 text-xs max-h-72 overflow-y-auto">
                              {data.rewardRequests.slice(0, 30).map((rr) => (
                                <div key={rr.id} className="py-2.5 flex items-center justify-between gap-2">
                                  <div>
                                    <strong className="text-slate-900">{rr.student_name}</strong> · {rr.reward_title} (
                                    <span className="font-mono-num">{rr.points_cost}</span> نقطة)
                                  </div>
                                  {rr.status === 'pending' ? (
                                    <div className="flex gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => handleRewardDecision(rr.id, 'approved')}
                                        className="rounded-lg bg-emerald-600 px-2.5 py-1 font-bold text-white hover:bg-emerald-700 cursor-pointer"
                                      >
                                        اعتماد
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleRewardDecision(rr.id, 'rejected')}
                                        className="rounded-lg border border-slate-200 px-2.5 py-1 font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                                      >
                                        رفض
                                      </button>
                                    </div>
                                  ) : (
                                    <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-bold text-emerald-700">
                                      {rr.status === 'approved' ? 'داخل السحب ✓' : 'مرفوض'}
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Current Challenge Prizes Catalog (Visible to Everyone including Teachers) */}
                    <div className="rounded-3xl border border-slate-100 bg-white p-6 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.05)] space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h2 className="text-base font-extrabold text-slate-900">
                            جوائز التحدي الحالي ونسب السحب العشوائي
                          </h2>
                          <p className="text-xs text-slate-500">
                            تظهر هنا جميع الجوائز والفرص المشتراة والفائزون بكل هدية بعد السحب التلقائي.
                          </p>
                        </div>
                        <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800 font-mono-num">
                          {data.rewards.length} جائزة
                        </span>
                      </div>

                      {data.rewards.length === 0 ? (
                        <div className="rounded-2xl bg-[#F8FAFC] p-6 text-center text-sm text-slate-500">
                          لا توجد جوائز منشورة في التحدي الحالي بعد.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                          {data.rewards.map((rw) => renderRewardCard(rw, canManageRewards))}
                        </div>
                      )}
                    </div>

                    {/* Bottom Full-Width "إظهار الفائزين في التحدي السابق" Button (matching Screenshot 1) */}
                    <PreviousChallengeCtaButton
                      label="إظهار الفائزين في التحدي السابق"
                      onClick={() => setShowPreviousChallengePage(true)}
                      count={previousChallengesList.length}
                    />
                  </div>
                );
              })()}

              {/* 10. ATTENDANCE MANAGEMENT (20-POINT DEDUCTION + REVERSAL + SCHEDULER) */}
              {section === 'attendance' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                    <form onSubmit={handleMarkAttendance} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                      <h2 className="text-base font-bold text-slate-900">تسجيل أو تصحيح الحضور والغياب</h2>
                      <p className="text-xs text-slate-500">
                        الغياب المؤكد يخصم 20 نقطة تلقائياً لمرة واحدة فقط في اليوم. تصحيح الغياب إلى حاضر أو بعذر ينشئ معاملة عكسية (+20 نقطة).
                      </p>
                      <select
                        required
                        value={attForm.studentId}
                        onChange={(e) => setAttForm({ ...attForm, studentId: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      >
                        <option value="">اختر الطالب...</option>
                        {data.students.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.full_name} ({st.student_code})
                          </option>
                        ))}
                      </select>
                      <div className="grid grid-cols-2 gap-3">
                        <input
                          type="date"
                          required
                          value={attForm.attendanceDate}
                          onChange={(e) => setAttForm({ ...attForm, attendanceDate: e.target.value })}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                        <select
                          value={attForm.status}
                          onChange={(e) =>
                            setAttForm({
                              ...attForm,
                              status: e.target.value as 'present' | 'absent' | 'excused' | 'late',
                            })
                          }
                          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                        >
                          <option value="present">حاضر (أو تصحيح الغياب/التأخير)</option>
                          <option value="late">متأخر (-10 نقاط)</option>
                          <option value="absent">غائب مؤكد (-20 نقطة)</option>
                          <option value="excused">غياب بعذر (استرداد إن وُجد خصم)</option>
                        </select>
                      </div>
                      <input
                        type="text"
                        placeholder="السبب / الملاحظة (اختياري)"
                        value={attForm.reason}
                        onChange={(e) => setAttForm({ ...attForm, reason: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="submit"
                          className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-900 cursor-pointer"
                        >
                          حفظ الحالة
                        </button>
                      </div>
                    </form>

                    {!isTeacher && (
                      <div className="space-y-4">
                        <form onSubmit={handleAddHoliday} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                          <h2 className="text-base font-bold text-slate-900">العطلات الرسمية (تُستثنى من الغياب والتسميع)</h2>
                          <div className="grid grid-cols-2 gap-3">
                            <input
                              type="date"
                              required
                              value={holidayDate}
                              onChange={(e) => setHolidayDate(e.target.value)}
                              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                            />
                            <input
                              type="text"
                              required
                              placeholder="اسم العطلة"
                              value={holidayTitle}
                              onChange={(e) => setHolidayTitle(e.target.value)}
                              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                            />
                          </div>
                          <button type="submit" className="rounded-lg bg-emerald-800 px-4 py-2 text-xs font-medium text-white cursor-pointer">
                            إضافة عطلة رسمية
                          </button>
                          <div className="divide-y divide-slate-100 text-xs pt-2">
                            {data.holidays.map((h) => (
                              <div key={h.id} className="py-2 flex justify-between">
                                <span>
                                  <span className="font-mono-num">{h.holiday_date}</span> — {h.title}
                                </span>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await apiRequest(`/api/admin/holidays/${h.id}`, { method: 'DELETE' });
                                    await loadOverview();
                                  }}
                                  className="text-red-700 hover:underline cursor-pointer"
                                >
                                  حذف
                                </button>
                              </div>
                            ))}
                          </div>
                        </form>

                        <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-5 space-y-3">
                          <div>
                            <h3 className="text-sm font-extrabold text-slate-900">
                              أيام الإجازة الأسبوعية (لا يوجد فيها تسميع تلقائياً)
                            </h3>
                            <p className="text-[11px] text-slate-600 mt-0.5">
                              حدد أيام الإجازة من جميع أيام الأسبوع (مثلاً الجمعة والسبت) ليتعرف الموقع تلقائياً أن الطلاب لن يسمّعوا فيها.
                            </p>
                          </div>
                          <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                            {ADMIN_WEEK_DAYS.map((d) => {
                              const currentOff = parseWeekDaysDraft(settingsDraft.weekly_off_days);
                              const active = currentOff.includes(d.value);
                              return (
                                <button
                                  key={d.value}
                                  type="button"
                                  onClick={() => {
                                    settingsDirtyRef.current = true;
                                    const next = active
                                      ? currentOff.filter((x) => x !== d.value)
                                      : [...currentOff, d.value].sort((a, b) => a - b);
                                    setSettingsDraft({ ...settingsDraft, weekly_off_days: next.join(',') });
                                  }}
                                  className={`rounded-xl border px-2 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                                    active
                                      ? 'border-amber-600 bg-amber-600 text-white shadow-2xs'
                                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                  }`}
                                >
                                  {d.label}
                                </button>
                              );
                            })}
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-slate-600">
                              {parseWeekDaysDraft(settingsDraft.weekly_off_days).length > 0
                                ? `الإجازات المحددة: ${parseWeekDaysDraft(settingsDraft.weekly_off_days)
                                    .map((v) => ADMIN_WEEK_DAYS.find((d) => d.value === v)?.label)
                                    .filter(Boolean)
                                    .join('، ')}`
                                : 'لا توجد أيام إجازة أسبوعية محددة حالياً.'}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleSaveSettings()}
                              className="rounded-lg bg-amber-700 px-4 py-1.5 text-xs font-bold text-white hover:bg-amber-800 cursor-pointer"
                            >
                              حفظ أيام الإجازة الأسبوعية
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Daily Absence List with Telegram Group Send Button */}
                  {(() => {
                    const absentStudentsList = data.students
                      .filter((st) => {
                        if (st.status !== 'active' || !st.must_attend) return false;
                        const rec = data.todayAttendance.find((a) => a.student_id === st.id);
                        return !rec || rec.status === 'absent';
                      })
                      .map((st) => ({
                        id: st.id,
                        student_code: st.student_code,
                        full_name: st.full_name,
                        group_name: st.group_name,
                        status: (data.todayAttendance.find((a) => a.student_id === st.id)?.status === 'absent'
                          ? 'absent'
                          : 'unmarked') as 'absent' | 'unmarked',
                      }));

                    return (
                      <div className="rounded-xl border border-sky-200 bg-white p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <h3 className="text-base font-bold text-slate-900">
                              قائمة الغياب اليومي ({data.stats.todayCairo})
                            </h3>
                            <p className="text-xs text-slate-500 mt-0.5">
                              الطلاب المسجلون غياباً أو الذين لم يحضروا بعد ({absentStudentsList.length} طالب)
                            </p>
                          </div>
                          {!isTeacher && (
                            <button
                              type="button"
                              disabled={
                                sendingTelegramDailyAbsence ||
                                !telegramStatus?.settings.effective_server_url ||
                                !telegramStatus?.settings.effective_group_id
                              }
                              onClick={() => void handleSendTelegramDailyAbsence()}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white shadow-2xs hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                            >
                              <Send className="h-4 w-4" />
                              {sendingTelegramDailyAbsence ? 'جاري الإرسال...' : 'إرسال الغياب اليومي لجروب الواتساب'}
                            </button>
                          )}
                        </div>
                        {absentStudentsList.length === 0 ? (
                          <div className="rounded-xl bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-800">
                            ما شاء الله! جميع الطلاب حضروا اليوم ولا توجد حالات غياب.
                          </div>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {absentStudentsList.map((st) => (
                              <span
                                key={st.id}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-1.5 text-xs font-bold text-rose-900"
                              >
                                {st.full_name}
                                <span className="text-[10px] font-medium text-rose-700">
                                  ({st.status === 'absent' ? 'غائب' : 'لم يحضر بعد'})
                                </span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Absence Deduction Transactions Ledger */}
                  {!isTeacher && (
                    <div className="rounded-xl border border-slate-200 bg-white p-5">
                      <h3 className="text-base font-bold text-slate-900 mb-3">سجل معاملات خصم الغياب (-20 نقطة) والمعاملات العكسية</h3>
                      {(data.absenceLedger || []).length === 0 ? (
                        <p className="text-sm text-slate-500">لا توجد خصومات غياب مسجلة بعد.</p>
                      ) : (
                        <div className="overflow-x-auto w-full max-w-full">
                          <table className="w-full text-right text-xs">
                            <thead className="border-b border-slate-200 text-slate-500">
                              <tr>
                                <th className="py-2 px-3">الطالب</th>
                                <th className="py-2 px-3">التاريخ</th>
                                <th className="py-2 px-3">المبلغ</th>
                                <th className="py-2 px-3">الحالة</th>
                                <th className="py-2 px-3">المسجل</th>
                                <th className="py-2 px-3">السبب</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {(data.absenceLedger || []).map((row) => (
                                <tr key={row.id}>
                                  <td className="py-2 px-3 font-medium">
                                    {row.student_name} ({row.student_code})
                                  </td>
                                  <td className="py-2 px-3 font-mono-num">{row.attendance_date}</td>
                                  <td className="py-2 px-3 font-mono-num font-bold text-red-700" dir="ltr">
                                    {row.amount}
                                  </td>
                                  <td className="py-2 px-3 font-semibold">
                                    {row.status === 'active' ? (
                                      <span className="text-red-700">مخصوم</span>
                                    ) : (
                                      <span className="text-blue-700">تم عكس الخصم (+20)</span>
                                    )}
                                  </td>
                                  <td className="py-2 px-3 text-slate-500">{row.recorded_by}</td>
                                  <td className="py-2 px-3 text-slate-500">{row.reason || '—'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* PLATFORM LEADERBOARD */}
              {section === 'leaderboard' && (
                <Suspense fallback={<div className="rounded-2xl bg-white p-6 text-center text-xs text-slate-500">جاري تحميل لوحة الصدارة...</div>}>
                  <LeaderboardPanel realtimeTick={realtimeTick} />
                </Suspense>
              )}

              {/* PLATFORM-WIDE COMMUNITY GROUP CHAT */}
              {section === 'community' && (
                <Suspense fallback={<div className="rounded-2xl bg-white p-6 text-center text-xs text-slate-500">جاري تحميل جروب المنصة...</div>}>
                  <CommunityChatPanel
                    currentUserId={session.user?.id ?? null}
                    currentRole={session.role as 'sheikh' | 'teacher' | 'team'}
                    realtimeTick={realtimeTick}
                  />
                </Suspense>
              )}

              {/* 11. STUDENT SUPPORT CENTER */}
              {section === 'support' && !isTeacher && (
                <Suspense fallback={<div className="rounded-2xl bg-white p-6 text-center text-xs text-slate-500">جاري تحميل الدعم الفني...</div>}>
                  <SupportChatPanel role={session.role} realtimeTick={realtimeTick} />
                </Suspense>
              )}

              {/* 13. GROUPS, MEMORIZATION & ASSIGNMENTS */}
              {section === 'groups' && (
                <div className="space-y-6">
                  {!isTeacher && (
                    <form onSubmit={handleCreateGroup} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                      <h2 className="text-base font-bold text-slate-900">إنشاء حلقة قرآنية جديدة</h2>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                        <input
                          type="text"
                          required
                          placeholder="اسم الحلقة"
                          value={newGroup.name}
                          onChange={(e) => setNewGroup({ ...newGroup, name: e.target.value })}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                        <select
                          value={newGroup.teacherId}
                          onChange={(e) => setNewGroup({ ...newGroup, teacherId: e.target.value })}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                        >
                          <option value="">تعيين معلم (اختياري)</option>
                          {data.teachers
                            .filter((t) => t.status === 'active')
                            .map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.full_name}
                              </option>
                            ))}
                        </select>
                        <input
                          type="text"
                          placeholder="الأيام"
                          value={newGroup.scheduleDays}
                          onChange={(e) => setNewGroup({ ...newGroup, scheduleDays: e.target.value })}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                        <button type="submit" className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-medium text-white">
                          إضافة الحلقة
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-base font-bold text-slate-900">
                        الحلقات المعتمدة في المنصة ({data.groups.length})
                      </h2>
                      <span className="text-xs text-slate-500">
                        يتم تحديد وإضافة الحلقات من قِبل الشيخ وفريق العمل فقط
                      </span>
                    </div>
                    {data.groups.length === 0 ? (
                      <div className="rounded-xl bg-[#F8FAFC] p-5 text-center text-sm text-slate-500">
                        لا توجد حلقات مضافة حالياً. استخدم نموذج «إنشاء حلقة قرآنية جديدة» أعلاه لإضافة الحلقات المطلوبة.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                        {data.groups.map((g) => (
                          <div
                            key={g.id}
                            className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-[#F8FAFC] p-4"
                          >
                            <div className="space-y-1">
                              <div className="font-extrabold text-slate-900 text-sm">{g.name}</div>
                              <div className="text-xs text-slate-600">
                                المعلم: {g.teacher_name || 'غير محدد'}
                              </div>
                              <div className="text-xs text-slate-500">
                                الأيام: {g.schedule_days} · الطلاب: {g.student_count}
                              </div>
                            </div>
                            {!isTeacher && (
                              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200/70">
                                {confirmDeleteGroupId === g.id ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={deletingGroupId === g.id}
                                      onClick={() => void handleDeleteGroup(g.id, g.name)}
                                      className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                                    >
                                      {deletingGroupId === g.id ? 'جاري الحذف...' : 'تأكيد الحذف'}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={deletingGroupId === g.id}
                                      onClick={() => setConfirmDeleteGroupId(null)}
                                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                                    >
                                      إلغاء
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteGroupId(g.id)}
                                    className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                                  >
                                    حذف الحلقة
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                    {/* Record Memorization */}
                    <form onSubmit={handleRecordMemorization} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                      <h2 className="text-base font-bold text-slate-900">تسجيل تسميع وتقييم طالب</h2>
                      <select
                        required
                        value={memForm.studentId}
                        onChange={(e) => setMemForm({ ...memForm, studentId: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      >
                        <option value="">اختر الطالب...</option>
                        {data.students.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.full_name} ({s.student_code})
                          </option>
                        ))}
                      </select>
                      <div className="grid grid-cols-3 gap-2.5">
                        <input
                          type="text"
                          required
                          placeholder="السورة"
                          value={memForm.surahName}
                          onChange={(e) => setMemForm({ ...memForm, surahName: e.target.value })}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                        <input
                          type="number"
                          required
                          placeholder="من آية"
                          value={memForm.ayahFrom}
                          onChange={(e) => setMemForm({ ...memForm, ayahFrom: e.target.value })}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                        <input
                          type="number"
                          required
                          placeholder="إلى آية"
                          value={memForm.ayahTo}
                          onChange={(e) => setMemForm({ ...memForm, ayahTo: e.target.value })}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                        <input
                          type="number"
                          step="0.5"
                          required
                          placeholder="عدد الصفحات"
                          value={memForm.pagesCount}
                          onChange={(e) => setMemForm({ ...memForm, pagesCount: e.target.value })}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                        <select
                          value={memForm.grade}
                          onChange={(e) => setMemForm({ ...memForm, grade: e.target.value })}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                        >
                          <option value="ممتاز">ممتاز</option>
                          <option value="جيد جداً">جيد جداً</option>
                          <option value="جيد">جيد</option>
                          <option value="مقبول">مقبول</option>
                        </select>
                        <input
                          type="number"
                          min="0"
                          placeholder="عدد التكرار (-5/تكرار)"
                          value={memForm.repetitionCount}
                          onChange={(e) => setMemForm({ ...memForm, repetitionCount: e.target.value })}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>
                      <button type="submit" className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-medium text-white">
                        حفظ التسميع واحتساب النقاط
                      </button>
                    </form>

                    {/* Assignments */}
                    <form onSubmit={handleCreateAssignment} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                      <h2 className="text-base font-bold text-slate-900">إضافة واجب حفظ للحلقة</h2>
                      <select
                        value={assignForm.groupId}
                        onChange={(e) => setAssignForm({ ...assignForm, groupId: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      >
                        <option value="">اختر الحلقة...</option>
                        {data.groups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        required
                        placeholder="عنوان الواجب"
                        value={assignForm.title}
                        onChange={(e) => setAssignForm({ ...assignForm, title: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                      <div className="grid grid-cols-2 gap-2.5">
                        <input
                          type="text"
                          required
                          placeholder="المقرر (مثال: البقرة 1-25)"
                          value={assignForm.surahRange}
                          onChange={(e) => setAssignForm({ ...assignForm, surahRange: e.target.value })}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                        <input
                          type="date"
                          value={assignForm.dueDate}
                          onChange={(e) => setAssignForm({ ...assignForm, dueDate: e.target.value })}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>
                      <button type="submit" className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-medium text-white">
                        نشر الواجب
                      </button>
                    </form>
                  </div>
                </div>
              )}

              {/* 14. REPORTS */}
              {section === 'reports' && !isTeacher && (
                <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                  <h2 className="text-base font-bold text-slate-900">تقارير الأداء والحلقات</h2>
                  {data.groups.length === 0 ? (
                    <div className="rounded-xl bg-[#F8FAFC] p-5 text-center text-sm text-slate-500">
                      لا توجد حلقات مضافة حالياً.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      {data.groups.map((g) => (
                        <div key={g.id} className="rounded-xl border border-slate-200 p-4">
                          <div className="font-bold text-slate-900">{g.name}</div>
                          <div className="mt-1 text-xs text-slate-500">المعلم: {g.teacher_name || 'غير معين'}</div>
                          <div className="mt-2 font-mono-num text-sm font-bold text-emerald-800">
                            {g.student_count} طالب · {g.schedule_days}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 15. AUDIT LOGS */}
              {section === 'audit' && !isTeacher && (
                <div className="rounded-xl border border-slate-200 bg-white p-6">
                  <h2 className="text-base font-bold text-slate-900 mb-4">سجل التدقيق الأمني والإداري</h2>
                  <div className="overflow-x-auto w-full max-w-full">
                    <table className="w-full text-right text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 px-3">الفاعل</th>
                          <th className="py-2 px-3">الإجراء</th>
                          <th className="py-2 px-3">التفاصيل</th>
                          <th className="py-2 px-3">جلسة معاينة</th>
                          <th className="py-2 px-3">التوقيت</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(data.auditLogs || []).map((log) => (
                          <tr key={log.id}>
                            <td className="py-2 px-3 font-medium">
                              {log.actor_label} ({log.actor_type})
                            </td>
                            <td className="py-2 px-3 font-mono-num" dir="ltr">
                              {log.action}
                            </td>
                            <td className="py-2 px-3 text-slate-600">{log.details || '—'}</td>
                            <td className="py-2 px-3 font-mono-num">{log.impersonation_session_id || '—'}</td>
                            <td className="py-2 px-3 text-slate-500">{formatArabicDateTime(log.created_at)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* 16. PLATFORM SETTINGS */}
              {section === 'settings' && !isTeacher && (
                <form onSubmit={handleSaveSettings} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                  <h2 className="text-base font-bold text-slate-900">إعدادات المنصة والنقاط والغياب التلقائي</h2>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">اسم المنصة</label>
                      <input
                        type="text"
                        value={settingsDraft.academy_name || ''}
                        onChange={(e) => {
                          settingsDirtyRef.current = true;
                          setSettingsDraft({ ...settingsDraft, academy_name: e.target.value });
                        }}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">نقاط الحفظ اليومي (لكل صفحة)</label>
                      <input
                        type="number"
                        value={settingsDraft.daily_memorization_points ?? 15}
                        onChange={(e) => {
                          settingsDirtyRef.current = true;
                          setSettingsDraft({ ...settingsDraft, daily_memorization_points: Number(e.target.value) });
                        }}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">خصم التكرار المعتمد</label>
                      <input
                        type="number"
                        value={settingsDraft.repetition_deduction_points ?? 5}
                        onChange={(e) => {
                          settingsDirtyRef.current = true;
                          setSettingsDraft({ ...settingsDraft, repetition_deduction_points: Number(e.target.value) });
                        }}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">خصم الغياب المؤكد</label>
                      <input
                        type="number"
                        value={settingsDraft.absence_deduction_points ?? 20}
                        onChange={(e) => {
                          settingsDirtyRef.current = true;
                          setSettingsDraft({ ...settingsDraft, absence_deduction_points: Number(e.target.value) });
                        }}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        نقاط التسميع بدون أخطاء (تُمنح عند ضغط «تسميع بدون أخطاء»)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={1000}
                        value={settingsDraft.flawless_recitation_points ?? 10}
                        onChange={(e) => {
                          settingsDirtyRef.current = true;
                          setSettingsDraft({
                            ...settingsDraft,
                            flawless_recitation_points: Math.max(0, Number(e.target.value)),
                          });
                        }}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        القارئ المعتمد (لمصحف الاستماع الصوتي)
                      </label>
                      <select
                        value={settingsDraft.default_reciter_id || 'ar.husarymuallim'}
                        onChange={(e) => {
                          settingsDirtyRef.current = true;
                          setSettingsDraft({
                            ...settingsDraft,
                            default_reciter_id: e.target.value,
                          });
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      >
                        <option value="ar.husarymuallim">الشيخ محمود خليل الحصري (المعلم)</option>
                        <option value="ar.husary">الشيخ محمود خليل الحصري (مرتل)</option>
                        <option value="ar.minshawi">الشيخ محمد صديق المنشاوي (مرتل)</option>
                        <option value="ar.abdulbasitmurattal">الشيخ عبد الباسط عبد الصمد (مرتل)</option>
                        <option value="ar.alafasy">الشيخ مشاري راشد العفاسي</option>
                        <option value="ar.mahermuaiqly">الشيخ ماهر المعيقلي</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        عدد مرات سماع اللوح الجديد (لغير الخاتم)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={settingsDraft.required_lawh_listens ?? 10}
                        onChange={(e) => {
                          settingsDirtyRef.current = true;
                          setSettingsDraft({
                            ...settingsDraft,
                            required_lawh_listens: Math.max(1, Math.min(100, Number(e.target.value) || 1)),
                          });
                        }}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-num"
                      />
                      <p className="mt-1 text-[11px] text-slate-500">
                        الماضي يُحسب تلقائياً: وجه واحد = 5 مرات · 2-5 صفحات = 3 مرات · أكثر من 5 صفحات = مرة واحدة · الإعادة = 5 مرات.
                      </p>
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
                    <div>
                      <div className="text-xs font-extrabold text-slate-900">
                        أيام الإجازة الأسبوعية (لا يوجد فيها تسميع تلقائياً)
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        حدد أيام الإجازة من بين جميع أيام الأسبوع (السبت إلى الجمعة) لتعطيل التسميع والغياب تلقائياً فيها وإظهار تنبيه إجازة للطلاب.
                      </div>
                    </div>
                    <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
                      {ADMIN_WEEK_DAYS.map((d) => {
                        const selectedDays = parseWeekDaysDraft(settingsDraft.weekly_off_days);
                        const isSelected = selectedDays.includes(d.value);
                        return (
                          <button
                            key={d.value}
                            type="button"
                            onClick={() => {
                              settingsDirtyRef.current = true;
                              const next = isSelected
                                ? selectedDays.filter((x) => x !== d.value)
                                : [...selectedDays, d.value].sort((a, b) => a - b);
                              setSettingsDraft({ ...settingsDraft, weekly_off_days: next.join(',') });
                            }}
                            className={`rounded-xl border px-2.5 py-2 text-xs font-extrabold transition cursor-pointer ${
                              isSelected
                                ? 'border-amber-600 bg-amber-600 text-white shadow-xs'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {d.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-6 text-sm">
                    <span className="rounded-xl bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600">
                      الغياب التلقائي متوقف — يتم خصم الـ 20 نقطة فقط عند ضغط الشيخ أو المعلم على «غائب» للطالب.
                    </span>
                    {isTeam && (
                      <label className="flex items-center gap-2 font-semibold text-rose-700">
                        <input
                          type="checkbox"
                          checked={Boolean(settingsDraft.maintenance_mode)}
                          onChange={(e) => {
                            settingsDirtyRef.current = true;
                            setSettingsDraft({ ...settingsDraft, maintenance_mode: e.target.checked ? 1 : 0 });
                          }}
                        />
                        إغلاق المنصة بالكامل (وضع التحديثات والصيانة)
                      </label>
                    )}
                  </div>
                  <button
                    type="submit"
                    className="rounded-lg bg-emerald-800 px-5 py-2 text-sm font-medium text-white hover:bg-emerald-900 cursor-pointer"
                  >
                    حفظ الإعدادات
                  </button>
                </form>
              )}

              {/* 17. SECURITY SETTINGS & OWNER PROTECTION */}
              {section === 'security' && !isTeacher && (
                <div className="space-y-6">
                  <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
                    <div className="flex items-center gap-2 text-base font-bold text-slate-900">
                      <ShieldCheck className="h-5 w-5 text-emerald-800" />
                      ضمانات حماية مالك المنصة (الشيخ)
                    </div>
                    <ul className="list-disc pr-5 space-y-1.5 text-sm text-slate-700">
                      <li>لا يمكن لفريق التطوير نقل ملكية المنصة أو إنشاء حساب مالك ثانٍ.</li>
                      <li>لا يمكن حذف حساب الشيخ المالك نهائياً أو تعديل هويته أو إيقاف حسابه.</li>
                      <li>يحتفظ الشيخ المالك وحده بصلاحية تدوير أو تعطيل رمز دخول فريق التطوير.</li>
                    </ul>
                    {data.sheikhOwner ? (
                      <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-xs text-emerald-950">
                        المالك الحالي: <strong>{data.sheikhOwner.full_name}</strong> · الهاتف:{' '}
                        <span dir="ltr">{data.sheikhOwner.phone}</span>
                      </div>
                    ) : (
                      <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex items-center gap-2">
                        <AlertTriangle className="h-4 w-4" />
                        لم يتم تسجيل حساب الشيخ المالك بعد من صفحة التسجيل.
                      </div>
                    )}
                  </div>

                  {isSheikh && (
                    <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                      <h3 className="text-base font-bold text-slate-900">إدارة رمز دخول فريق التطوير (صلاحية المالك فقط)</h3>
                      <div className="text-xs text-slate-600">
                        الحالة الحالية لبوابة الفريق:{' '}
                        <strong>{data.teamAccessInfo?.is_enabled ? 'مفعّلة' : 'معطّلة'}</strong>
                        {data.teamAccessInfo?.rotated_at &&
                          ` · آخر تدوير: ${formatArabicDateTime(data.teamAccessInfo.rotated_at)}`}
                      </div>
                      <div className="flex flex-wrap gap-3">
                        <input
                          type="password"
                          dir="ltr"
                          placeholder="رمز دخول جديد (8 أحرف على الأقل)"
                          value={newTeamCode}
                          onChange={(e) => setNewTeamCode(e.target.value)}
                          className="w-64 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => handleUpdateTeamAccessCode({ newAccessCode: newTeamCode })}
                          className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-900"
                        >
                          تدوير الرمز السري
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateTeamAccessCode({ isEnabled: !Boolean(data.teamAccessInfo?.is_enabled) })
                          }
                          className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
                        >
                          {data.teamAccessInfo?.is_enabled ? 'تعطيل دخول الفريق مؤقتاً' : 'إعادة تفعيل دخول الفريق'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* SELF PROFILE & PASSWORD CHANGE FOR SHEIKH & TEACHER */}
              {section === 'profile' && !isTeam && (
                <div className="space-y-5">
                  <form
                    onSubmit={handleSaveProfile}
                    className="max-w-2xl rounded-3xl border border-slate-100 bg-white p-6 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.05)] space-y-4"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E1F4FD] text-[#0096D6]">
                        <UserCog className="h-5 w-5" />
                      </div>
                      <div>
                        <h2 className="text-base font-extrabold text-slate-900">تعديل بيانات حسابي</h2>
                        <p className="text-xs text-slate-500">يمكنك تغيير أي بيان في حسابك مباشرة دون الحاجة لإدخال كلمة المرور.</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">الاسم الكامل</label>
                        <input
                          type="text"
                          required
                          minLength={3}
                          value={profileForm.fullName}
                          onChange={(e) => setProfileForm({ ...profileForm, fullName: e.target.value })}
                          className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 text-sm focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">رقم الهاتف</label>
                        <input
                          type="tel"
                          required
                          dir="ltr"
                          value={profileForm.phone}
                          onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                          className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 text-sm focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                        />
                      </div>
                      {isTeacher && (
                        <>
                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">التخصص / الإجازة</label>
                            <input
                              type="text"
                              value={profileForm.specialization}
                              onChange={(e) => setProfileForm({ ...profileForm, specialization: e.target.value })}
                              className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 text-sm focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">سنوات الخبرة</label>
                            <input
                              type="number"
                              min={0}
                              max={60}
                              value={profileForm.experienceYears}
                              onChange={(e) => setProfileForm({ ...profileForm, experienceYears: e.target.value })}
                              className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 text-sm focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                            />
                          </div>
                        </>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={profileSaving}
                      className="rounded-xl bg-[#00A8E8] px-6 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#0094CD] disabled:opacity-50 cursor-pointer"
                    >
                      {profileSaving ? 'جاري الحفظ...' : 'حفظ التعديلات'}
                    </button>
                  </form>

                  <ChangePasswordCard onSuccess={(msg) => showSuccess(msg)} />
                </div>
              )}

              {/* TELEGRAM BOT LINKING & AUTOMATED REPORTS */}
              {section === 'telegram_reports' && !isTeacher && (
                <Suspense fallback={<div className="rounded-2xl bg-white p-6 text-center text-xs text-slate-500">جاري تحميل إعدادات تقارير الواتساب...</div>}>
                  <TelegramReportsPanel
                    students={data.students}
                    initialStatus={telegramStatus}
                    onChanged={() => {
                      void loadOverview(true);
                      void loadTelegramStatus();
                    }}
                  />
                </Suspense>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Student Wird & Recitation Modal (الماضي واللوح ورصد الدرجات) */}
      {selectedWirdStudent && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/50 p-3 sm:p-6 flex items-start justify-center">
          <div className="my-4 w-full max-w-3xl rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl space-y-5">
            {/* Modal Header */}
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-extrabold text-slate-900">{selectedWirdStudent.full_name}</h3>
                  {renderListeningDot(selectedWirdStudent.listening_summary)}
                  {Number(selectedWirdStudent.current_streak || 0) > 0 && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-orange-50 border border-orange-200 px-2.5 py-0.5 text-xs font-extrabold text-orange-700">
                      <span>🔥</span>
                      <span className="font-mono-num">{selectedWirdStudent.current_streak}</span>
                      <span>حلقات</span>
                    </span>
                  )}
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                      selectedWirdStudent.is_khatem
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-sky-50 text-[#0086BA]'
                    }`}
                  >
                    {selectedWirdStudent.is_khatem ? 'خاتم للقرآن (ماضي فقط)' : 'غير خاتم (ماضي ولوح)'}
                  </span>
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  الكود: <span className="font-mono-num">{selectedWirdStudent.student_code}</span> · نقاط الليدر بورد:{' '}
                  <strong className="font-mono-num text-amber-700">{selectedWirdStudent.points_balance} نقطة</strong> · نقاط الجوائز:{' '}
                  <strong className="font-mono-num text-emerald-700">{selectedWirdStudent.reward_points_balance ?? selectedWirdStudent.points_balance} نقطة</strong>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setKhatmahModalStudent({
                      id: selectedWirdStudent.id,
                      full_name: selectedWirdStudent.full_name,
                      unlocked_badge_keys: selectedWirdStudent.unlocked_badge_keys,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-extrabold text-white shadow-2xs hover:bg-amber-600 cursor-pointer"
                >
                  <Award className="h-3.5 w-3.5" />
                  إرسال تهنئة ختم جزء / ختمة كاملة
                </button>
                {!isTeacher &&
                  String(selectedWirdStudent.phone || '').replace(/[^\d]/g, '').length >= 10 &&
                  telegramStatus?.settings.effective_server_url && (
                  <button
                    type="button"
                    disabled={sendingTelegramStudentId === selectedWirdStudent.id}
                    onClick={() =>
                      void handleSendTelegramStudentReport(selectedWirdStudent.id, selectedWirdStudent.full_name)
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-extrabold text-white shadow-2xs hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {sendingTelegramStudentId === selectedWirdStudent.id
                      ? 'جاري الإرسال...'
                      : 'إرسال التقرير على واتساب'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleToggleStudentKhatem}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  {selectedWirdStudent.is_khatem ? 'تغيير إلى غير خاتم' : 'تغيير إلى خاتم'}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedWirdStudent(null)}
                  className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {!isTeacher && (
              <form
                onSubmit={handleUpdateStudentPhone}
                className="space-y-2 rounded-2xl border border-slate-200 bg-[#F8FAFC] px-4 py-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <label className="text-xs font-bold text-slate-700 whitespace-nowrap">
                    {FATHER_PHONE_LABEL}:
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    required
                    dir="ltr"
                    placeholder={PARENT_PHONE_PLACEHOLDER}
                    title={PARENT_PHONE_ERROR_MESSAGE}
                    value={editStudentPhone}
                    onChange={(e) => {
                      const formatted = formatParentPhoneInput(e.target.value);
                      setEditStudentPhone(formatted);
                      if (editStudentPhoneError && (!formatted || isValidEgyptianMobile(formatted))) {
                        setEditStudentPhoneError(null);
                      }
                    }}
                    onBlur={() => {
                      if (editStudentPhone && !isValidEgyptianMobile(editStudentPhone)) {
                        setEditStudentPhoneError(PARENT_PHONE_ERROR_MESSAGE);
                      }
                    }}
                    className={`flex-1 rounded-xl border bg-white px-3 py-1.5 text-xs font-mono-num focus:outline-none ${
                      editStudentPhoneError
                        ? 'border-rose-400 focus:border-rose-500'
                        : 'border-slate-200 focus:border-emerald-600'
                    }`}
                  />
                  <button
                    type="submit"
                    disabled={savingStudentPhone}
                    className="rounded-xl bg-emerald-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    {savingStudentPhone ? 'جاري الحفظ...' : 'حفظ الأرقام'}
                  </button>
                </div>
                <ParentPhoneNotice error={editStudentPhoneError} />
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-2 border-t border-slate-200/70">
                  <label className="text-xs font-bold text-slate-700 whitespace-nowrap">
                    {MOTHER_PHONE_LABEL}:
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    dir="ltr"
                    placeholder={PARENT_PHONE_PLACEHOLDER}
                    title={PARENT_PHONE_ERROR_MESSAGE}
                    value={editStudentMotherPhone}
                    onChange={(e) => {
                      const formatted = formatParentPhoneInput(e.target.value);
                      setEditStudentMotherPhone(formatted);
                      if (editStudentMotherPhoneError && (!formatted || isValidEgyptianMobile(formatted))) {
                        setEditStudentMotherPhoneError(null);
                      }
                    }}
                    onBlur={() => {
                      if (editStudentMotherPhone && !isValidEgyptianMobile(editStudentMotherPhone)) {
                        setEditStudentMotherPhoneError(PARENT_PHONE_ERROR_MESSAGE);
                      }
                    }}
                    className={`flex-1 rounded-xl border bg-white px-3 py-1.5 text-xs font-mono-num focus:outline-none ${
                      editStudentMotherPhoneError
                        ? 'border-rose-400 focus:border-rose-500'
                        : 'border-slate-200 focus:border-emerald-600'
                    }`}
                  />
                </div>
                <ParentPhoneNotice error={editStudentMotherPhoneError} />
              </form>
            )}

            {wirdNotice && (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs sm:text-sm font-bold text-emerald-900">
                {wirdNotice}
              </div>
            )}
            {wirdError && (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs sm:text-sm font-bold text-rose-800">
                {wirdError}
              </div>
            )}

            {/* Graded items that need next-day assignment right now! */}
            {studentWirds
              .filter((w) => w.status === 'graded' && w.grade !== 'إعادة' && !w.next_assigned)
              .map((gw) => {
                const draft = nextWirdInputs[gw.id] || {
                  contentTitle: '',
                  targetDate: getTomorrowDateStr(data?.stats.todayCairo),
                };
                const typeLabel = gw.wird_type === 'madi' ? 'الماضي' : 'اللوح';
                return (
                  <div
                    key={`next_${gw.id}`}
                    className="rounded-2xl border-2 border-[#00A8E8] bg-[#F0F9FF] p-4 space-y-3"
                  >
                    <div className="text-xs sm:text-sm font-extrabold text-[#0077A8]">
                      تم رصد الدرجة ({gw.grade}/10) في {typeLabel} «{gw.content_title}» — ضع الآن حفظ الطالب لليوم التالي لنفس الـ{typeLabel}:
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        placeholder={`اكتب حفظ اليوم التالي للـ${typeLabel}...`}
                        value={draft.contentTitle}
                        onChange={(e) =>
                          setNextWirdInputs((prev) => ({
                            ...prev,
                            [gw.id]: { ...draft, contentTitle: e.target.value },
                          }))
                        }
                        className="flex-1 rounded-xl border border-sky-200 bg-white px-3.5 py-2 text-sm focus:border-[#00A8E8] focus:outline-none"
                      />
                      <input
                        type="date"
                        value={draft.targetDate}
                        onChange={(e) =>
                          setNextWirdInputs((prev) => ({
                            ...prev,
                            [gw.id]: { ...draft, targetDate: e.target.value },
                          }))
                        }
                        className="rounded-xl border border-sky-200 bg-white px-3 py-2 text-xs font-mono-num"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveNextDayWird(gw)}
                        className="rounded-xl bg-[#00A8E8] px-4 py-2 text-xs font-bold text-white hover:bg-[#0094CD] cursor-pointer whitespace-nowrap"
                      >
                        حفظ وإرسال لليوم التالي
                      </button>
                    </div>
                  </div>
                );
              })}

            {/* Add New Madi / Lawh Form */}
            <form onSubmit={handleSaveWirdBatch} className="rounded-2xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-extrabold text-slate-900">إضافة حفظ جديد (يظهر فوراً في حساب الطالب)</div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleAddWirdDraft('madi')}
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    إضافة ماضي
                  </button>
                  {!selectedWirdStudent.is_khatem && (
                    <button
                      type="button"
                      onClick={() => handleAddWirdDraft('lawh')}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#00A8E8] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0094CD] cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      إضافة لوح
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-2.5">
                {wirdDraftItems.map((draft, idx) => (
                  <div key={draft.tempId} className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                          draft.wirdType === 'madi'
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-sky-50 text-[#0086BA]'
                        }`}
                      >
                        {draft.wirdType === 'madi' ? `ماضي #${idx + 1}` : `لوح #${idx + 1}`}
                      </span>
                      <div className="flex items-center gap-2">
                        <input
                          type="date"
                          value={draft.targetDate}
                          onChange={(e) =>
                            setWirdDraftItems((prev) =>
                              prev.map((it) => (it.tempId === draft.tempId ? { ...it, targetDate: e.target.value } : it))
                            )
                          }
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-mono-num"
                        />
                        {wirdDraftItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setWirdDraftItems((prev) => prev.filter((it) => it.tempId !== draft.tempId))}
                            className="text-rose-500 hover:text-rose-700 p-1 cursor-pointer"
                            title="حذف"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        placeholder={
                          draft.wirdType === 'madi'
                            ? 'الماضي المطلوب (مثال: سورة يس كاملة / من صفحة 40 إلى 45)'
                            : 'اللوح الجديد (مثال: سورة الواقعة 1-40)'
                        }
                        value={draft.contentTitle}
                        onChange={(e) =>
                          setWirdDraftItems((prev) =>
                            prev.map((it) => (it.tempId === draft.tempId ? { ...it, contentTitle: e.target.value } : it))
                          )
                        }
                        className="sm:col-span-2 rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#00A8E8] focus:outline-none"
                      />
                      <input
                        type="text"
                        placeholder="ملاحظة (اختياري)"
                        value={draft.notes}
                        onChange={(e) =>
                          setWirdDraftItems((prev) =>
                            prev.map((it) => (it.tempId === draft.tempId ? { ...it, notes: e.target.value } : it))
                          )
                        }
                        className="rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#00A8E8] focus:outline-none"
                      />
                    </div>
                  </div>
                ))}
              </div>

              <button
                type="submit"
                className="w-full sm:w-auto rounded-xl bg-emerald-700 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-800 cursor-pointer"
              >
                تأكيد وحفظ وإرسال للطالب
              </button>
            </form>

            {/* Pending Wirds awaiting Sheikh/Teacher listening & grading with Live Relative 30-Point Calculation */}
            {(() => {
              const todayCairo = data?.stats.todayCairo || new Date().toISOString().slice(0, 10);
              const { currentSessionPending, nextSessionPending, sessionTotalWirds, unlockAtByWirdId } =
                partitionStudentWirds(studentWirds, todayCairo, wirdNowMs);
              const totalSessionCount = Math.max(1, sessionTotalWirds);
              const unitPointsDisplay = roundToOneDecimal(30 / totalSessionCount);
              const selectedInputs = currentSessionPending
                .filter((w) => Boolean(sessionGrades[w.id]))
                .map((w) => ({ wirdId: w.id, grade: sessionGrades[w.id] }));
              const sessionPreview =
                selectedInputs.length > 0 ? evaluateWirdSession(selectedInputs, totalSessionCount) : null;
              const previewItemById = new Map(sessionPreview?.items.map((it) => [it.wirdId, it]) || []);
              const configuredFlawlessBonus = Math.max(
                0,
                roundToOneDecimal(Number(data?.settings?.flawless_recitation_points ?? 10))
              );
              const flawlessBonusTotal =
                !isTeacher && sessionPreview
                  ? roundToOneDecimal(
                      sessionPreview.items.reduce(
                        (sum, it) => sum + (!it.isRepeat && sessionFlawless[it.wirdId] ? configuredFlawlessBonus : 0),
                        0
                      )
                    )
                  : 0;
              const sessionPreviewTotalWithFlawless = sessionPreview
                ? roundToOneDecimal(sessionPreview.totalPoints + flawlessBonusTotal)
                : 0;

              return (
                <div className="space-y-4">
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-extrabold text-slate-900">
                          جلسة التسميع والمراجعة الحالية ({currentSessionPending.length})
                        </h4>
                        {currentSessionPending.length > 0 && (
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            نظام النقاط النسبية (30 نقطة ÷ {totalSessionCount} أوراد ={' '}
                            <strong className="font-mono-num text-emerald-700">{unitPointsDisplay} نقطة</strong> للورد الواحد)
                            · 10: كامل القيمة · 9: ثلثا القيمة · 8: ثلث القيمة · 7: 0 · إعادة / أقل من 7: خصم قيمة الورد
                          </p>
                        )}
                      </div>
                      {currentSessionPending.length > 0 && (
                        <span className="rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 font-mono-num text-xs font-extrabold text-emerald-800">
                          قيمة الورد: {unitPointsDisplay} نقطة
                        </span>
                      )}
                    </div>

                    {wirdsLoading ? (
                      <div className="text-xs text-slate-500 py-4 text-center">جاري التحميل...</div>
                    ) : currentSessionPending.length === 0 ? (
                      <div className="rounded-2xl bg-[#F8FAFC] p-4 text-center text-xs text-slate-500">
                        لا يوجد ماضي أو لوح معلق للتسميع في الجلسة الحالية. أضف من النموذج أعلاه.
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {currentSessionPending.map((w) => {
                          const selectedGrade = sessionGrades[w.id];
                          const evaluatedItem = previewItemById.get(w.id);
                          const isFlawlessSelected = !isTeacher && !evaluatedItem?.isRepeat && selectedGrade !== 'إعادة' && Boolean(sessionFlawless[w.id]);
                          const itemFinalPoints = evaluatedItem
                            ? roundToOneDecimal(evaluatedItem.points + (isFlawlessSelected ? configuredFlawlessBonus : 0))
                            : 0;

                          return (
                            <div
                              key={w.id}
                              className={`rounded-2xl border p-4 transition ${
                                selectedGrade
                                  ? selectedGrade === 'إعادة'
                                    ? 'border-amber-300 bg-amber-50/40'
                                    : 'border-emerald-300 bg-emerald-50/30'
                                  : 'border-slate-200 bg-white'
                              }`}
                            >
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="space-y-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span
                                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                        w.wird_type === 'madi'
                                          ? 'bg-emerald-50 text-emerald-800'
                                          : 'bg-sky-50 text-[#0086BA]'
                                      }`}
                                    >
                                      {w.wird_type === 'madi' ? 'ماضي' : 'لوح'}
                                    </span>
                                    <span className="font-bold text-sm text-slate-900">{w.content_title}</span>
                                    <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono-num text-[11px] font-bold text-slate-700">
                                      قيمته: {unitPointsDisplay} نقطة
                                    </span>
                                    {Boolean(w.is_repeat_carryover) && (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                                        <RotateCcw className="h-3 w-3" /> إعادة من اليوم السابق
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2">
                                    <span>
                                      الموعد: <span className="font-mono-num">{w.target_date}</span>
                                    </span>
                                    {w.notes && <span>· {w.notes}</span>}
                                    {evaluatedItem && (
                                      <span
                                        dir="ltr"
                                        className={`rounded-lg px-2 py-0.5 font-mono-num text-xs font-extrabold ${
                                          itemFinalPoints > 0
                                            ? 'bg-emerald-100 text-emerald-800'
                                            : itemFinalPoints < 0
                                            ? 'bg-rose-100 text-rose-800'
                                            : 'bg-slate-200 text-slate-700'
                                        }`}
                                      >
                                        {formatPointsSigned(itemFinalPoints)} نقطة
                                      </span>
                                    )}
                                    {isFlawlessSelected && (
                                      <span className="rounded-lg bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-900">
                                        + بدون أخطاء (+{configuredFlawlessBonus})
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5">
                                  {(['10', '9', '8', '7'] as const).map((g) => {
                                    const isActive = selectedGrade === g;
                                    return (
                                      <button
                                        key={g}
                                        type="button"
                                        onClick={() => handleToggleSessionGrade(w.id, g)}
                                        className={`rounded-lg border px-3 py-1.5 font-mono-num text-xs font-extrabold transition cursor-pointer ${
                                          isActive
                                            ? 'bg-emerald-700 border-emerald-700 text-white shadow-xs'
                                            : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-600 hover:text-white'
                                        }`}
                                      >
                                        {g}
                                      </button>
                                    );
                                  })}
                                  <button
                                    type="button"
                                    onClick={() => handleToggleSessionGrade(w.id, 'إعادة')}
                                    title="إعادة (أو أقل من 7 من 10): خصم قيمة الورد كاملة وترحيل للغد"
                                    className={`rounded-lg border px-3 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                                      selectedGrade === 'إعادة'
                                        ? 'bg-rose-600 border-rose-600 text-white shadow-xs'
                                        : 'bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-500 hover:text-white'
                                    }`}
                                  >
                                    إعادة (&lt;7)
                                  </button>
                                  {!isTeacher && (
                                    <button
                                      type="button"
                                      onClick={() => handleToggleSessionFlawless(w.id)}
                                      title={`منح مكافأة التسميع بدون أخطاء (+${configuredFlawlessBonus} نقطة من الإعدادات)`}
                                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                                        isFlawlessSelected
                                          ? 'bg-amber-500 border-amber-500 text-white shadow-xs'
                                          : 'bg-sky-50 border-sky-200 text-[#0077A8] hover:bg-amber-500 hover:border-amber-500 hover:text-white'
                                      }`}
                                    >
                                      <Sparkles className="h-3.5 w-3.5" />
                                      <span>تسميع بدون أخطاء</span>
                                      <span className="font-mono-num text-[11px]">(+{configuredFlawlessBonus})</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteWird(w.id)}
                                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                                    title="حذف"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}

                        {/* Live Session Relative Score Summary & Save Bar */}
                        <div className="rounded-2xl border-2 border-emerald-200 bg-gradient-to-l from-emerald-50/80 via-white to-sky-50/70 p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="space-y-1">
                              <div className="text-xs font-extrabold text-slate-800">
                                ملخص احتساب النقاط النسبية للجلسة ({selectedInputs.length} من{' '}
                                {currentSessionPending.length} مرصودة)
                              </div>
                              <div className="text-[11px] text-slate-600">
                                عدد الأوراد المقررة: <strong className="font-mono-num">{totalSessionCount}</strong> ·
                                قيمة الورد الواحد:{' '}
                                <strong className="font-mono-num text-emerald-800">{unitPointsDisplay} نقطة</strong>
                                {flawlessBonusTotal > 0 && (
                                  <>
                                    {' · '}مكافأة بدون أخطاء:{' '}
                                    <strong className="font-mono-num text-amber-700">+{flawlessBonusTotal} نقطة</strong>
                                  </>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-3">
                              <div className="text-left">
                                <div className="text-[11px] font-bold text-slate-500">المجموع النهائي للجلسة</div>
                                <div
                                  dir="ltr"
                                  className={`font-mono-num text-lg font-extrabold ${
                                    !sessionPreview
                                      ? 'text-slate-400'
                                      : sessionPreviewTotalWithFlawless > 0
                                      ? 'text-emerald-700'
                                      : sessionPreviewTotalWithFlawless < 0
                                      ? 'text-rose-700'
                                      : 'text-slate-700'
                                  }`}
                                >
                                  {sessionPreview ? `${formatPointsSigned(sessionPreviewTotalWithFlawless)} نقطة` : '0 نقطة'}
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={!sessionPreview || savingWirdSession}
                                onClick={handleSaveWirdSession}
                                className="max-w-full rounded-xl bg-emerald-700 px-5 py-2.5 text-xs font-extrabold text-white shadow-xs hover:bg-emerald-800 disabled:opacity-50 cursor-pointer whitespace-normal sm:whitespace-nowrap text-center"
                              >
                                {savingWirdSession ? 'جاري الحفظ...' : 'حفظ التسميع واحتساب النقاط'}
                              </button>
                            </div>
                          </div>

                          {sessionPreview && (
                            <div className="flex flex-wrap gap-1.5 border-t border-emerald-100 pt-2.5">
                              {sessionPreview.items.map((it) => {
                                const w = currentSessionPending.find((p) => p.id === it.wirdId);
                                const flOn = !isTeacher && !it.isRepeat && Boolean(sessionFlawless[it.wirdId]);
                                const itemPts = roundToOneDecimal(it.points + (flOn ? configuredFlawlessBonus : 0));
                                return (
                                  <span
                                    key={`sum_${it.wirdId}`}
                                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                                      itemPts > 0
                                        ? 'bg-emerald-100/80 text-emerald-900'
                                        : itemPts < 0
                                        ? 'bg-rose-100/80 text-rose-900'
                                        : 'bg-slate-100 text-slate-700'
                                    }`}
                                  >
                                    <span>{w?.content_title || `#${it.wirdId}`}:</span>
                                    <span>{it.isRepeat ? 'إعادة' : `${it.numericScore}/10`}</span>
                                    {flOn && <span className="text-amber-800">★ بدون أخطاء</span>}
                                    <span dir="ltr" className="font-mono-num font-extrabold">
                                      ({formatPointsSigned(itemPts)})
                                    </span>
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Next-session follow-up or carryover wirds locked until 15 hours elapse */}
                  {nextSessionPending.length > 0 && (
                    <div className="space-y-2 border-t border-slate-100 pt-3">
                      <h4 className="text-xs font-extrabold text-[#0077A8]">
                        أوراد اليوم التالي — تظهر لتعليم الدرجة بعد 15 ساعة ({nextSessionPending.length})
                      </h4>
                      <div className="space-y-1.5">
                        {nextSessionPending.map((w) => {
                          const unlockAt = unlockAtByWirdId[w.id];
                          const remainingMs = unlockAt ? Math.max(0, unlockAt - wirdNowMs) : 0;
                          return (
                            <div
                              key={w.id}
                              className="rounded-xl border border-sky-100 bg-sky-50/40 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded-full bg-white px-2 py-0.5 font-bold text-slate-700">
                                  {w.wird_type === 'madi' ? 'ماضي' : 'لوح'}
                                </span>
                                <span className="font-bold text-slate-900">{w.content_title}</span>
                                {Boolean(w.is_repeat_carryover) && (
                                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                                    إعادة تلقائية
                                  </span>
                                )}
                                <span className="font-mono-num text-slate-500">{w.target_date}</span>
                              </div>
                              <div className="flex items-center gap-2">
                                {unlockAt && (
                                  <span
                                    className="inline-flex items-center gap-1 rounded-lg bg-sky-100/80 px-2.5 py-1 text-[11px] font-bold text-[#0077A8]"
                                    title={`يتاح لتعليم الدرجة في: ${formatArabicDateTime(new Date(unlockAt).toISOString())}`}
                                  >
                                    <Hourglass className="h-3.5 w-3.5" />
                                    <span>يظهر للدرجة بعد {formatRemainingHoursMinutesAr(remainingMs)}</span>
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleDeleteWird(w.id)}
                                  className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                                  title="حذف"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Recent Graded History */}
            {studentWirds.filter((w) => w.status === 'graded').length > 0 && (
              <div className="space-y-2 border-t border-slate-100 pt-3">
                <h4 className="text-xs font-bold text-slate-500">آخر الدرجات المرصودة</h4>
                <div className="divide-y divide-slate-100 max-h-48 overflow-y-auto text-xs">
                  {studentWirds
                    .filter((w) => w.status === 'graded')
                    .slice(0, 15)
                    .map((w) => {
                      const flawlessPts = Math.max(
                        0,
                        roundToOneDecimal(Number(data?.settings?.flawless_recitation_points ?? 10))
                      );
                      return (
                        <div key={w.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-bold text-slate-700">
                              {w.wird_type === 'madi' ? 'ماضي' : 'لوح'}:
                            </span>{' '}
                            {w.content_title}
                            <span className="text-slate-400 mr-2 font-mono-num">{w.target_date}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {Boolean(w.is_flawless) ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-extrabold text-amber-900">
                                <Sparkles className="h-3 w-3" />
                                بدون أخطاء (+{w.flawless_bonus_points ?? flawlessPts})
                              </span>
                            ) : (
                              !isTeacher &&
                              w.grade !== 'إعادة' && (
                                <button
                                  type="button"
                                  disabled={flawlessLoadingId === w.id}
                                  onClick={() => void handleAwardFlawlessOnGradedWird(w.id)}
                                  className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-extrabold text-[#0077A8] hover:bg-amber-500 hover:border-amber-500 hover:text-white disabled:opacity-50 cursor-pointer transition"
                                >
                                  <Sparkles className="h-3 w-3" />
                                  {flawlessLoadingId === w.id
                                    ? 'جاري...'
                                    : `تسميع بدون أخطاء (+${flawlessPts})`}
                                </button>
                              )
                            )}
                            {w.points_awarded !== null && w.points_awarded !== undefined && (
                              <span
                                dir="ltr"
                                className={`rounded-full px-2 py-0.5 font-mono-num font-bold ${
                                  w.points_awarded > 0
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : w.points_awarded < 0
                                    ? 'bg-rose-50 text-rose-700'
                                    : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {formatPointsSigned(w.points_awarded)}
                              </span>
                            )}
                            <span
                              className={`rounded-full px-2.5 py-0.5 font-bold ${
                                w.grade === 'إعادة'
                                  ? 'bg-amber-50 text-amber-800'
                                  : 'bg-emerald-50 text-emerald-700'
                              }`}
                            >
                              {w.grade === 'إعادة' ? 'إعادة (تم التكرار تلقائياً)' : `${w.grade}/10`}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* New Notification Modal */}
      {showNotifModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleSendNotification}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">إرسال إشعار جديد</h3>
              <button type="button" onClick={() => setShowNotifModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">الفئة المستهدفة</label>
              <select
                value={notifForm.targetType}
                onChange={(e) => setNotifForm({ ...notifForm, targetType: e.target.value })}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="students">جميع الطلاب النشطين</option>
                <option value="teachers">جميع المعلمين المعتمدين</option>
                <option value="student">طالب محدد</option>
              </select>
            </div>
            {notifForm.targetType === 'student' && (
              <select
                required
                value={notifForm.studentId}
                onChange={(e) => setNotifForm({ ...notifForm, studentId: e.target.value })}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">اختر الطالب...</option>
                {(data?.students || []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} ({s.student_code})
                  </option>
                ))}
              </select>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">عنوان الإشعار</label>
              <input
                type="text"
                required
                value={notifForm.title}
                onChange={(e) => setNotifForm({ ...notifForm, title: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">نص الإشعار</label>
              <textarea
                rows={3}
                required
                value={notifForm.body}
                onChange={(e) => setNotifForm({ ...notifForm, body: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNotifModal(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
              >
                إرسال الإشعار
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Permanent Student Delete Confirmation Modal (Team Only) */}
      {isTeam && deleteStudentTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">تأكيد حذف الطالب نهائياً</h3>
                  <p className="text-xs text-rose-700 font-medium">هذا الإجراء لا يمكن التراجع عنه</p>
                </div>
              </div>
              <button
                type="button"
                disabled={deletingStudent}
                onClick={() => setDeleteStudentTarget(null)}
                className="text-slate-400 hover:text-slate-600 disabled:opacity-50"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm space-y-1">
              <div className="font-bold text-slate-900">{deleteStudentTarget.full_name}</div>
              <div className="text-xs text-slate-500 font-mono-num" dir="ltr">
                {deleteStudentTarget.student_code} · {deleteStudentTarget.username}
              </div>
            </div>

            <p className="text-xs leading-relaxed text-slate-600">
              سيتم حذف حساب الطالب نهائياً من المنصة وإلغاء كافة جلسات الدخول المسجلة له، وحذف جميع سجلات الحضور
              والتسميع والنقاط والمكافآت والمحادثات المرتبطة به بشكل كامل.
            </p>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deletingStudent}
                onClick={() => setDeleteStudentTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={deletingStudent}
                onClick={handleConfirmDeleteStudent}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white shadow-2xs hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {deletingStudent ? 'جاري الحذف النهائي...' : 'تأكيد الحذف النهائي وإلغاء الحساب'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showSwitcher && (
        <Suspense fallback={null}>
          <AccountSwitcherModal
            open={showSwitcher}
            onClose={() => setShowSwitcher(false)}
            deviceAccounts={deviceAccounts}
            currentUserId={session.kind === 'team' ? -1 : session.user?.id}
            onSwitchAccount={onSwitchAccount}
            onAddDeviceAccount={onAddDeviceAccount}
            onRemoveDeviceAccount={onRemoveDeviceAccount}
            onExitToAccountPortal={onExitToAccountPortal}
          />
        </Suspense>
      )}
      {showTourVideo && (
        <Suspense fallback={null}>
          <PlatformTourVideoModal
            open={showTourVideo}
            initialFocusRole={isTeam ? 'team' : 'sheikh_teacher'}
            onClose={() => setShowTourVideo(false)}
          />
        </Suspense>
      )}
      {khatmahModalStudent && (
        <Suspense fallback={null}>
          <KhatmahCongratsModal
            student={khatmahModalStudent}
            canAwardBadges={!isTeacher}
            onClose={() => setKhatmahModalStudent(null)}
            onSuccess={(msg) => {
              showSuccess(msg);
              void loadOverview();
            }}
          />
        </Suspense>
      )}
    </div>
  );
};
