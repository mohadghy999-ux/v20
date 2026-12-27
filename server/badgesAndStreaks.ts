import { db } from './db.ts';
import { createNotification } from './pointsAndAttendance.ts';
import { computeListeningStatusColor, type ListeningStatusColor } from './quranMeta.ts';

export type BadgeKey =
  | 'fajr_knight'
  | 'master_reciter'
  | 'wird_listener'
  | 'podium_star'
  | 'juz_khatim'
  | 'challenge_champion';

export interface BadgeDefinition {
  key: BadgeKey;
  titleAr: string;
  emoji: string;
  descriptionAr: string;
  hintAr: string;
  target: number;
  colorTheme: 'amber' | 'emerald' | 'sky' | 'violet' | 'rose';
}

export const BADGE_DEFINITIONS: BadgeDefinition[] = [
  {
    key: 'fajr_knight',
    titleAr: 'وسام فارس الفجر',
    emoji: '🌅',
    descriptionAr: 'حضور 10 حلقات متتالية بدون غياب!',
    hintAr: 'احضر 10 حلقات متتالية بدون غياب لفتح هذا الوسام.',
    target: 10,
    colorTheme: 'amber',
  },
  {
    key: 'master_reciter',
    titleAr: 'وسام متقن التلاوة',
    emoji: '📖',
    descriptionAr: 'الحصول على الدرجة الكاملة (10/10) في 5 تسميعات متتالية!',
    hintAr: 'احصل على درجة كاملة (10/10) في 5 أوراد متتالية.',
    target: 5,
    colorTheme: 'emerald',
  },
  {
    key: 'wird_listener',
    titleAr: 'وسام المواظب على الورد',
    emoji: '🎧',
    descriptionAr: 'إتمام سماع الورد بالكامل (الدائرة الزرقاء) 7 مرات متتالية!',
    hintAr: 'أتمّ سماع وردك اليومي 100% (الدائرة الزرقاء) 7 مرات متتالية.',
    target: 7,
    colorTheme: 'sky',
  },
  {
    key: 'podium_star',
    titleAr: 'وسام نجم القمة',
    emoji: '👑',
    descriptionAr: 'الوصول إلى منصة الشرف (المراكز الثلاثة الأولى)!',
    hintAr: 'اجتهد لتصعد إلى المراكز الثلاثة الأولى في لوحة الشرف.',
    target: 1,
    colorTheme: 'violet',
  },
  {
    key: 'juz_khatim',
    titleAr: 'وسام خاتم الجزء / كتاب الله',
    emoji: '🌟',
    descriptionAr: 'إتمام حفظ جزء كامل أو ختم القرآن الكريم!',
    hintAr: 'أتمّ حفظ جزء كامل أو ختمة القرآن الكريم لفتح هذا الوسام.',
    target: 1,
    colorTheme: 'rose',
  },
  {
    key: 'challenge_champion',
    titleAr: 'بطل التحدي الثنائي',
    emoji: '🏆',
    descriptionAr: 'الفوز أو التعادل في القمة في تحدي الصحاب والإخوة الأسبوعي!',
    hintAr: 'فز في تحدي الصحاب والإخوة الأسبوعي يوم السبت لتحصل على هذا اللقب.',
    target: 1,
    colorTheme: 'amber',
  },
];

export const BADGE_BY_KEY = new Map<BadgeKey, BadgeDefinition>(
  BADGE_DEFINITIONS.map((b) => [b.key, b])
);

export interface StudentBadgePayload {
  key: BadgeKey;
  titleAr: string;
  emoji: string;
  descriptionAr: string;
  hintAr: string;
  colorTheme: BadgeDefinition['colorTheme'];
  unlocked: boolean;
  unlockedAt: string | null;
  awardedBy: string | null;
  isSeen: boolean;
  progress: number;
  target: number;
}

/**
 * Recompute student's attendance streak strictly from `attendance_records`:
 * - Walks DESC by `attendance_date`.
 * - `present` (including late) => +1
 * - `excused` => freeze / skip without breaking
 * - `absent` => break (stop counting)
 * Also computes `best_streak` across entire attendance history.
 */
export async function recomputeStudentStreak(studentId: number): Promise<{
  currentStreak: number;
  bestStreak: number;
}> {
  const rows = await db.all<{ attendance_date: string; status: string }>(
    `SELECT attendance_date, status
     FROM attendance_records
     WHERE student_id = ?
     ORDER BY attendance_date ASC`,
    studentId
  );

  let running = 0;
  let best = 0;
  for (const row of rows) {
    if (row.status === 'present' || row.status === 'late') {
      running += 1;
      if (running > best) best = running;
    } else if (row.status === 'absent') {
      running = 0;
    }
    // excused preserves running streak
  }

  const userRow = await db.get<{ best_streak?: number | null }>(
    'SELECT best_streak FROM users WHERE id = ?',
    studentId
  );
  const storedBest = Math.max(0, Number(userRow?.best_streak || 0));
  const finalBest = Math.max(storedBest, best, running);

  await db.run(
    'UPDATE users SET current_streak = ?, best_streak = ? WHERE id = ?',
    running,
    finalBest,
    studentId
  );

  return { currentStreak: running, bestStreak: finalBest };
}

