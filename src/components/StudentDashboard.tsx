import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Award,
  Bell,
  BookOpen,
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coins,
  Crown,
  Film,
  Flame,
  Gift,
  Home,
  Image as ImageIcon,
  LifeBuoy,
  LogOut,
  MoreHorizontal,
  ShieldAlert,
  Sparkles,
  Star,
  Swords,
  Target,
  Trophy,
  UserCog,
  UserPlus,
  Users,
  X,
  Zap,
  ZoomIn,
} from 'lucide-react';
import { apiRequest, formatArabicDate, formatArabicDateTime } from '../lib/api';
import type {
  AcademyScheduleStatus,
  AuthSession,
  AuthUser,
  DeviceAccount,
  ListeningStatusColor,
  ListeningSummary,
  PointsSummary,
  PreviousChallengeSummary,
  RewardChallenge,
  StudentBadgeItem,
  StudentWird,
} from '../types';
import { PWAInstallButton } from './PWAInstallButton';
import { ChallengeCountdownBanner } from './ChallengeCountdownBanner';
import { PreviousChallengeCtaButton, PreviousChallengeWinnersView } from './PreviousChallengeWinnersView';
import { TopBarClock } from './TopBarClock';
import { SalawatBanner } from './SalawatBanner';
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
const QuranListeningPlayer = lazy(() =>
  import('./QuranListeningPlayer').then((m) => ({ default: m.QuranListeningPlayer }))
);
const BadgesShowcase = lazy(() =>
  import('./BadgesShowcase').then((m) => ({ default: m.BadgesShowcase }))
);
const BadgeUnlockPopup = lazy(() =>
  import('./BadgesShowcase').then((m) => ({ default: m.BadgeUnlockPopup }))
);
const PeerChallengeArena = lazy(() =>
  import('./PeerChallengeArena').then((m) => ({ default: m.PeerChallengeArena }))
);

interface StudentDashboardProps {
  session: AuthSession;
  deviceAccounts: DeviceAccount[];
  deviceCreds: { deviceProfileId: string; deviceSecret: string } | null;
  groups: Array<{ id: number; name: string; schedule_days: string }>;
  realtimeTick: number;
  onSwitchAccount: (studentId: number) => Promise<void>;
  onAddDeviceAccount: (username: string, password: string, role?: 'student' | 'teacher' | 'sheikh' | 'team') => Promise<void>;
  onRemoveDeviceAccount: (studentId: number) => Promise<void>;
  onUpdateUser?: (user: AuthUser) => void;
  onEndImpersonation?: () => Promise<void>;
  onExitToAccountPortal?: () => Promise<void>;
  onLogout: () => Promise<void>;
}

type StudentTab =
  | 'overview'
  | 'challenges'
  | 'leaderboard'
  | 'community'
  | 'memorization'
  | 'points'
  | 'rewards'
  | 'support'
  | 'ai'
  | 'notifications'
  | 'profile';

const VALID_STUDENT_TABS = new Set<StudentTab>([
  'overview',
  'challenges',
  'leaderboard',
  'community',
  'memorization',
  'points',
  'rewards',
  'support',
  'ai',
  'notifications',
  'profile',
]);

interface StudentDashboardPayload {
  student: {
    id: number;
    student_code: string;
    full_name: string;
    phone: string;
    mother_phone?: string | null;
    username: string;
    status: string;
    age: number;
    memorization_level: string;
    is_khatem?: number;
    group_id?: number | null;
    group_name: string | null;
    schedule_days: string | null;
    teacher_name: string | null;
    telegram_chat_id?: string | null;
    telegram_username?: string | null;
    telegram_linked_at?: string | null;
    current_streak?: number;
    best_streak?: number;
    listening_blue_streak?: number;
    perfect_recitation_streak?: number;
  };
  academyName?: string;
  telegram?: {
    configured: boolean;
    enabled: boolean;
    botUsername: string | null;
    botLink: string | null;
    connectUrl: string | null;
    personalConnectUrl?: string | null;
    groupChatId?: string | null;
    groupInviteUrl?: string | null;
  };
  aiEnabled?: boolean;
  scheduleStatus?: AcademyScheduleStatus;
  points: PointsSummary;
  memorization: Array<{
    id: number;
    surah_name: string;
    ayah_from: number;
    ayah_to: number;
    pages_count: number;
    grade: string;
    score: number;
    repetition_count: number;
    notes: string;
    recorded_date: string;
    recorded_by_label: string;
  }>;
  wirds?: StudentWird[];
  listeningSummary?: ListeningSummary;
  defaultReciterId?: string;
  requiredLawhListens?: number;
  badges?: StudentBadgeItem[];
  attendance: Array<{
    id: number;
    attendance_date: string;
    status: 'present' | 'absent' | 'excused';
    is_late?: number;
    reason: string | null;
    recorded_by_label: string;
    is_auto: number;
  }>;
  assignments: Array<{
    id: number;
    title: string;
    surah_range: string;
    due_date: string;
    status: string;
    created_by_label: string;
  }>;
  rewardsChallengeEndAt?: string | null;
  activeChallenge?: RewardChallenge | null;
  previousChallenges?: PreviousChallengeSummary[];
  rewards: Array<{
    id: number;
    challenge_id?: number | null;
    title: string;
    description: string;
    image_url?: string | null;
    images?: string[];
    points_cost: number;
    stock: number;
    max_chances_per_student?: number;
    total_chances_limit?: number | null;
    my_chances_used?: number;
    my_chances_remaining?: number;
    total_claims_count?: number;
    claimers?: Array<{
      studentId: number;
      studentName: string;
      isSelf: boolean;
      chancesCount: number;
      lastClaimedAt: string;
    }>;
    winners?: Array<{
      studentId: number;
      studentName: string;
      studentCode: string | null;
      groupName?: string | null;
      isSelf?: boolean;
      chancesCount: number;
      totalPoolChances: number;
      drawnBy: string;
      drawnAt: string;
    }>;
  }>;
  rewardRequests: Array<{
    id: number;
    reward_title: string;
    points_cost: number;
    status: string;
    admin_note: string | null;
    created_at: string;
  }>;
  notifications: Array<{
    id: number;
    title: string;
    body: string;
    type: string;
    is_read: number;
    created_at: string;
  }>;
}

const CATEGORY_LABELS: Record<string, string> = {
  memorization: 'نقاط الحفظ',
  repetition_deduction: 'خصم التكرار والإعادة',
  absence_deduction: 'خصم الغياب (-20)',
  reward: 'مكافآت إضافية',
  admin_adjustment: 'تعديلات إدارية',
  reversal: 'معاملة عكسية (استرداد)',
};

