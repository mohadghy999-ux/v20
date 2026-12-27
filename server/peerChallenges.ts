import { db, logTechnical } from './db.ts';
import { createNotification } from './pointsAndAttendance.ts';
import { unlockBadgeIfMissing } from './badgesAndStreaks.ts';
import { broadcastCommunityEvent } from './realtime.ts';
import { parseDayIndicesList } from './reports.ts';

export type PeerChallengeStatus =
  | 'pending'
  | 'active'
  | 'completed'
  | 'expired'
  | 'declined';

export type PeerChallengeEventType = 'attendance' | 'blue_listening' | 'full_grade';

export const PEER_CHALLENGE_POINTS: Record<PeerChallengeEventType, number> = {
  attendance: 2,
  blue_listening: 2,
  full_grade: 3,
};

export interface CairoDayInfo {
  dateStr: string; // YYYY-MM-DD in Africa/Cairo
  dayOfWeek: number; // 0=Sun, 1=Mon, ..., 5=Fri, 6=Sat
  isSaturday: boolean;
  weekKey: string; // YYYY-MM-DD of the most recent Saturday (or today if Saturday)
  endsAtIso: string; // End of weekly cycle (Friday 23:59:59 Africa/Cairo)
  nextSaturdayAtIso: string; // Start of next Saturday 00:00:00 Africa/Cairo
}

function getDatePartsInCairo(date: Date): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number;
} {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hour12: false,
  });
  const parts = fmt.formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  const wdMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: Number(get('hour')) % 24,
    minute: Number(get('minute')),
    second: Number(get('second')),
    weekday: wdMap[get('weekday')] ?? 0,
  };
}

function formatYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function addDaysToYmd(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return formatYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/**
 * Convert a Cairo local wall-clock date/time (YYYY-MM-DD HH:mm:ss) into an accurate UTC ISO string
 * using iterative timezone offset adjustment (DST-safe for Africa/Cairo).
 */
function cairoLocalToUtcIso(ymd: string, hour: number, minute: number, second: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  // Start with UTC guess
  let guess = Date.UTC(y, m - 1, d, hour, minute, second);
  for (let i = 0; i < 2; i++) {
    const p = getDatePartsInCairo(new Date(guess));
    const shownAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const targetAsUtc = Date.UTC(y, m - 1, d, hour, minute, second);
    const diff = targetAsUtc - shownAsUtc;
    guess += diff;
    if (diff === 0) break;
  }
  return new Date(guess).toISOString();
}

export function getCairoDayInfo(now = new Date()): CairoDayInfo {
  const p = getDatePartsInCairo(now);
  const dateStr = formatYmd(p.year, p.month, p.day);
  const dayOfWeek = p.weekday; // 0=Sun..6=Sat
  const isSaturday = dayOfWeek === 6;

  // Days since last Saturday: Sat=0, Sun=1, Mon=2, Tue=3, Wed=4, Thu=5, Fri=6
  const daysSinceSat = (dayOfWeek + 1) % 7;
  const weekKey = addDaysToYmd(dateStr, -daysSinceSat);

  // Weekly cycle ends Friday 23:59:59 Africa/Cairo (6 days after Saturday)
  const fridayYmd = addDaysToYmd(weekKey, 6);
  const endsAtIso = cairoLocalToUtcIso(fridayYmd, 23, 59, 59);

  // Next Saturday 00:00:00 Africa/Cairo
  const daysUntilNextSat = isSaturday ? 7 : 6 - dayOfWeek;
  const nextSatYmd = addDaysToYmd(dateStr, daysUntilNextSat);
  const nextSaturdayAtIso = cairoLocalToUtcIso(nextSatYmd, 0, 0, 0);

  return {
    dateStr,
    dayOfWeek,
    isSaturday,
    weekKey,
    endsAtIso,
    nextSaturdayAtIso,
  };
}

function getDateStrInCairoFromIso(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return getCairoDayInfo().dateStr;
  const p = getDatePartsInCairo(d);
  return formatYmd(p.year, p.month, p.day);
}

function enumerateScheduledDates(
  startYmd: string,
  endYmd: string,
  weeklyOffDays: number[],
  holidayDates: Set<string>
): string[] {
  const out: string[] = [];
  let cursor = startYmd;
  let guard = 0;
  while (cursor <= endYmd && guard < 14) {
    guard += 1;
    const [y, m, d] = cursor.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (!weeklyOffDays.includes(dow) && !holidayDates.has(cursor)) {
      out.push(cursor);
    }
    cursor = addDaysToYmd(cursor, 1);
  }
  return out;
}

export async function expireStalePendingPeerChallenges(now = new Date()): Promise<number> {
  const info = getCairoDayInfo(now);
  // Outside Saturday: ALL pending invites expire immediately.
  // On Saturday: any pending invite from an older week_key expires.
  const res = info.isSaturday
    ? await db.run(
        `UPDATE peer_challenges
         SET status = 'expired'
         WHERE status = 'pending' AND week_key < ?`,
        info.weekKey
      )
    : await db.run(
        `UPDATE peer_challenges
         SET status = 'expired'
         WHERE status = 'pending'`
      );
  return Number(res.changes || 0);
}

export async function recordPeerChallengeEvent(
  studentId: number,
  eventType: PeerChallengeEventType,
  eventDate?: string
): Promise<{ updated: boolean; pointsAdded: number; challengeId?: number }> {
  try {
    const info = getCairoDayInfo();
    const safeDate =
      eventDate && /^\d{4}-\d{2}-\d{2}$/.test(eventDate) ? eventDate : info.dateStr;
    const nowIso = new Date().toISOString();

    const active = await db.get<{
      id: number;
      challenger_id: number;
      opponent_id: number;
      ends_at: string;
    }>(
      `SELECT id, challenger_id, opponent_id, ends_at
       FROM peer_challenges
       WHERE status = 'active'
         AND (challenger_id = ? OR opponent_id = ?)
         AND ends_at > ?
       ORDER BY id DESC
       LIMIT 1`,
      studentId,
      studentId,
      nowIso
    );
    if (!active) return { updated: false, pointsAdded: 0 };

    const pts = PEER_CHALLENGE_POINTS[eventType];
    if (!pts) return { updated: false, pointsAdded: 0 };

    // Dedup per challenge + student + event_type + event_date
    const existing = await db.get<{ id: number }>(
      `SELECT id FROM peer_challenge_events
       WHERE challenge_id = ? AND student_id = ? AND event_type = ? AND event_date = ?`,
      active.id,
      studentId,
      eventType,
      safeDate
    );
    if (existing) {
      return { updated: false, pointsAdded: 0, challengeId: active.id };
    }

    await db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO peer_challenge_events (
          challenge_id, student_id, event_type, event_date, points_awarded, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
        active.id,
        studentId,
        eventType,
        safeDate,
        pts,
        nowIso
      );

      if (active.challenger_id === studentId) {
        await tx.run(
          'UPDATE peer_challenges SET challenger_score = challenger_score + ? WHERE id = ?',
          pts,
          active.id
        );
      } else {
        await tx.run(
          'UPDATE peer_challenges SET opponent_score = opponent_score + ? WHERE id = ?',
          pts,
          active.id
        );
      }
    });

    broadcastCommunityEvent('platform:data_changed', {
      reason: 'peer_challenge_score_updated',
      challengeId: active.id,
      studentId,
    });

    return { updated: true, pointsAdded: pts, challengeId: active.id };
  } catch (err) {
    void logTechnical(
      'warn',
      'peer_challenge_scoring',
      'تعذر تحديث نقاط تحدي الصحاب',
      err instanceof Error ? err.message : String(err)
    ).catch(() => undefined);
    return { updated: false, pointsAdded: 0 };
  }
}

