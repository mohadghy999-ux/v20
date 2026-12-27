export type UserRole = 'team' | 'sheikh' | 'teacher' | 'student';

export interface AuthUser {
  id: number;
  student_code?: string | null;
  role: 'sheikh' | 'teacher' | 'student';
  full_name: string;
  phone?: string | null;
  mother_phone?: string | null;
  username?: string | null;
  status: 'active' | 'pending' | 'suspended';
  specialization?: string | null;
  experience_years?: number | null;
  age?: number | null;
  memorization_level?: string | null;
  is_khatem?: number;
  group_id?: number | null;
  avatar_url?: string | null;
  must_attend?: number;
  telegram_chat_id?: string | null;
  telegram_username?: string | null;
  telegram_linked_at?: string | null;
  current_streak?: number;
  best_streak?: number;
  listening_blue_streak?: number;
  perfect_recitation_streak?: number;
}

export interface StudentWird {
  id: number;
  student_id: number;
  wird_type: 'madi' | 'lawh';
  content_title: string;
  notes?: string | null;
  target_date: string;
  status: 'pending' | 'graded';
  grade?: string | null;
  numeric_score?: number | null;
  unit_points?: number | null;
  points_awarded?: number | null;
  session_wird_count?: number | null;
  is_repeat_carryover: number;
  parent_wird_id?: number | null;
  next_assigned: number;
  assigned_by_label: string;
  graded_by_label?: string | null;
  graded_at?: string | null;
  created_at: string;
  student_name?: string;
  student_code?: string;
  is_khatem?: number;
  is_flawless?: number;
  flawless_bonus_points?: number | null;
  required_listens?: number | null;
  completed_listens?: number;
  listening_status?: ListeningStatusColor | null;
  pages_count?: number | null;
  quran_ref?: {
    surahNumber: number | null;
    surahNameAr: string | null;
    ayahFrom: number | null;
    ayahTo: number | null;
    juzNumber: number | null;
  };
}

export type ListeningStatusColor = 'red' | 'green' | 'blue';

export interface ListeningSummary {
  status: ListeningStatusColor;
  completedListens: number;
  requiredListens: number;
  pendingWirdsCount: number;
  blueCount: number;
  greenCount: number;
  redCount: number;
  labelAr: string;
}

export type BadgeKey =
  | 'fajr_knight'
  | 'master_reciter'
  | 'wird_listener'
  | 'podium_star'
  | 'juz_khatim'
  | 'challenge_champion';

export interface StudentBadgeItem {
  key: BadgeKey;
  titleAr: string;
  emoji: string;
  descriptionAr: string;
  hintAr: string;
  colorTheme: 'amber' | 'emerald' | 'sky' | 'violet' | 'rose';
  unlocked: boolean;
  unlockedAt: string | null;
  awardedBy: string | null;
  isSeen: boolean;
  progress: number;
  target: number;
}

export interface AuthSession {
  kind: 'team' | 'user';
  role: UserRole;
  label: string;
  user: AuthUser | null;
  impersonation?: {
    sessionId: number;
    studentId: number;
    studentName: string;
  } | null;
}

export interface DeviceAccount {
  id: number;
  role: 'sheikh' | 'teacher' | 'student' | 'team';
  student_code: string;
  full_name: string;
  username: string;
  phone?: string | null;
  avatar_url: string | null;
  status: string;
  group_name: string | null;
  added_at: string;
  last_switched_at: string;
}

export interface BootstrapData {
  sheikhExists: boolean;
  academyName: string;
  studentRegistrationOpen: boolean;
  teacherRegistrationOpen: boolean;
  maintenanceMode: boolean;
  aiEnabled: boolean;
  teamAccessEnabled: boolean;
  persistentDbConfigured?: boolean;
  dbEngine?: 'postgresql' | 'sqlite';
  groups: Array<{ id: number; name: string; schedule_days: string }>;
}

export interface PointsTransaction {
  id: number;
  student_id: number;
  category:
    | 'memorization'
    | 'repetition_deduction'
    | 'absence_deduction'
    | 'reward'
    | 'admin_adjustment'
    | 'reversal';
  wallet_scope?: 'both' | 'rewards_only' | 'leaderboard_only';
  amount: number;
  attendance_date: string | null;
  reference_id: string | null;
  reason: string;
  created_by_role: string;
  created_by_label: string;
  reversed_transaction_id: number | null;
  created_at: string;
}

export interface PointsSummary {
  balance: number;
  leaderboardBalance: number;
  rewardsBalance: number;
  pendingRewardsCost: number;
  availableRewardsBalance: number;
  spentOnRewards: number;
  memorizationPoints: number;
  repetitionDeductions: number;
  absenceDeductions: number;
  rewards: number;
  adminAdjustments: number;
  reversals: number;
  transactions: PointsTransaction[];
}