/**
 * Recompute student's consecutive full-mark (10/10 / non-repeat) recitation streak.
 */
export async function recomputePerfectRecitationStreak(studentId: number): Promise<number> {
  const rows = await db.all<{ numeric_score: number | null; grade: string | null }>(
    `SELECT numeric_score, grade
     FROM student_wirds
     WHERE student_id = ? AND status = 'graded'
     ORDER BY COALESCE(graded_at, created_at) DESC, id DESC
     LIMIT 30`,
    studentId
  );

  let streak = 0;
  for (const r of rows) {
    const score = Number(r.numeric_score);
    if (r.grade !== 'إعادة' && score >= 10) {
      streak += 1;
    } else {
      break;
    }
  }

  await db.run(
    'UPDATE users SET perfect_recitation_streak = ? WHERE id = ?',
    streak,
    studentId
  );
  return streak;
}

/**
 * Increment listening blue streak when a student completes 100% listening on a wird.
 * We count distinct wirds whose listening_status reached 'blue' consecutively (latest first).
 */
export async function recomputeListeningBlueStreak(studentId: number): Promise<number> {
  const rows = await db.all<{
    completed_listens: number | null;
    required_listens: number | null;
    listening_status: string | null;
  }>(
    `SELECT completed_listens, required_listens, listening_status
     FROM student_wirds
     WHERE student_id = ? AND required_listens IS NOT NULL AND required_listens > 0
     ORDER BY COALESCE(graded_at, target_date, created_at) DESC, id DESC
     LIMIT 30`,
    studentId
  );

  let streak = 0;
  for (const r of rows) {
    const st =
      r.listening_status ||
      computeListeningStatusColor(Number(r.completed_listens || 0), Number(r.required_listens || 1));
    if (st === 'blue') {
      streak += 1;
    } else {
      break;
    }
  }

  await db.run(
    'UPDATE users SET listening_blue_streak = ? WHERE id = ?',
    streak,
    studentId
  );
  return streak;
}