export async function finalizeExpiredPeerChallenges(now = new Date()): Promise<number> {
  const nowIso = now.toISOString();
  const expiredActive = await db.all<{
    id: number;
    week_key: string;
    challenger_id: number;
    opponent_id: number;
    challenger_score: number;
    opponent_score: number;
    starts_at: string | null;
    ends_at: string | null;
  }>(
    `SELECT * FROM peer_challenges
     WHERE status = 'active' AND ends_at IS NOT NULL AND ends_at <= ?
     ORDER BY id ASC`,
    nowIso
  );

  if (expiredActive.length === 0) return 0;

  const [psRow, holidays] = await Promise.all([
    db.get<{ weekly_off_days?: string | null }>(
      'SELECT weekly_off_days FROM platform_settings WHERE id = 1'
    ),
    db.all<{ holiday_date: string }>('SELECT holiday_date FROM official_holidays'),
  ]);
  const weeklyOffDays = parseDayIndicesList(psRow?.weekly_off_days || '', []);
  const holidaySet = new Set(holidays.map((h) => h.holiday_date));

  let finalizedCount = 0;

  for (const ch of expiredActive) {
    try {
      const cScore = Number(ch.challenger_score || 0);
      const oScore = Number(ch.opponent_score || 0);

      let winnerId: string | null = null;
      let challengerWon = false;
      let opponentWon = false;

      if (cScore > oScore && cScore > 0) {
        winnerId = String(ch.challenger_id);
        challengerWon = true;
      } else if (oScore > cScore && oScore > 0) {
        winnerId = String(ch.opponent_id);
        opponentWon = true;
      } else if (cScore === oScore && cScore > 0) {
        winnerId = 'tie';
        challengerWon = true;
        opponentWon = true;
      }

      const startYmd = ch.starts_at ? getDateStrInCairoFromIso(ch.starts_at) : ch.week_key;
      const endYmd = ch.ends_at ? getDateStrInCairoFromIso(ch.ends_at) : getCairoDayInfo(now).dateStr;
      const scheduledDays = enumerateScheduledDates(startYmd, endYmd, weeklyOffDays, holidaySet);

      const evaluatePerfectBonus = async (studentId: number): Promise<boolean> => {
        if (scheduledDays.length === 0) return false;
        const [attRows, blueRows] = await Promise.all([
          db.all<{ attendance_date: string; status: string }>(
            `SELECT attendance_date, status FROM attendance_records
             WHERE student_id = ? AND attendance_date >= ? AND attendance_date <= ?`,
            studentId,
            startYmd,
            endYmd
          ),
          db.all<{ event_date: string }>(
            `SELECT event_date FROM peer_challenge_events
             WHERE challenge_id = ? AND student_id = ? AND event_type = 'blue_listening'`,
            ch.id,
            studentId
          ),
        ]);

        const attByDate = new Map(attRows.map((a) => [a.attendance_date, a.status]));
        const blueDates = new Set(blueRows.map((b) => b.event_date));

        for (const day of scheduledDays) {
          const attStatus = attByDate.get(day);
          // Zero unexcused absences & must have attended (or excused)
          if (attStatus === 'absent' || !attStatus) return false;
          // Must have achieved 100% daily Quran listening (Blue Status) on EVERY scheduled day
          if (!blueDates.has(day)) return false;
        }
        return true;
      };

      const [cPerfect, oPerfect] = await Promise.all([
        evaluatePerfectBonus(ch.challenger_id),
        evaluatePerfectBonus(ch.opponent_id),
      ]);

      let claimed = false;
      await db.transaction(async (tx) => {
        const upd = await tx.run(
          `UPDATE peer_challenges
           SET status = 'completed',
               winner_id = ?,
               challenger_perfect_bonus = ?,
               opponent_perfect_bonus = ?,
               finalized_at = ?
           WHERE id = ? AND status = 'active'`,
          winnerId,
          cPerfect ? 1 : 0,
          oPerfect ? 1 : 0,
          nowIso,
          ch.id
        );
        if (!upd.changes) return;
        claimed = true;

        const awardPoints = async (studentId: number, amount: number, ref: string, reason: string) => {
          await tx.run(
            `INSERT INTO points_transactions (
              student_id, category, wallet_scope, amount, attendance_date, reference_id, reason,
              created_by_role, created_by_id, created_by_label, created_at
            ) VALUES (?, 'reward', 'both', ?, ?, ?, ?, 'system', NULL, 'نظام تحدي الصحاب', ?)`,
            studentId,
            amount,
            endYmd,
            ref,
            reason,
            nowIso
          );
        };

        if (challengerWon) {
          await awardPoints(
            ch.challenger_id,
            10,
            `peer_challenge_win:${ch.id}:${ch.challenger_id}`,
            winnerId === 'tie'
              ? 'مكافأة تعادل في القمة — تحدي الصحاب والإخوة الأسبوعي (+10 نقاط)'
              : 'مكافأة الفوز في تحدي الصحاب والإخوة الأسبوعي (+10 نقاط)'
          );
        }
        if (opponentWon) {
          await awardPoints(
            ch.opponent_id,
            10,
            `peer_challenge_win:${ch.id}:${ch.opponent_id}`,
            winnerId === 'tie'
              ? 'مكافأة تعادل في القمة — تحدي الصحاب والإخوة الأسبوعي (+10 نقاط)'
              : 'مكافأة الفوز في تحدي الصحاب والإخوة الأسبوعي (+10 نقاط)'
          );
        }
        if (cPerfect) {
          await awardPoints(
            ch.challenger_id,
            10,
            `peer_challenge_perfect:${ch.id}:${ch.challenger_id}`,
            'مكافأة الانضباط الأسبوعي الكامل (0 غياب + سماع أزرق كل الأيام) (+10 نقاط)'
          );
        }
        if (oPerfect) {
          await awardPoints(
            ch.opponent_id,
            10,
            `peer_challenge_perfect:${ch.id}:${ch.opponent_id}`,
            'مكافأة الانضباط الأسبوعي الكامل (0 غياب + سماع أزرق كل الأيام) (+10 نقاط)'
          );
        }
      });

      if (!claimed) continue;
      finalizedCount += 1;

      const notifyParticipant = async (
        studentId: number,
        myScore: number,
        otherScore: number,
        won: boolean,
        perfect: boolean
      ) => {
        if (won) {
          await unlockBadgeIfMissing({
            studentId,
            badgeKey: 'challenge_champion',
            awardedBy: 'peer_challenge',
            sendNotification: false,
          }).catch(() => false);
        }
        const totalBonus = (won ? 10 : 0) + (perfect ? 10 : 0);
        const parts: string[] = [];
        if (won) {
          parts.push(
            winnerId === 'tie'
              ? 'تعادل في القمة مع زميلك (+10 نقاط + لقب بطل التحدي الثنائي 🏆)'
              : 'الفوز بالتحدي الثنائي (+10 نقاط + لقب بطل التحدي الثنائي 🏆)'
          );
        }
        if (perfect) {
          parts.push('مكافأة الانضباط الأسبوعي الكامل 0 غياب + سماع أزرق كل الأيام (+10 نقاط)');
        }
        const title =
          totalBonus >= 20
            ? 'إنجاز أسطوري! فزت وحققت مكافأة الانضباط (+20 نقطة) 🏆🔥'
            : won
            ? winnerId === 'tie'
              ? 'تعادل في القمة في تحدي الصحاب (+10 نقاط) 🏆'
              : 'مبارك! أنت بطل التحدي الثنائي (+10 نقاط) 🏆'
            : perfect
            ? 'أحسنت يا بطل! حصلت على مكافأة الانضباط الأسبوعي (+10 نقاط) 🔵'
            : 'انتهى تحدي الصحاب والإخوة الأسبوعي';
        const body =
          totalBonus > 0
            ? `نتيجتك: ${myScore} مقابل ${otherScore}. حصلت على: ${parts.join(' + ')}. إجمالي المكافأة المضافة لرصيدك: +${totalBonus} نقطة!`
            : `انتهى التحدي بنتيجة ${myScore} مقابل ${otherScore}. بارك الله في اجتهادك، واستعد للتحدي القادم يوم السبت إن شاء الله!`;
        await createNotification({
          userId: studentId,
          title,
          body,
          type: totalBonus > 0 ? 'success' : 'info',
        }).catch(() => undefined);
      };

      await Promise.all([
        notifyParticipant(ch.challenger_id, cScore, oScore, challengerWon, cPerfect),
        notifyParticipant(ch.opponent_id, oScore, cScore, opponentWon, oPerfect),
      ]);

      broadcastCommunityEvent('platform:data_changed', {
        reason: 'peer_challenge_completed',
        challengeId: ch.id,
      });
    } catch (err) {
      void logTechnical(
        'error',
        'peer_challenge_finalize',
        `تعذر إنهاء تحدي الصحاب رقم ${ch.id}`,
        err instanceof Error ? err.message : String(err)
      ).catch(() => undefined);
    }
  }

  return finalizedCount;
}