export const StudentDashboard: React.FC<StudentDashboardProps> = ({
  session,
  deviceAccounts,
  groups,
  realtimeTick,
  onSwitchAccount,
  onAddDeviceAccount,
  onRemoveDeviceAccount,
  onUpdateUser,
  onEndImpersonation,
  onExitToAccountPortal,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useState<StudentTab>('overview');
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [data, setData] = useState<StudentDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Passwordless Self-Profile Edit State
  const [profilePhoneError, setProfilePhoneError] = useState<string | null>(null);
  const [profileMotherPhoneError, setProfileMotherPhoneError] = useState<string | null>(null);
  const [profileForm, setProfileForm] = useState({
    fullName: '',
    phone: '',
    motherPhone: '',
    username: '',
    age: '12',
    isKhatem: false,
    groupId: '',
  });
  const [savingProfile, setSavingProfile] = useState(false);

  // Account Switcher & Rewards Interactive State
  const [showSwitcher, setShowSwitcher] = useState(false);
  const [showTourVideo, setShowTourVideo] = useState(false);
  const [claimingRewardId, setClaimingRewardId] = useState<number | null>(null);
  const [cardImageIdx, setCardImageIdx] = useState<Record<number, number>>({});
  const [rewardGalleryModal, setRewardGalleryModal] = useState<{
    title: string;
    images: string[];
    index: number;
  } | null>(null);
  const [showPreviousChallengePage, setShowPreviousChallengePage] = useState(false);
  const dashboardInFlightRef = useRef<Promise<void> | null>(null);
  const pillsScrollRef = useRef<HTMLDivElement | null>(null);
  const [liveDataVersion, setLiveDataVersion] = useState(0);
  const [liveUnreadNotifs, setLiveUnreadNotifs] = useState(0);
  const [dismissedBadgePopup, setDismissedBadgePopup] = useState(false);

  const unseenUnlockedBadges =
    !dismissedBadgePopup && data?.badges
      ? data.badges.filter((b) => b.unlocked && !b.isSeen)
      : [];

  const handleCloseBadgePopup = async () => {
    setDismissedBadgePopup(true);
    try {
      await apiRequest('/api/student/badges/mark-seen', { method: 'POST' });
      setData((prev) =>
        prev
          ? {
              ...prev,
              badges: (prev.badges || []).map((b) => ({ ...b, isSeen: true })),
            }
          : prev
      );
    } catch {
      // ignore non-fatal ack error
    }
  };

  const scrollTopPills = (direction: 'right' | 'left') => {
    const el = pillsScrollRef.current;
    if (!el) return;
    const offset = direction === 'right' ? 220 : -220;
    el.scrollBy({ left: offset, behavior: 'smooth' });
  };

  const activeStudentCacheKey = `dar_std_dash_v1_${session.impersonation?.studentId || session.user?.id || 0}`;

  const loadDashboard = useCallback(async () => {
    if (dashboardInFlightRef.current) {
      return dashboardInFlightRef.current;
    }
    setError(null);
    const promise = (async () => {
      try {
        const payload = await apiRequest<StudentDashboardPayload>('/api/student/dashboard');
        setData(payload);
        setLiveDataVersion((v) => v + 1);
        try {
          const serialized = JSON.stringify(payload);
          if (serialized.length <= 450_000) {
            sessionStorage.setItem(activeStudentCacheKey, serialized);
          }
        } catch {
          // Ignore storage quota errors
        }
        setProfileForm({
          fullName: payload.student.full_name || '',
          phone: payload.student.phone || '',
          motherPhone: payload.student.mother_phone || '',
          username: payload.student.username || '',
          age: String(payload.student.age || 12),
          isKhatem: Boolean(payload.student.is_khatem),
          groupId: payload.student.group_id ? String(payload.student.group_id) : '',
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات الطالب.');
      } finally {
        setLoading(false);
        dashboardInFlightRef.current = null;
      }
    })();
    dashboardInFlightRef.current = promise;
    return promise;
  }, [activeStudentCacheKey]);

  const liveCast = useLiveCast({
    accountKey: session.impersonation?.studentId
      ? `team_imp_${session.impersonation.studentId}`
      : `user_${session.user?.id || 0}`,
    activeTab,
    dataVersion: liveDataVersion,
    updatedData: data
      ? {
          totalPoints: data.points?.balance ?? 0,
          leaderboardPoints: data.points?.leaderboardBalance ?? 0,
          wirdsCount: data.wirds?.length ?? 0,
        }
      : null,
    onRemoteTab: useCallback((remoteTab: string) => {
      if (VALID_STUDENT_TABS.has(remoteTab as StudentTab)) {
        setActiveTab(remoteTab as StudentTab);
        setMoreSheetOpen(false);
      }
    }, []),
    onRemoteDataUpdate: useCallback(() => {
      void loadDashboard();
    }, [loadDashboard]),
  });

  // Clear isolated student data immediately when active user changes, hydrate cached user-scoped frame if present!
  useEffect(() => {
    let hydrated: StudentDashboardPayload | null = null;
    try {
      const raw = sessionStorage.getItem(activeStudentCacheKey);
      if (raw) {
        hydrated = JSON.parse(raw) as StudentDashboardPayload;
      }
    } catch {
      hydrated = null;
    }

    if (hydrated && hydrated.student) {
      setData(hydrated);
      setLoading(false);
      setProfileForm({
        fullName: hydrated.student.full_name || '',
        phone: hydrated.student.phone || '',
        motherPhone: hydrated.student.mother_phone || '',
        username: hydrated.student.username || '',
        age: String(hydrated.student.age || 12),
        isKhatem: Boolean(hydrated.student.is_khatem),
        groupId: hydrated.student.group_id ? String(hydrated.student.group_id) : '',
      });
    } else {
      setData(null);
      setLoading(true);
    }
    loadDashboard();
  }, [session.user?.id, session.impersonation?.studentId, activeStudentCacheKey, loadDashboard]);

  useEffect(() => {
    loadDashboard();
  }, [realtimeTick, loadDashboard]);

  // Auto-open the AI platform walkthrough video on the student's very first entry only
  useEffect(() => {
    if (session.impersonation || !session.user?.id || session.user.role !== 'student') {
      return;
    }
    const storageKey = `dar_alquran_student_intro_tour_seen_v1_${session.user.id}`;
    try {
      if (!localStorage.getItem(storageKey)) {
        localStorage.setItem(storageKey, '1');
        setShowTourVideo(true);
      }
    } catch {
      // Ignore storage restrictions
    }
  }, [session.impersonation, session.user?.id, session.user?.role]);

  const handleRequestReward = async (rewardId: number) => {
    setClaimingRewardId(rewardId);
    try {
      const res = await apiRequest<{ ok: boolean; myChancesUsed?: number; maxChances?: number }>(
        '/api/student/reward-requests',
        {
          method: 'POST',
          body: JSON.stringify({ rewardId }),
        }
      );
      setToast(
        `تم استخدام الفرصة بنجاح ودخولك السحب العشوائي (${res.myChancesUsed || 1}/${res.maxChances || 3})!`
      );
      await loadDashboard();
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'تعذر استخدام الفرصة.');
    } finally {
      setClaimingRewardId(null);
    }
  };

  const handleMarkNotificationsRead = async () => {
    await apiRequest('/api/admin/notifications/read-all', { method: 'POST' }).catch(() => undefined);
    await loadDashboard();
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedPhone = formatParentPhoneInput(profileForm.phone);
    if (!isValidEgyptianMobile(normalizedPhone)) {
      setProfilePhoneError(PARENT_PHONE_ERROR_MESSAGE);
      setToast(PARENT_PHONE_ERROR_MESSAGE);
      return;
    }
    setProfilePhoneError(null);
    const normalizedMotherPhone = formatParentPhoneInput(profileForm.motherPhone);
    if (normalizedMotherPhone && !isValidEgyptianMobile(normalizedMotherPhone)) {
      setProfileMotherPhoneError(PARENT_PHONE_ERROR_MESSAGE);
      setToast('رقم هاتف الأم غير صحيح، يجب إدخال رقم موبايل مصري مكون من 11 رقماً ويبدأ بـ 01');
      return;
    }
    setProfileMotherPhoneError(null);
    setSavingProfile(true);
    try {
      const res = await apiRequest<{ ok: boolean; user: AuthUser }>('/api/account/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: profileForm.fullName,
          phone: normalizedPhone,
          motherPhone: normalizedMotherPhone,
          username: profileForm.username,
          age: Number(profileForm.age) || 12,
          isKhatem: profileForm.isKhatem,
          groupId: profileForm.groupId ? Number(profileForm.groupId) : null,
        }),
      });
      if (onUpdateUser && res.user) {
        onUpdateUser(res.user);
      }
      setToast(
        isImpersonated
          ? 'تم تحديث بيانات حساب الطالب بنجاح.'
          : 'تم تحديث بيانات حسابك بنجاح دون الحاجة لكلمة مرور.'
      );
      await loadDashboard();
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'تعذر تحديث الحساب.');
    } finally {
      setSavingProfile(false);
    }
  };

  const isImpersonated = Boolean(session.impersonation);
  const unreadNotifs = Math.max(
    liveUnreadNotifs,
    data?.notifications.filter((n) => !n.is_read).length || 0
  );
  const pendingWirds = (data?.wirds || []).filter((w) => w.status === 'pending');

  const navItems: Array<{
    id: StudentTab;
    label: string;
    icon: React.ReactNode;
    pillBadgeBg: string;
  }> = [
    {
      id: 'overview',
      label: 'لوحة الطالب',
      icon: <BookOpen className="h-4 w-4" />,
      pillBadgeBg: 'bg-sky-100 text-[#0086BA]',
    },
    {
      id: 'leaderboard',
      label: 'لوحة الشرف والترتيب',
      icon: <Trophy className="h-4 w-4" />,
      pillBadgeBg: 'bg-amber-100 text-amber-700',
    },
    {
      id: 'challenges',
      label: 'تحدي الصحاب والإخوة',
      icon: <Swords className="h-4 w-4" />,
      pillBadgeBg: 'bg-indigo-100 text-indigo-700',
    },
    {
      id: 'community',
      label: 'جروب المنصة',
      icon: <Users className="h-4 w-4" />,
      pillBadgeBg: 'bg-emerald-100 text-emerald-700',
    },
    {
      id: 'memorization',
      label: `الماضي واللوح${pendingWirds.length ? ` (${pendingWirds.length})` : ''}`,
      icon: <CalendarCheck className="h-4 w-4" />,
      pillBadgeBg: 'bg-pink-100 text-[#A63A79]',
    },
    {
      id: 'points',
      label: 'النقاط والحضور',
      icon: <Award className="h-4 w-4" />,
      pillBadgeBg: 'bg-indigo-100 text-indigo-700',
    },
    {
      id: 'rewards',
      label: 'المكافآت',
      icon: <Gift className="h-4 w-4" />,
      pillBadgeBg: 'bg-lime-100 text-lime-700',
    },
    {
      id: 'support',
      label: 'تواصل مع دعم المنصة',
      icon: <LifeBuoy className="h-4 w-4" />,
      pillBadgeBg: 'bg-teal-100 text-teal-700',
    },
    {
      id: 'ai',
      label: 'المساعد الذكي للتحفيظ',
      icon: <Sparkles className="h-4 w-4" />,
      pillBadgeBg: 'bg-violet-100 text-violet-700',
    },
    {
      id: 'notifications',
      label: `الإشعارات${unreadNotifs ? ` (${unreadNotifs})` : ''}`,
      icon: <Bell className="h-4 w-4" />,
      pillBadgeBg: 'bg-orange-100 text-orange-700',
    },
    {
      id: 'profile',
      label: 'حسابي',
      icon: <UserCog className="h-4 w-4" />,
      pillBadgeBg: 'bg-slate-100 text-slate-700',
    },
  ];

  const presentCount = data?.attendance.filter((a) => a.status === 'present').length ?? 0;
  const totalPagesRead = data?.memorization.reduce((acc, m) => acc + (Number(m.pages_count) || 0), 0) ?? 0;
  const activeTabLabel = navItems.find((n) => n.id === activeTab)?.label || 'لوحة الطالب';
  const studentDisplayName = data?.student?.full_name || session.label || 'طالب';
  const studentFirstName = studentDisplayName.trim().split(/\s+/)[0] || studentDisplayName;
  const studentInitial = studentFirstName.charAt(0) || 'ط';
  const isMoreTabActive =
    activeTab === 'memorization' ||
    activeTab === 'community' ||
    activeTab === 'points' ||
    activeTab === 'support' ||
    activeTab === 'notifications' ||
    activeTab === 'profile';

  const floatingPiP = useFloatingPiP({
    academyName: data?.academyName || 'منصة الشيخ عمارة السعدني رحمه الله',
    userName: data?.student?.full_name || session.label,
    tabLabel: activeTabLabel,
    summaryText: `رصيد النقاط: ${data?.points?.balance ?? 0} · الأوراد المطلوبة: ${pendingWirds.length} · الحضور: ${presentCount}`,
    syncEnabled: liveCast.enabled,
  });

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden calm-ambient-bg text-slate-800 flex flex-col">
      {/* Administrative Impersonation Banner */}
      {isImpersonated && session.impersonation && (
        <div className="bg-amber-900 text-amber-50 px-4 py-2.5">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 text-xs sm:text-sm">
            <div className="flex items-center gap-2 font-medium">
              <ShieldAlert className="h-4 w-4 text-amber-300 shrink-0" />
              <span>
                وضع المعاينة الإدارية (فريق التطوير) لحساب الطالب:{' '}
                <strong>{session.impersonation.studentName}</strong> — جميع العمليات موثقة في سجل التدقيق.
              </span>
            </div>
            {onEndImpersonation && (
              <button
                type="button"
                onClick={onEndImpersonation}
                className="rounded-xl bg-white px-3 py-1 text-xs font-bold text-amber-950 hover:bg-amber-100 cursor-pointer"
              >
                إنهاء المعاينة والعودة للوحة الفريق
              </button>
            )}
          </div>
        </div>
      )}

      {/* Mobile Compact Sticky Top Header (Single Uncrowded Row) */}
      <header className="sticky top-0 z-30 w-full max-w-full border-b border-slate-100/90 bg-white/95 backdrop-blur-md lg:hidden">
        <div className="flex h-15 items-center justify-between gap-2 px-3.5">
          {/* Student Avatar + First Name */}
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className="flex min-w-0 items-center gap-2.5 text-right active:scale-95 transition cursor-pointer"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#00A8E8] to-[#0077A8] font-display text-base font-extrabold text-white shadow-sm ring-2 ring-sky-100">
              {studentInitial}
            </div>
            <div className="min-w-0">
              <div className="font-display text-sm font-extrabold text-slate-900 truncate leading-tight">
                {studentFirstName}
              </div>
              <div className="text-[10px] font-semibold text-slate-400 truncate leading-tight">
                {data?.student?.group_name || 'بطل المكتب'}
              </div>
            </div>
          </button>

          {/* Right Action Cluster: Points Pill + Notification Bell */}
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('points')}
              className="inline-flex h-9 items-center gap-1 rounded-full border border-amber-200/90 bg-gradient-to-l from-amber-50 to-yellow-50 px-3 font-mono-num text-xs font-extrabold text-amber-800 shadow-2xs active:scale-95 transition cursor-pointer"
              dir="ltr"
              aria-label="رصيد النقاط"
            >
              <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500 shrink-0" />
              <span>{data?.points?.leaderboardBalance ?? data?.points?.balance ?? 0}</span>
            </button>

            <NotificationCenter
              compact
              realtimeTick={realtimeTick}
              onUnreadCountChange={setLiveUnreadNotifs}
              onNavigate={(link) => {
                if (link === 'support') setActiveTab('support');
                else if (link === 'community') setActiveTab('community');
                else if (link === 'rewards') setActiveTab('rewards');
                else setActiveTab('notifications');
              }}
            />
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-[1440px] min-w-0 flex-1 flex-col lg:flex-row">
        {/* Desktop Right Calm White Sidebar (Hidden on Mobile < 1024px) */}
        <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:border-l lg:border-slate-100 lg:bg-white/95 lg:p-5 lg:sticky lg:top-0 lg:h-screen">
          <div className="flex items-center justify-between pb-5 border-b border-slate-100">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full border border-emerald-200 bg-emerald-50 shadow-xs">
                <img
                  src="/assets/aistudio/image_6d330e7c.png"
                  alt="الشيخ محمد عمارة السعدني"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover object-top"
                />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-slate-900 leading-snug">
                  {data?.academyName || 'منصة الشيخ عمارة السعدني رحمه الله'}
                </div>
                <div className="text-[11px] text-slate-400 truncate mt-0.5">
                  {data?.student ? data.student.student_code : 'حساب الطالب'}
                </div>
              </div>
            </div>
          </div>

          <nav className="mt-5 flex-1 space-y-1.5 overflow-y-auto">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`el-btn-press flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-bold transition-all cursor-pointer ${
                    isActive
                      ? 'bg-gradient-to-l from-[#00A8E8] to-[#0086BA] text-white shadow-[0_8px_18px_-4px_rgba(0,168,232,0.45)]'
                      : 'text-slate-600 hover:bg-sky-50/70 hover:text-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <span className={isActive ? 'text-white' : 'text-[#00A8E8]'}>{item.icon}</span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {isActive && <ArrowLeft className="h-4 w-4 shrink-0" />}
                </button>
              );
            })}
          </nav>

          {/* Bottom Sidebar Actions (matching reference screenshot) */}
          <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-4">
            <div className="flex justify-center">
              <PWAInstallButton />
            </div>

            {!isImpersonated && (
              <>
                <button
                  type="button"
                  onClick={() => {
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
                      void onExitToAccountPortal();
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100 whitespace-nowrap cursor-pointer"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    إضافة حساب آخر
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => setShowTourVideo(true)}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-sky-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-sky-700 whitespace-nowrap cursor-pointer"
            >
              <Film className="h-3.5 w-3.5" />
              فيديو شرح المنصة (AI)
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('support')}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 cursor-pointer"
            >
              <LifeBuoy className="h-3.5 w-3.5 text-emerald-600" />
              تواصل معنا
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="flex w-full items-center justify-center gap-2 rounded-xl py-2 text-xs font-bold text-[#EF233C] transition hover:bg-rose-50 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              تسجيل الخروج
            </button>
          </div>
        </aside>

        {/* Center Main Workspace */}
        <main className="flex-1 min-w-0 w-full max-w-full overflow-x-hidden p-3 pb-28 sm:p-6 sm:pb-28 lg:p-7 lg:pb-7 space-y-4 sm:space-y-5">
          {/* Desktop Slim Top Bar with Clock, Live Cast & Date */}
          <div className="hidden lg:flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-100 bg-white/85 px-4 py-2.5 shadow-[0_4px_18px_-8px_rgba(15,23,42,0.06)]">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
              <span>أهلاً بك،</span>
              <span className="font-extrabold text-slate-900">{data?.student?.full_name || session.label}</span>
              {data?.student?.group_name && (
                <span className="text-[11px] font-semibold text-slate-500">· {data.student.group_name}</span>
              )}
            </div>
            <div className="flex items-center gap-2.5">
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
              <NotificationCenter
                realtimeTick={realtimeTick}
                onUnreadCountChange={setLiveUnreadNotifs}
                onNavigate={(link) => {
                  if (link === 'support') setActiveTab('support');
                  else if (link === 'community') setActiveTab('community');
                  else if (link === 'rewards') setActiveTab('rewards');
                  else setActiveTab('notifications');
                }}
              />
              <TopBarClock />
            </div>
          </div>

          {/* Rotating Salawat Reminder on Every Platform Open */}
          <SalawatBanner />

          {/* Top Pill Filters with Circular Arrows (Desktop Only — Mobile Uses Fixed Bottom Bar) */}
          <div className="hidden lg:flex w-full max-w-full min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => scrollTopPills('right')}
              aria-label="التمرير لليمين"
              className="el-btn-press hidden sm:flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#00A8E8] shadow-[0_4px_14px_rgba(15,23,42,0.06)] border border-slate-100 hover:bg-sky-50 cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>

            <div
              ref={pillsScrollRef}
              data-sync-tab-bar="true"
              className="no-scrollbar flex flex-1 min-w-0 max-w-full items-center gap-2 overflow-x-auto py-1"
            >
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`el-btn-press inline-flex items-center gap-2 rounded-full pl-4 pr-2.5 py-2 text-xs font-extrabold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                      active
                        ? 'bg-gradient-to-l from-[#00A8E8] to-[#0086BA] text-white shadow-[0_8px_20px_-6px_rgba(0,168,232,0.52)]'
                        : 'bg-white text-slate-700 border border-white shadow-[0_3px_12px_rgba(15,23,42,0.05)] hover:bg-sky-50/70'
                    }`}
                  >
                    <span
                      className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors ${
                        active ? 'bg-white/20 text-white' : item.pillBadgeBg
                      }`}
                    >
                      {item.icon}
                    </span>
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => scrollTopPills('left')}
              aria-label="التمرير لليسار"
              className="el-btn-press hidden sm:flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#00A8E8] shadow-[0_4px_14px_rgba(15,23,42,0.06)] border border-slate-100 hover:bg-sky-50 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>

          {toast && (
            <div className="flex items-center justify-between rounded-2xl border border-emerald-100 bg-emerald-50/90 px-4 py-3 text-xs font-semibold text-emerald-900">
              <span>{toast}</span>
              <button type="button" onClick={() => setToast(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          {error && (
            <div className="rounded-2xl border border-rose-100 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}

          {loading || !data ? (
            <div className="rounded-3xl bg-white p-10 text-center text-sm text-slate-500 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.05)]">
              جاري تحميل لوحة الطالب...
            </div>
          ) : (
            <div key={activeTab} className="animate-fade-slide-up w-full max-w-full min-w-0 space-y-5">
              {/* OVERVIEW */}
              {activeTab === 'overview' && (
                <div className="space-y-5">
                  {data.scheduleStatus?.isHolidayToday && (
                    <div className="rounded-3xl border border-amber-200 bg-gradient-to-l from-amber-50/90 to-white px-5 py-4 shadow-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="text-sm font-extrabold text-amber-950">
                            {data.scheduleStatus.reasonText ||
                              `اليوم (${data.scheduleStatus.dayNameAr}) إجازة — لا يوجد تسميع اليوم`}
                          </div>
                          {data.scheduleStatus.weeklyOffDayNames.length > 0 && (
                            <div className="text-xs font-medium text-amber-800">
                              أيام الإجازة الأسبوعية المعتمدة:{' '}
                              <strong>{data.scheduleStatus.weeklyOffDayNames.join('، ')}</strong>
                            </div>
                          )}
                        </div>
                        <span className="rounded-xl bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-900">
                          لا يوجد تسميع اليوم
                        </span>
                      </div>
                    </div>
                  )}

                  {/* El-Khetta Horizontal Milestone Card 1: Memorization & Group */}
                  {(() => {
                    const memPct = Math.min(100, Math.max(12, data.memorization.length * 12));
                    const attPct = Math.min(100, Math.max(10, presentCount * 10));
                    const studentStreak = Number(data.student.current_streak || 0);
                    const unlockedBadgesCount = (data.badges || []).filter((b) => b.unlocked).length;
                    const listenSum = data.listeningSummary;
                    const listenDotClass =
                      listenSum?.status === 'blue'
                        ? 'bg-blue-500'
                        : listenSum?.status === 'green'
                        ? 'bg-emerald-500'
                        : 'bg-rose-500';
                    return (
                      <>
                        {/* Consistency Streak Flame & Badges Strip */}
                        <div className="flex flex-wrap items-center gap-2">
                          {studentStreak > 0 && (
                            <div className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-gradient-to-l from-orange-50 via-amber-50 to-white px-3.5 py-1.5 text-xs font-extrabold text-orange-800 shadow-xs">
                              <span className="animate-bounce-gentle text-sm">🔥</span>
                              <span>ملتزم منذ</span>
                              <span className="font-mono-num text-sm text-orange-600">{studentStreak}</span>
                              <span>{studentStreak === 1 ? 'حلقة' : studentStreak === 2 ? 'حلقتين' : 'حلقات'}</span>
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => setActiveTab('profile')}
                            className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50/80 px-3.5 py-1.5 text-xs font-extrabold text-amber-900 hover:bg-amber-100 transition cursor-pointer"
                          >
                            <Award className="h-3.5 w-3.5 text-amber-600" />
                            <span>خزانة الأوسمة ({unlockedBadgesCount}/{(data.badges || []).length || 5})</span>
                          </button>
                          {listenSum && listenSum.pendingWirdsCount > 0 && (
                            <button
                              type="button"
                              onClick={() => setActiveTab('memorization')}
                              className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50/90 px-3.5 py-1.5 text-xs font-extrabold text-sky-900 hover:bg-sky-100 transition cursor-pointer"
                            >
                              <span className={`h-2.5 w-2.5 rounded-full ${listenDotClass}`} />
                              <span>استماع الورد: {listenSum.completedListens}/{listenSum.requiredListens}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setActiveTab('challenges')}
                            className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50/90 px-3.5 py-1.5 text-xs font-extrabold text-indigo-900 hover:bg-indigo-100 transition cursor-pointer"
                          >
                            <Swords className="h-3.5 w-3.5 text-indigo-600" />
                            <span>تحدي الصحاب والإخوة ⚔️</span>
                          </button>
                        </div>
                        {/* Mobile-First 2x2 Compact Stat Cards Grid */}
                        <div className="grid grid-cols-2 gap-2.5 lg:hidden">
                          <button
                            type="button"
                            onClick={() => setActiveTab('leaderboard')}
                            className="flex items-center justify-between gap-2 rounded-2xl border border-amber-100 bg-gradient-to-l from-amber-50/90 to-white p-3.5 text-right shadow-[0_6px_18px_-10px_rgba(245,158,11,0.28)] active:scale-95 transition cursor-pointer min-h-[72px]"
                          >
                            <div className="min-w-0">
                              <div className="font-mono-num text-xl font-extrabold text-amber-600 leading-none">
                                {data.points.leaderboardBalance ?? data.points.balance}
                              </div>
                              <div className="mt-1 text-[11px] font-bold text-slate-600 truncate">نقاط الليدر بورد</div>
                            </div>
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-600">
                              <Trophy className="h-5 w-5" />
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => setActiveTab('rewards')}
                            className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-100 bg-gradient-to-l from-emerald-50/90 to-white p-3.5 text-right shadow-[0_6px_18px_-10px_rgba(16,185,129,0.25)] active:scale-95 transition cursor-pointer min-h-[72px]"
                          >
                            <div className="min-w-0">
                              <div className="font-mono-num text-xl font-extrabold text-emerald-600 leading-none">
                                {data.points.availableRewardsBalance ?? data.points.rewardsBalance ?? data.points.balance}
                              </div>
                              <div className="mt-1 text-[11px] font-bold text-slate-600 truncate">نقاط الجوائز</div>
                            </div>
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-600">
                              <Gift className="h-5 w-5" />
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => setActiveTab('points')}
                            className="flex items-center justify-between gap-2 rounded-2xl border border-orange-100 bg-gradient-to-l from-orange-50/90 to-white p-3.5 text-right shadow-[0_6px_18px_-10px_rgba(249,115,22,0.24)] active:scale-95 transition cursor-pointer min-h-[72px]"
                          >
                            <div className="min-w-0">
                              <div className="font-mono-num text-xl font-extrabold text-orange-600 leading-none">
                                {presentCount}
                              </div>
                              <div className="mt-1 text-[11px] font-bold text-slate-600 truncate">أيام الحضور</div>
                            </div>
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-orange-600">
                              <Flame className="h-5 w-5" />
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => setActiveTab('memorization')}
                            className="flex items-center justify-between gap-2 rounded-2xl border border-sky-100 bg-gradient-to-l from-sky-50/90 to-white p-3.5 text-right shadow-[0_6px_18px_-10px_rgba(0,168,232,0.24)] active:scale-95 transition cursor-pointer min-h-[72px]"
                          >
                            <div className="min-w-0">
                              <div className="font-display text-sm font-extrabold text-sky-700 leading-tight truncate">
                                {data.student.is_khatem ? 'خاتم للقرآن' : `${totalPagesRead} وجه`}
                              </div>
                              <div className="mt-1 text-[11px] font-bold text-slate-600 truncate">المستوى / الحفظ</div>
                            </div>
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-[#0086BA]">
                              <BookOpen className="h-5 w-5" />
                            </div>
                          </button>
                        </div>

                        {/* Kid-Friendly Playful Quick Action Cards */}
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
                          {[
                            {
                              id: 'rewards' as StudentTab,
                              title: 'كتالوج المكافآت',
                              sub: 'تحدي الهدايا',
                              gradient: 'from-amber-400 to-orange-500',
                              icon: <Gift className="h-6 w-6 animate-wiggle" />,
                            },
                            {
                              id: 'memorization' as StudentTab,
                              title: 'الماضي واللوح',
                              sub: pendingWirds.length ? `${pendingWirds.length} ورد منتظر` : 'راجع وردك الآن',
                              gradient: 'from-pink-500 to-rose-500',
                              icon: <BookOpen className="h-6 w-6 animate-bounce-gentle" />,
                            },
                            {
                              id: 'ai' as StudentTab,
                              title: 'المساعد الذكي',
                              sub: 'اسأل واستمع لتلاوة',
                              gradient: 'from-violet-500 to-purple-600',
                              icon: <Sparkles className="h-6 w-6 animate-float-slow" />,
                            },
                            {
                              id: 'leaderboard' as StudentTab,
                              title: 'لوحة الشرف',
                              sub: 'نافس أبطال المكتب',
                              gradient: 'from-yellow-400 to-amber-500',
                              icon: <Trophy className="h-6 w-6 animate-bounce-gentle" />,
                            },
                            {
                              id: 'community' as StudentTab,
                              title: 'جروب المنصة',
                              sub: 'تواصل مع أصدقائك',
                              gradient: 'from-emerald-500 to-teal-500',
                              icon: <Users className="h-6 w-6" />,
                            },
                            {
                              id: 'support' as StudentTab,
                              title: 'فريق الدعم',
                              sub: 'نحن هنا لمساعدتك',
                              gradient: 'from-sky-500 to-cyan-500',
                              icon: <LifeBuoy className="h-6 w-6" />,
                            },
                          ].map((card) => (
                            <button
                              key={card.id}
                              type="button"
                              onClick={() => setActiveTab(card.id)}
                              className={`el-btn-press el-card-hover group flex min-h-[104px] sm:min-h-[116px] flex-col items-center justify-center gap-2 rounded-3xl bg-gradient-to-br ${card.gradient} p-3.5 sm:p-4 text-center text-white shadow-[0_12px_24px_-10px_rgba(15,23,42,0.22)] active:scale-95 transition cursor-pointer`}
                            >
                              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/25 backdrop-blur-xs">
                                {card.icon}
                              </div>
                              <div>
                                <div className="text-sm font-extrabold leading-tight font-display">
                                  {card.title}
                                </div>
                                <div className="mt-0.5 text-[11px] font-semibold text-white/90">
                                  {card.sub}
                                </div>
                              </div>
                            </button>
                          ))}
                        </div>

                        <div className="animate-fade-slide-up el-stagger-1 el-card-hover rounded-[24px] border border-slate-100/90 border-r-4 border-r-[#A63A79] bg-white p-5 sm:p-6 shadow-[0_10px_32px_-12px_rgba(15,23,42,0.07)]">
                          <div className="flex flex-wrap items-center justify-between gap-4">
                            <div className="flex items-center gap-3.5 min-w-0">
                              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#A63A79] to-[#D946EF] text-white shadow-[0_8px_18px_-6px_rgba(166,58,121,0.5)]">
                                <BookOpen className="h-7 w-7 animate-float-slow" />
                              </div>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2.5">
                                  <h1 className="text-base sm:text-lg font-extrabold text-slate-900">
                                    {data.student.group_name || 'متابعة الحفظ والتسميع'}
                                  </h1>
                                  <span className="text-slate-300">|</span>
                                  <div className="inline-flex items-center gap-2">
                                    <div className="h-8 w-8 shrink-0 overflow-hidden rounded-full ring-2 ring-[#A63A79]/35 bg-sky-50">
                                      <img
                                        src="/assets/aistudio/image_6d330e7c.png"
                                        alt="المعلم"
                                        referrerPolicy="no-referrer"
                                        className="h-full w-full object-cover object-top"
                                      />
                                    </div>
                                    <span className="text-xs font-bold text-slate-600">
                                      {data.student.teacher_name
                                        ? `الشيخ / ${data.student.teacher_name}`
                                        : `الطالب: ${data.student.full_name}`}
                                    </span>
                                  </div>
                                </div>
                                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                  <span>
                                    الحالة:{' '}
                                    <strong className="text-[#0086BA]">
                                      {data.student.is_khatem ? 'خاتم للقرآن الكريم' : 'غير خاتم (حفظ + ماضي)'}
                                    </strong>
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    ورد قيد التسميع:{' '}
                                    <strong className="font-mono-num text-slate-800">{pendingWirds.length}</strong>
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    إجمالي الأوجه:{' '}
                                    <strong className="font-mono-num text-slate-800">{totalPagesRead}</strong>
                                  </span>
                                </div>
                              </div>
                            </div>
                          </div>

                          {pendingWirds.length > 0 && (
                            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                              {pendingWirds.map((w) => (
                                <div
                                  key={w.id}
                                  className="flex items-center justify-between rounded-2xl bg-[#F8FAFC] border border-slate-100 px-3.5 py-2.5 text-xs transition hover:border-sky-200"
                                >
                                  <div>
                                    <span
                                      className={`inline-block rounded-lg px-2 py-0.5 text-[10px] font-extrabold ml-1.5 ${
                                        w.wird_type === 'madi'
                                          ? 'bg-sky-100 text-sky-800'
                                          : 'bg-emerald-100 text-emerald-800'
                                      }`}
                                    >
                                      {w.wird_type === 'madi' ? 'ماضي' : 'لوح'}
                                    </span>
                                    <span className="font-bold text-slate-900">{w.content_title}</span>
                                    {w.is_repeat_carryover === 1 && (
                                      <span className="mr-1.5 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                        إعادة
                                      </span>
                                    )}
                                  </div>
                                  <span className="font-mono-num text-[11px] text-slate-500">{w.target_date}</span>
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Milestone Progress Track + Plum CTA Button matching reference */}
                          <div className="mt-5 flex flex-col sm:flex-row sm:items-center gap-4">
                            <div className="relative flex-1 py-2">
                              <div className="h-3 w-full overflow-hidden rounded-full bg-[#EEF2F6]">
                                <div
                                  className="el-progress-shimmer h-full rounded-full bg-gradient-to-l from-[#EC4899] via-[#C03982] to-[#A63A79] transition-all duration-700"
                                  style={{ width: `${memPct}%` }}
                                />
                              </div>
                              <div
                                className={`el-milestone-node absolute top-1/2 -translate-y-1/2 right-[28%] flex h-8 w-8 items-center justify-center rounded-full border shadow-sm transition ${
                                  memPct >= 28
                                    ? 'border-[#A63A79]/30 bg-white text-[#A63A79]'
                                    : 'border-slate-200 bg-white text-slate-400'
                                }`}
                                title="محطة المتابعة الأولى"
                              >
                                <BookOpen className="h-3.5 w-3.5" />
                              </div>
                              <div
                                className={`el-milestone-node absolute top-1/2 -translate-y-1/2 right-[74%] flex h-8 w-8 items-center justify-center rounded-full border shadow-sm transition ${
                                  memPct >= 74
                                    ? 'border-amber-300 bg-amber-50 text-amber-600'
                                    : 'border-slate-200 bg-white text-slate-400'
                                }`}
                                title="مكافأة الإتقان"
                              >
                                <Gift className="h-3.5 w-3.5" />
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => setActiveTab('memorization')}
                              className="el-btn-press inline-flex max-w-full items-center justify-center gap-2 rounded-full bg-gradient-to-l from-[#A63A79] to-[#8C2B63] px-6 py-2.5 text-xs sm:text-sm font-extrabold text-white shadow-[0_8px_18px_-6px_rgba(166,58,121,0.55)] hover:brightness-105 cursor-pointer whitespace-normal sm:whitespace-nowrap text-center shrink-0"
                            >
                              <span>عرض الماضي واللوح</span>
                              <ArrowLeft className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* El-Khetta Horizontal Milestone Card 2: Assignments & Attendance */}
                        <div className="animate-fade-slide-up el-stagger-2 el-card-hover rounded-[24px] border border-slate-100/90 border-r-4 border-r-[#00A8E8] bg-white p-5 sm:p-6 shadow-[0_10px_32px_-12px_rgba(15,23,42,0.07)]">
                          <div className="flex flex-wrap items-center justify-between gap-4">
                            <div className="flex items-center gap-3.5">
                              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#00A8E8] to-[#0284C7] text-white shadow-[0_8px_18px_-6px_rgba(0,168,232,0.48)]">
                                <CalendarCheck className="h-7 w-7 animate-float-slow" />
                              </div>
                              <div>
                                <div className="flex flex-wrap items-center gap-2.5">
                                  <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                                    الواجبات والمواظبة اليومية
                                  </h2>
                                  <span className="text-slate-300">|</span>
                                  <span className="text-xs font-bold text-emerald-700">
                                    حضور {presentCount} يوم
                                  </span>
                                </div>
                                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                  <span>
                                    الواجبات المتاحة:{' '}
                                    <strong className="font-mono-num text-slate-800">{data.assignments.length}</strong>
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    أيام الحضور:{' '}
                                    <strong className="font-mono-num text-emerald-700">{presentCount}</strong>
                                  </span>
                                </div>
                              </div>
                            </div>
                          </div>

                          <div className="mt-5 flex flex-col sm:flex-row sm:items-center gap-4">
                            <div className="relative flex-1 py-2">
                              <div className="h-3 w-full overflow-hidden rounded-full bg-[#EEF2F6]">
                                <div
                                  className="el-progress-shimmer h-full rounded-full bg-gradient-to-l from-[#38BDF8] via-[#00A8E8] to-[#0284C7] transition-all duration-700"
                                  style={{ width: `${attPct}%` }}
                                />
                              </div>
                              <div
                                className={`el-milestone-node absolute top-1/2 -translate-y-1/2 right-[28%] flex h-8 w-8 items-center justify-center rounded-full border shadow-sm transition ${
                                  attPct >= 28
                                    ? 'border-sky-300 bg-white text-[#00A8E8]'
                                    : 'border-slate-200 bg-white text-slate-400'
                                }`}
                                title="محطة الالتزام"
                              >
                                <Flame className="h-3.5 w-3.5" />
                              </div>
                              <div
                                className={`el-milestone-node absolute top-1/2 -translate-y-1/2 right-[74%] flex h-8 w-8 items-center justify-center rounded-full border shadow-sm transition ${
                                  attPct >= 74
                                    ? 'border-amber-300 bg-amber-50 text-amber-600'
                                    : 'border-slate-200 bg-white text-slate-400'
                                }`}
                                title="مكافأة المواظبة"
                              >
                                <Trophy className="h-3.5 w-3.5" />
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => setActiveTab('points')}
                              className="el-btn-press inline-flex max-w-full items-center justify-center gap-2 rounded-full bg-gradient-to-l from-[#A63A79] to-[#8C2B63] px-6 py-2.5 text-xs sm:text-sm font-extrabold text-white shadow-[0_8px_18px_-6px_rgba(166,58,121,0.55)] hover:brightness-105 cursor-pointer whitespace-normal sm:whitespace-nowrap text-center shrink-0"
                            >
                              <span>متابعة النقاط</span>
                              <ArrowLeft className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Calm Dual-Wallet Points Ledger */}
                        <div className="animate-fade-slide-up el-stagger-3 el-card-hover rounded-[24px] bg-white p-6 shadow-[0_10px_32px_-12px_rgba(15,23,42,0.06)] border border-slate-100/90">
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                            <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                              تفصيل دفتر النقاط (الليدر بورد والجوائز)
                            </h2>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-full bg-amber-50 border border-amber-200/80 px-3 py-1 font-mono-num text-xs font-bold text-amber-800">
                                نقاط الليدر بورد: {data.points.leaderboardBalance ?? data.points.balance}
                              </span>
                              <span className="rounded-full bg-emerald-50 border border-emerald-200/80 px-3 py-1 font-mono-num text-xs font-bold text-emerald-800">
                                نقاط الجوائز: {data.points.rewardsBalance ?? data.points.balance}
                              </span>
                            </div>
                          </div>
                          <p className="text-[11px] text-slate-500 mb-4">
                            نقاط الحفظ والخصومات تُضاف وتُخصم من الرصيدين معاً، أما شراء الجوائز فيُخصم من نقاط الجوائز فقط ولا يؤثر على ترتيبك في الليدر بورد.
                          </p>
                          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                            <div className="el-card-hover rounded-2xl bg-[#F8FAFC] border border-slate-100 p-3.5">
                              <div className="text-[11px] font-semibold text-slate-500">نقاط الحفظ</div>
                              <div className="mt-1 font-mono-num text-lg font-extrabold text-emerald-600">
                                {data.points.memorizationPoints > 0 ? `+${data.points.memorizationPoints}` : data.points.memorizationPoints}
                              </div>
                            </div>
                            <div className="el-card-hover rounded-2xl bg-[#F8FAFC] border border-slate-100 p-3.5">
                              <div className="text-[11px] font-semibold text-slate-500">خصومات التكرار والإعادة</div>
                              <div className="mt-1 font-mono-num text-lg font-extrabold text-amber-600">
                                {data.points.repetitionDeductions}
                              </div>
                            </div>
                            <div className="el-card-hover rounded-2xl bg-[#F8FAFC] border border-slate-100 p-3.5">
                              <div className="text-[11px] font-semibold text-slate-500">خصومات الغياب (-20)</div>
                              <div className="mt-1 font-mono-num text-lg font-extrabold text-rose-600">
                                {data.points.absenceDeductions}
                              </div>
                            </div>
                            <div className="el-card-hover rounded-2xl bg-[#F8FAFC] border border-slate-100 p-3.5">
                              <div className="text-[11px] font-semibold text-slate-500">مكافآت إضافية</div>
                              <div className="mt-1 font-mono-num text-lg font-extrabold text-sky-600">
                                +{data.points.rewards}
                              </div>
                            </div>
                            <div className="el-card-hover rounded-2xl bg-[#F8FAFC] border border-slate-100 p-3.5">
                              <div className="text-[11px] font-semibold text-slate-500">مشتريات الجوائز</div>
                              <div className="mt-1 font-mono-num text-lg font-extrabold text-violet-700">
                                {data.points.spentOnRewards > 0 ? `-${data.points.spentOnRewards}` : 0}
                              </div>
                            </div>
                            <div className="el-card-hover rounded-2xl bg-[#F8FAFC] border border-slate-100 p-3.5">
                              <div className="text-[11px] font-semibold text-slate-500">عمليات عكسية</div>
                              <div className="mt-1 font-mono-num text-lg font-extrabold text-indigo-600">
                                +{data.points.reversals}
                              </div>
                            </div>
                          </div>
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}

              {/* PLATFORM LEADERBOARD */}
              {activeTab === 'leaderboard' && (
                <Suspense fallback={<div className="rounded-2xl bg-white p-6 text-center text-xs text-slate-500">جاري تحميل لوحة الصدارة...</div>}>
                  <LeaderboardPanel realtimeTick={realtimeTick} />
                </Suspense>
              )}

              {/* 1v1 FRIENDLY PEER & SIBLING WEEKLY CHALLENGE ("تحدي الصحاب والإخوة") */}
              {activeTab === 'challenges' && (
                <Suspense fallback={<div className="rounded-2xl bg-white p-6 text-center text-xs text-slate-500">جاري تحميل ساحة التحديات...</div>}>
                  <PeerChallengeArena
                    currentUserId={data.student.id}
                    realtimeTick={realtimeTick}
                    onChallengeChange={() => void loadDashboard()}
                  />
                </Suspense>
              )}

              {/* PLATFORM COMMUNITY GROUP CHAT */}
              {activeTab === 'community' && (
                <Suspense fallback={<div className="rounded-2xl bg-white p-6 text-center text-xs text-slate-500">جاري تحميل جروب المنصة...</div>}>
                  <CommunityChatPanel
                    currentUserId={session.user?.id}
                    currentRole="student"
                    realtimeTick={realtimeTick}
                  />
                </Suspense>
              )}

              {/* MEMORIZATION (الماضي واللوح) & ASSIGNMENTS */}
              {activeTab === 'memorization' && (
                <div className="space-y-6">
                  {data.scheduleStatus?.isHolidayToday && (
                    <div className="rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs sm:text-sm font-bold text-amber-950">
                      {data.scheduleStatus.reasonText ||
                        `اليوم (${data.scheduleStatus.dayNameAr}) إجازة — لا يوجد تسميع للطلاب اليوم.`}
                    </div>
                  )}

                  {/* Interactive Quran Listening Player ("مصحف الاستماع ووردي اليومي") */}
                  <Suspense fallback={null}>
                    <QuranListeningPlayer
                      wirds={data.wirds || []}
                      defaultReciterId={data.defaultReciterId || 'ar.husarymuallim'}
                      onListeningProgress={({ wirdId, completedListens, requiredListens, listeningStatus, unlockedBadges }) => {
                        setData((prev) => {
                          if (!prev) return prev;
                          const nextWirds = (prev.wirds || []).map((w) =>
                            w.id === wirdId
                              ? {
                                  ...w,
                                  completed_listens: completedListens,
                                  required_listens: requiredListens,
                                  listening_status: listeningStatus,
                                }
                              : w
                          );
                          return { ...prev, wirds: nextWirds };
                        });
                        if (unlockedBadges && unlockedBadges.length > 0) {
                          setDismissedBadgePopup(false);
                        }
                        void loadDashboard();
                      }}
                    />
                  </Suspense>

                  {/* Pending Daily Wirds */}
                  <div className="rounded-3xl border border-slate-100 bg-white p-6 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.05)]">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                      <div>
                        <h2 className="text-base font-extrabold text-slate-900">
                          حفظي المطلوب للتسميع (الماضي{data.student.is_khatem ? '' : ' واللوح'})
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {data.student.is_khatem
                            ? 'حسابك مسجل كـ (خاتم للقرآن الكريم): يظهر لك الماضي المطلوب تسميعه للشيخ.'
                            : 'يظهر لك هنا الماضي واللوح المطلوب تسميعهما للشيخ أو المعلم.'}
                        </p>
                      </div>
                      <span className="rounded-full bg-[#E1F4FD] px-3 py-1 text-xs font-bold text-[#0086BA]">
                        {pendingWirds.length} مطلوب تسميعه
                      </span>
                    </div>

                    {pendingWirds.length === 0 ? (
                      <div className="rounded-2xl bg-[#F8FAFC] p-6 text-center text-sm text-slate-500">
                        لا يوجد حفظ جديد بانتظار التسميع حالياً.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {pendingWirds.map((w) => (
                          <div
                            key={w.id}
                            className="rounded-2xl border border-sky-100 bg-[#F8FBFE] p-4 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`rounded-lg px-2.5 py-0.5 text-xs font-extrabold ${
                                    w.wird_type === 'madi'
                                      ? 'bg-sky-100 text-sky-800'
                                      : 'bg-emerald-100 text-emerald-800'
                                  }`}
                                >
                                  {w.wird_type === 'madi' ? 'ماضي' : 'لوح'}
                                </span>
                                {w.is_repeat_carryover === 1 && (
                                  <span className="rounded-lg bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                                    معاد من التسميع السابق (إعادة)
                                  </span>
                                )}
                              </div>
                              <span className="font-mono-num text-[11px] text-slate-500">{w.target_date}</span>
                            </div>
                            <div className="text-sm font-extrabold text-slate-900 pt-1">{w.content_title}</div>
                            {w.notes && <p className="text-xs text-slate-600">{w.notes}</p>}
                            <div className="text-[11px] text-slate-400">بواسطة: {w.assigned_by_label}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Graded Wirds History */}
                  {(data.wirds || []).some((w) => w.status === 'graded') && (
                    <div className="rounded-3xl border border-slate-100 bg-white p-6 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.05)]">
                      <h2 className="text-base font-extrabold text-slate-900 mb-4">سجل درجات الماضي واللوح</h2>
                      <div className="divide-y divide-slate-100 text-sm">
                        {(data.wirds || [])
                          .filter((w) => w.status === 'graded')
                          .map((w) => (
                            <div key={w.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`rounded-lg px-2 py-0.5 text-xs font-bold ${
                                    w.wird_type === 'madi'
                                      ? 'bg-sky-50 text-sky-800'
                                      : 'bg-emerald-50 text-emerald-800'
                                  }`}
                                >
                                  {w.wird_type === 'madi' ? 'ماضي' : 'لوح'}
                                </span>
                                <div>
                                  <div className="font-bold text-slate-900">{w.content_title}</div>
                                  <div className="text-[11px] text-slate-500">
                                    تاريخ التسميع: {w.target_date} · المقيّم: {w.graded_by_label || 'الشيخ'}
                                  </div>
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                {Boolean(w.is_flawless) && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-extrabold text-amber-900">
                                    <Sparkles className="h-3 w-3" />
                                    بدون أخطاء (+{w.flawless_bonus_points ?? 0})
                                  </span>
                                )}
                                {w.points_awarded !== null && w.points_awarded !== undefined && (
                                  <span
                                    dir="ltr"
                                    className={`rounded-full px-2.5 py-1 text-xs font-extrabold font-mono-num ${
                                      w.points_awarded > 0
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : w.points_awarded < 0
                                        ? 'bg-rose-50 text-rose-700'
                                        : 'bg-slate-100 text-slate-600'
                                    }`}
                                  >
                                    {w.points_awarded > 0 ? `+${w.points_awarded}` : w.points_awarded} نقطة
                                  </span>
                                )}
                                <span
                                  className={`rounded-full px-3 py-1 text-xs font-extrabold font-mono-num ${
                                    w.grade === 'إعادة'
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-emerald-100 text-emerald-800'
                                  }`}
                                >
                                  {w.grade === 'إعادة' ? 'إعادة' : `${w.grade}/10`}
                                </span>
                              </div>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}

                  <div className="el-card-hover rounded-[24px] border border-slate-100 bg-white p-6 shadow-[0_10px_32px_-12px_rgba(15,23,42,0.06)]">
                    <h2 className="text-base font-extrabold text-slate-900 mb-4">الواجبات والمقررات المطلوبة</h2>
                    {data.assignments.length === 0 ? (
                      <p className="text-sm text-slate-500">لا توجد واجبات مسجلة حالياً.</p>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {data.assignments.map((a) => (
                          <div key={a.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="font-semibold text-sm text-slate-900">{a.title}</div>
                              <div className="text-xs text-slate-500">
                                المقرر: {a.surah_range} · الموعد: {a.due_date}
                              </div>
                            </div>
                            <span className="text-xs font-medium text-emerald-800">{a.created_by_label}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* POINTS & ATTENDANCE */}
              {activeTab === 'points' && (
                <div className="space-y-6">
                  <div className="el-card-hover rounded-[24px] border border-slate-100 bg-white p-6 shadow-[0_10px_32px_-12px_rgba(15,23,42,0.06)]">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                      <h2 className="text-base font-extrabold text-slate-900">سجل معاملات النقاط</h2>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-amber-50 border border-amber-200 px-3 py-1 font-mono-num text-xs font-bold text-amber-900">
                          نقاط الليدر بورد: {data.points.leaderboardBalance ?? data.points.balance} نقطة
                        </span>
                        <span className="rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 font-mono-num text-xs font-bold text-emerald-900">
                          نقاط الجوائز: {data.points.rewardsBalance ?? data.points.balance} نقطة
                        </span>
                      </div>
                    </div>
                    {data.points.transactions.length === 0 ? (
                      <p className="text-sm text-slate-500">لا توجد معاملات نقاط مسجلة حتى الآن.</p>
                    ) : (
                      <>
                        {/* Mobile Stacked Cards */}
                        <div className="md:hidden space-y-2.5">
                          {data.points.transactions.map((tx) => {
                            const scope = tx.wallet_scope || 'both';
                            return (
                              <div
                                key={tx.id}
                                className="rounded-2xl border border-slate-100 bg-[#F8FAFC] p-3.5 space-y-2"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="text-xs font-extrabold text-slate-900">
                                      {CATEGORY_LABELS[tx.category] || tx.category}
                                    </div>
                                    <div className="mt-0.5 text-[11px] text-slate-600 leading-relaxed">
                                      {tx.reason}
                                    </div>
                                  </div>
                                  <span
                                    dir="ltr"
                                    className={`shrink-0 rounded-full px-2.5 py-1 font-mono-num text-xs font-extrabold ${
                                      tx.amount >= 0
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-rose-100 text-rose-800'
                                    }`}
                                  >
                                    {tx.amount > 0 ? `+${tx.amount}` : tx.amount}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-200/70 pt-2 text-[10px] text-slate-500">
                                  <span
                                    className={`rounded-md px-2 py-0.5 font-bold ${
                                      scope === 'rewards_only'
                                        ? 'bg-violet-50 text-violet-800'
                                        : scope === 'leaderboard_only'
                                        ? 'bg-amber-50 text-amber-800'
                                        : 'bg-white text-slate-700 border border-slate-200'
                                    }`}
                                  >
                                    {scope === 'rewards_only'
                                      ? 'الجوائز فقط'
                                      : scope === 'leaderboard_only'
                                      ? 'الليدر بورد فقط'
                                      : 'الليدر بورد + الجوائز'}
                                  </span>
                                  <span className="font-mono-num">{tx.attendance_date || formatArabicDateTime(tx.created_at)}</span>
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
                                <th className="py-2.5 px-3">النوع</th>
                                <th className="py-2.5 px-3">الرصيد المتأثر</th>
                                <th className="py-2.5 px-3">القيمة</th>
                                <th className="py-2.5 px-3">البيان والسبب</th>
                                <th className="py-2.5 px-3">تاريخ الحضور</th>
                                <th className="py-2.5 px-3">بواسطة</th>
                                <th className="py-2.5 px-3">الوقت</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {data.points.transactions.map((tx) => {
                                const scope = tx.wallet_scope || 'both';
                                return (
                                  <tr key={tx.id}>
                                    <td className="py-2.5 px-3 text-xs font-medium">
                                      {CATEGORY_LABELS[tx.category] || tx.category}
                                    </td>
                                    <td className="py-2.5 px-3 text-[11px] font-bold whitespace-nowrap">
                                      {scope === 'rewards_only' ? (
                                        <span className="rounded-md bg-violet-50 px-2 py-0.5 text-violet-800">
                                          نقاط الجوائز فقط
                                        </span>
                                      ) : scope === 'leaderboard_only' ? (
                                        <span className="rounded-md bg-amber-50 px-2 py-0.5 text-amber-800">
                                          الليدر بورد فقط
                                        </span>
                                      ) : (
                                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-700">
                                          الليدر بورد + الجوائز
                                        </span>
                                      )}
                                    </td>
                                    <td
                                      className={`py-2.5 px-3 font-mono-num font-bold ${
                                        tx.amount >= 0 ? 'text-emerald-700' : 'text-red-700'
                                      }`}
                                      dir="ltr"
                                    >
                                      {tx.amount > 0 ? `+${tx.amount}` : tx.amount}
                                    </td>
                                    <td className="py-2.5 px-3 text-xs text-slate-700">{tx.reason}</td>
                                    <td className="py-2.5 px-3 font-mono-num text-xs">{tx.attendance_date || '—'}</td>
                                    <td className="py-2.5 px-3 text-xs text-slate-500">{tx.created_by_label}</td>
                                    <td className="py-2.5 px-3 text-xs text-slate-500">
                                      {formatArabicDateTime(tx.created_at)}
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

                  <div className="el-card-hover rounded-[24px] border border-slate-100 bg-white p-4 sm:p-6 shadow-[0_10px_32px_-12px_rgba(15,23,42,0.06)]">
                    <h2 className="text-base font-extrabold text-slate-900 mb-4">سجل الحضور والغياب</h2>
                    {data.attendance.length === 0 ? (
                      <p className="text-sm text-slate-500">لا توجد سجلات حضور حتى الآن.</p>
                    ) : (
                      <>
                        {/* Mobile Stacked Cards */}
                        <div className="md:hidden space-y-2.5">
                          {data.attendance.map((att) => (
                            <div
                              key={att.id}
                              className="flex items-start justify-between gap-3 rounded-2xl border border-slate-100 bg-[#F8FAFC] p-3.5"
                            >
                              <div className="min-w-0 space-y-1">
                                <div className="font-mono-num text-xs font-extrabold text-slate-900">
                                  {att.attendance_date}
                                </div>
                                {att.reason && (
                                  <div className="text-[11px] text-slate-600 leading-relaxed">{att.reason}</div>
                                )}
                                <div className="text-[10px] text-slate-400">المسجل: {att.recorded_by_label}</div>
                              </div>
                              <div className="shrink-0">
                                {att.status === 'present' && Boolean(att.is_late) && (
                                  <span className="inline-block rounded-full bg-orange-100 px-2.5 py-1 text-[11px] font-extrabold text-orange-800">
                                    متأخر (-10)
                                  </span>
                                )}
                                {att.status === 'present' && !att.is_late && (
                                  <span className="inline-block rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-extrabold text-emerald-800">
                                    حاضر ✓
                                  </span>
                                )}
                                {att.status === 'absent' && (
                                  <span className="inline-block rounded-full bg-rose-100 px-2.5 py-1 text-[11px] font-extrabold text-rose-800">
                                    غائب (-20)
                                  </span>
                                )}
                                {att.status === 'excused' && (
                                  <span className="inline-block rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-extrabold text-amber-800">
                                    بعذر
                                  </span>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* Desktop Table */}
                        <div className="hidden md:block overflow-x-auto w-full max-w-full">
                          <table className="w-full text-right text-sm">
                            <thead className="border-b border-slate-200 text-xs text-slate-500">
                              <tr>
                                <th className="py-2.5 px-3">التاريخ</th>
                                <th className="py-2.5 px-3">الحالة</th>
                                <th className="py-2.5 px-3">السبب / الملاحظة</th>
                                <th className="py-2.5 px-3">المسجل</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {data.attendance.map((att) => (
                                <tr key={att.id}>
                                  <td className="py-2.5 px-3 font-mono-num text-xs">{att.attendance_date}</td>
                                  <td className="py-2.5 px-3 font-medium">
                                    {att.status === 'present' && Boolean(att.is_late) && (
                                      <span className="text-orange-700 font-bold">حاضر (متأخر -10 نقاط)</span>
                                    )}
                                    {att.status === 'present' && !att.is_late && (
                                      <span className="text-emerald-700">حاضر</span>
                                    )}
                                    {att.status === 'absent' && <span className="text-red-700">غائب (-20 نقطة)</span>}
                                    {att.status === 'excused' && <span className="text-amber-700">غياب بعذر</span>}
                                  </td>
                                  <td className="py-2.5 px-3 text-xs text-slate-600">{att.reason || '—'}</td>
                                  <td className="py-2.5 px-3 text-xs text-slate-500">{att.recorded_by_label}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* REWARDS — EL-KHETTA CHALLENGE STYLE */}
              {activeTab === 'rewards' && (() => {
                const previousChallengesList = data.previousChallenges || [];
                if (showPreviousChallengePage) {
                  return (
                    <PreviousChallengeWinnersView
                      previousChallenges={previousChallengesList}
                      onBack={() => setShowPreviousChallengePage(false)}
                      onPreviewImages={(payload) => setRewardGalleryModal(payload)}
                    />
                  );
                }

                const spendable =
                  data.points.availableRewardsBalance ?? data.points.rewardsBalance ?? data.points.balance;
                const challengeEndAt = data.activeChallenge?.ends_at || data.rewardsChallengeEndAt;
                const endMs = challengeEndAt ? Date.parse(challengeEndAt) : NaN;
                const hasChallengeTimer = Number.isFinite(endMs);
                const challengeExpired =
                  !data.activeChallenge ||
                  data.activeChallenge?.status === 'ended' ||
                  (hasChallengeTimer && Date.now() >= endMs);
                const winnersPublished = Boolean(data.activeChallenge?.winners_published);

                return (
                  <div className="mx-auto max-w-4xl space-y-6 pb-8">
                    {/* Isolated Hanging Challenge Countdown Banner (no full-dashboard 1s re-renders) */}
                    {data.activeChallenge && (
                      <ChallengeCountdownBanner
                        endsAt={challengeEndAt}
                        challengeTitle={data.activeChallenge?.title}
                        challengeStatus={data.activeChallenge?.status}
                        winnersPublished={winnersPublished}
                        onExpired={() => void loadDashboard()}
                      />
                    )}

                    {/* Subtitle & Points Summary */}
                    <div className="text-center space-y-2.5">
                      <p className="text-xs sm:text-sm font-extrabold text-slate-700">
                        {challengeExpired
                          ? winnersPublished
                            ? 'تم نشر نتائج التحدي! يمكنك استعراض أسماء الفائزين والجوائز أدناه.'
                            : 'انتهى التحدي الحالي وتم إغلاق الجوائز، وستظهر النتائج فور نشرها من الإدارة.'
                          : 'اختار الجايزة اللي نفسك فيها واضغط «استخدم فرصة» - كل فرصة بتزوّد احتمال إنك تكون الكسبان.'}
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3.5 py-1 text-xs font-extrabold text-amber-900 shadow-2xs">
                          <Coins className="h-3.5 w-3.5 text-amber-600" />
                          نقاط الجوائز المتاحة:{' '}
                          <span className="font-mono-num">{spendable}</span> نقطة
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-white px-3.5 py-1 text-xs font-bold text-sky-900 shadow-2xs">
                          <Trophy className="h-3.5 w-3.5 text-[#00A8E8]" />
                          نقاط الليدر بورد (ثابتة لا تنقص):{' '}
                          <span className="font-mono-num">
                            {data.points.leaderboardBalance ?? data.points.balance}
                          </span>
                        </span>
                      </div>
                    </div>

                    {/* Ended challenge state: all prizes disappear, show waiting message OR published winners notice */}
                    {challengeExpired ? (
                      data.activeChallenge && !winnersPublished ? (
                        <div className="animate-pop-in rounded-[26px] border border-indigo-200 bg-gradient-to-b from-indigo-50/70 via-white to-sky-50/40 p-8 sm:p-10 text-center shadow-[0_12px_32px_-12px_rgba(30,64,175,0.16)] space-y-3">
                          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-700">
                            <Clock className="h-7 w-7" />
                          </div>
                          <h3 className="text-lg sm:text-xl font-extrabold text-slate-900">
                            انتهى التحدي، ستظهر النتائج فيما بعد
                          </h3>
                          <p className="mx-auto max-w-md text-xs sm:text-sm text-slate-600 leading-relaxed">
                            تم إغلاق التحدي وإخفاء جميع جوائزه تلقائياً، وتم إجراء السحب العشوائي في الخلفية. سيقوم فضيلة الشيخ أو فريق العمل بنشر أسماء الفائزين قريباً بإذن الله.
                          </p>
                        </div>
                      ) : data.activeChallenge && winnersPublished ? (
                        <div className="animate-pop-in rounded-[26px] border border-emerald-200 bg-gradient-to-b from-emerald-50/80 via-white to-amber-50/40 p-7 sm:p-9 text-center shadow-[0_12px_32px_-12px_rgba(5,150,105,0.18)] space-y-3">
                          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-600">
                            <Trophy className="h-7 w-7" />
                          </div>
                          <h3 className="text-lg sm:text-xl font-extrabold text-slate-900">
                            انتهى التحدي وتم نشر الفائزين!
                          </h3>
                          <p className="mx-auto max-w-md text-xs sm:text-sm text-slate-600 leading-relaxed">
                            مبارك لجميع الطلاب الفائزين في تحدي «{data.activeChallenge.title}». اضغط الزر بالأسفل لإظهار قائمة الفائزين الكاملة.
                          </p>
                        </div>
                      ) : (
                        <div className="rounded-3xl border border-slate-100 bg-white p-10 text-center text-sm text-slate-500 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.06)]">
                          لا يوجد تحدي نشط حالياً. سيتم عرض التحدي الجديد وجوائزه هنا فور نشره من فضيلة الشيخ أو فريق العمل.
                        </div>
                      )
                    ) : data.rewards.length === 0 ? (
                      <div className="rounded-3xl border border-slate-100 bg-white p-10 text-center text-sm text-slate-500 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.06)]">
                        لا توجد جوائز مضافة في هذا التحدي حالياً.
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 lg:grid-cols-1 gap-2.5 sm:gap-4">
                        {data.rewards.map((rw, idx) => {
                          const gallery =
                            rw.images && rw.images.length > 0
                              ? rw.images
                              : rw.image_url
                              ? [rw.image_url]
                              : [];
                          const activeImgIdx = Math.min(cardImageIdx[rw.id] || 0, Math.max(0, gallery.length - 1));
                          const activeImg = gallery[activeImgIdx] || null;
                          const maxChances = Math.max(1, rw.max_chances_per_student ?? 3);
                          const myUsed = rw.my_chances_used ?? 0;
                          const myRemaining = rw.my_chances_remaining ?? Math.max(0, maxChances - myUsed);
                          const totalClaims = rw.total_claims_count ?? 0;
                          const totalLimit = rw.total_chances_limit ?? null;
                          const isExclusiveOneChance = totalLimit === 1;
                          const isTotalPoolFull = totalLimit !== null && totalClaims >= totalLimit;
                          const hasWinner = (rw.winners?.length || 0) > 0;
                          const insufficientPoints = spendable < rw.points_cost;
                          const isClaiming = claimingRewardId === rw.id;

                          const progressPct =
                            totalLimit !== null
                              ? Math.min(100, Math.round((totalClaims / totalLimit) * 100))
                              : Math.min(100, Math.round((myUsed / maxChances) * 100));

                          let ctaLabel = 'استخدم فرصة';
                          let canClaim = true;
                          if (challengeExpired || hasWinner) {
                            ctaLabel = hasWinner ? 'تم إعلان الفائز' : 'انتهى التحدي';
                            canClaim = false;
                          } else if (rw.stock <= 0) {
                            ctaLabel = 'نفدت الكمية';
                            canClaim = false;
                          } else if (isTotalPoolFull) {
                            ctaLabel = isExclusiveOneChance ? 'محجوز 100%' : 'اكتملت الفرص';
                            canClaim = false;
                          } else if (myRemaining <= 0) {
                            ctaLabel = 'استنفدت فرصك';
                            canClaim = false;
                          } else if (insufficientPoints) {
                            ctaLabel = 'رصيدك لا يكفي';
                            canClaim = false;
                          }

                          return (
                            <div
                              key={rw.id}
                              style={{ animationDelay: `${Math.min(idx * 60, 360)}ms` }}
                              className="animate-fade-slide-up el-card-hover flex flex-col rounded-[22px] sm:rounded-[26px] border border-white bg-white p-2.5 sm:p-5 shadow-[0_10px_32px_-12px_rgba(15,23,42,0.08)]"
                            >
                              <div className="flex flex-1 flex-col lg:flex-row items-stretch gap-2.5 sm:gap-5">
                                {/* Thumbnail Tile */}
                                <div className="relative w-full lg:w-44 h-28 sm:h-40 shrink-0 overflow-hidden rounded-2xl bg-[#F4F8FB] border border-slate-100 flex items-center justify-center group">
                                  {/* Top-Right Stock Pill */}
                                  <span className="absolute top-1.5 right-1.5 sm:top-2.5 sm:right-2.5 z-10 rounded-full bg-[#8D9916] px-2 sm:px-2.5 py-0.5 text-[10px] sm:text-[11px] font-extrabold text-white shadow-xs">
                                    {rw.stock === 1 ? '1 جائزة' : `${rw.stock} جوائز`}
                                  </span>

                                  {/* Top-Left Multi-image count badge */}
                                  {gallery.length > 1 && (
                                    <span className="absolute top-1.5 left-1.5 sm:top-2.5 sm:left-2.5 z-10 inline-flex items-center gap-0.5 rounded-full bg-slate-900/75 px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-bold text-white">
                                      <ImageIcon className="h-2.5 w-2.5 sm:h-3 sm:w-3" />
                                      {activeImgIdx + 1}/{gallery.length}
                                    </span>
                                  )}

                                  {activeImg ? (
                                    <img
                                      src={activeImg}
                                      alt={rw.title}
                                      referrerPolicy="no-referrer"
                                      onClick={() =>
                                        setRewardGalleryModal({
                                          title: rw.title,
                                          images: gallery,
                                          index: activeImgIdx,
                                        })
                                      }
                                      className="h-full w-full object-contain p-1.5 sm:p-2 transition-transform duration-300 group-hover:scale-105 cursor-pointer"
                                    />
                                  ) : (
                                    <div className="flex flex-col items-center justify-center text-sky-400">
                                      <Gift className="h-9 w-9 sm:h-12 sm:w-12 animate-float-slow" />
                                      <span className="mt-1 text-[10px] sm:text-[11px] font-bold text-slate-400">هدية مميزة</span>
                                    </div>
                                  )}

                                  {/* Quick Prev/Next Dots when multiple photos exist */}
                                  {gallery.length > 1 && (
                                    <div className="hidden sm:flex absolute bottom-2.5 right-2.5 z-10 items-center gap-1 rounded-full bg-white/90 px-2 py-1 shadow-xs">
                                      {gallery.map((_, imgIdx) => (
                                        <button
                                          key={imgIdx}
                                          type="button"
                                          aria-label={`صورة ${imgIdx + 1}`}
                                          onClick={() =>
                                            setCardImageIdx((prev) => ({ ...prev, [rw.id]: imgIdx }))
                                          }
                                          className={`h-2 rounded-full transition-all cursor-pointer ${
                                            imgIdx === activeImgIdx ? 'w-4 bg-[#00A8E8]' : 'w-2 bg-slate-300'
                                          }`}
                                        />
                                      ))}
                                    </div>
                                  )}

                                  {/* Magnifying Glass Lightbox Button */}
                                  {gallery.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setRewardGalleryModal({
                                          title: rw.title,
                                          images: gallery,
                                          index: activeImgIdx,
                                        })
                                      }
                                      title="معاينة صور الجائزة"
                                      className="el-btn-press absolute bottom-1.5 left-1.5 sm:bottom-2.5 sm:left-2.5 z-10 flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-full bg-white text-[#0086BA] shadow-md border border-slate-100 hover:bg-sky-50 cursor-pointer"
                                    >
                                      <ZoomIn className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                                    </button>
                                  )}
                                </div>

                                {/* Details & Actions Column */}
                                <div className="flex flex-1 flex-col justify-between gap-2 sm:gap-3 min-w-0">
                                  {/* Title + Points Cost Badge */}
                                  <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-start sm:justify-between gap-1.5 sm:gap-2">
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <h3 className="text-xs sm:text-base lg:text-lg font-extrabold text-slate-900 leading-snug line-clamp-2">
                                          {rw.title}
                                        </h3>
                                        {isExclusiveOneChance && (
                                          <span className="hidden sm:inline-block rounded-full bg-gradient-to-l from-amber-500 to-orange-500 px-2.5 py-0.5 text-[10px] font-extrabold text-white shadow-2xs">
                                            فرصة واحدة · مضمونة 100%
                                          </span>
                                        )}
                                      </div>
                                      {rw.description && (
                                        <p className="hidden sm:block mt-0.5 text-xs text-slate-500">{rw.description}</p>
                                      )}
                                    </div>

                                    <span className="inline-flex w-fit items-center gap-1 rounded-full border border-amber-200/80 bg-[#FFF8E6] px-2 sm:px-3 py-0.5 sm:py-1 text-[11px] sm:text-xs font-extrabold text-amber-800 shrink-0">
                                      <Coins className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-amber-500" />
                                      <span className="font-mono-num">{rw.points_cost}</span>
                                      <span className="hidden sm:inline">لكل فرصة</span>
                                      <span className="sm:hidden text-[10px]">نقطة</span>
                                    </span>
                                  </div>

                                  {/* Remaining Chances + Progress Bar */}
                                  <div className="space-y-1">
                                    <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] sm:text-xs font-bold">
                                      <span className="text-slate-600 truncate">
                                        {myRemaining > 0 && !isTotalPoolFull ? (
                                          <>
                                            ليك{' '}
                                            <span className="font-mono-num text-[#0086BA]">{myRemaining}</span>{' '}
                                            فرصة
                                          </>
                                        ) : (
                                          <span className="text-slate-500">
                                            {isTotalPoolFull ? 'اكتملت الفرص' : 'استنفدت فرصك'}
                                          </span>
                                        )}
                                      </span>
                                      <span className="hidden sm:inline font-mono-num text-[11px] text-slate-400">
                                        {totalLimit !== null
                                          ? `إجمالي المشاركات: ${totalClaims} / ${totalLimit}`
                                          : `الحد لكل طالب: ${maxChances} · المشاركات: ${totalClaims}`}
                                      </span>
                                    </div>
                                    <div className="h-2 sm:h-2.5 w-full overflow-hidden rounded-full bg-[#EEF2F6]">
                                      <div
                                        className="h-full rounded-full bg-gradient-to-l from-[#00A8E8] to-[#8D9916] transition-all duration-500"
                                        style={{ width: `${Math.max(myUsed > 0 || totalClaims > 0 ? 8 : 0, progressPct)}%` }}
                                      />
                                    </div>
                                  </div>

                                  {/* Visible Claimers Strip (compact on sm+) */}
                                  {rw.claimers && rw.claimers.length > 0 && (
                                    <div className="hidden sm:flex flex-wrap items-center gap-1.5 rounded-xl bg-[#F8FAFC] border border-slate-100 px-3 py-2 text-[11px]">
                                      <span className="font-extrabold text-slate-600">
                                        الطلاب المشاركون في هذه الجائزة:
                                      </span>
                                      {rw.claimers.map((cl) => (
                                        <span
                                          key={cl.studentId}
                                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-bold ${
                                            cl.isSelf
                                              ? 'bg-sky-100 text-[#0077A8] border border-sky-200'
                                              : 'bg-white text-slate-700 border border-slate-200'
                                          }`}
                                        >
                                          <span>{cl.isSelf ? `${cl.studentName} (أنت)` : cl.studentName}</span>
                                          <span className="font-mono-num text-[10px] text-amber-700">
                                            · {cl.chancesCount} {cl.chancesCount === 1 ? 'فرصة' : 'فرص'}
                                          </span>
                                        </span>
                                      ))}
                                    </div>
                                  )}

                                  {/* Full-width Olive CTA Pill (One-Tap Friendly) */}
                                  <button
                                    type="button"
                                    disabled={!canClaim || isClaiming}
                                    onClick={() => void handleRequestReward(rw.id)}
                                    className={`el-btn-press w-full min-h-[44px] rounded-full px-2 py-2 sm:py-2.5 text-[11px] sm:text-sm font-extrabold transition active:scale-95 cursor-pointer ${
                                      canClaim
                                        ? 'bg-gradient-to-l from-[#94A115] to-[#7F8B11] text-white shadow-[0_8px_18px_-6px_rgba(141,153,22,0.55)] hover:brightness-105'
                                        : 'bg-[#EEF2F6] text-slate-500 cursor-not-allowed'
                                    }`}
                                  >
                                    {isClaiming ? 'جاري التسجيل...' : ctaLabel}
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Bottom Full-Width "إظهار الفائزين في التحدي السابق" Button (only when published winners exist) */}
                    {previousChallengesList.length > 0 && (
                      <PreviousChallengeCtaButton
                        label="إظهار الفائزين في التحدي السابق"
                        onClick={() => {
                          setShowPreviousChallengePage(true);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        count={previousChallengesList.length}
                      />
                    )}

                    {/* My Chances History */}
                    {data.rewardRequests.length > 0 && (
                      <div className="rounded-3xl border border-slate-100 bg-white p-5 shadow-[0_8px_28px_-12px_rgba(15,23,42,0.06)]">
                        <h3 className="text-sm font-extrabold text-slate-900 mb-3">
                          سجل الفرص التي اشتريتها ({data.rewardRequests.length})
                        </h3>
                        <div className="divide-y divide-slate-100 text-xs">
                          {data.rewardRequests.slice(0, 12).map((rr) => (
                            <div key={rr.id} className="py-2.5 flex items-center justify-between gap-2">
                              <div>
                                <span className="font-bold text-slate-800">{rr.reward_title}</span> ·{' '}
                                <span className="font-mono-num text-amber-700">{rr.points_cost} نقطة</span>
                              </div>
                              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                                {rr.status === 'pending' && 'قيد المراجعة'}
                                {rr.status === 'approved' && 'مؤكدة داخل السحب ✓'}
                                {rr.status === 'rejected' && 'مرفوض'}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* INTERNAL SUPPORT CHAT */}
              {activeTab === 'support' && (
                <Suspense fallback={<div className="rounded-2xl bg-white p-6 text-center text-xs text-slate-500">جاري تحميل الدعم الفني...</div>}>
                  <SupportChatPanel role="student" realtimeTick={realtimeTick} />
                </Suspense>
              )}

              {/* AI ASSISTANT */}
              {activeTab === 'ai' && (
                <Suspense fallback={<div className="rounded-2xl bg-white p-6 text-center text-xs text-slate-500">جاري تحميل المساعد الذكي...</div>}>
                  <AIVoiceAssistant
                    isSheikh={false}
                    isTeam={false}
                    aiEnabled={data?.aiEnabled ?? true}
                    userKey={`${session.kind}_${session.role}_${session.impersonation?.studentId ?? session.user?.id ?? 'student'}`}
                  />
                </Suspense>
              )}

              {/* NOTIFICATIONS */}
              {activeTab === 'notifications' && (
                <div className="el-card-hover rounded-[24px] border border-slate-100 bg-white p-6 shadow-[0_10px_32px_-12px_rgba(15,23,42,0.06)]">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-base font-extrabold text-slate-900">الإشعارات</h2>
                    <button
                      type="button"
                      onClick={handleMarkNotificationsRead}
                      className="text-xs font-medium text-emerald-800 hover:underline"
                    >
                      تحديد الكل كمقروء
                    </button>
                  </div>
                  {data.notifications.length === 0 ? (
                    <p className="text-sm text-slate-500">لا توجد إشعارات حالياً.</p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {data.notifications.map((n) => (
                        <div key={n.id} className="py-3">
                          <div className="flex items-center justify-between">
                            <span className={`text-sm font-semibold ${n.is_read ? 'text-slate-700' : 'text-emerald-950'}`}>
                              {n.title}
                            </span>
                            <span className="text-xs text-slate-400">{formatArabicDate(n.created_at)}</span>
                          </div>
                          <p className="mt-1 text-xs text-slate-600">{n.body}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* SELF PROFILE & PASSWORD CHANGE (حسابي) */}
              {activeTab === 'profile' && (
                <div className="space-y-5">
                  <form
                    onSubmit={handleSaveProfile}
                    className="rounded-3xl border border-slate-100 bg-white p-6 shadow-[0_8px_30px_-10px_rgba(15,23,42,0.05)] space-y-4 max-w-2xl"
                  >
                    <div>
                      <h2 className="text-base font-extrabold text-slate-900">
                        {isImpersonated ? 'تعديل بيانات حساب الطالب' : 'تعديل بيانات حسابي'}
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {isImpersonated
                          ? 'يمكنك تعديل بيانات الطالب وحفظها مباشرة من وضع المعاينة وتُوثَّق في سجل التدقيق.'
                          : 'يمكنك تعديل أي بيانات في حسابك مباشرة وحفظها بدون الحاجة لإدخال كلمة المرور.'}
                      </p>
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">الاسم الكامل</label>
                        <input
                          type="text"
                          required
                          minLength={3}
                          value={profileForm.fullName}
                          onChange={(e) => setProfileForm({ ...profileForm, fullName: e.target.value })}
                          className="w-full rounded-xl border border-slate-200/80 bg-[#F8FAFC] px-3.5 py-2.5 text-sm focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          {FATHER_PHONE_LABEL} <span className="text-rose-600">*</span>
                        </label>
                        <input
                          type="tel"
                          inputMode="numeric"
                          required
                          dir="ltr"
                          placeholder={PARENT_PHONE_PLACEHOLDER}
                          title={PARENT_PHONE_ERROR_MESSAGE}
                          value={profileForm.phone}
                          onChange={(e) => {
                            const formatted = formatParentPhoneInput(e.target.value);
                            setProfileForm({ ...profileForm, phone: formatted });
                            if (profilePhoneError && (!formatted || isValidEgyptianMobile(formatted))) {
                              setProfilePhoneError(null);
                            }
                          }}
                          onBlur={() => {
                            if (profileForm.phone && !isValidEgyptianMobile(profileForm.phone)) {
                              setProfilePhoneError(PARENT_PHONE_ERROR_MESSAGE);
                            }
                          }}
                          className={`w-full rounded-xl border px-3.5 py-2.5 text-sm font-mono-num focus:bg-white focus:outline-none ${
                            profilePhoneError
                              ? 'border-rose-400 bg-rose-50/40 focus:border-rose-500'
                              : 'border-slate-200/80 bg-[#F8FAFC] focus:border-emerald-600'
                          }`}
                        />
                        <ParentPhoneNotice error={profilePhoneError} className="mt-1.5" />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          {MOTHER_PHONE_LABEL}
                        </label>
                        <input
                          type="tel"
                          inputMode="numeric"
                          dir="ltr"
                          placeholder={PARENT_PHONE_PLACEHOLDER}
                          title={PARENT_PHONE_ERROR_MESSAGE}
                          value={profileForm.motherPhone}
                          onChange={(e) => {
                            const formatted = formatParentPhoneInput(e.target.value);
                            setProfileForm({ ...profileForm, motherPhone: formatted });
                            if (profileMotherPhoneError && (!formatted || isValidEgyptianMobile(formatted))) {
                              setProfileMotherPhoneError(null);
                            }
                          }}
                          onBlur={() => {
                            if (profileForm.motherPhone && !isValidEgyptianMobile(profileForm.motherPhone)) {
                              setProfileMotherPhoneError(PARENT_PHONE_ERROR_MESSAGE);
                            }
                          }}
                          className={`w-full rounded-xl border px-3.5 py-2.5 text-sm font-mono-num focus:bg-white focus:outline-none ${
                            profileMotherPhoneError
                              ? 'border-rose-400 bg-rose-50/40 focus:border-rose-500'
                              : 'border-slate-200/80 bg-[#F8FAFC] focus:border-emerald-600'
                          }`}
                        />
                        <ParentPhoneNotice error={profileMotherPhoneError} className="mt-1.5" />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">اسم المستخدم</label>
                        <input
                          type="text"
                          required
                          dir="ltr"
                          value={profileForm.username}
                          onChange={(e) => setProfileForm({ ...profileForm, username: e.target.value })}
                          className="w-full rounded-xl border border-slate-200/80 bg-[#F8FAFC] px-3.5 py-2.5 text-sm font-mono-num focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">العمر</label>
                        <input
                          type="number"
                          min={4}
                          max={99}
                          value={profileForm.age}
                          onChange={(e) => setProfileForm({ ...profileForm, age: e.target.value })}
                          className="w-full rounded-xl border border-slate-200/80 bg-[#F8FAFC] px-3.5 py-2.5 text-sm focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">هل أنت خاتم للقرآن؟</label>
                        <select
                          value={profileForm.isKhatem ? 'khatem' : 'not_khatem'}
                          onChange={(e) => setProfileForm({ ...profileForm, isKhatem: e.target.value === 'khatem' })}
                          className="w-full rounded-xl border border-slate-200/80 bg-[#F8FAFC] px-3.5 py-2.5 text-sm focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                        >
                          <option value="not_khatem">غير خاتم (حفظ + ماضي)</option>
                          <option value="khatem">خاتم للقرآن الكريم (ماضي فقط)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">الحلقة</label>
                        <select
                          value={profileForm.groupId}
                          onChange={(e) => setProfileForm({ ...profileForm, groupId: e.target.value })}
                          className="w-full rounded-xl border border-slate-200/80 bg-[#F8FAFC] px-3.5 py-2.5 text-sm focus:border-[#00A8E8] focus:bg-white focus:outline-none"
                        >
                          <option value="">بدون تحديد حلقة</option>
                          {groups.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="submit"
                        disabled={savingProfile}
                        className="max-w-full rounded-xl bg-[#00A8E8] px-6 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#0094CD] disabled:opacity-50 cursor-pointer whitespace-normal sm:whitespace-nowrap text-center"
                      >
                        {savingProfile ? 'جاري الحفظ...' : 'حفظ التعديلات'}
                      </button>
                    </div>
                  </form>

                  <ChangePasswordCard
                    requireCurrentPassword={false}
                    onSuccess={(msg) => setToast(msg)}
                  />

                  {/* Kid-Friendly Achievement Badges Showcase ("خزانة الأوسمة") */}
                  <Suspense fallback={null}>
                    <BadgesShowcase
                      badges={data.badges || []}
                      currentStreak={Number(data.student.current_streak || 0)}
                      bestStreak={Number(data.student.best_streak || 0)}
                    />
                  </Suspense>
                </div>
              )}
            </div>
          )}
        </main>

        {/* Left Floating Calm Stats Rail (Desktop Only — Mobile Shows 2x2 Grid at Top of Overview) */}
        {data && (
          <aside className="hidden lg:block w-full lg:w-60 xl:w-64 shrink-0 p-4 sm:px-6 lg:p-6 lg:pr-0">
            <div className="animate-fade-slide-up rounded-[26px] bg-white p-4 shadow-[0_12px_34px_-10px_rgba(15,23,42,0.08)] border border-white space-y-3.5 sticky top-6">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="el-card-hover flex items-center justify-between rounded-2xl bg-[#F8FAFC] border border-slate-100/80 p-3">
                  <div>
                    <div className="font-mono-num text-sm font-extrabold text-amber-600">
                      {data.points.leaderboardBalance ?? data.points.balance}
                    </div>
                    <div className="text-[11px] font-semibold text-slate-500">نقاط الليدر بورد</div>
                  </div>
                  <Trophy className="h-5 w-5 text-amber-500 shrink-0" />
                </div>

                <div className="el-card-hover flex items-center justify-between rounded-2xl bg-[#F8FAFC] border border-slate-100/80 p-3">
                  <div>
                    <div className="font-mono-num text-sm font-extrabold text-emerald-600">
                      {data.points.rewardsBalance ?? data.points.balance}
                    </div>
                    <div className="text-[11px] font-semibold text-slate-500">نقاط الجوائز</div>
                  </div>
                  <Gift className="h-5 w-5 text-emerald-500 shrink-0" />
                </div>

                <div className="el-card-hover flex items-center justify-between rounded-2xl bg-[#F8FAFC] border border-slate-100/80 p-3">
                  <div>
                    <div className="font-mono-num text-sm font-extrabold text-sky-600">
                      +{data.points.memorizationPoints}
                    </div>
                    <div className="text-[11px] font-semibold text-slate-500">الحفظ</div>
                  </div>
                  <Sparkles className="h-5 w-5 text-sky-500 shrink-0" />
                </div>

                <div className="el-card-hover flex items-center justify-between rounded-2xl bg-[#F8FAFC] border border-slate-100/80 p-3">
                  <div>
                    <div className="font-mono-num text-sm font-extrabold text-orange-600">
                      {presentCount}
                    </div>
                    <div className="text-[11px] font-semibold text-slate-500">أيام حضور</div>
                  </div>
                  <Flame className="h-5 w-5 text-orange-500 shrink-0" />
                </div>
              </div>

              <div className="pt-1 border-t border-slate-100">
                <div className="my-2.5 flex items-center justify-center gap-1.5 text-[11px] font-extrabold text-slate-600">
                  <Target className="h-3.5 w-3.5 text-[#A63A79]" />
                  <span>إنجازي وقدراتي</span>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveTab('rewards')}
                  className="el-btn-press el-card-hover flex w-full items-center justify-between gap-2 rounded-2xl bg-gradient-to-l from-[#FCD34D] via-[#FBBF24] to-[#F59E0B] p-3.5 text-right shadow-[0_10px_24px_-8px_rgba(245,158,11,0.45)] cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/85 text-amber-700 shadow-2xs">
                      <Gift className="h-4 w-4 animate-float-slow" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-amber-950 truncate">كتالوج المكافآت</div>
                      <div className="text-[11px] font-bold text-amber-950/80">تحدي الهدايا</div>
                    </div>
                  </div>
                  <span className="flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full bg-white px-2 font-mono-num text-xs font-extrabold text-amber-900 shadow-2xs">
                    {data.rewards.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('leaderboard')}
                  className="el-btn-press el-card-hover mt-2.5 flex w-full items-center justify-between gap-2 rounded-2xl border border-sky-100 bg-[#F0F9FF] p-3.5 text-right hover:bg-[#E1F4FD] cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-amber-600 shadow-2xs">
                      <Trophy className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900 truncate">لوحة الشرف والترتيب</div>
                      <div className="text-[11px] font-semibold text-[#0086BA] truncate">
                        ترتيب جميع طلاب المنصة
                      </div>
                    </div>
                  </div>
                  <ArrowLeft className="h-3.5 w-3.5 text-[#0086BA] shrink-0" />
                </button>
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* MOBILE FIXED BOTTOM NAVIGATION BAR (Native App Style) */}
      <nav
        aria-label="التنقل السريع"
        className="lg:hidden fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/90 bg-white/95 backdrop-blur-md shadow-[0_-6px_24px_-8px_rgba(15,23,42,0.12)] pb-[max(0.35rem,env(safe-area-inset-bottom))]"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5 items-stretch px-1 pt-1">
          {[
            { id: 'overview' as const, label: 'الرئيسية', icon: <Home className="h-5 w-5" /> },
            { id: 'leaderboard' as const, label: 'لوحة الشرف', icon: <Trophy className="h-5 w-5" /> },
            { id: 'rewards' as const, label: 'الجوائز', icon: <Gift className="h-5 w-5" /> },
            { id: 'ai' as const, label: 'المساعد الذكي', icon: <Sparkles className="h-5 w-5" /> },
          ].map((item) => {
            const active = activeTab === item.id && !moreSheetOpen;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setMoreSheetOpen(false);
                  setActiveTab(item.id);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className={`relative flex min-h-[56px] flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1 text-[10px] font-extrabold transition active:scale-95 cursor-pointer ${
                  active ? 'text-[#0086BA]' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <span
                  className={`flex h-8 w-11 items-center justify-center rounded-2xl transition-colors ${
                    active ? 'bg-sky-100 text-[#0086BA]' : 'text-slate-500'
                  }`}
                >
                  {item.icon}
                </span>
                <span className="truncate max-w-full leading-tight">{item.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreSheetOpen((v) => !v)}
            className={`relative flex min-h-[56px] flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1 text-[10px] font-extrabold transition active:scale-95 cursor-pointer ${
              moreSheetOpen || isMoreTabActive ? 'text-[#0086BA]' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <span
              className={`relative flex h-8 w-11 items-center justify-center rounded-2xl transition-colors ${
                moreSheetOpen || isMoreTabActive ? 'bg-sky-100 text-[#0086BA]' : 'text-slate-500'
              }`}
            >
              <MoreHorizontal className="h-5 w-5" />
              {(unreadNotifs > 0 || pendingWirds.length > 0) && (
                <span className="absolute top-1 left-2 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white" />
              )}
            </span>
            <span className="truncate max-w-full leading-tight">المزيد</span>
          </button>
        </div>
      </nav>

      {/* MOBILE SLIDE-UP "المزيد" DRAWER SHEET */}
      {moreSheetOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 backdrop-blur-[2px]"
          onClick={() => setMoreSheetOpen(false)}
        >
          <div
            className="animate-slide-up-sheet w-full max-w-lg max-h-[85dvh] overflow-y-auto overscroll-contain rounded-t-[28px] bg-white px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drag Handle */}
            <div className="mx-auto h-1.5 w-12 rounded-full bg-slate-200" />

            {/* Sheet Header */}
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#00A8E8] to-[#0077A8] font-display text-lg font-extrabold text-white shadow-xs">
                  {studentInitial}
                </div>
                <div className="min-w-0">
                  <div className="font-display text-base font-extrabold text-slate-900 truncate">
                    {studentDisplayName}
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500 truncate">
                    {data?.student?.student_code || 'حساب الطالب'} · {data?.academyName || 'مكتب الشيخ عمارة السعدني'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMoreSheetOpen(false)}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200 active:scale-95 transition cursor-pointer"
                aria-label="إغلاق القائمة"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Clock & Live Cast Utilities */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 border border-slate-100 px-3 py-2">
              <TopBarClock compact />
              <LiveCastControl
                compact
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
            </div>

            {/* Main Extra Pages Grid */}
            <div className="grid grid-cols-2 gap-2.5">
              {[
                {
                  id: 'challenges' as StudentTab,
                  label: 'تحدي الصحاب ⚔️',
                  badge: 0,
                  icon: <Swords className="h-5 w-5" />,
                  color: 'bg-indigo-50 text-indigo-700 border-indigo-100',
                },
                {
                  id: 'memorization' as StudentTab,
                  label: 'الماضي واللوح',
                  badge: pendingWirds.length > 0 ? pendingWirds.length : 0,
                  icon: <CalendarCheck className="h-5 w-5" />,
                  color: 'bg-pink-50 text-[#A63A79] border-pink-100',
                },
                {
                  id: 'community' as StudentTab,
                  label: 'جروب المنصة',
                  badge: 0,
                  icon: <Users className="h-5 w-5" />,
                  color: 'bg-emerald-50 text-emerald-700 border-emerald-100',
                },
                {
                  id: 'points' as StudentTab,
                  label: 'النقاط والحضور',
                  badge: 0,
                  icon: <Award className="h-5 w-5" />,
                  color: 'bg-indigo-50 text-indigo-700 border-indigo-100',
                },
                {
                  id: 'support' as StudentTab,
                  label: 'تواصل مع الدعم',
                  badge: 0,
                  icon: <LifeBuoy className="h-5 w-5" />,
                  color: 'bg-teal-50 text-teal-700 border-teal-100',
                },
                {
                  id: 'notifications' as StudentTab,
                  label: 'الإشعارات',
                  badge: unreadNotifs,
                  icon: <Bell className="h-5 w-5" />,
                  color: 'bg-orange-50 text-orange-700 border-orange-100',
                },
                {
                  id: 'profile' as StudentTab,
                  label: 'حسابي',
                  badge: 0,
                  icon: <UserCog className="h-5 w-5" />,
                  color: 'bg-slate-50 text-slate-700 border-slate-200',
                },
              ].map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMoreSheetOpen(false);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className={`relative flex min-h-[58px] items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-right text-xs font-extrabold active:scale-95 transition cursor-pointer ${
                      isActive
                        ? 'border-[#00A8E8] bg-sky-50 text-[#0086BA] ring-1 ring-[#00A8E8]'
                        : `${item.color}`
                    }`}
                  >
                    <span className="shrink-0">{item.icon}</span>
                    <span className="truncate">{item.label}</span>
                    {item.badge > 0 && (
                      <span className="mr-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1.5 font-mono-num text-[10px] font-extrabold text-white">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Extra Actions */}
            <div className="space-y-2 border-t border-slate-100 pt-3">
              <div className="flex justify-center">
                <PWAInstallButton />
              </div>

              <button
                type="button"
                onClick={() => {
                  setMoreSheetOpen(false);
                  setShowTourVideo(true);
                }}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-sky-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-xs active:scale-95 transition cursor-pointer"
              >
                <Film className="h-4 w-4" />
                فيديو شرح المنصة
              </button>

              {!isImpersonated && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMoreSheetOpen(false);
                      setShowSwitcher(true);
                    }}
                    className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-[#A855F7] to-[#8B5CF6] px-4 py-2.5 text-xs font-extrabold text-white shadow-xs active:scale-95 transition cursor-pointer"
                  >
                    <ArrowLeftRight className="h-4 w-4" />
                    تبديل الحساب ({deviceAccounts.length})
                  </button>
                  {onExitToAccountPortal && (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreSheetOpen(false);
                        void onExitToAccountPortal();
                      }}
                      className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-extrabold text-emerald-800 active:scale-95 transition cursor-pointer"
                    >
                      <UserPlus className="h-4 w-4" />
                      إضافة حساب آخر
                    </button>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setMoreSheetOpen(false);
                  void onLogout();
                }}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl border border-rose-100 bg-rose-50 px-4 py-2.5 text-xs font-extrabold text-[#EF233C] active:scale-95 transition cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
                تسجيل الخروج
              </button>
            </div>
          </div>
        </div>
      )}

      {/* UNIFIED ACCOUNT SWITCHER MODAL */}
      {showSwitcher && (
        <Suspense fallback={null}>
          <AccountSwitcherModal
            open={showSwitcher}
            onClose={() => setShowSwitcher(false)}
            deviceAccounts={deviceAccounts}
            currentUserId={session.user?.id}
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
            initialFocusRole="student"
            onClose={() => setShowTourVideo(false)}
          />
        </Suspense>
      )}

      {/* Multi-Image Reward Lightbox Gallery */}
      {rewardGalleryModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-3 sm:p-4 backdrop-blur-xs"
          onClick={() => setRewardGalleryModal(null)}
        >
          <div
            className="animate-pop-in relative w-[92vw] sm:w-full max-w-2xl rounded-3xl bg-white p-4 sm:p-5 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                  {rewardGalleryModal.title}
                </h3>
                <p className="text-[11px] text-slate-500 font-mono-num">
                  صورة {rewardGalleryModal.index + 1} من {rewardGalleryModal.images.length}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRewardGalleryModal(null)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200 cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="relative flex h-72 sm:h-96 items-center justify-center overflow-hidden rounded-2xl bg-[#F4F8FB]">
              <img
                src={rewardGalleryModal.images[rewardGalleryModal.index]}
                alt={rewardGalleryModal.title}
                referrerPolicy="no-referrer"
                className="max-h-full max-w-full object-contain"
              />
              {rewardGalleryModal.images.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setRewardGalleryModal((prev) =>
                        prev
                          ? {
                              ...prev,
                              index: (prev.index - 1 + prev.images.length) % prev.images.length,
                            }
                          : null
                      )
                    }
                    className="absolute right-3 flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-slate-800 shadow-md hover:bg-white cursor-pointer"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setRewardGalleryModal((prev) =>
                        prev ? { ...prev, index: (prev.index + 1) % prev.images.length } : null
                      )
                    }
                    className="absolute left-3 flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-slate-800 shadow-md hover:bg-white cursor-pointer"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                </>
              )}
            </div>

            {rewardGalleryModal.images.length > 1 && (
              <div className="flex items-center justify-center gap-2 overflow-x-auto py-1">
                {rewardGalleryModal.images.map((img, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() =>
                      setRewardGalleryModal((prev) => (prev ? { ...prev, index: i } : null))
                    }
                    className={`h-14 w-14 shrink-0 overflow-hidden rounded-xl border-2 transition cursor-pointer ${
                      i === rewardGalleryModal.index ? 'border-[#00A8E8] shadow-sm' : 'border-slate-200 opacity-70'
                    }`}
                  >
                    <img src={img} alt="" className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {unseenUnlockedBadges.length > 0 && (
        <Suspense fallback={null}>
          <BadgeUnlockPopup
            badges={unseenUnlockedBadges}
            onClose={() => void handleCloseBadgePopup()}
          />
        </Suspense>
      )}
    </div>
  );
};