export interface SupportAttachment {
  id?: number;
  file_name?: string;
  fileName?: string;
  mime_type?: string;
  mimeType?: string;
  data_url?: string;
  dataUrl?: string;
  size_bytes?: number;
  sizeBytes?: number;
}

export interface SupportMessage {
  id: number;
  conversation_id: number;
  sender_role: 'student' | 'team' | 'sheikh';
  sender_user_id: number | null;
  sender_label: string;
  body: string;
  is_read_by_student: number;
  is_read_by_team: number;
  created_at: string;
  attachments?: SupportAttachment[];
}

export interface SupportConversation {
  id: number;
  student_id: number;
  student_name?: string;
  student_code?: string;
  student_username?: string;
  subject: string;
  status: 'open' | 'resolved';
  assigned_to: string | null;
  last_message_at: string;
  last_message?: string;
  unread_count?: number;
  created_at: string;
}

export interface PlatformSettings {
  id: number;
  academy_name: string;
  daily_memorization_points: number;
  repetition_deduction_points: number;
  absence_deduction_points: number;
  auto_absence_enabled: number;
  auto_absence_hour_cairo: number;
  student_registration_open: number;
  teacher_registration_open: number;
  ai_enabled: number;
  ai_allow_points_modification: number;
  ai_allow_admin_operations: number;
  ai_system_rules: string;
  maintenance_mode: number;
  rewards_challenge_end_at?: string | null;
  flawless_recitation_points?: number;
  weekly_off_days?: string;
  default_reciter_id?: string;
  required_lawh_listens?: number;
  updated_at: string;
}

export interface AcademyScheduleStatus {
  date: string;
  dayOfWeek: number;
  dayNameAr: string;
  isWeeklyOffDay: boolean;
  weeklyOffDays: number[];
  weeklyOffDayNames: string[];
  officialHolidayTitle: string | null;
  isHolidayToday: boolean;
  reasonText: string | null;
}

export interface LeaderboardEntry {
  id: number;
  rank: number;
  student_code: string;
  full_name: string;
  group_id: number | null;
  group_name: string | null;
  is_khatem: number;
  status: 'active' | 'suspended' | string;
  avatar_url: string | null;
  points_balance: number;
  reward_points_balance?: number;
  memorization_points: number;
  rewards_points: number;
  deduction_points: number;
  present_days: number;
  current_streak?: number;
  best_streak?: number;
}

export interface LeaderboardPayload {
  entries: LeaderboardEntry[];
  groups: Array<{ id: number; name: string }>;
  currentUserId: number | null;
  summary: {
    totalStudents: number;
    activeStudents: number;
    highestPoints: number;
    averagePoints: number;
    currentStudentRank: number | null;
    currentStudentPoints: number | null;
  };
}

export interface TelegramConnectionHealth {
  connected: boolean;
  mode: 'webhook' | 'polling' | 'disabled' | 'error';
  botReachable: boolean;
  webhookActive: boolean;
  webhookUrl: string | null;
  pollingActive: boolean;
  pendingUpdateCount: number;
  lastErrorMessage: string | null;
  lastErrorDate: string | null;
  checkedAt: string;
  healedWebhook?: boolean;
}

export interface TelegramSettings {
  id: number;
  daily_absence_enabled: boolean;
  daily_absence_hour: number;
  daily_absence_minute: number;
  daily_absence_days?: number[];
  weekly_reports_enabled: boolean;
  weekly_reports_day: number;
  weekly_reports_hour: number;
  telegram_enabled: boolean;
  hasTelegramBotToken: boolean;
  telegram_bot_username: string;
  telegram_webhook_url?: string | null;
  telegram_sheikh_chat_id: string;
  telegram_group_chat_id: string;
  telegram_group_invite_link: string;
  effective_group_chat_id: string;
  hasEnvGroupChatId: boolean;
  telegram_last_daily_absence_date: string | null;
  telegram_last_weekly_report_week_key: string | null;
  updated_at: string;
}

export interface TelegramLogItem {
  id: number;
  job_type: string;
  recipient: string;
  recipient_name: string | null;
  student_id: number | null;
  message_body: string;
  status: 'sent' | 'failed';
  error_message: string | null;
  sent_at: string;
}

export interface TelegramStatusPayload {
  runtime: {
    serverless: boolean;
    persistentStorageReady?: boolean;
    cairoTime?: string;
  };
  connectionHealth?: TelegramConnectionHealth;
  settings: TelegramSettings;
  parentStats: {
    telegramLinkedStudents: number;
    totalActiveStudents: number;
  };
  logs: TelegramLogItem[];
}

export interface WhatsappGroupItem {
  id: string;
  name: string;
  participantsCount?: number;
}