export async function runPeerChallengesMaintenance(): Promise<void> {
  await expireStalePendingPeerChallenges().catch(() => 0);
  await finalizeExpiredPeerChallenges().catch(() => 0);
}

interface RawChallengeJoined {
  id: number;
  week_key: string;
  challenger_id: number;
  opponent_id: number;
  status: PeerChallengeStatus;
  challenger_score: number;
  opponent_score: number;
  starts_at: string | null;
  ends_at: string | null;
  winner_id: string | null;
  challenger_perfect_bonus: number;
  opponent_perfect_bonus: number;
  finalized_at: string | null;
  created_at: string;
  challenger_name: string;
  challenger_avatar: string | null;
  challenger_group: string | null;
  challenger_streak: number;
  opponent_name: string;
  opponent_avatar: string | null;
  opponent_group: string | null;
  opponent_streak: number;
}

function formatChallengeRow(r: RawChallengeJoined) {
  return {
    id: Number(r.id),
    weekKey: r.week_key,
    status: r.status,
    challengerId: Number(r.challenger_id),
    opponentId: Number(r.opponent_id),
    challengerScore: Number(r.challenger_score || 0),
    opponentScore: Number(r.opponent_score || 0),
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    winnerId: r.winner_id,
    challengerPerfectBonus: Boolean(r.challenger_perfect_bonus),
    opponentPerfectBonus: Boolean(r.opponent_perfect_bonus),
    finalizedAt: r.finalized_at,
    createdAt: r.created_at,
    challenger: {
      id: Number(r.challenger_id),
      fullName: r.challenger_name,
      avatarUrl: r.challenger_avatar,
      groupName: r.challenger_group,
      currentStreak: Number(r.challenger_streak || 0),
    },
    opponent: {
      id: Number(r.opponent_id),
      fullName: r.opponent_name,
      avatarUrl: r.opponent_avatar,
      groupName: r.opponent_group,
      currentStreak: Number(r.opponent_streak || 0),
    },
  };
}