export async function unlockBadgeIfMissing(params: {
  studentId: number;
  badgeKey: BadgeKey;
  awardedBy?: string;
  metadata?: Record<string, unknown>;
  sendNotification?: boolean;
}): Promise<boolean> {
  const def = BADGE_BY_KEY.get(params.badgeKey);
  if (!def) return false;

  const existing = await db.get<{ id: number }>(
    'SELECT id FROM student_badges WHERE student_id = ? AND badge_key = ?',
    params.studentId,
    params.badgeKey
  );
  if (existing) return false;

  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO student_badges (student_id, badge_key, unlocked_at, awarded_by, is_seen, metadata_json)
     VALUES (?, ?, ?, ?, 0, ?)`,
    params.studentId,
    params.badgeKey,
    now,
    params.awardedBy || 'system',
    params.metadata ? JSON.stringify(params.metadata) : null
  );

  if (params.sendNotification !== false) {
    await createNotification({
      userId: params.studentId,
      title: `مبارك! حصلت على ${def.titleAr} ${def.emoji}`,
      body: def.descriptionAr,
      type: 'success',
    }).catch(() => undefined);
  }

  return true;
}

export async function evaluateAndAwardStudentBadges(
  studentId: number,
  context?: {
    isPodiumTop3?: boolean;
    completedJuzOrKhatmah?: boolean;
    awardedBy?: string;
  }
): Promise<BadgeKey[]> {
  const userRow = await db.get<{
    current_streak?: number | null;
    best_streak?: number | null;
    listening_blue_streak?: number | null;
    perfect_recitation_streak?: number | null;
  }>(
    `SELECT current_streak, best_streak, listening_blue_streak, perfect_recitation_streak
     FROM users WHERE id = ?`,
    studentId
  );
  if (!userRow) return [];

  const unlockedNow: BadgeKey[] = [];
  const streak = Math.max(Number(userRow.current_streak || 0), Number(userRow.best_streak || 0));
  const perfectStreak = Number(userRow.perfect_recitation_streak || 0);
  const listeningStreak = Number(userRow.listening_blue_streak || 0);

  if (streak >= 10) {
    if (await unlockBadgeIfMissing({ studentId, badgeKey: 'fajr_knight', awardedBy: context?.awardedBy })) {
      unlockedNow.push('fajr_knight');
    }
  }
  if (perfectStreak >= 5) {
    if (await unlockBadgeIfMissing({ studentId, badgeKey: 'master_reciter', awardedBy: context?.awardedBy })) {
      unlockedNow.push('master_reciter');
    }
  }
  if (listeningStreak >= 7) {
    if (await unlockBadgeIfMissing({ studentId, badgeKey: 'wird_listener', awardedBy: context?.awardedBy })) {
      unlockedNow.push('wird_listener');
    }
  }
  if (context?.isPodiumTop3) {
    if (await unlockBadgeIfMissing({ studentId, badgeKey: 'podium_star', awardedBy: context?.awardedBy })) {
      unlockedNow.push('podium_star');
    }
  }
  if (context?.completedJuzOrKhatmah) {
    if (await unlockBadgeIfMissing({ studentId, badgeKey: 'juz_khatim', awardedBy: context?.awardedBy })) {
      unlockedNow.push('juz_khatim');
    }
  }

  return unlockedNow;
}

export async function getStudentBadgesPayload(studentId: number): Promise<StudentBadgePayload[]> {
  const [userRow, unlockedRows] = await Promise.all([
    db.get<{
      current_streak?: number | null;
      best_streak?: number | null;
      listening_blue_streak?: number | null;
      perfect_recitation_streak?: number | null;
    }>(
      `SELECT current_streak, best_streak, listening_blue_streak, perfect_recitation_streak
       FROM users WHERE id = ?`,
      studentId
    ),
    db.all<{
      badge_key: string;
      unlocked_at: string;
      awarded_by: string | null;
      is_seen: number;
    }>(
      'SELECT badge_key, unlocked_at, awarded_by, is_seen FROM student_badges WHERE student_id = ?',
      studentId
    ),
  ]);

  const unlockedMap = new Map(unlockedRows.map((r) => [r.badge_key, r]));
  const streak = Math.max(Number(userRow?.current_streak || 0), Number(userRow?.best_streak || 0));
  const perfectStreak = Number(userRow?.perfect_recitation_streak || 0);
  const listeningStreak = Number(userRow?.listening_blue_streak || 0);

  return BADGE_DEFINITIONS.map((def) => {
    const rec = unlockedMap.get(def.key);
    let progress = rec ? def.target : 0;
    if (!rec) {
      if (def.key === 'fajr_knight') progress = Math.min(def.target, streak);
      else if (def.key === 'master_reciter') progress = Math.min(def.target, perfectStreak);
      else if (def.key === 'wird_listener') progress = Math.min(def.target, listeningStreak);
    }

    return {
      key: def.key,
      titleAr: def.titleAr,
      emoji: def.emoji,
      descriptionAr: def.descriptionAr,
      hintAr: def.hintAr,
      colorTheme: def.colorTheme,
      unlocked: Boolean(rec),
      unlockedAt: rec?.unlocked_at || null,
      awardedBy: rec?.awarded_by || null,
      isSeen: Boolean(rec?.is_seen),
      progress,
      target: def.target,
    };
  });
}

export interface StudentListeningSummary {
  status: ListeningStatusColor;
  completedListens: number;
  requiredListens: number;
  pendingWirdsCount: number;
  blueCount: number;
  greenCount: number;
  redCount: number;
  labelAr: string;
}

/**
 * Computes aggregated 3-color status circle for a student across their active pending wirds.
 * - Red: 0 listens across pending wirds (or no pending listens yet)
 * - Blue: ALL pending wirds completed (>= required)
 * - Green: started listening on at least one wird, not yet all complete
 */
export function summarizeWirdsListening(
  wirds: Array<{
    status?: string;
    completed_listens?: number | null;
    required_listens?: number | null;
    wird_type?: 'madi' | 'lawh';
  }>,
  defaultLawhListens = 10
): StudentListeningSummary {
  const pending = wirds.filter((w) => !w.status || w.status === 'pending');
  if (pending.length === 0) {
    return {
      status: 'red',
      completedListens: 0,
      requiredListens: 0,
      pendingWirdsCount: 0,
      blueCount: 0,
      greenCount: 0,
      redCount: 0,
      labelAr: 'لا يوجد ورد معلق',
    };
  }

  let totalCompleted = 0;
  let totalRequired = 0;
  let blueCount = 0;
  let greenCount = 0;
  let redCount = 0;

  for (const w of pending) {
    const req = Math.max(
      1,
      Number(w.required_listens || (w.wird_type === 'lawh' ? defaultLawhListens : 3))
    );
    const comp = Math.max(0, Number(w.completed_listens || 0));
    totalRequired += req;
    totalCompleted += Math.min(comp, req);
    const c = computeListeningStatusColor(comp, req);
    if (c === 'blue') blueCount += 1;
    else if (c === 'green') greenCount += 1;
    else redCount += 1;
  }

  let status: ListeningStatusColor = 'red';
  let labelAr = 'لم يسمع الورد';
  if (blueCount === pending.length) {
    status = 'blue';
    labelAr = `أتمّ السماع بالكامل (${totalCompleted}/${totalRequired})`;
  } else if (blueCount > 0 || greenCount > 0 || totalCompleted > 0) {
    status = 'green';
    labelAr = `سمع جزء من الورد (${totalCompleted}/${totalRequired})`;
  } else {
    labelAr = `لم يسمع الورد (0/${totalRequired})`;
  }

  return {
    status,
    completedListens: totalCompleted,
    requiredListens: totalRequired,
    pendingWirdsCount: pending.length,
    blueCount,
    greenCount,
    redCount,
    labelAr,
  };
}