export interface WhatsappBridgeSettings {
  id: number;
  daily_absence_enabled: boolean;
  daily_absence_hour: number;
  daily_absence_minute: number;
  daily_absence_days?: number[];
  weekly_reports_enabled: boolean;
  weekly_reports_day: number;
  weekly_reports_hour: number;
  whatsapp_enabled: boolean;
  whatsapp_server_url: string;
  effective_server_url: string;
  hasWhatsappApiSecret: boolean;
  whatsapp_group_id: string;
  effective_group_id: string;
  target_group_name?: string | null;
  hasEnvServerUrl?: boolean;
  hasEnvApiSecret?: boolean;
  hasEnvGroupId?: boolean;
  last_daily_absence_sent_date: string | null;
  last_weekly_report_week_key: string | null;
  qr_page_url: string | null;
  updated_at: string;
}

export interface WhatsappBridgeStatusPayload {
  runtime: {
    serverless: boolean;
    persistentStorageReady?: boolean;
    cairoTime?: string;
  };
  settings: WhatsappBridgeSettings;
  cachedGroups: WhatsappGroupItem[];
  parentStats: {
    studentsWithPhone: number;
    totalActiveStudents: number;
  };
  logs: TelegramLogItem[];
}

export interface DailyAbsencePreview {
  date: string;
  absentCount: number;
  unmarkedCount: number;
  presentCount: number;
  excusedCount: number;
  totalMustAttend: number;
  holidayTitle: string | null;
  isWeeklyOffDay?: boolean;
  weeklyOffDayLabel?: string | null;
  scheduledTime12: string;
  absentStudents: Array<{
    id: number;
    student_code: string;
    full_name: string;
    group_name: string | null;
    status: 'absent' | 'unmarked';
  }>;
  message: string;
}

export interface RewardChallenge {
  id: number;
  title: string;
  status: 'draft' | 'active' | 'ended';
  duration_days: number | null;
  duration_hours: number | null;
  started_at: string | null;
  ends_at: string | null;
  published_by: string | null;
  published_at: string | null;
  drawn_at: string | null;
  winners_published?: number;
  winners_published_at?: string | null;
  winners_published_by?: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface PreviousChallengeRewardWinner {
  studentId: number;
  studentName: string;
  studentCode: string | null;
  groupName: string | null;
  chancesCount: number;
  totalPoolChances: number;
  isSelf: boolean;
  drawnBy: string;
  drawnAt: string;
}

export interface PreviousChallengeSummary {
  id: number;
  title: string;
  status: 'ended';
  duration_days: number | null;
  duration_hours: number | null;
  started_at: string | null;
  ends_at: string | null;
  published_by: string | null;
  published_at: string | null;
  drawn_at: string | null;
  totalPrizes: number;
  totalWinners: number;
  rewards: Array<{
    id: number;
    title: string;
    description: string;
    image_url: string | null;
    images: string[];
    points_cost: number;
    stock: number;
    winners: PreviousChallengeRewardWinner[];
  }>;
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

export interface AppNotification {
  id: number;
  user_id?: number | null;
  target_role?: string | null;
  role_target?: string | null;
  title: string;
  body: string;
  type: 'info' | 'success' | 'warning' | 'error' | string;
  link?: string | null;
  is_read: number;
  created_at: string;
}

export interface PeerChallengeParticipant {
  id: number;
  fullName: string;
  avatarUrl: string | null;
  groupName: string | null;
  currentStreak: number;
}

export interface PeerChallengeItem {
  id: number;
  weekKey: string;
  status: 'pending' | 'active' | 'completed' | 'expired' | 'declined';
  challengerId: number;
  opponentId: number;
  challengerScore: number;
  opponentScore: number;
  startsAt: string | null;
  endsAt: string | null;
  winnerId: string | null;
  challengerPerfectBonus: boolean;
  opponentPerfectBonus: boolean;
  finalizedAt: string | null;
  createdAt: string;
  challenger: PeerChallengeParticipant;
  opponent: PeerChallengeParticipant;
}

export interface PeerChallengeEventItem {
  id: number;
  studentId: number;
  eventType: 'attendance' | 'blue_listening' | 'full_grade';
  eventDate: string;
  pointsAwarded: number;
  createdAt: string;
}

export interface PeerChallengePayload {
  dayInfo: {
    dateStr: string;
    dayOfWeek: number;
    isSaturday: boolean;
    weekKey: string;
    endsAtIso: string;
    nextSaturdayAtIso: string;
  };
  canSendInvite: boolean;
  activeChallenge: PeerChallengeItem | null;
  activeEvents: PeerChallengeEventItem[];
  pendingIncoming: PeerChallengeItem | null;
  pendingOutgoing: PeerChallengeItem | null;
  history: PeerChallengeItem[];
  opponents: Array<{
    id: number;
    fullName: string;
    avatarUrl: string | null;
    groupName: string | null;
    isKhatem: boolean;
    currentStreak: number;
    busy: boolean;
  }>;
}