const CHALLENGE_JOIN_SQL = `
  SELECT pc.*,
         c.full_name as challenger_name, c.avatar_url as challenger_avatar, cg.name as challenger_group, COALESCE(c.current_streak, 0) as challenger_streak,
         o.full_name as opponent_name, o.avatar_url as opponent_avatar, og.name as opponent_group, COALESCE(o.current_streak, 0) as opponent_streak
  FROM peer_challenges pc
  JOIN users c ON c.id = pc.challenger_id
  LEFT JOIN groups cg ON cg.id = c.group_id
  JOIN users o ON o.id = pc.opponent_id
  LEFT JOIN groups og ON og.id = o.group_id
`;

export async function getStudentPeerChallengePayload(studentId: number) {
  await runPeerChallengesMaintenance();
  const dayInfo = getCairoDayInfo();

  const [myChallenges, allStudents] = await Promise.all([
    db.all<RawChallengeJoined>(
      `${CHALLENGE_JOIN_SQL}
       WHERE pc.challenger_id = ? OR pc.opponent_id = ?
       ORDER BY pc.id DESC
       LIMIT 20`,
      studentId,
      studentId
    ),
    db.all<{
      id: number;
      full_name: string;
      avatar_url: string | null;
      group_name: string | null;
      is_khatem: number;
      current_streak: number;
      has_busy_challenge: number;
    }>(
      `SELECT u.id, u.full_name, u.avatar_url, g.name as group_name, u.is_khatem,
              COALESCE(u.current_streak, 0) as current_streak,
              CASE WHEN EXISTS (
                SELECT 1 FROM peer_challenges pc
                WHERE pc.status IN ('pending', 'active')
                  AND (pc.challenger_id = u.id OR pc.opponent_id = u.id)
                  AND (pc.week_key = ? OR pc.status = 'active')
              ) THEN 1 ELSE 0 END as has_busy_challenge
       FROM users u
       LEFT JOIN groups g ON g.id = u.group_id
       WHERE u.role = 'student' AND u.status = 'active' AND u.id != ?
       ORDER BY u.full_name ASC`,
      dayInfo.weekKey,
      studentId
    ),
  ]);

  const activeRow = myChallenges.find((c) => c.status === 'active') || null;
  const pendingIncomingRow =
    myChallenges.find(
      (c) => c.status === 'pending' && Number(c.opponent_id) === studentId && c.week_key === dayInfo.weekKey
    ) || null;
  const pendingOutgoingRow =
    myChallenges.find(
      (c) => c.status === 'pending' && Number(c.challenger_id) === studentId && c.week_key === dayInfo.weekKey
    ) || null;

  let activeEvents: Array<{
    id: number;
    studentId: number;
    eventType: PeerChallengeEventType;
    eventDate: string;
    pointsAwarded: number;
    createdAt: string;
  }> = [];

  if (activeRow) {
    const evRows = await db.all<{
      id: number;
      student_id: number;
      event_type: PeerChallengeEventType;
      event_date: string;
      points_awarded: number;
      created_at: string;
    }>(
      `SELECT id, student_id, event_type, event_date, points_awarded, created_at
       FROM peer_challenge_events
       WHERE challenge_id = ?
       ORDER BY event_date DESC, id DESC
       LIMIT 40`,
      activeRow.id
    );
    activeEvents = evRows.map((e) => ({
      id: Number(e.id),
      studentId: Number(e.student_id),
      eventType: e.event_type,
      eventDate: e.event_date,
      pointsAwarded: Number(e.points_awarded),
      createdAt: e.created_at,
    }));
  }

  const history = myChallenges
    .filter((c) => c.status === 'completed')
    .slice(0, 10)
    .map(formatChallengeRow);

  const hasBusyThisWeek = Boolean(activeRow || pendingIncomingRow || pendingOutgoingRow);

  return {
    dayInfo,
    canSendInvite: dayInfo.isSaturday && !hasBusyThisWeek,
    activeChallenge: activeRow ? formatChallengeRow(activeRow) : null,
    activeEvents,
    pendingIncoming: pendingIncomingRow ? formatChallengeRow(pendingIncomingRow) : null,
    pendingOutgoing: pendingOutgoingRow ? formatChallengeRow(pendingOutgoingRow) : null,
    history,
    opponents: allStudents.map((s) => ({
      id: Number(s.id),
      fullName: s.full_name,
      avatarUrl: s.avatar_url,
      groupName: s.group_name,
      isKhatem: Boolean(s.is_khatem),
      currentStreak: Number(s.current_streak || 0),
      busy: Boolean(s.has_busy_challenge),
    })),
  };
}

export async function getAdminPeerChallengesPayload() {
  await runPeerChallengesMaintenance();
  const dayInfo = getCairoDayInfo();
  const rows = await db.all<RawChallengeJoined>(
    `${CHALLENGE_JOIN_SQL}
     WHERE pc.status IN ('active', 'pending', 'completed')
     ORDER BY CASE pc.status WHEN 'active' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END, pc.id DESC
     LIMIT 30`
  );
  return {
    dayInfo,
    challenges: rows.map(formatChallengeRow),
  };
}
